// sw/server.js 시험: 요청 모양, 결과를 가르는 순서, 시간 제한, 토큰 붙이기와 401 뒤의 갱신·재시도.
const test = require('node:test');
const assert = require('node:assert');
const { makeEnv } = require('./swenv.js');

const P = 'https://inbound.invalid';
const ORIGIN = 'https://inbound.invalid/*';
const IN = (o) => Object.assign({
  state: 'in', idToken: 'ID1', refreshToken: 'R1', expiresAt: Date.now() + 3600000,
  email: 'a@clinicbridge.co.kr', name: null, role: 'counselor', updatedAt: 1
}, o);
const EXPIRED = { state: 'expired', idToken: '', refreshToken: '', expiresAt: 0 };
const PERMISSION_OFF = { ok: false, code: 'PERMISSION_OFF', status: 0, message: '확장 프로그램의 사이트 액세스 권한이 꺼져 있습니다' };
const down = (status) => ({ ok: false, code: 'SERVER_DOWN', status });
const loginRequired = (status) => ({ ok: false, code: 'LOGIN_REQUIRED', status });
const get = (path) => ({ method: 'GET', path });
const untilAborted = (init) => new Promise((res, rej) => init.signal.addEventListener('abort', () => rej(new Error('aborted'))));
// 끝나지 않는 구현(멈춘 본문, 직렬 큐 교착)에서 시험이 멈추지 않고 실패하게 한다.
function within(p) {
  let timer;
  return Promise.race([p, new Promise((r) => { timer = setTimeout(r, 1000, 'hung'); })]).finally(() => clearTimeout(timer));
}
// 저장소를 끝없이 쓰는 구현이면 여기서 던진다. settle 을 부르지 않고 끝난 시험이 프로세스를 붙잡지 않게 한다.
const envs = [];
test.afterEach(() => Promise.all(envs.splice(0).map((env) => env.settle())));

async function start(initial, opts) {
  const env = makeEnv(initial, opts);
  envs.push(env);
  await env.settle();
  const { raw, request } = env.ctx.MBX.sw.server;
  const sv = { raw: (req) => within(raw(req)), request: (req) => within(request(req)) };
  return { env, sv, last: () => env.calls[env.calls.length - 1] };
}

// 부르면 새 토큰을 저장하는 refreshOnce 를 달고, 부른 횟수를 세는 함수를 돌려준다.
function refreshTo(env, patch) {
  let n = 0;
  env.ctx.MBX.sw.auth = { refreshOnce: async () => { n++; await env.setLocal({ auth: IN(patch) }); return { ok: true }; } };
  return () => n;
}

test('raw GET sends no headers or body and returns the json', async () => {
  let redirect;
  const { sv, last } = await start({}, { routes: { [P + '/api/me']: (url, init) => { redirect = init.redirect; return { status: 200, json: { a: 1 } }; } } });
  assert.deepEqual(await sv.raw(get('/api/me')), { ok: true, status: 200, json: { a: 1 } });
  assert.equal(redirect, 'error'); // 본문에 든 토큰을 다른 주소로 다시 보내지 않는다
  assert.deepEqual(last(), { url: P + '/api/me', method: 'GET', headers: {}, body: null, credentials: 'omit', hasSignal: true });

  // /api/ 로 시작하지 않는 path 는 다른 호스트가 될 수 있다. 로그인이나 토큰 갱신을 보기 전에 막는다
  const signedIn = await start({ auth: IN({ expiresAt: Date.now() + 60000 }) });
  const refreshed = refreshTo(signedIn.env, { idToken: 'ID2' });
  for (const path of ['//evil.test/api/', 'https://evil.test/api/', '.evil.test/api/', '@evil.test/api/', 'api/me', '/apix', '/login', '', undefined]) {
    for (const send of [signedIn.sv.raw, signedIn.sv.request]) {
      const r = await send({ method: 'GET', path });
      assert.deepEqual(r, { ok: false, code: 'BAD_PATH', status: 0, message: 'path must start with /api/' }, String(path));
    }
  }
  assert.equal(signedIn.env.calls.length, 0);
  assert.equal(refreshed(), 0);
});

test('raw POST sends the json body and the given token', async () => {
  const { sv, last } = await start({}, { routes: { [P + '/api/x']: () => ({ status: 200, json: {} }) } });
  await sv.raw({ method: 'POST', path: '/api/x', body: { k: 1 }, token: 'T' });
  assert.deepEqual(last().headers, { 'Content-Type': 'application/json', Authorization: 'Bearer T' });
  assert.deepEqual(last().body, { k: 1 });
  assert.equal(last().method, 'POST');
});

test('204 is a success without reading the body', async () => {
  const { env, sv } = await start({}, { routes: { [P + '/api/x']: () => ({ status: 204 }) } });
  const r = await sv.raw(get('/api/x'));
  assert.deepEqual(r, { ok: true, status: 204, json: null });
  assert.ok(r.json === null);
  env.routes[P + '/api/x'] = () => ({ status: 204, json: new Promise(() => {}) });
  assert.deepEqual(await sv.raw(get('/api/x')), { ok: true, status: 204, json: null });
});

test('a server error code wins over the status and keeps message and fields', async () => {
  const { env, sv } = await start({});
  const answer = (res) => { env.routes[P + '/api/x'] = () => res; return sv.raw(get('/api/x')); };
  assert.deepEqual(
    await answer({ status: 400, json: { error: { code: 'VALIDATION', message: 'm', fields: { a: 'b' } } } }),
    { ok: false, code: 'VALIDATION', status: 400, message: 'm', fields: { a: 'b' } }
  );
  assert.deepEqual(await answer({ status: 503, json: { error: { code: 'AI_UNAVAILABLE' } } }), { ok: false, code: 'AI_UNAVAILABLE', status: 503 });
  assert.deepEqual(await answer({ status: 200, json: { error: { code: 'ODD' } } }), { ok: false, code: 'ODD', status: 200 });
  // 글자가 아닌 message, 객체가 아닌 fields 는 붙이지 않는다
  assert.deepEqual(await answer({ status: 400, json: { error: { code: 'VALIDATION', message: 1, fields: null } } }), { ok: false, code: 'VALIDATION', status: 400 });
});

test('429 carries retryAfterSec only for a non-negative integer header', async () => {
  const { env, sv } = await start({});
  const limited = (headers, status) => {
    env.routes[P + '/api/x'] = () => ({ status: status || 429, json: { error: { code: 'RATE_LIMITED' } }, headers });
    return sv.raw(get('/api/x'));
  };
  const r = await limited({ 'Retry-After': '7' });
  assert.equal(r.code, 'RATE_LIMITED');
  assert.ok(r.retryAfterSec === 7);
  assert.ok((await limited({ 'Retry-After': '0' })).retryAfterSec === 0);
  for (const headers of [undefined, { 'Retry-After': 'soon' }, { 'Retry-After': '' }, { 'Retry-After': '-1' }, { 'Retry-After': '1.5' }]) {
    const bad = await limited(headers);
    assert.equal(bad.code, 'RATE_LIMITED');
    assert.equal('retryAfterSec' in bad, false, JSON.stringify(headers));
  }
  assert.equal('retryAfterSec' in (await limited({ 'Retry-After': '7' }, 503)), false, 'only 429');
});

test('a response without a readable code or body is SERVER_DOWN with its status', async () => {
  const { env, sv } = await start({});
  const answer = (res) => { env.routes[P + '/api/x'] = () => res; return sv.raw(get('/api/x')); };
  assert.deepEqual(await answer({ status: 500 }), down(500));
  assert.deepEqual(await answer({ status: 502, json: {} }), down(502));
  assert.deepEqual(await answer({ status: 200 }), down(200));
  assert.deepEqual(await answer({ status: 404, json: { error: 'x' } }), down(404));
  assert.deepEqual(await answer({ status: 500, json: null }), down(500));
  // 쓸 수 없는 code 는 내보내지 않는다. 200 이어도 서버가 오류라고 한 것을 성공으로 바꾸지 않는다
  for (const code of ['', 7, null, {}]) {
    for (const status of [400, 429, 500, 200]) {
      assert.deepEqual(await answer({ status, json: { error: { code, message: 'm' } } }), down(status), JSON.stringify([code, status]));
    }
  }
  // 읽을 수 있는 null 은 본문을 못 읽은 것이 아니다
  assert.deepEqual(await answer({ status: 200, json: null }), { ok: true, status: 200, json: null });
});

test('a network error is SERVER_DOWN with status 0 and leaks nothing to the console', async () => {
  const { env, sv } = await start({ auth: IN({ idToken: 'TOKEN' }) }, { routes: { [P + '/api/x']: () => ({ status: 0 }) } });
  const logs = [];
  env.ctx.console.debug = env.ctx.console.log = (...args) => logs.push(args.map((a) => String(a && a.message) + JSON.stringify(a)).join(' '));
  assert.deepEqual(await sv.raw(get('/api/x')), down(0));
  env.routes[P + '/api/x'] = (url, init) => { throw new Error(url + init.headers.Authorization + init.body); };
  assert.deepEqual(await sv.raw({ method: 'POST', path: '/api/x', body: { k: 'BODY' }, token: 'TOKEN' }), down(0));
  assert.equal(env.calls.length, 2, 'raw never sends twice');
  // 안에서 던져진 오류의 글에 토큰이 들어 있어도 남기지 않는다
  env.routes[P + '/api/x'] = () => ({ status: 401 });
  env.ctx.MBX.sw.auth = { refreshOnce: async () => { throw new Error('TOKEN'); } };
  assert.deepEqual(await sv.request({ method: 'POST', path: '/api/x', body: { k: 'BODY' } }), down(0));
  assert.ok(logs.every((l) => !/inbound|\/api\/|TOKEN|BODY/.test(l)), logs.join('\n'));
});

test('PERMISSION_OFF only after a failed fetch with the site access surely off', async () => {
  const { env, sv } = await start({}, { routes: { [P + '/api/x']: () => ({ status: 0 }) } });
  const asked = [];
  const contains = env.chrome.permissions.contains;
  env.chrome.permissions.contains = (q) => { asked.push(q); return contains(q); };
  env.deny(ORIGIN);
  assert.deepEqual(await sv.raw(get('/api/x')), PERMISSION_OFF);
  assert.deepEqual(asked, [{ origins: [ORIGIN] }]);

  env.routes[P + '/api/x'] = () => ({ status: 200, json: {} });
  assert.equal((await sv.raw(get('/api/x'))).ok, true);
  assert.equal(asked.length, 1, 'not asked when the server answered');

  // 확인할 수 없으면 허용으로 본다
  env.routes[P + '/api/x'] = () => ({ status: 0 });
  env.chrome.permissions.contains = async () => { throw new Error('no'); };
  assert.deepEqual(await sv.raw(get('/api/x')), down(0));
  env.chrome.permissions.contains = async () => undefined;
  assert.deepEqual(await sv.raw(get('/api/x')), down(0));
});

test('the time limit covers the headers and the body', async () => {
  const { env, sv } = await start({}, {
    timers: true,
    routes: { [P + '/api/slow']: (url, init) => untilAborted(init), [P + '/api/fast']: () => ({ status: 200, json: {} }) }
  });
  const withMs = (e, ms) => e.timers.filter((t) => t.ms === ms);
  assert.equal(withMs(env, 10000).length, 0, 'no such timer before the call');
  const p = sv.raw(get('/api/slow'));
  await env.settle();
  assert.equal(withMs(env, 10000).length, 1);
  await env.runTimers((t) => t.ms === 10000);
  assert.deepEqual(await p, down(0));

  const q = sv.raw({ method: 'GET', path: '/api/slow', timeoutMs: 3000 });
  await env.settle();
  assert.equal(withMs(env, 3000).length, 1);
  assert.equal(withMs(env, 10000).length, 0);
  await env.runTimers((t) => t.ms === 3000);
  assert.deepEqual(await q, down(0));

  await sv.raw(get('/api/fast'));
  assert.deepEqual(withMs(env, 10000).map((t) => t.cleared), [true]);
  await sv.raw(get('/api/none')); // 경로가 없어 네트워크 오류다
  assert.deepEqual(withMs(env, 10000).map((t) => t.cleared), [true, true]);
  await env.setLocal({ auth: IN() });
  await sv.request({ method: 'GET', path: '/api/fast', timeoutMs: 25000 });
  assert.deepEqual(withMs(env, 25000).map((t) => t.cleared), [true], 'request passes timeoutMs on');

  // 머리는 왔는데 본문이 멈춤: 작업 글의 방법(fetch 를 바꾼다)과 routes 의 멈춘 본문 둘 다
  const stalled = async (e, server) => {
    const r = server.raw(get('/api/body'));
    await e.settle();
    assert.deepEqual(withMs(e, 10000).map((t) => t.cleared), [false], 'still running while the body is read');
    await e.runTimers((t) => t.ms === 10000);
    assert.deepEqual(await r, down(200));
  };
  const swapped = await start({}, { timers: true });
  swapped.env.ctx.fetch = async (url, init) => ({ status: 200, ok: true, headers: { get: () => null }, json: () => untilAborted(init) });
  await stalled(swapped.env, swapped.sv);
  const routed = await start({}, { timers: true, routes: { [P + '/api/body']: () => ({ status: 200, json: new Promise(() => {}) }) } });
  await stalled(routed.env, routed.sv);
});

test('request without a login sends nothing', async () => {
  for (const initial of [{}, { auth: EXPIRED }]) {
    const { env, sv } = await start(initial);
    assert.deepEqual(await sv.request(get('/api/me')), loginRequired(0));
    assert.equal(env.calls.length, 0);
  }
});

test('request adds the stored token and does not hold the queue while waiting', async () => {
  const me = { status: 200, json: { user: { id: 1 } } };
  const { env, sv, last } = await start({ auth: IN() }, { routes: { [P + '/api/me']: () => me } });
  assert.deepEqual(await sv.request(get('/api/me')), { ok: true, status: 200, json: { user: { id: 1 } } });
  assert.deepEqual(last().headers, { Authorization: 'Bearer ID1' });
  await sv.request({ method: 'GET', path: '/api/me', token: 'X' });
  assert.deepEqual(last().headers, { Authorization: 'Bearer ID1' });

  let answer;
  env.routes[P + '/api/me'] = () => new Promise((r) => { answer = r; });
  const p = sv.request(get('/api/me'));
  await env.settle();
  assert.equal(env.calls.length, 3);
  assert.equal(await within(env.ctx.MBX.sw.runSerial(() => 'free')), 'free');
  answer(me);
  assert.equal((await p).ok, true);

  // auth 는 큐에서 앞선 쓰기가 끝난 뒤에 읽는다
  const { runSerial, saveState } = env.ctx.MBX.sw;
  env.routes[P + '/api/me'] = () => me;
  let write;
  const writing = runSerial(async () => { await new Promise((r) => { write = r; }); await saveState({ auth: IN({ idToken: 'ID2' }) }); });
  const q = sv.request(get('/api/me'));
  await env.settle();
  assert.equal(env.calls.length, 3, 'waits for the write ahead of it');
  write();
  await writing;
  assert.equal((await q).ok, true);
  assert.deepEqual(last().headers, { Authorization: 'Bearer ID2' });
});

test('a token about to expire is refreshed before sending', async () => {
  const { env, sv, last } = await start(
    { auth: IN({ expiresAt: Date.now() + 60000 }) },
    { routes: { [P + '/api/me']: () => ({ status: 200, json: {} }) } }
  );
  const refreshed = refreshTo(env, { idToken: 'ID2' });
  assert.equal((await sv.request(get('/api/me'))).ok, true);
  assert.equal(refreshed(), 1);
  assert.equal(env.calls.length, 1);
  assert.equal(last().headers.Authorization, 'Bearer ID2');
});

test('nothing is sent when the refresh before sending fails', async () => {
  const { env, sv } = await start({ auth: IN({ expiresAt: Date.now() + 60000 }) });
  const after = (refreshOnce) => { env.ctx.MBX.sw.auth = { refreshOnce }; return sv.request(get('/api/me')); };
  assert.deepEqual(await after(async () => ({ ok: false, code: 'SERVER_DOWN' })), down(0));
  assert.deepEqual(await after(async () => ({ ok: false, code: 'LOGIN_REQUIRED' })), loginRequired(0));
  assert.deepEqual(await after(undefined), loginRequired(0));
  env.ctx.MBX.sw.auth = undefined;
  assert.deepEqual(await sv.request(get('/api/me')), loginRequired(0));
  // 갱신하는 사이에 로그아웃했으면 토큰 없이 보내지 않는다
  assert.deepEqual(await after(async () => { await env.setLocal({ auth: { state: 'out' } }); return { ok: true }; }), loginRequired(0));
  assert.equal(env.calls.length, 0);
});

test('401 refreshes once and sends the same request again', async () => {
  const { env, sv } = await start({ auth: IN() }, {
    routes: {
      [P + '/api/me']: (url, init) => (init.headers.Authorization === 'Bearer ID2'
        ? { status: 200, json: { a: 1 } } : { status: 401, json: { error: { code: 'UNAUTHENTICATED' } } })
    }
  });
  const refreshed = refreshTo(env, { idToken: 'ID2' });
  const tokens = () => env.calls.map((c) => c.headers.Authorization);
  assert.deepEqual(await sv.request(get('/api/me')), { ok: true, status: 200, json: { a: 1 } });
  assert.equal(refreshed(), 1);
  assert.deepEqual(tokens(), ['Bearer ID1', 'Bearer ID2']);

  await env.setLocal({ auth: IN() });
  env.calls.length = 0;
  assert.equal((await sv.request({ method: 'POST', path: '/api/me', body: { k: 1 } })).ok, true);
  assert.deepEqual(tokens(), ['Bearer ID1', 'Bearer ID2']);
  assert.deepEqual(env.calls.map((c) => [c.method, c.body]), [['POST', { k: 1 }], ['POST', { k: 1 }]]);

  // 갱신할지는 code 가 아니라 상태 401 이 정한다
  await env.setLocal({ auth: IN() });
  env.calls.length = 0;
  env.routes[P + '/api/me'] = (url, init) => (init.headers.Authorization === 'Bearer ID2' ? { status: 204 } : { status: 401 });
  assert.equal((await sv.request(get('/api/me'))).status, 204);
  assert.deepEqual(tokens(), ['Bearer ID1', 'Bearer ID2']);

  // 둘이 옛 토큰으로 나갔고 하나가 갱신을 끝낸 뒤 다른 하나의 401 이 오면, 갱신하지 않고 새 토큰으로 다시 보낸다
  await env.setLocal({ auth: IN() });
  env.calls.length = 0;
  const before = refreshed();
  const held = [];
  env.routes[P + '/api/me'] = (url, init) => (init.headers.Authorization === 'Bearer ID1' ? new Promise((r) => held.push(r)) : { status: 204 });
  const early = sv.request(get('/api/me'));
  const late = sv.request(get('/api/me'));
  await env.settle();
  assert.equal(held.length, 2);
  held[0]({ status: 401 });
  assert.equal((await early).status, 204);
  held[1]({ status: 401 });
  assert.equal((await late).status, 204);
  assert.equal(refreshed() - before, 1);
  assert.deepEqual(tokens(), ['Bearer ID1', 'Bearer ID1', 'Bearer ID2', 'Bearer ID2']);
});

test('a second 401 or a failed refresh ends the call, and neither function ever rejects', async () => {
  const auth = IN();
  const always401 = { routes: { [P + '/api/me']: () => ({ status: 401, json: { error: { code: 'UNAUTHENTICATED' } } }) } };
  const { env, sv } = await start({ auth }, always401);
  let n = 0;
  env.ctx.MBX.sw.auth = { refreshOnce: async () => { n++; return { ok: true }; } };
  assert.deepEqual(await sv.request(get('/api/me')), loginRequired(401));
  assert.equal(n, 1);
  assert.equal(env.calls.length, 2);
  assert.deepEqual(env.store().auth, auth);

  const onceWith = async (swAuth, expected) => {
    env.calls.length = 0;
    env.ctx.MBX.sw.auth = swAuth;
    assert.deepEqual(await sv.request(get('/api/me')), expected);
    assert.equal(env.calls.length, 1);
  };
  await onceWith(undefined, loginRequired(401));
  await onceWith({}, loginRequired(401));
  await onceWith({ refreshOnce: async () => ({ ok: false, code: 'SERVER_DOWN' }) }, down(401));
  await onceWith({ refreshOnce: async () => { throw new Error('boom'); } }, down(0));
  assert.deepEqual(env.store().auth, auth);
  await onceWith({ refreshOnce: async () => { await env.setLocal({ auth: { state: 'out' } }); return { ok: true }; } }, loginRequired(401));

  // 401 을 기다리는 사이에 auth 가 바뀌었으면 갱신하지 않는다. 새 토큰이면 한 번만 다시 보내고, 로그아웃이면 보내지 않는다
  const changedTo = async (next, sent) => {
    await env.setLocal({ auth });
    env.calls.length = n = 0;
    env.ctx.MBX.sw.auth = { refreshOnce: async () => { n++; return { ok: true }; } };
    let answer;
    env.routes[P + '/api/me'] = (url, init) => (init.headers.Authorization === 'Bearer ID1' ? new Promise((r) => { answer = r; }) : { status: 401 });
    const p = sv.request(get('/api/me'));
    await env.settle();
    await env.setLocal({ auth: next });
    answer({ status: 401 });
    assert.deepEqual(await p, loginRequired(401));
    assert.deepEqual(env.calls.map((c) => c.headers.Authorization), sent);
    assert.equal(n, 0, 'no refresh');
    assert.deepEqual(env.store().auth, next);
  };
  await changedTo(IN({ idToken: 'ID2' }), ['Bearer ID1', 'Bearer ID2']);
  await changedTo({ state: 'out' }, ['Bearer ID1']);
  await changedTo(EXPIRED, ['Bearer ID1']);

  const noAuthState = await start({ auth: IN() }, { overrideFiles: { 'lib/authstate.js': null } });
  assert.deepEqual(await noAuthState.sv.request(get('/api/me')), down(0));

  // 서버 주소를 읽지 못했으면 엉뚱한 주소로 보내지 않는다
  const noConfig = await start({ auth: IN() }, { overrideFiles: { 'lib/serverconfig.js': null } });
  assert.deepEqual(await noConfig.sv.raw(get('/api/me')), down(0));
  assert.deepEqual(await noConfig.sv.request(get('/api/me')), down(0));
  assert.equal(noConfig.env.calls.length, 0);

  assert.deepEqual(await sv.raw(), down(0));
  assert.deepEqual(require('../sw/server.js'), {}, 'does nothing without MBX.sw');
});

// ---- 기다리는 사이 다른 사람이 로그인하면 보내지 않는다 ----
const { fakeJwt } = require('./swenv.js');
const A1 = { idToken: fakeJwt({ sub: 'A', n: 1 }), email: 'a@clinicbridge.co.kr' };
const A2 = { idToken: fakeJwt({ sub: 'A', n: 2 }), email: 'a@clinicbridge.co.kr', refreshToken: 'R2' };
const B = { idToken: fakeJwt({ sub: 'B' }), email: 'b@clinicbridge.co.kr', refreshToken: 'RB' };
const post = { method: 'POST', path: '/api/x', body: { k: 1 } };
const bearers = (env) => env.calls.map((c) => c.headers.Authorization);
// 곧 만료되는 로그인 from 으로 시작하고, 갱신하는 동안 저장된 로그인이 to 로 바뀐다.
async function refreshedInto(from, to) {
  const { env, sv } = await start({ auth: IN(Object.assign({ expiresAt: Date.now() + 60000 }, from)) }, {
    routes: { [P + '/api/x']: () => ({ status: 200, json: { a: 1 } }) }
  });
  return { env, sv, refreshed: refreshTo(env, to) };
}

test('nothing is sent when another person logged in during the refresh before sending', async () => {
  const other = await refreshedInto(A1, B);
  assert.deepEqual(await other.sv.request(post), loginRequired(0));
  assert.deepEqual(bearers(other.env), []);
  assert.equal(other.refreshed(), 1);
  assert.equal(other.env.store().auth.email, 'b@clinicbridge.co.kr');

  // 이메일이 같아도 sub 가 다르면 다른 사람이다
  const sameEmail = await refreshedInto(A1, Object.assign({}, B, { email: A1.email }));
  assert.deepEqual(await sameEmail.sv.request(post), loginRequired(0));
  assert.deepEqual(bearers(sameEmail.env), []);

  const same = await refreshedInto(A1, A2);
  assert.deepEqual(await same.sv.request(post), { ok: true, status: 200, json: { a: 1 } });
  assert.deepEqual(bearers(same.env), ['Bearer ' + A2.idToken]);
  assert.equal(same.refreshed(), 1);
});

test('the request is not sent again after a 401 when another person has logged in', async () => {
  // 401 을 기다리는 사이에 바뀌었다
  const { env, sv } = await start({ auth: IN(A1) });
  let n = 0;
  let answer;
  env.ctx.MBX.sw.auth = { refreshOnce: async () => { n++; return { ok: true }; } };
  env.routes[P + '/api/x'] = (url, init) => (init.headers.Authorization === 'Bearer ' + A1.idToken ? new Promise((r) => { answer = r; }) : { status: 200, json: { a: 1 } });
  const p = sv.request(post);
  await env.settle();
  await env.setLocal({ auth: IN(B) });
  answer({ status: 401, json: { error: { code: 'TOKEN_EXPIRED' } } });
  assert.deepEqual(await p, loginRequired(401));
  assert.deepEqual(bearers(env), ['Bearer ' + A1.idToken]);
  assert.equal(n, 0, 'no refresh');

  // 401 뒤에 갱신하는 동안 바뀌었다
  const later = await start({ auth: IN(A1) }, { routes: { [P + '/api/x']: () => ({ status: 401, json: { error: { code: 'TOKEN_EXPIRED' } } }) } });
  const refreshed = refreshTo(later.env, B);
  assert.deepEqual(await later.sv.request(post), loginRequired(401));
  assert.deepEqual(bearers(later.env), ['Bearer ' + A1.idToken]);
  assert.equal(refreshed(), 1);
});

test('people are told apart by email when the tokens cannot be read', async () => {
  const { env, sv, refreshed } = await refreshedInto({ idToken: 'ID1' }, { idToken: 'ID2', email: 'b@clinicbridge.co.kr' });
  assert.deepEqual(await sv.request(post), loginRequired(0));
  assert.deepEqual(bearers(env), []);
  assert.equal(refreshed(), 1);
});

// sw/auth.js 의 메시지 시험: 로그인(로그인 창 → 코드 → 토큰), 로그아웃, 서버 상태, 그리고 이것들이 갱신과 겹칠 때.
const test = require('node:test');
const assert = require('node:assert');
const { createHash } = require('node:crypto');
const { makeEnv, OPTIONS_SENDER, fakeJwt, baseSettings, readySystemItem } = require('./swenv.js');
const { kstDateOf } = require('../lib/kst.js');

const P = 'https://inbound.invalid';
const TP = P + '/api/auth/extension/token';
const LP = P + '/api/auth/extension/logout';
const RP = P + '/api/auth/extension/refresh';
const HP = P + '/api/health';
const ORIGIN = 'https://inbound.invalid/*';
const REDIRECT = 'https://extid.chromiumapp.org/auth';
const TOK = fakeJwt({ email: 'a@clinicbridge.co.kr', name: '김상담' });
const IN = (o) => Object.assign({
  state: 'in', idToken: TOK, refreshToken: 'R1', expiresAt: Date.now() + 3600000,
  email: 'a@clinicbridge.co.kr', name: '김상담', role: 'counselor', updatedAt: 1
}, o);
// 앞서 로그인해 둔 다른 계정
const OTHER = () => IN({ idToken: fakeJwt({ email: 'old@clinicbridge.co.kr' }), refreshToken: 'OLD', email: 'old@clinicbridge.co.kr', name: '앞사람', role: 'admin' });
const OUT = { state: 'out' };
const EXPIRED = { state: 'expired', idToken: '', refreshToken: '', expiresAt: 0, email: 'a@clinicbridge.co.kr', name: null, role: 'counselor', updatedAt: 1 };
const LOGGED_IN = { ok: true, email: 'a@clinicbridge.co.kr', role: 'counselor' };
const LOGIN_FAILED = { ok: false, code: 'LOGIN_FAILED' };
const SERVER_DOWN = { ok: false, code: 'SERVER_DOWN' };

const flowOk = (d) => { const u = new URL(d.url); return u.searchParams.get('redirect_uri') + '?code=C1&state=' + u.searchParams.get('state'); };
const tokenOk = () => ({ status: 200, json: { idToken: TOK, refreshToken: 'R1', expiresIn: 3600 } });
const serverError = (status, code) => () => ({ status, json: { error: { code } } });
const noContent = () => ({ status: 204 });
const never = () => new Promise(() => {});
const closed = () => { throw new Error('closed'); };
const healthy = () => ({ status: 200, json: { ok: true } });
const untilAborted = (url, init) => new Promise((res, rej) => init.signal.addEventListener('abort', () => rej(new Error('aborted'))));

function gate() {
  let open;
  const promise = new Promise((r) => { open = r; });
  return { promise, open };
}
// 기다리면 안 되는 것을 기다리는 구현(직렬 큐 교착 등)에서 시험이 멈추지 않고 실패하게 한다.
function within(p) {
  let timer;
  return Promise.race([p, new Promise((r) => { timer = setTimeout(r, 1000, 'hung'); })]).finally(() => clearTimeout(timer));
}
// 저장소를 끝없이 쓰는 구현이면 여기서 던진다. settle 을 부르지 않고 끝난 시험이 프로세스를 붙잡지 않게 한다.
const envs = [];
test.afterEach(() => Promise.all(envs.splice(0).map((env) => env.settle())));

// 로그인은 창을 열기 전에 서버가 답하는지 본다. 따로 정하지 않으면 답하는 서버다.
async function start(initial, opts = {}) {
  const env = makeEnv(initial, { ...opts, routes: { [HP]: healthy, ...opts.routes } });
  envs.push(env);
  await env.settle();
  return env;
}
const ask = (env, type) => within(env.send({ type }, OPTIONS_SENDER));
const login = (env) => within(openLogin(env));
// 시험이 붙잡아 두는 로그인. 1초는 답을 기다리기 시작할 때부터 세도록 within 은 받는 쪽에서 씌운다.
const openLogin = (env) => env.send({ type: 'AUTH_LOGIN', provider: 'google' }, OPTIONS_SENDER);
const logout = (env) => ask(env, 'AUTH_LOGOUT');
const serverStatus = (env) => ask(env, 'GET_SERVER_STATUS');
const refreshOnce = (env) => within(env.ctx.MBX.sw.auth.refreshOnce());
const queueIsFree = async (env, label) => assert.equal(await within(env.ctx.MBX.sw.runSerial(() => 'free')), 'free', label + ': the queue is free');
const startParams = (details) => new URL(details.url).searchParams;
const urls = (env) => env.calls.map((c) => c.url);
const bodiesTo = (env, url) => env.calls.filter((c) => c.url === url).map((c) => c.body);
const last = (arr) => arr[arr.length - 1];

// 다음에 auth 를 읽은 바로 뒤, 그 답이 오기 전에 fn 을 시작한다. 돌려주는 약속은 fn 이 끝날 때 끝난다.
// 읽기와 쓰기를 runSerial 한 번으로 묶지 않은 구현은 그 사이에 저장된 값을 덮어쓴다.
function duringNextAuthRead(env, fn) {
  const local = env.chrome.storage.local;
  const get = local.get;
  return within(new Promise((resolve, reject) => {
    local.get = (keys) => {
      const answer = get(keys);
      if ([].concat(keys).includes('auth')) {
        local.get = get;
        fn().then(resolve, reject);
      }
      return answer;
    };
  }));
}

test('a login opens one window and stores the tokens', async () => {
  const env = await start({}, { routes: { [TP]: tokenOk, [RP]: () => ({ status: 200, json: { idToken: 'ID2', expiresIn: 3600 } }) } });
  env.setAuthFlow(flowOk);
  const t0 = Date.now();
  assert.deepEqual(await login(env), LOGGED_IN);
  assert.equal(env.authFlows.length, 1);
  const details = env.authFlows[0];
  assert.deepEqual(Object.keys(details).sort(), ['interactive', 'url']);
  assert.equal(details.interactive, true);
  assert.ok(details.url.startsWith(P + '/api/auth/extension/start?'), details.url);
  const params = startParams(details);
  assert.equal(params.get('redirect_uri'), REDIRECT);
  assert.match(params.get('code_challenge'), /^[A-Za-z0-9_-]{43}$/);
  assert.match(params.get('state'), /^[A-Za-z0-9_-]{43}$/);
  assert.notEqual(params.get('state'), params.get('code_challenge'));
  const { auth } = env.store();
  assert.equal(auth.state, 'in');
  assert.equal(auth.idToken, TOK);
  assert.equal(auth.refreshToken, 'R1');
  assert.equal(auth.email, 'a@clinicbridge.co.kr');
  assert.equal(auth.name, '김상담');
  assert.equal(auth.role, 'counselor');
  assert.ok(auth.expiresAt >= t0 + 3600000 && auth.expiresAt <= Date.now() + 3600000, String(auth.expiresAt));

  // 로그인해 둔 것 위에 다른 계정으로 로그인하면 앞 계정의 값이 하나도 남지 않는다
  const switched = await start({ auth: OTHER() }, { routes: { [TP]: () => ({ status: 200, json: { idToken: fakeJwt({ email: 'new@clinicbridge.co.kr' }), refreshToken: 'NEW', expiresIn: 60 } }) } });
  switched.setAuthFlow(flowOk);
  assert.deepEqual(await login(switched), { ok: true, email: 'new@clinicbridge.co.kr', role: 'counselor' });
  const after = switched.store().auth;
  assert.deepEqual([after.refreshToken, after.email, after.name, after.role], ['NEW', 'new@clinicbridge.co.kr', null, 'counselor']);
  switched.routes[TP] = () => ({ status: 200, json: { idToken: fakeJwt({}), refreshToken: 'NEW2', expiresIn: 60 } });
  assert.deepEqual(await login(switched), { ok: true, email: '', role: 'counselor' }, 'a token without an email does not borrow the previous one');
  assert.equal(switched.store().auth.email, '');

  // service worker 가 다시 떠도 저장된 로그인으로 갱신이 된다
  const restarted = await start(env.store(), { routes: env.routes });
  assert.deepEqual(await refreshOnce(restarted), { ok: true });
  assert.deepEqual(restarted.calls.map((c) => [c.url, c.body]), [[RP, { refreshToken: 'R1' }]]);
});

test('the token request carries the code, the verifier behind the challenge and the redirect address', async () => {
  const env = await start({}, { routes: { [TP]: tokenOk } });
  env.setAuthFlow(flowOk);
  await login(env);
  assert.equal(env.calls.length, 2);
  assert.deepEqual(env.calls[0], { url: HP, method: 'GET', headers: {}, body: null, credentials: 'omit', hasSignal: true });
  const { url, method, headers, body } = env.calls[1];
  assert.equal(url, TP);
  assert.equal(method, 'POST');
  assert.deepEqual(headers, { 'Content-Type': 'application/json' });
  assert.deepEqual(Object.keys(body).sort(), ['code', 'codeVerifier', 'redirectUri']);
  assert.equal(body.code, 'C1');
  assert.equal(body.redirectUri, REDIRECT);
  assert.match(body.codeVerifier, /^[A-Za-z0-9_-]{43}$/);
  const params = startParams(env.authFlows[0]);
  assert.equal(createHash('sha256').update(body.codeVerifier).digest('base64url'), params.get('code_challenge'));
  assert.notEqual(body.codeVerifier, params.get('state'), 'the verifier never appears in the address');
});

test('no answer and no log line carries a token', async () => {
  const env = await start({}, { routes: { [TP]: tokenOk, [LP]: closed } });
  const logs = [];
  for (const name of ['debug', 'log', 'info', 'warn', 'error']) {
    env.ctx.console[name] = (...args) => logs.push(args.map((a) => String(a && a.message) + JSON.stringify(a)).join(' '));
  }
  const answers = [];
  env.setAuthFlow(() => { throw new Error('R1 C1 a@clinicbridge.co.kr'); });
  answers.push(await login(env));
  env.setAuthFlow(flowOk);
  answers.push(await login(env), await serverStatus(env));
  assert.equal(answers[1].ok, true);
  assert.equal(answers[2].auth, 'in');
  const { codeVerifier } = last(env.calls).body;
  answers.push(await logout(env));
  for (const text of answers.map((a) => JSON.stringify(a))) {
    for (const secret of [TOK, 'R1', 'idToken', 'refreshToken']) assert.ok(!text.includes(secret), text);
  }
  assert.ok(logs.length > 0, 'the failed login was logged');
  for (const line of logs) {
    for (const secret of [TOK, 'R1', 'C1', codeVerifier, 'clinicbridge', '김상담', 'inbound']) assert.ok(!line.includes(secret), line);
  }
});

test('the inbox tab cannot log in or out but can read the server status', async () => {
  const auth = IN();
  const env = await start({ auth }, { routes: { [TP]: tokenOk, [LP]: noContent } });
  env.setAuthFlow(flowOk);
  for (const type of ['AUTH_LOGIN', 'AUTH_LOGOUT']) {
    assert.deepEqual(await within(env.send({ type }, env.tabSender(1))), { ok: false, code: 'REJECTED' }, type);
  }
  assert.equal(env.authFlows.length, 0);
  assert.equal(env.calls.length, 0);
  assert.deepEqual(env.store().auth, auth);
  assert.deepEqual(env.accessLevels, ['TRUSTED_CONTEXTS'], 'content scripts cannot read the stored tokens');
  const status = await within(env.send({ type: 'GET_SERVER_STATUS' }, env.tabSender(1)));
  assert.equal(status.ok, true);
});

test('a closed login window is LOGIN_FAILED and no token request is sent', async () => {
  const env = await start({}, { routes: { [TP]: tokenOk } });
  assert.deepEqual(await login(env), LOGIN_FAILED);
  assert.equal(env.authFlows.length, 1);
  assert.deepEqual(urls(env), [HP]);
  assert.deepEqual(env.store().auth, OUT);

  // 안에서 무엇이 던져도 같다. 첫째는 identity 권한이 없는 설치본이다
  const breakers = [
    (e) => { delete e.chrome.identity; },
    (e) => { e.ctx.crypto.subtle.digest = closed; },
    (e) => { delete e.ctx.MBX.makeVerifier; },
    (e) => { delete e.ctx.MBX.sw.server; },
    (e) => { e.chrome.storage.local.set = closed; }
  ];
  for (const breakIt of breakers) {
    const broken = await start({}, { routes: { [TP]: tokenOk } });
    broken.setAuthFlow(flowOk);
    breakIt(broken);
    assert.deepEqual(await login(broken), LOGIN_FAILED, String(breakIt));
    assert.deepEqual(broken.store().auth, OUT, String(breakIt));
  }
});

test('an address that is not the answer to this login is LOGIN_FAILED and no token request is sent', async () => {
  const cases = {
    'another state': () => REDIRECT + '?code=C1&state=WRONG',
    'no state': () => REDIRECT + '?code=C1',
    'an error': (state) => REDIRECT + '?error=access_denied&state=' + state,
    'an error with a code': (state) => REDIRECT + '?error=access_denied&code=C1&state=' + state,
    'no code': (state) => REDIRECT + '?state=' + state,
    'another host': (state) => 'https://evil.example/auth?code=C1&state=' + state,
    'the same beginning': (state) => REDIRECT + 'EVIL?code=C1&state=' + state,
    'a longer path': (state) => REDIRECT + '/?code=C1&state=' + state,
    'another scheme': (state) => REDIRECT.replace('https:', 'http:') + '?code=C1&state=' + state,
    'our address inside another': (state) => 'https://evil.example/?u=' + REDIRECT + '&code=C1&state=' + state,
    'not a string': () => undefined
  };
  const passed = [];
  for (const [name, back] of Object.entries(cases)) {
    const env = await start({}, { routes: { [TP]: tokenOk } });
    env.setAuthFlow((d) => back(startParams(d).get('state')));
    const r = await login(env);
    if (r.code !== 'LOGIN_FAILED' || urls(env).join() !== HP || env.store().auth.state !== 'out') passed.push(name);
    assert.equal(env.authFlows.length, 1, name);
  }
  assert.deepEqual(passed, [], 'these addresses were accepted');
});

test('each failure of the token exchange has its code and leaves the stored login alone', async () => {
  const withoutRefreshToken = () => ({ status: 200, json: { idToken: TOK, expiresIn: 3600 } });
  const cases = [
    ['forbidden account', serverError(403, 'FORBIDDEN'), 'FORBIDDEN'],
    ['no answer', () => ({ status: 0 }), 'SERVER_DOWN'],
    ['refused code', serverError(401, 'UNAUTHENTICATED'), 'LOGIN_FAILED'],
    ['bad request', serverError(400, 'VALIDATION'), 'LOGIN_FAILED'],
    ['server error', serverError(500, 'INTERNAL'), 'SERVER_DOWN'],
    ['no refresh token', withoutRefreshToken, 'LOGIN_FAILED'],
    ['too many requests', serverError(429, 'RATE_LIMITED'), 'LOGIN_FAILED'],
    ['empty answer', noContent, 'LOGIN_FAILED']
  ];
  for (const [name, route, code] of cases) {
    const env = await start({}, { routes: { [TP]: route } });
    env.setAuthFlow(flowOk);
    assert.deepEqual(await login(env), { ok: false, code }, name);
    assert.deepEqual(urls(env), [HP, TP], name);
    assert.deepEqual(env.store().auth, OUT, name);
  }
  // 앞 계정의 갱신 토큰을 빌려 로그인하지 않는다
  const auth = OTHER();
  const env = await start({ auth }, { routes: { [TP]: withoutRefreshToken } });
  env.setAuthFlow(flowOk);
  assert.deepEqual(await login(env), LOGIN_FAILED);
  assert.deepEqual(env.store().auth, auth);
});

test('the login window stays closed when the site access is off or the server does not answer', async () => {
  const env = await start({}, { routes: { [TP]: tokenOk } });
  env.setAuthFlow(flowOk);
  env.deny(ORIGIN);
  assert.deepEqual(await login(env), { ok: false, code: 'PERMISSION_OFF' });
  assert.equal(env.authFlows.length, 0);
  assert.equal(env.calls.length, 0);

  // 확인할 수 없으면 계속한다
  env.chrome.permissions.contains = closed;
  assert.deepEqual(await login(env), LOGGED_IN);

  // 서버가 연결만 받고 답하지 않는다. 10초에 끝나고, 서버가 살아나면 다시 눌러 로그인한다
  const hung = await start({}, { timers: true, routes: { [HP]: untilAborted, [TP]: tokenOk } });
  hung.setAuthFlow(flowOk);
  const waiting = openLogin(hung);
  await hung.settle();
  assert.deepEqual(urls(hung), [HP]);
  await queueIsFree(hung, 'while the server does not answer');
  await hung.runTimers((t) => t.ms === 10000);
  assert.deepEqual(await within(waiting), SERVER_DOWN);
  assert.equal(hung.authFlows.length, 0);
  assert.deepEqual(hung.store().auth, OUT);
  hung.routes[HP] = healthy;
  assert.deepEqual(await login(hung), LOGGED_IN);
  assert.equal(hung.authFlows.length, 1);

  // 서버가 꺼졌거나 다른 답을 해도 같다. 확인하는 사이에 권한이 꺼졌으면 그렇게 답한다. 로그인해 둔 것은 그대로다
  const bad = [
    [() => ({ status: 0 }), 'SERVER_DOWN'],
    [() => ({ status: 200 }), 'SERVER_DOWN'],
    [serverError(404, 'NOT_FOUND'), 'SERVER_DOWN'],
    [(e) => { e.deny(ORIGIN); return { status: 0 }; }, 'PERMISSION_OFF']
  ];
  for (const [answer, code] of bad) {
    const auth = OTHER();
    const down = await start({ auth }, { routes: { [TP]: tokenOk } });
    down.routes[HP] = () => answer(down);
    down.setAuthFlow(flowOk);
    assert.deepEqual(await login(down), { ok: false, code }, String(answer));
    assert.equal(down.authFlows.length, 0, String(answer));
    assert.deepEqual(urls(down), [HP], String(answer));
    assert.deepEqual(down.store().auth, auth, String(answer));
  }
});

test('logging in again after the login expired clears the mark on the icon', async () => {
  const env = await start({ auth: EXPIRED, settings: { slackEnabled: false } }, { routes: { [TP]: tokenOk } });
  assert.equal(last(env.badgeTexts), '!');
  assert.deepEqual(await login(env), LOGIN_FAILED);
  assert.deepEqual(env.store().auth, EXPIRED);
  env.setAuthFlow(flowOk);
  assert.deepEqual(await login(env), LOGGED_IN);
  await env.settle();
  assert.equal(env.store().auth.state, 'in');
  assert.equal(last(env.badgeTexts), '');
  assert.equal(last(env.titles), 'Meta Inbox Helper');
});

test('only one login runs at a time, and it does not hold back anything else', async () => {
  const g = gate();
  const token = gate();
  const env = await start({ settings: baseSettings() }, { routes: { [TP]: () => token.promise } });
  env.setAuthFlow(() => g.promise);
  const both = [openLogin(env), openLogin(env)];
  await env.settle();
  assert.equal(env.authFlows.length, 1);
  await queueIsFree(env, 'while the window is open');
  await env.setLocal({ slackQueue: [readySystemItem('q1', 'x')] });
  await env.fireAlarm();
  assert.equal(env.fetches.length, 1, 'Slack is sent while the window is open');
  assert.deepEqual(env.store().slackQueue, []);
  g.open(flowOk(env.authFlows[0]));
  await env.settle();
  assert.deepEqual(urls(env), [HP, TP]);
  await queueIsFree(env, 'while the server answers');
  token.open(tokenOk());
  assert.deepEqual(await within(Promise.all(both)), [LOGGED_IN, LOGGED_IN]);
  assert.deepEqual(urls(env), [HP, TP]);

  env.setAuthFlow(flowOk);
  assert.deepEqual(await login(env), LOGGED_IN);
  assert.equal(env.authFlows.length, 2);
  const [first, second] = env.authFlows.map(startParams);
  for (const name of ['state', 'code_challenge']) assert.notEqual(first.get(name), second.get(name), name);

  // 실패한 로그인도 다음 로그인을 막지 않는다
  env.setAuthFlow(closed);
  assert.deepEqual(await login(env), LOGIN_FAILED);
  env.setAuthFlow(flowOk);
  assert.deepEqual(await login(env), LOGGED_IN);
});

test('a login that overlaps a logout or a refresh ends with the right login stored', async () => {
  const g = gate();
  const env = await start({}, { routes: { [TP]: tokenOk, [LP]: never } });
  env.setAuthFlow(() => g.promise);
  const p = openLogin(env);
  await env.settle();
  assert.deepEqual(await logout(env), { ok: true });
  assert.deepEqual(urls(env), [HP], 'there was no stored token to revoke');
  g.open(flowOk(env.authFlows[0]));
  assert.deepEqual(await within(p), LOGIN_FAILED, 'does not wait for the revoke call');
  await env.settle();
  assert.deepEqual(env.store().auth, OUT);
  assert.deepEqual(urls(env), [HP, TP, LP]);
  assert.deepEqual(env.calls[2].body, { refreshToken: 'R1' });
  await queueIsFree(env, 'while the revoke call hangs');
  assert.deepEqual(await logout(env), { ok: true }, 'a logout does not wait for the revoke call of the login');

  // 서버가 답하는지 보는 동안 온 로그아웃도 이긴다
  const health = gate();
  const checked = await start({}, { routes: { [HP]: () => health.promise, [TP]: tokenOk, [LP]: noContent } });
  checked.setAuthFlow(flowOk);
  const early = openLogin(checked);
  await checked.settle();
  assert.deepEqual(await logout(checked), { ok: true });
  health.open(healthy());
  assert.deepEqual(await within(early), LOGIN_FAILED);
  await checked.settle();
  assert.deepEqual(checked.store().auth, OUT);
  assert.deepEqual(bodiesTo(checked, LP), [{ refreshToken: 'R1' }]);

  // 토큰 요청의 답을 기다리는 로그인. finish 를 부르면 답이 온다
  async function heldLogin(initial, routes) {
    const token = gate();
    const e = await start(initial, { routes: Object.assign({ [TP]: () => token.promise, [LP]: noContent }, routes) });
    e.setAuthFlow(flowOk);
    const done = openLogin(e);
    await e.settle();
    assert.equal(bodiesTo(e, TP).length, 1);
    return { e, finish: () => { token.open(tokenOk()); return within(done); } };
  }

  // 토큰의 답과 로그아웃이 동시에 온다. 어느 쪽이 먼저든 로그아웃된 채로 끝나고 두 토큰을 한 번씩 폐기한다
  for (const order of ['logout first', 'token first']) {
    const { e, finish } = await heldLogin({ auth: OTHER() });
    let answer;
    const starts = [() => logout(e), async () => { answer = await finish(); }];
    if (order === 'token first') starts.reverse();
    await Promise.all(starts.map((f) => f()));
    assert.deepEqual(answer, LOGIN_FAILED, order);
    await e.settle();
    assert.deepEqual(e.store().auth, OUT, order);
    assert.deepEqual(bodiesTo(e, LP).map((b) => b.refreshToken).sort(), ['OLD', 'R1'], order);
  }

  // 로그인이 저장된 바로 뒤에 온 로그아웃. 로그인은 성공이고, 로그아웃된 채로 끝나며 그 토큰을 한 번 폐기한다
  const stored = await heldLogin({});
  let after;
  stored.e.chrome.storage.onChanged.addListener((c) => { if (c.auth && c.auth.newValue.state === 'in') after = logout(stored.e); });
  assert.deepEqual(await stored.finish(), LOGGED_IN);
  assert.deepEqual(await after, { ok: true });
  assert.deepEqual(stored.e.store().auth, OUT);
  assert.deepEqual(bodiesTo(stored.e, LP), [{ refreshToken: 'R1' }]);

  // 로그인의 저장이 큐에서 차례를 기다리는 사이에 온 로그아웃도 이긴다. 저장 직전에 다시 본다
  const queued = await heldLogin({});
  const blocker = gate();
  const blocked = queued.e.ctx.MBX.sw.runSerial(() => blocker.promise);
  const loggedIn = queued.finish();
  await new Promise((r) => setTimeout(r, 30));
  const loggedOut = logout(queued.e);
  await new Promise((r) => setTimeout(r, 30));
  blocker.open();
  await blocked;
  assert.deepEqual(await loggedIn, LOGIN_FAILED);
  assert.deepEqual(await loggedOut, { ok: true });
  await queued.e.settle();
  assert.deepEqual(queued.e.store().auth, OUT);
  assert.deepEqual(bodiesTo(queued.e, LP), [{ refreshToken: 'R1' }]);

  // 앞 계정의 갱신이 답을 저장하려고 auth 를 읽은 바로 뒤에 로그인이 끝난다. 성공이든 거절이든 새 로그인이 남는다
  for (const answer of [{ status: 200, json: { idToken: 'OLD2', refreshToken: 'OLD2', expiresIn: 3600 } }, serverError(401, 'REFRESH_INVALID')()]) {
    const held = await heldLogin({ auth: OTHER() });
    held.e.routes[RP] = () => { held.racing = duringNextAuthRead(held.e, held.finish); return answer; };
    assert.notEqual(await refreshOnce(held.e), 'hung');
    assert.deepEqual(await held.racing, LOGGED_IN);
    await held.e.settle();
    const { auth } = held.e.store();
    assert.deepEqual([auth.state, auth.refreshToken, auth.email], ['in', 'R1', 'a@clinicbridge.co.kr'], 'the new login is saved in its turn in the queue');
  }
});

test('a logout forgets the login and the prices, and keeps the waiting reports', async () => {
  const inboundQueue = [{ id: 'q1', createdAt: Date.now() }];
  const inboundState = { sentNamed: 3, lastOkAt: 9 };
  const inboundLedger = { entries: [{ k: 1 }], pending: [] };
  const env = await start(
    { auth: IN(), priceCache: { items: [{ id: 'p1' }], fetchedAt: 5 }, inboundQueue, inboundState, inboundLedger },
    { routes: { [LP]: noContent } }
  );
  env.writes.length = 0;
  assert.deepEqual(await logout(env), { ok: true });
  const store = env.store();
  assert.deepEqual(store.auth, OUT);
  assert.deepEqual(store.priceCache, { items: [], fetchedAt: 0 });
  assert.deepEqual(store.inboundQueue, inboundQueue);
  assert.deepEqual(store.inboundState, inboundState);
  assert.deepEqual(store.inboundLedger, inboundLedger);
  assert.deepEqual(env.writes.filter((keys) => keys.includes('auth')), [['auth', 'priceCache']], 'one write');
  assert.equal(env.calls.length, 1);
  const { url, method, headers, body } = env.calls[0];
  assert.equal(url, LP);
  assert.equal(method, 'POST');
  assert.deepEqual(body, { refreshToken: 'R1' });
  assert.ok(!('Authorization' in headers));

  // 동시에 누른 로그아웃 둘은 토큰을 한 번만 폐기한다
  const twice = await start({ auth: IN() }, { routes: { [LP]: noContent } });
  assert.deepEqual(await Promise.all([logout(twice), logout(twice)]), [{ ok: true }, { ok: true }]);
  assert.deepEqual(bodiesTo(twice, LP), [{ refreshToken: 'R1' }]);

  // 로그아웃과 갱신을 기다리지 않고 함께 시작한다. 어느 쪽이 먼저든 로그아웃된 채로 끝난다
  const renewed = () => ({ status: 200, json: { idToken: TOK, refreshToken: 'R2', expiresIn: 3600 } });
  for (const [order, revoked] of [['logout first', ['R1']], ['refresh first', ['R1', 'R2']]]) {
    const both = await start({ auth: IN() }, { routes: { [LP]: noContent, [RP]: renewed } });
    const starts = [() => both.ctx.MBX.sw.handlers.AUTH_LOGOUT({}), () => both.ctx.MBX.sw.auth.refreshOnce()];
    if (order === 'refresh first') starts.reverse();
    assert.notEqual(await within(Promise.all(starts.map((f) => f()))), 'hung', order);
    await both.settle();
    assert.deepEqual(both.store().auth, OUT, order);
    assert.deepEqual(bodiesTo(both, LP).map((b) => b.refreshToken).sort(), revoked, order);
  }
  // 로그아웃이 auth 를 읽은 바로 뒤에 갱신의 답이 온다. 로그아웃이 되살아나지 않고 새 토큰도 폐기된다
  const g = gate();
  const raced = await start({ auth: IN() }, { routes: { [LP]: noContent, [RP]: () => g.promise } });
  const refreshed = refreshOnce(raced);
  await raced.settle();
  const racing = duringNextAuthRead(raced, () => { g.open(renewed()); return refreshed; });
  assert.deepEqual(await logout(raced), { ok: true });
  assert.deepEqual(await racing, { ok: false, code: 'LOGIN_REQUIRED' });
  await raced.settle();
  assert.deepEqual(raced.store().auth, OUT, 'the read and the write are one turn in the queue');
  assert.deepEqual(bodiesTo(raced, LP).map((b) => b.refreshToken).sort(), ['R1', 'R2']);
});

test('a logout works on this device even when the server does not answer', async () => {
  for (const route of [() => ({ status: 0 }), () => ({ status: 500 }), closed]) {
    const env = await start({ auth: IN() }, { routes: { [LP]: route } });
    assert.deepEqual(await logout(env), { ok: true });
    assert.deepEqual(env.store().auth, OUT);
    assert.equal(env.calls.length, 1, 'not sent again');
  }

  const env = await start({ auth: IN() }, { timers: true, routes: { [LP]: untilAborted } });
  let answered = false;
  const p = env.send({ type: 'AUTH_LOGOUT' }, OPTIONS_SENDER).then((r) => { answered = true; return r; });
  await env.settle();
  assert.deepEqual(env.store().auth, OUT, 'logged out before the server answers');
  assert.ok(env.timers.some((t) => t.ms === 3000));
  await env.settle(); // send 는 답이 온 뒤에도 settle 을 한 번 기다린다. 이미 답했다면 여기까지는 끝난다
  await env.settle();
  assert.equal(answered, false, 'waits for the server within the limit');
  await queueIsFree(env, 'while the logout call hangs');
  await env.runTimers((t) => t.ms === 3000);
  assert.deepEqual(await within(p), { ok: true });

  for (const initial of [{}, { auth: EXPIRED }]) {
    const idle = await start(initial, { routes: { [LP]: noContent } });
    assert.deepEqual(await logout(idle), { ok: true });
    assert.equal(idle.calls.length, 0);
    assert.deepEqual(idle.store().auth, OUT);
  }

  // 저장하지 못했으면 로그아웃된 것이 아니다. 성공이라고 답하지 않고 토큰도 폐기하지 않는다
  const auth = IN();
  const broken = await start({ auth }, { routes: { [LP]: noContent } });
  const { set } = broken.chrome.storage.local;
  broken.chrome.storage.local.set = async () => { throw new Error('quota'); };
  assert.deepEqual(await logout(broken), { ok: false, code: 'INTERNAL' });
  broken.chrome.storage.local.set = set;
  assert.deepEqual(broken.store().auth, auth);
  assert.equal(broken.calls.length, 0);
});

test('the server status before any login', async () => {
  const expected = {
    ok: true, auth: 'out', email: null, role: null, queued: 0, oldestQueuedAt: null, sentNamed: 0, sentUnnamed: 0,
    dropped: 0, rejected: 0, clockSkewMs: 0, lastOkAt: 0, lastFailCode: null, lastBeatOkAt: 0, channelsOpen: [], permission: true, priceCount: 0, priceFetchedAt: 0
  };
  const env = await start({});
  assert.deepEqual(await serverStatus(env), expected);
  assert.equal(env.calls.length, 0);

  // 저장된 값이 없거나 모양이 틀려도 답한다. 로그인하지 않았으면 남은 이메일을 내보내지 않는다
  await env.setLocal({
    auth: { state: 'out', email: 'a@clinicbridge.co.kr', role: 'admin' }, inboundQueue: 'x',
    inboundState: {
      sentDate: kstDateOf(Date.now()), sentNamed: '4', sentUnnamed: null, lastOkAt: 'x', lastFailAt: 'y', lastFailCode: 'SERVER_DOWN', lastBeatOkAt: 'z'
    }
  });
  assert.deepEqual(await serverStatus(env), expected);
  await env.setLocal({ auth: null, inboundQueue: [null, {}, { createdAt: 'x' }], inboundState: null });
  assert.deepEqual(await serverStatus(env), Object.assign({}, expected, { queued: 3 }));
});

test('the server status with a login, a queue and a failed delivery', async () => {
  const now = Date.now();
  // nextTryAt: 대기열을 보내지 않고 남겨 둔다
  const inboundState = {
    sentDate: kstDateOf(now), sentNamed: 4, sentUnnamed: 2, dropped: 1, rejected: 3, clockSkewMs: -1200,
    nextTryAt: now + 3600000, lastOkAt: 1000, lastFailAt: 2000, lastFailCode: 'SERVER_DOWN', lastBeatOkAt: 1500
  };
  const env = await start({
    auth: IN({ role: 'admin' }), inboundQueue: [{ id: 'a', createdAt: now - 900 }, { id: 'b', createdAt: now - 5000 }], inboundState,
    settings: baseSettings(),
    tabsSeen: [
      { tabId: 5, assetId: 'A1', path: '/latest/inbox/all', lastSeen: now },
      { tabId: 6, assetId: 'A2', path: '/latest/inbox/wec', lastSeen: now }
    ]
  });
  assert.deepEqual(await serverStatus(env), {
    ok: true, auth: 'in', email: 'a@clinicbridge.co.kr', role: 'admin', queued: 2, oldestQueuedAt: now - 5000,
    sentNamed: 4, sentUnnamed: 2, dropped: 1, rejected: 3, clockSkewMs: -1200, lastOkAt: 1000, lastFailCode: 'SERVER_DOWN',
    lastBeatOkAt: 1500, channelsOpen: ['instagram_direct', 'wec'], permission: true, priceCount: 0, priceFetchedAt: 0
  });
  assert.equal(env.calls.length, 0);
  // 보낸 수는 오늘 것만 답한다
  await env.setLocal({ inboundState: Object.assign({}, inboundState, { sentDate: kstDateOf(now - 86400000) }) });
  const nextDay = await serverStatus(env);
  assert.deepEqual([nextDay.sentNamed, nextDay.sentUnnamed], [0, 0]);
  // 오늘은 kstDateOf 가 정한다. UTC 나 PC 의 날짜로 바꾼 코드를 하루 중 언제 돌려도 잡는다
  const otherDay = { auth: IN(), inboundState: Object.assign({}, inboundState, { sentDate: 'D' }) };
  const fixedDay = await serverStatus(await start(otherDay, { overrideFiles: { 'lib/kst.js': "MBX.kstDateOf = () => 'D';" } }));
  assert.deepEqual([fixedDay.sentNamed, fixedDay.sentUnnamed], [4, 2]);
  // 뒤에 성공했으면 앞의 실패는 지난 일이다
  for (const lastOkAt of [3000, 2000]) {
    await env.setLocal({ inboundState: Object.assign({}, inboundState, { lastOkAt }) });
    assert.equal((await serverStatus(env)).lastFailCode, null, String(lastOkAt));
  }
  await env.setLocal({ inboundState: Object.assign({}, inboundState, { lastFailCode: 5 }) });
  assert.equal((await serverStatus(env)).lastFailCode, null);

  await env.setLocal({ auth: IN({ role: 'owner', email: 5 }) });
  const odd = await serverStatus(env);
  assert.deepEqual([odd.role, odd.email], ['counselor', null]);

  env.deny(ORIGIN);
  assert.equal((await serverStatus(env)).permission, false);
  env.chrome.permissions.contains = closed;
  assert.equal((await serverStatus(env)).permission, true, 'not known counts as allowed');

  const expired = await start({ auth: EXPIRED });
  const status = await serverStatus(expired);
  assert.deepEqual([status.auth, status.email, status.role], ['expired', 'a@clinicbridge.co.kr', 'counselor']);

  // 인입 파일을 읽지 못해도 로그인 상태는 답한다
  const noInbound = await serverStatus(await start({ auth: IN() }, { overrideFiles: { 'sw/inbound.js': null } }));
  assert.equal(noInbound.ok, true);
  assert.equal(noInbound.auth, 'in');
  assert.deepEqual(noInbound.channelsOpen, []);

  // 날짜 파일을 읽지 못하면 오늘 보낸 수만 모른다. sentDate 가 없어도 오늘로 보지 않는다
  for (const sentDate of [kstDateOf(now), undefined]) {
    const noDate = await serverStatus(await start({
      auth: IN(), inboundState: Object.assign({}, inboundState, { sentDate }), settings: baseSettings(),
      tabsSeen: [{ tabId: 5, assetId: 'A1', path: '/latest/inbox/all', lastSeen: Date.now() }]
    }, { overrideFiles: { 'lib/kst.js': null } }));
    assert.deepEqual(noDate, {
      ok: true, auth: 'in', email: 'a@clinicbridge.co.kr', role: 'counselor', queued: 0, oldestQueuedAt: null,
      sentNamed: 0, sentUnnamed: 0, dropped: 1, rejected: 3, clockSkewMs: -1200, lastOkAt: 1000, lastFailCode: 'SERVER_DOWN',
      lastBeatOkAt: 1500, channelsOpen: ['instagram_direct', 'wec'], permission: true, priceCount: 0, priceFetchedAt: 0
    });
  }
});

test('price status shows the last successful count and time only while logged in', async () => {
  const env = await start({
    auth: IN(),
    priceCache: { items: [], fetchedAt: 50 }
  });
  let status = await serverStatus(env);
  assert.deepEqual([status.priceCount, status.priceFetchedAt], [0, 50]);
  await env.setLocal({ priceCache: { items: [{ id: 'p', name: '시술' }], fetchedAt: 100 } });
  status = await serverStatus(env);
  assert.deepEqual([status.priceCount, status.priceFetchedAt], [1, 100]);
  assert.equal(status.items, undefined, 'only price status metadata is public here');
  await env.setLocal({ auth: EXPIRED });
  status = await serverStatus(env);
  assert.deepEqual([status.priceCount, status.priceFetchedAt], [0, 0]);
  assert.equal(env.calls.length, 0);
});

test('비밀번호는 저장하지 않고 자동 갱신한 뒤 로그아웃한다', async () => {
  const path = P + '/api/auth/temporary';
  const env = await start({}, { routes: {
    [path]: () => ({ status: 200, json: { idToken: 'temp-ext.sample', refreshToken: 'remember-ext.sample', expiresIn: 28800, role: 'admin' } }),
    [path + '/session']: (_url, init) => JSON.parse(init.body).action === 'logout'
      ? noContent() : { status: 200, json: { idToken: 'temp-ext.renewed', expiresIn: 28800, role: 'admin' } }
  } });
  const result = await env.send({ type: 'AUTH_LOGIN', password: 'sample-password' }, OPTIONS_SENDER);
  assert.equal(result.ok, true);
  const auth = env.store().auth;
  assert.equal(auth.method, 'password');
  assert.equal(JSON.stringify(auth).includes('sample-password'), false);
  assert.equal(env.ctx.MBX.needsRefresh(auth, auth.expiresAt - 1), true);
  assert.equal(env.ctx.MBX.authStatus(auth, auth.expiresAt + 1), 'in');
  assert.equal((await refreshOnce(env)).ok, true);
  assert.equal(env.store().auth.idToken, 'temp-ext.renewed');
  assert.equal(env.store().auth.refreshToken, auth.refreshToken);
  await logout(env);
  assert.equal(env.store().auth.state, 'out');
});

// sw/auth.js 의 갱신 시험: 한 번에 하나, 결과별 저장, 갱신 중의 로그아웃·재로그인, 1분 알람.
const test = require('node:test');
const assert = require('node:assert');
const { makeEnv, OPTIONS_SENDER, fakeJwt, baseSettings, readySystemItem } = require('./swenv.js');

const P = 'https://inbound.invalid';
const RP = P + '/api/auth/extension/refresh';
const LP = P + '/api/auth/extension/logout';
const TOK = fakeJwt({ email: 'a@clinicbridge.co.kr' });
const TOK2 = fakeJwt({ email: 'a@clinicbridge.co.kr', name: '김상담', 'cognito:groups': ['admin'] });
const IN = (o) => Object.assign({
  state: 'in', idToken: TOK, refreshToken: 'R1', expiresAt: Date.now() + 3600000,
  email: 'a@clinicbridge.co.kr', name: null, role: 'counselor', updatedAt: 1
}, o);
const OUT = { state: 'out' };
const EXPIRED = { state: 'expired', idToken: '', refreshToken: '', expiresAt: 0 };
const OK = { ok: true };
const LOGIN_REQUIRED = { ok: false, code: 'LOGIN_REQUIRED' };
const SERVER_DOWN = { ok: false, code: 'SERVER_DOWN' };

const renewed = (o) => ({ status: 200, json: Object.assign({ idToken: TOK2, expiresIn: 3600 }, o) });
const rejected = () => ({ status: 401, json: { error: { code: 'REFRESH_INVALID' } } });
const never = () => new Promise(() => {});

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

async function start(initial, routes, opts) {
  const env = makeEnv(initial, Object.assign({ routes }, opts));
  envs.push(env);
  await env.settle();
  const sw = env.ctx.MBX.sw;
  const A = { refreshOnce: () => within(sw.auth.refreshOnce()) };
  // 다른 메시지가 직렬 큐 안에서 auth 를 저장하는 것과 같은 일. save 는 바로 쓰고, readThenSave 는 먼저 읽느라 조금 걸린다.
  const save = (auth) => within(sw.runSerial(() => sw.saveState({ auth })));
  const readThenSave = (auth) => within(sw.runSerial(async () => { await sw.loadState(['auth']); await sw.saveState({ auth }); }));
  return { env, sw, A, save, readThenSave };
}
const bodiesTo = (env, url) => env.calls.filter((c) => c.url === url).map((c) => c.body);

// 다음에 auth 를 읽은 바로 뒤, 그 답이 오기 전에 fn 을 시작한다. 돌려주는 약속은 fn 이 끝날 때 끝난다.
// 다시 읽기와 쓰기를 runSerial 한 번으로 묶지 않은 구현은 그 사이에 저장된 값을 덮어쓴다.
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

test('a refresh stores the new token and the claims in it', async () => {
  const { env, A } = await start({ auth: IN() }, { [RP]: () => renewed() });
  const t0 = Date.now();
  assert.deepEqual(await A.refreshOnce(), OK);
  assert.equal(env.calls.length, 1);
  assert.equal(env.calls[0].method, 'POST');
  assert.deepEqual(env.calls[0].body, { refreshToken: 'R1' });
  assert.deepEqual(env.calls[0].headers, { 'Content-Type': 'application/json' });
  const { auth } = env.store();
  assert.equal(auth.state, 'in');
  assert.equal(auth.idToken, TOK2);
  assert.equal(auth.refreshToken, 'R1');
  assert.equal(auth.role, 'admin');
  assert.equal(auth.name, '김상담');
  assert.ok(auth.expiresAt >= t0 + 3600000 && auth.expiresAt <= Date.now() + 3600000, String(auth.expiresAt));
  assert.deepEqual(require('../sw/auth.js'), {}, 'does nothing without MBX.sw');
});

test('a new refresh token in the answer replaces the old one', async () => {
  const { env, A } = await start({ auth: IN() }, { [RP]: () => renewed({ refreshToken: 'R2' }), [LP]: () => ({ status: 204 }) });
  assert.deepEqual(await A.refreshOnce(), OK);
  await env.settle();
  assert.equal(env.store().auth.refreshToken, 'R2');
  assert.deepEqual(bodiesTo(env, LP), [], 'a stored token is not revoked');
});

test('only one refresh runs at a time and every caller gets its result', async () => {
  const g = gate();
  const { env, sw, A } = await start({ auth: IN() }, { [RP]: () => g.promise });
  const calls = [A.refreshOnce(), A.refreshOnce(), A.refreshOnce()];
  await env.settle();
  assert.equal(env.calls.length, 1);
  calls.push(A.refreshOnce()); // 응답을 기다리는 중에 온 것도 같은 갱신을 기다린다
  await env.settle();
  assert.equal(env.calls.length, 1);
  assert.equal(await within(sw.runSerial(() => 'free')), 'free', 'the queue is free while the server answers');
  g.open(renewed());
  assert.deepEqual(await Promise.all(calls), [OK, OK, OK, OK]);
  assert.deepEqual(await A.refreshOnce(), OK);
  assert.equal(env.calls.length, 2);
});

test('a rejected refresh token turns the login into expired and shows it on the icon', async () => {
  const { env, A } = await start(
    { auth: IN({ name: '김' }), settings: baseSettings({ slackEnabled: false, slackWebhookUrl: '' }) },
    { [RP]: rejected }
  );
  assert.deepEqual(await A.refreshOnce(), LOGIN_REQUIRED);
  await env.settle();
  const { auth } = env.store();
  assert.deepEqual(Object.keys(auth), ['state', 'idToken', 'refreshToken', 'expiresAt', 'email', 'name', 'role', 'updatedAt']);
  const { updatedAt, ...rest } = auth;
  assert.deepEqual(rest, { state: 'expired', idToken: '', refreshToken: '', expiresAt: 0, email: 'a@clinicbridge.co.kr', name: '김', role: 'counselor' });
  assert.equal(typeof updatedAt, 'number');
  assert.ok(updatedAt > 1, 'updatedAt is the time of the change');
  assert.equal(env.badgeTexts[env.badgeTexts.length - 1], '!');
  assert.equal(env.titles[env.titles.length - 1], 'Meta Inbox Helper · 로그인 필요');
});

test('a server that is down or answers nonsense does not end the login', async () => {
  const auth = IN();
  const { env, sw, A } = await start({ auth }, { [LP]: () => ({ status: 204 }) });
  const logs = [];
  env.ctx.console.debug = env.ctx.console.log = (...args) => logs.push(args.map((a) => String(a && a.message) + JSON.stringify(a)).join(' '));
  env.writes.length = 0;
  const unchanged = async (label) => {
    assert.deepEqual(await A.refreshOnce(), SERVER_DOWN, label);
    await env.settle();
    assert.deepEqual(env.store().auth, auth, label);
    assert.deepEqual(env.writes, [], label);
  };
  const answers = [
    { status: 0 }, { status: 500 },
    { status: 401, json: { error: { code: 'UNAUTHENTICATED' } } }, { status: 429, json: { error: { code: 'RATE_LIMITED' } } },
    renewed({ idToken: '' }), renewed({ idToken: '', refreshToken: 'R2' }), { status: 200, json: null }, { status: 204 },
    // 만료 시각을 셀 수 없는 답. 저장하면 만료를 영영 모르거나 로그인 안 됨으로 읽힌다
    renewed({ expiresIn: NaN }), renewed({ expiresIn: '3600' }), renewed({ expiresIn: 1e306 }), renewed({ expiresIn: undefined })
  ];
  for (const [i, answer] of answers.entries()) {
    env.routes[RP] = () => answer;
    await unchanged(JSON.stringify(answer));
    assert.equal(bodiesTo(env, RP).length, i + 1, 'asks again after a failure');
  }
  assert.deepEqual(bodiesTo(env, LP), [], 'nothing is revoked while the login stays');

  // 안에서 무엇이 던져도 reject 하지 않고 auth 를 그대로 둔다
  env.routes[RP] = () => renewed();
  const { server } = sw;
  for (const broken of [undefined, {}, { raw: () => { throw new Error('R1'); } }, { raw: async () => { throw new Error('R1'); } }, { raw: async () => undefined }]) {
    sw.server = broken;
    await unchanged('broken server module');
  }
  sw.server = server;
  const { local } = env.chrome.storage;
  for (const name of ['get', 'set']) {
    const real = local[name];
    local[name] = async () => { throw new Error('R1'); };
    await unchanged('storage ' + name + ' fails');
    local[name] = real;
  }
  assert.ok(logs.every((l) => !/R1|R2|eyJ|clinicbridge|inbound/.test(l)), logs.join('\n'));
  assert.deepEqual(await A.refreshOnce(), OK, 'works again afterwards');

  const noAuthState = await start({ auth }, { [RP]: () => renewed() }, { overrideFiles: { 'lib/authstate.js': null } });
  assert.deepEqual(await noAuthState.A.refreshOnce(), SERVER_DOWN);
  assert.equal(noAuthState.env.calls.length, 0);
});

test('a refresh blocked by the site access setting is PERMISSION_OFF', async () => {
  const auth = IN();
  const { env, A } = await start({ auth }, { [RP]: () => ({ status: 0 }) });
  env.deny('https://inbound.invalid/*');
  assert.deepEqual(await A.refreshOnce(), { ok: false, code: 'PERMISSION_OFF' });
  assert.deepEqual(env.store().auth, auth);
});

test('nothing is sent without a login', async () => {
  for (const initial of [{}, { auth: EXPIRED }]) {
    const { env, A } = await start(initial, { [RP]: () => renewed() });
    assert.deepEqual(await A.refreshOnce(), LOGIN_REQUIRED);
    assert.equal(env.calls.length, 0);
  }
  // 먼저 시작한 로그아웃이 끝나기 전에 부르면 그 결과를 보고 정한다(둘을 기다리지 않고 시작한다)
  const { env, A, readThenSave } = await start({ auth: IN() }, { [RP]: () => renewed() });
  const [, r] = await Promise.all([readThenSave(OUT), A.refreshOnce()]);
  assert.deepEqual(r, LOGIN_REQUIRED);
  assert.equal(env.calls.length, 0, 'the first read waits for its turn in the queue');
});

// 갱신을 보낸 뒤 auth 를 바꾸고, 그다음 서버가 answer 로 답한다.
async function refreshWhile(auth, answer, logoutRoute) {
  const g = gate();
  const s = await start({ auth: IN() }, { [RP]: () => g.promise, [LP]: logoutRoute }, { timers: true });
  const p = s.A.refreshOnce();
  await s.env.settle();
  await s.env.setLocal({ auth });
  g.open(answer);
  const result = await p;
  const again = await within(s.sw.runSerial(() => 'free'));
  assert.equal(again, 'free', 'the revoke call does not hold the queue');
  await s.env.settle();
  return Object.assign(s, { result, revoked: bodiesTo(s.env, LP) });
}

test('logging out during a refresh wins, and the unused refresh token is revoked once', async () => {
  for (const logoutRoute of [never, () => ({ status: 0 })]) {
    const { env, A, result, revoked } = await refreshWhile(OUT, renewed({ refreshToken: 'R2' }), logoutRoute);
    assert.deepEqual(result, LOGIN_REQUIRED);
    assert.deepEqual(env.store().auth, OUT);
    assert.deepEqual(revoked, [{ refreshToken: 'R2' }]);
    const call = env.calls.find((c) => c.url === LP);
    assert.equal(call.method, 'POST');
    assert.deepEqual(call.headers, { 'Content-Type': 'application/json' });
    assert.equal(env.timers.filter((t) => t.ms === 3000).length, 1, 'the revoke call has its own short limit');
    assert.deepEqual(await A.refreshOnce(), LOGIN_REQUIRED, 'the next call does not wait for the revoke call');
  }
  const without = await refreshWhile(OUT, renewed(), never);
  assert.deepEqual(without.result, LOGIN_REQUIRED);
  assert.deepEqual(without.env.store().auth, OUT);
  assert.deepEqual(without.revoked, []);
  for (const answer of [rejected(), { status: 204 }]) {
    const { env, result, revoked } = await refreshWhile(OUT, answer, never);
    assert.deepEqual(result, LOGIN_REQUIRED);
    assert.deepEqual(env.store().auth, OUT);
    assert.deepEqual(revoked, []);
  }

  // 다시 읽은 바로 뒤에 시작한 로그아웃도 지워지지 않는다
  const { env, A, save } = await start({ auth: IN() }, { [LP]: never });
  env.routes[RP] = () => { env.racing = duringNextAuthRead(env, () => save(OUT)); return renewed({ refreshToken: 'R2' }); };
  assert.notEqual(await A.refreshOnce(), 'hung');
  assert.notEqual(await env.racing, 'hung');
  await env.settle();
  assert.deepEqual(env.store().auth, OUT, 'the re-read and the write are one turn in the queue');
});

test('logging in again during a refresh keeps the new login', async () => {
  const NEW = IN({ idToken: 'NEW', refreshToken: 'R9' });
  const noContent = () => ({ status: 204 });
  const ok = await refreshWhile(NEW, renewed({ refreshToken: 'R2' }), noContent);
  assert.deepEqual(ok.result, OK);
  assert.deepEqual(ok.env.store().auth, NEW);
  assert.deepEqual(ok.revoked, [{ refreshToken: 'R2' }]);

  const refused = await refreshWhile(NEW, rejected(), noContent);
  assert.deepEqual(refused.result, OK);
  assert.deepEqual(refused.env.store().auth, NEW);
  assert.deepEqual(refused.revoked, []);

  // 다시 읽은 바로 뒤에 시작한 로그인을 만료로 덮어쓰지 않는다
  const { env, A, save } = await start({ auth: IN() }, {});
  env.routes[RP] = () => { env.racing = duringNextAuthRead(env, () => save(NEW)); return rejected(); };
  assert.notEqual(await A.refreshOnce(), 'hung');
  assert.notEqual(await env.racing, 'hung');
  await env.settle();
  assert.deepEqual(env.store().auth, NEW, 'the re-read and the write are one turn in the queue');
});

test('the one-minute alarm refreshes only a login that is about to expire', async () => {
  const routes = () => ({ [RP]: () => renewed() });
  const soon = () => IN({ expiresAt: Date.now() + 240000 });
  const { env } = await start({ auth: soon() }, routes());
  await env.fireAlarm();
  assert.equal(env.calls.length, 1);
  assert.equal(env.store().auth.idToken, TOK2);
  await env.fireAlarm();
  assert.equal(env.calls.length, 1, 'not again with a fresh token');

  for (const initial of [{ auth: IN({ expiresAt: Date.now() + 600000 }) }, {}, { auth: EXPIRED }]) {
    const idle = await start(initial, routes());
    await idle.env.fireAlarm();
    assert.equal(idle.env.calls.length, 0, JSON.stringify(initial));
  }

  // 기다리지 않고 함께 시작한 것들: 알람 둘은 갱신 하나, 로그인 저장과 겹친 알람은 저장된 뒤의 값을 본다
  const twice = await start({ auth: soon() }, routes());
  await Promise.all([twice.env.fireAlarm(), twice.env.fireAlarm()]);
  assert.equal(twice.env.calls.length, 1);
  assert.equal(twice.env.store().auth.idToken, TOK2);
  const loggingIn = await start({}, routes());
  await Promise.all([loggingIn.env.fireAlarm(), loggingIn.readThenSave(soon())]);
  assert.equal(loggingIn.env.calls.length, 1, 'the alarm reads auth in its turn in the queue');
  assert.equal(loggingIn.env.store().auth.idToken, TOK2);

  // 실패하면 다음 알람에 다시 한다
  const flaky = await start({ auth: soon() }, { [RP]: () => ({ status: 500 }) });
  await flaky.env.fireAlarm();
  flaky.env.routes[RP] = () => renewed();
  await flaky.env.fireAlarm();
  assert.equal(flaky.env.calls.length, 2);
  assert.equal(flaky.env.store().auth.idToken, TOK2);

  // 갱신의 답을 기다리다 service worker 가 죽고 새로 떠도, 저장된 로그인만으로 다음 알람에 갱신한다
  const before = await start({ auth: soon() }, { [RP]: never });
  await before.env.fireAlarm();
  assert.equal(before.env.calls.length, 1);
  const restarted = await start(before.env.store(), routes());
  await restarted.env.fireAlarm();
  assert.deepEqual(bodiesTo(restarted.env, RP), [{ refreshToken: 'R1' }]);
  assert.equal(restarted.env.store().auth.idToken, TOK2);

  const noAuthState = await start({ auth: soon() }, routes(), { overrideFiles: { 'lib/authstate.js': null } });
  assert.equal(typeof noAuthState.sw.onTick[0], 'function');
  assert.equal(await within(noAuthState.sw.onTick[0](Date.now())), undefined, 'the hook swallows its own errors');
});

test('a hanging or failing server does not hold back Slack on the alarm', async () => {
  for (const [label, route] of [['hanging', never], ['failing', () => { throw new Error('x'); }]]) {
    // 보낼 글은 settle 뒤에 넣는다. 처음 상태에 넣으면 시작할 때 이미 보내 버려 갱신과 상관없이 통과한다.
    const { env } = await start({ settings: baseSettings(), auth: IN({ expiresAt: Date.now() + 60000 }) }, { [RP]: route });
    await env.setLocal({ slackQueue: [readySystemItem('q1', 'x')] });
    assert.equal(env.fetches.length, 0, label + ': the item is still waiting');
    await env.fireAlarm();
    assert.equal(env.calls.length, 1, label + ': the refresh was sent');
    assert.equal(env.fetches.length, 1, label + ': the waiting item was sent');
    assert.deepEqual(env.store().slackQueue, [], label + ': the queue is empty');
    const status = await within(env.send({ type: 'GET_STATUS' }, OPTIONS_SENDER));
    assert.equal(status.assetId, 'A1', label + ': messages are still answered');
    assert.equal(env.store().auth.state, 'in');
  }
});

test('request refreshes through the real refreshOnce before sending and after a 401', async () => {
  const ME = P + '/api/me';
  const me = { status: 200, json: { user: { id: 1 } } };
  const { env, sw } = await start(
    { auth: IN({ idToken: 'ID1', expiresAt: Date.now() + 60000 }) },
    { [RP]: () => renewed(), [ME]: () => me }
  );
  const getMe = () => within(sw.server.request({ method: 'GET', path: '/api/me' }));
  assert.equal((await getMe()).ok, true);
  assert.deepEqual(env.calls.map((c) => c.url), [RP, ME]);
  assert.equal(env.calls[1].headers.Authorization, 'Bearer ' + TOK2);

  let asked = 0;
  env.routes[ME] = () => (++asked === 1 ? { status: 401 } : me);
  env.calls.length = 0;
  assert.equal((await getMe()).ok, true);
  assert.deepEqual(env.calls.map((c) => c.url), [ME, RP, ME]);
});

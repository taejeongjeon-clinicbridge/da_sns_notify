const test = require('node:test');
const assert = require('node:assert');
const { makeEnv, OPTIONS_SENDER, fakeJwt, baseSettings } = require('./swenv.js');

const BASE = 'https://inbound.invalid';
const LIST = BASE + '/api/price-items';
const MATCH = LIST + '/match';
const TOKEN = BASE + '/api/auth/extension/token';
const REFRESH = BASE + '/api/auth/extension/refresh';
const DAY = 86_400_000;
const time = Date.now();
const price = {
  id: 'e3f314b5-9ab2-412d-9ff0-71f90a67323c', name: '시술 A', price: 0,
  keywords: ['별칭'], eventMonth: null, updatedAt: new Date(time).toISOString()
};
const match = { name: price.name, unitPrice: 0, qty: 1, eventMonth: null, custom: false, priceItemId: price.id };
const jwt = (sub) => fakeJwt({ sub, email: sub + '@clinicbridge.co.kr' });
const login = (sub = 'a', expiresAt = time + DAY) => ({
  state: 'in', email: sub + '@clinicbridge.co.kr', idToken: jwt(sub), refreshToken: 'token', expiresAt
});
const response = (items) => ({ status: 200, json: { items } });
const list = (env, force) => env.send({ type: 'PRICE_LIST', force }, OPTIONS_SENDER);
const info = (env) => env.send({ type: 'GET_SERVER_STATUS' }, OPTIONS_SENDER);
const sendContent = (env, msg) => env.send(msg, env.tabSender(1));
const cached = (env) => env.store().priceCache;
const flip = (env, moment) => { env.ctx.Date = class extends Date { static now() { return moment; } }; };
async function start(routes, auth = login()) {
  const env = makeEnv({ auth, settings: baseSettings() }, { routes });
  flip(env, time);
  await env.settle();
  return env;
}
function gate() {
  let open;
  const promise = new Promise((resolve) => { open = resolve; });
  return { promise, open };
}

test('a successful empty list is cached for ten minutes and force always reads the server', async () => {
  const env = await start({ [LIST]: () => response([]) });
  assert.deepEqual(await list(env), { ok: true, items: [], fetchedAt: time });
  flip(env, time + 599_999);
  assert.equal((await sendContent(env, { type: 'PRICE_LIST' })).fetchedAt, time);
  assert.equal(env.calls.length, 1);
  flip(env, time + 600_000);
  assert.equal((await list(env)).fetchedAt, time + 600_000);
  assert.equal(env.calls.length, 2);
  flip(env, time + 600_010);
  assert.equal((await list(env, true)).fetchedAt, time + 600_010);
  flip(env, time + 600_009);
  assert.equal((await list(env)).fetchedAt, time + 600_009, 'a clock rollback invalidates the cache');
  assert.equal(env.calls.length, 4);
});

test('failed or malformed responses preserve the prior cache and send only a safe error code', async () => {
  const env = await start({ [LIST]: () => response([{ ...price, idToken: 'private' }]) });
  const good = { items: [price], fetchedAt: time };
  assert.deepEqual(await list(env), { ok: true, ...good });
  for (const [res, code] of [
    [{ status: 201, json: { items: [] } }, 'SERVER_DOWN'],
    [response([{ ...price, price: '0' }]), 'SERVER_DOWN'],
    [{ status: 403, json: { error: { code: 'FORBIDDEN', message: 'private' } } }, 'FORBIDDEN'],
    [{ status: 0 }, 'SERVER_DOWN']
  ]) {
    env.routes[LIST] = () => res;
    assert.deepEqual(await list(env, true), { ok: false, code });
    assert.deepEqual(cached(env), good);
  }
});

test('coalesces simultaneous lists and lets Slack and reservation messages proceed during the wait', { timeout: 2500 }, async () => {
  const g = gate();
  const env = await start({
    [LIST]: () => g.promise,
    [BASE + '/api/reservations/by-thread']: () => ({ status: 200, json: { reservations: [] } })
  });
  const a = list(env, true);
  const b = sendContent(env, { type: 'PRICE_LIST' });
  assert.equal((await env.send({ type: 'SEND_TEST_SLACK' }, OPTIONS_SENDER)).ok, true);
  assert.ok((await env.send({ type: 'GET_STATUS' }, OPTIONS_SENDER)).slackTestOkAt > 0);
  assert.deepEqual(await sendContent(env, { type: 'RESV_LIST', assetId: 'A', threadId: 'T' }), { ok: true, reservations: [] });
  assert.equal(env.calls.filter((call) => call.url === LIST).length, 1);
  g.open(response([price]));
  assert.deepEqual(await Promise.all([a, b]), Array(2).fill({ ok: true, items: [price], fetchedAt: time }));
});

for (const nextUser of [null, 'b', 'a']) {
  test('ignores an older response after ' + (nextUser ? 'logging in as ' + nextUser : 'logout'), { timeout: 2500 }, async () => {
    const g = gate();
    const env = await start({
      [LIST]: () => g.promise,
      [BASE + '/api/health']: () => ({ status: 200, json: { ok: true } }),
      [BASE + '/api/auth/extension/logout']: () => ({ status: 204 }),
      [TOKEN]: () => ({ status: 200, json: { idToken: jwt(nextUser), refreshToken: 'token', expiresIn: 3600 } })
    });
    env.setAuthFlow(({ url }) => {
      const params = new URL(url).searchParams;
      return params.get('redirect_uri') + '?code=abc&state=' + params.get('state');
    });
    const pending = list(env);
    await env.settle();
    assert.ok(env.calls.some((call) => call.url === LIST));
    assert.equal((await env.send({ type: 'AUTH_LOGOUT' }, OPTIONS_SENDER)).ok, true);
    if (nextUser) assert.equal((await env.send({ type: 'AUTH_LOGIN', provider: 'google' }, OPTIONS_SENDER)).ok, true);
    g.open(response([price]));
    assert.deepEqual(await pending, { ok: false, code: 'LOGIN_REQUIRED' });
    assert.deepEqual(cached(env), { items: [], fetchedAt: 0 });
  });
}

test('token renewal within the same login keeps the pending list valid', async () => {
  const g = gate();
  const env = await start({
    [LIST]: () => g.promise,
    [REFRESH]: () => ({ status: 200, json: { idToken: jwt('a'), refreshToken: 'renewed', expiresIn: 3600 } })
  });
  const pending = list(env);
  await env.settle();
  assert.equal((await env.ctx.MBX.sw.auth.refreshOnce()).ok, true);
  g.open(response([price]));
  assert.equal((await pending).ok, true);
  assert.equal(env.store().auth.refreshToken, 'renewed');
  assert.deepEqual(cached(env), { items: [price], fetchedAt: time });
});

test('an expired login cannot reuse cached prices', async () => {
  const env = await start({
    [LIST]: () => response([price]),
    [REFRESH]: () => ({ status: 401, json: { error: { code: 'REFRESH_INVALID' } } })
  });
  await list(env);
  flip(env, time + DAY);
  assert.deepEqual(await list(env), { ok: false, code: 'LOGIN_REQUIRED' });
  assert.equal((await info(env)).auth, 'expired');
  assert.equal(env.calls.filter((call) => call.url === LIST).length, 1);
});

test('match accepts only content callers and validates request and response fields', async () => {
  const env = await start({ [MATCH]: () => response([{ ...match, refreshToken: 'private' }]) });
  const msg = { type: 'PRICE_MATCH', concerns: '희망 시술', bookingMonth: '2026-12' };
  assert.deepEqual(await env.send(msg, OPTIONS_SENDER), { ok: false, code: 'REJECTED' });
  assert.deepEqual(await sendContent(env, { ...msg, bookingMonth: '2026-13' }), { ok: false, code: 'REJECTED' });
  assert.equal(env.calls.length, 0);
  assert.deepEqual(await sendContent(env, msg), { ok: true, items: [match] });
  assert.deepEqual(env.calls[0].body, { concerns: msg.concerns, bookingMonth: msg.bookingMonth });
  env.routes[MATCH] = () => response([{ ...match, qty: 0 }]);
  assert.deepEqual(await sendContent(env, msg), { ok: false, code: 'SERVER_DOWN' });
  assert.deepEqual(cached(env), { items: [], fetchedAt: 0 });
});

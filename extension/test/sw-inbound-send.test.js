// sw/inbound.js 의 보내기 시험: 대기열을 서버로 보내는 것, 실패한 뒤의 간격, 5분마다의 감지 신호.
// 가짜 시계가 없다. 시간이 지난 것은 지난 시각을 저장소에 심어 만든다.
const test = require('node:test');
const assert = require('node:assert');
const { makeEnv, OPTIONS_SENDER, fakeJwt, baseSettings, heartbeat } = require('./swenv.js');

const P = 'https://inbound.invalid';
const BATCH = P + '/api/inbound/batch';
const BEAT = P + '/api/inbound/heartbeat';
const REFRESH = P + '/api/auth/extension/refresh';
const TOKEN = P + '/api/auth/extension/token';
const HEALTH = P + '/api/health';
const MIN = 60000;
const HOUR = 60 * MIN;

const IN = {
  state: 'in', idToken: fakeJwt({ sub: 'u1' }), refreshToken: 'R1', expiresAt: Date.now() + HOUR,
  email: 'a@clinicbridge.co.kr', name: null, role: 'counselor', updatedAt: 1
};
const OUT = { state: 'out' };
const EXPIRED = Object.assign({}, IN, { state: 'expired', idToken: '', refreshToken: '', expiresAt: 0 });
const SLACK_OFF = baseSettings({ slackEnabled: false });

const item = (id, o) => Object.assign({
  id, kind: 'named', assetId: 'A1', channel: 'wec', name: 'Kim ' + id, detectedAt: Date.now() - MIN, createdAt: Date.now() - MIN
}, o);
const answer = (status) => (url, init) => ({
  status: 200,
  json: { serverTime: new Date().toISOString(), results: JSON.parse(init.body).items.map(({ id }) => ({ id, status })) }
});
const fail = (status, code, headers) => () => ({ status, json: code && { error: { code } }, headers });
const beatOk = () => ({ status: 200, json: { ok: true, serverTime: new Date().toISOString() } });
const unreachable = () => ({ status: 0 });

async function start(initial, routes) {
  const env = makeEnv(Object.assign({ settings: SLACK_OFF, auth: IN }, initial), { routes });
  await env.settle();
  return env;
}
// 감지 신호를 보낼 수 있는 브라우저: Slack 을 켜고, 감지 담당이 방금 신호를 보냈다(탭은 없다).
async function startWatching(initial, routes, lastHeartbeat = Date.now()) {
  const env = await start(Object.assign({ settings: baseSettings() }, initial), routes);
  await env.setLocal({ watcherState: Object.assign({}, env.store().watcherState, { lastHeartbeat }) });
  return env;
}
const queueIds = (env) => env.store().inboundQueue.map((it) => it.id);
const state = (env) => env.store().inboundState;
const setState = (env, patch) => env.setLocal({ inboundState: Object.assign({}, state(env), patch) });
const callsTo = (env, url) => env.calls.filter((c) => c.url === url);
const nudge = (env) => env.send({ type: 'GET_QUICK_REPLIES' }, OPTIONS_SENDER);
const login = (env) => env.send({ type: 'AUTH_LOGIN', provider: 'google' }, OPTIONS_SENDER);
const near = (actual, expected, label) => assert.ok(Math.abs(actual - expected) < 5000, label + ': ' + actual + ' is not near ' + expected);
const itemKeys = (it) => Object.keys(it).sort().join();

// 직렬 큐가 멈춘 구현에서 시험이 멈추지 않고 실패하게 한다.
function within(p) {
  let timer;
  return Promise.race([p, new Promise((r) => { timer = setTimeout(r, 1000, 'hung'); })]).finally(() => clearTimeout(timer));
}

test('1. the alarm sends the queue with the login token and empties it', async () => {
  const detectedAt = Date.now() - MIN;
  const inboundQueue = [item('a', { detectedAt }), item('b', { kind: 'unnamed', name: undefined, count: 2, detectedAt })];
  const env = await start({ inboundQueue }, { [BATCH]: answer('accepted') });
  const logs = [];
  env.ctx.console.debug = env.ctx.console.log = (...args) => logs.push(args);
  assert.equal(env.calls.length, 0, 'nothing goes out before the alarm');
  await env.fireAlarm();
  assert.equal(env.calls.length, 1);
  const { url, method, headers, body } = env.calls[0];
  assert.equal(url, BATCH);
  assert.equal(method, 'POST');
  assert.equal(headers.Authorization, 'Bearer ' + IN.idToken);
  assert.equal(Object.keys(body).join(), 'items');
  assert.deepEqual(body.items.map(itemKeys), ['assetId,channel,detectedAt,id,kind,name', 'assetId,channel,count,detectedAt,id,kind']);
  assert.equal(body.items[0].detectedAt, new Date(detectedAt).toISOString());
  assert.deepEqual(queueIds(env), []);
  const { sentNamed, sentUnnamed, attempts, nextTryAt, lastOkAt } = state(env);
  assert.deepEqual({ sentNamed, sentUnnamed, attempts, nextTryAt }, { sentNamed: 1, sentUnnamed: 1, attempts: 0, nextTryAt: 0 });
  near(lastOkAt, Date.now(), 'lastOkAt');
  assert.doesNotMatch(JSON.stringify(logs), /Kim|A1|eyJ/);
});

test('2. any message sends the whole queue, 100 items at a time', async () => {
  const inboundQueue = Array.from({ length: 150 }, (_, i) => item('i' + i));
  const env = await start({ inboundQueue }, { [BATCH]: answer('accepted') });
  await nudge(env);
  assert.deepEqual(callsTo(env, BATCH).map((c) => c.body.items.length), [100, 50]);
  assert.deepEqual(queueIds(env), []);
  assert.equal(state(env).sentNamed, 150);

  // 마감한 이름 미확인은 같은 메시지에 나간다.
  const entry = { id: 'e1', assetId: 'A1', channel: 'wec', count: 2, names: [], at: Date.now() - 2 * MIN, closeAt: Date.now() };
  await env.setLocal({ inboundLedger: { entries: [entry], pending: [] } });
  await nudge(env);
  assert.deepEqual(callsTo(env, BATCH).slice(2).map((c) => c.body.items.map((it) => it.count)), [[2]]);
});

test('3. no failure removes an item, and the next try waits 30 seconds', async () => {
  const results = (v) => () => ({ status: 200, json: { serverTime: new Date().toISOString(), results: v } });
  for (const [label, route, code] of [
    ['network error', undefined, 'SERVER_DOWN'],
    ['500', fail(500, 'INTERNAL'), 'INTERNAL'],
    ['503 without a code', fail(503), 'SERVER_DOWN'],
    ['403', fail(403, 'FORBIDDEN'), 'FORBIDDEN'],
    ['400', fail(400, 'VALIDATION'), 'VALIDATION'],
    ['204', () => ({ status: 204 }), 'SERVER_DOWN'],
    ['no results', results(undefined), 'SERVER_DOWN'],
    ['no result for the item', results([]), 'SERVER_DOWN'],
    ['too many results', results([{ id: 'a', status: 'accepted' }, { id: 'b', status: 'accepted' }]), 'SERVER_DOWN'],
    ['results is not a list', results({ length: 1, 0: { id: 'a', status: 'accepted' } }), 'SERVER_DOWN'],
    ['retry', answer('retry'), 'ITEM_RETRY']
  ]) {
    const env = await start({ inboundQueue: [item('a')] }, route ? { [BATCH]: route } : {});
    await env.fireAlarm();
    assert.deepEqual(queueIds(env), ['a'], label);
    const { attempts, nextTryAt, lastFailAt, lastFailCode } = state(env);
    assert.deepEqual({ attempts, lastFailCode }, { attempts: 1, lastFailCode: code }, label);
    near(nextTryAt, Date.now() + 30000, label + ' nextTryAt');
    near(lastFailAt, Date.now(), label + ' lastFailAt');
    await env.fireAlarm();
    assert.equal(callsTo(env, BATCH).length, 1, label + ': the second alarm waits');
  }
});

test('4. repeated 401 answers and Retry-After lengthen the wait, and only a login shortens it', async () => {
  let renewals = 0;
  const renew = () => ({ status: 200, json: { idToken: fakeJwt({ sub: 'u1', n: ++renewals }), refreshToken: 'R1', expiresIn: 3600 } });
  const env = await start({ inboundQueue: [item('a')] }, { [BATCH]: fail(401, 'LOGIN_REQUIRED'), [REFRESH]: renew });
  const waits = [];
  for (let i = 0; i < 3; i++) {
    await env.fireAlarm();
    waits.push(state(env).nextTryAt - state(env).lastFailAt);
    await setState(env, { nextTryAt: Date.now() - 1 });
  }
  assert.deepEqual(waits, [30000, 120000, 600000]);
  assert.equal(renewals, 3);
  assert.equal(state(env).lastFailCode, 'LOGIN_REQUIRED');
  assert.deepEqual(queueIds(env), ['a']);
  assert.equal(env.store().auth.state, 'in');

  const limited = await start({ inboundQueue: [item('a')] }, { [BATCH]: fail(429, 'RATE_LIMITED', { 'Retry-After': '90' }) });
  await limited.fireAlarm();
  near(state(limited).nextTryAt, Date.now() + 90000, 'nextTryAt');
  await nudge(limited);
  assert.equal(callsTo(limited, BATCH).length, 1, 'another message does not end the wait');
});

test('5. without a login nothing is sent but old items are dropped, and logging in sends at once', async () => {
  const tokenOk = () => ({ status: 200, json: { idToken: IN.idToken, refreshToken: 'R1', expiresIn: 3600 } });
  for (const auth of [OUT, EXPIRED]) {
    const label = auth.state;
    const env = await start(
      { auth, inboundQueue: [item('old', { createdAt: Date.now() - 73 * HOUR }), item('a')] },
      { [BATCH]: answer('accepted'), [TOKEN]: tokenOk, [HEALTH]: () => ({ status: 200, json: { ok: true } }) }
    );
    await env.fireAlarm();
    assert.equal(env.calls.length, 0, label);
    assert.deepEqual(queueIds(env), ['a'], label);
    assert.equal(state(env).attempts, 0, label);
    assert.equal(state(env).dropped, 1, label);

    const nextTryAt = Date.now() + HOUR;
    await setState(env, { attempts: 5, nextTryAt, lastFailAt: Date.now() - MIN });
    assert.deepEqual(await login(env), { ok: false, code: 'LOGIN_FAILED' }, label);
    assert.equal(state(env).attempts, 5, label);
    assert.equal(state(env).nextTryAt, nextTryAt, label);

    env.setAuthFlow((d) => {
      const { searchParams } = new URL(d.url);
      return searchParams.get('redirect_uri') + '?code=C1&state=' + searchParams.get('state');
    });
    assert.equal((await login(env)).ok, true, label);
    assert.equal(callsTo(env, BATCH).length, 1, label);
    assert.deepEqual(queueIds(env), [], label);

    // 로그인한 뒤의 실패는 처음부터 다시 센다.
    env.routes[BATCH] = fail(500, 'INTERNAL');
    await env.setLocal({ inboundQueue: [item('b')] });
    await setState(env, { attempts: 5, nextTryAt, lastFailAt: Date.now() - MIN });
    await login(env);
    assert.equal(state(env).attempts, 1, label);
  }
});

test('6. one send at a time, the serial queue stays free meanwhile, and what arrives meanwhile goes out next', async () => {
  let open;
  const held = new Promise((r) => { open = r; });
  let requests = 0;
  const env = await start({ inboundQueue: [item('a')] }, {
    [BATCH]: async (url, init) => { if (++requests === 1) await held; return answer('accepted')(url, init); }
  });
  await env.fireAlarm();
  await env.fireAlarm();
  assert.equal(callsTo(env, BATCH).length, 1);
  const { sw } = env.ctx.MBX;
  assert.equal(await within(sw.runSerial(() => 'free')), 'free');
  assert.ok(sw.inbound.flushInbound() === sw.inbound.flushInbound(), 'the same promise while one is running');

  const late = { type: 'LIST_CANDIDATE', asset_id: 'A1', channel: 'wec', sender: 'Late', preview: 'x', time: '1:59 PM', at: Date.now() };
  assert.notEqual(await within(env.send(late, env.tabSender(1))), 'hung');
  assert.equal(callsTo(env, BATCH).length, 1, 'still waiting for the first answer');
  let free;
  sw.runSerial(() => new Promise((r) => { free = r; }));
  open();
  await env.settle();
  try {
    assert.ok(queueIds(env).includes('a'), 'the answer waits for its turn in the queue');
  } finally {
    free();
  }
  await env.settle();
  assert.deepEqual(callsTo(env, BATCH).map((c) => c.body.items.map((it) => it.name)), [['Kim a'], ['Late']]);
  assert.deepEqual(queueIds(env), []);

  // 보내다 던져도 reject 하지 않고, 다음 보내기를 막지 않는다.
  const { server } = sw;
  await env.setLocal({ inboundQueue: [item('b')] });
  sw.server = undefined;
  assert.notEqual(await within(sw.inbound.flushInbound()), 'hung');
  assert.deepEqual(queueIds(env), ['b']);
  sw.server = server;
  await sw.inbound.flushInbound();
  assert.deepEqual(queueIds(env), []);
});

test('7. a wait written before the PC clock went back is ignored', async () => {
  const inboundState = { attempts: 5, nextTryAt: Date.now() + 3 * HOUR, lastFailAt: Date.now() + 2 * HOUR };
  const env = await start({ inboundQueue: [item('a')], inboundState }, { [BATCH]: answer('accepted') });
  await env.fireAlarm();
  assert.equal(callsTo(env, BATCH).length, 1);
  assert.deepEqual(queueIds(env), []);
});

test('8. the server time in an answer tells how far the PC clock is off', async () => {
  const ahead = () => new Date(Date.now() + 7 * MIN).toISOString();
  const batchAt = (serverTime) => (url, init) => {
    const r = answer('accepted')(url, init);
    return Object.assign(r, { json: Object.assign(r.json, { serverTime: serverTime() }) });
  };
  const sent = await start({ inboundQueue: [item('a')] }, { [BATCH]: batchAt(ahead) });
  await sent.fireAlarm();
  near(state(sent).clockSkewMs, 420000, 'clockSkewMs from a batch');

  const unreadable = await start({ inboundQueue: [item('a')], inboundState: { clockSkewMs: 77 } }, { [BATCH]: batchAt(() => 'soon') });
  await unreadable.fireAlarm();
  assert.deepEqual(queueIds(unreadable), []);
  assert.equal(state(unreadable).clockSkewMs, 77);

  const beating = await startWatching({}, { [BEAT]: () => ({ status: 200, json: { ok: true, serverTime: ahead() } }) });
  await beating.fireAlarm();
  near(state(beating).clockSkewMs, 420000, 'clockSkewMs from a heartbeat');
});

test('9. the heartbeat goes out once every five minutes', async () => {
  const env = await start({ settings: baseSettings({ assetId: ' A1 ' }) }, { [BEAT]: beatOk });
  await env.send(heartbeat({ ok: true, path: '/latest/inbox/wec' }), env.tabSender(5));
  assert.equal(env.calls.length, 0, 'a message does not send it');
  await env.fireAlarm();
  await env.fireAlarm();
  assert.equal(env.calls.length, 1);
  const { url, method, headers, body } = env.calls[0];
  assert.equal(url, BEAT);
  assert.equal(method, 'POST');
  assert.equal(headers.Authorization, 'Bearer ' + IN.idToken);
  assert.deepEqual(body, { assetId: 'A1', channelsOpen: ['wec'] });
  near(state(env).lastBeatAt, Date.now(), 'lastBeatAt');
  near(state(env).lastBeatOkAt, Date.now(), 'lastBeatOkAt');

  await setState(env, { lastBeatAt: Date.now() - 5 * MIN });
  await env.fireAlarm();
  assert.equal(callsTo(env, BEAT).length, 2);
  await setState(env, { lastBeatAt: Date.now() + HOUR });
  await env.fireAlarm();
  assert.equal(callsTo(env, BEAT).length, 3, 'the PC clock went back');

  const silent = () => new Promise(() => {});
  const waiting = await startWatching({ inboundQueue: [item('a')] }, { [BEAT]: silent, [BATCH]: silent });
  await waiting.fireAlarm();
  assert.equal(callsTo(waiting, BATCH).length, 1);
  assert.equal(callsTo(waiting, BEAT).length, 1, 'it does not wait for the batch');
  assert.equal(await within(waiting.ctx.MBX.sw.runSerial(() => 'free')), 'free', 'the serial queue is free while both wait');

  let answerBeat, freeBeat;
  const turn = await startWatching({}, { [BEAT]: () => new Promise((r) => { answerBeat = r; }) });
  await turn.fireAlarm();
  turn.ctx.MBX.sw.runSerial(() => new Promise((r) => { freeBeat = r; }));
  answerBeat(beatOk());
  await turn.settle();
  try {
    assert.ok(!state(turn).lastBeatOkAt, 'the answer waits for its turn in the queue');
  } finally {
    freeBeat();
  }
  await turn.settle();
  near(state(turn).lastBeatOkAt, Date.now(), 'lastBeatOkAt');

  // 신호가 던지면 삼킨다. 삼키지 않으면 처리되지 않은 거절로 이 시험이 실패한다.
  env.ctx.MBX.sw.server = undefined;
  await setState(env, { lastBeatAt: 0 });
  await env.fireAlarm();
  near(state(env).lastBeatAt, Date.now(), 'lastBeatAt of the try that threw');
});

test('10. the open channels come from the paths of the live inbox tabs', async () => {
  for (const [paths, expected] of [
    [['/latest/inbox/wec', '/latest/inbox/instagram_direct'], ['instagram_direct', 'wec']],
    [['/latest/inbox/all'], ['instagram_direct', 'wec']],
    [['/latest/inbox/instagram_direct/'], ['instagram_direct']],
    [['/latest/inbox/messenger', '/latest/inbox/constructor'], []]
  ]) {
    const env = await start({ settings: baseSettings() }, {});
    for (const [i, path] of paths.entries()) await env.send(heartbeat({ ok: true, path }), env.tabSender(5 + i));
    assert.deepEqual(env.store().tabsSeen.map((t) => t.path), paths, 'the tabs are known');
    const { sw } = env.ctx.MBX;
    // 큐 안에서 불러도 된다.
    assert.deepEqual(await within(sw.runSerial(() => sw.inbound.channelsOpen(Date.now()))), expected, paths.join());
  }
});

test('11. no heartbeat unless this browser sends the alerts, is logged in and is detecting', async () => {
  const beats = async (initial, lastHeartbeat) => {
    const env = await startWatching(initial, { [BEAT]: beatOk }, lastHeartbeat);
    const { lastBeatAt } = state(env);
    await env.fireAlarm();
    const sent = callsTo(env, BEAT).length;
    assert.equal(state(env).lastBeatAt !== lastBeatAt, sent === 1, 'only a try is noted');
    return sent;
  };
  assert.equal(await beats({}), 1, 'all conditions hold');
  for (const [label, initial, lastHeartbeat] of [
    ['Slack off', { settings: SLACK_OFF }],
    ['no webhook address', { settings: baseSettings({ slackWebhookUrl: '' }) }],
    ['no account', { settings: baseSettings({ assetId: ' ' }) }],
    ['logged out', { auth: OUT }],
    ['login expired', { auth: EXPIRED }],
    ['last signal 91 seconds ago', {}, Date.now() - 91000],
    ['last try 4 minutes ago', { inboundState: { lastBeatAt: Date.now() - 4 * MIN } }]
  ]) assert.equal(await beats(initial, lastHeartbeat), 0, label);
});

test('12. the heartbeat answer notes a lost server, and a server that came back ends the wait', async () => {
  const later = Date.now() + HOUR;
  const env = await startWatching({ inboundQueue: [item('a')], inboundState: { attempts: 2, nextTryAt: later, lastOkAt: 5 } }, {});
  async function beat(values, beatRoute, batchRoute) {
    Object.assign(env.routes, { [BEAT]: beatRoute, [BATCH]: batchRoute });
    await setState(env, Object.assign({ lastBeatAt: 0, nextTryAt: later }, values));
    const before = callsTo(env, BEAT).length;
    await env.fireAlarm();
    assert.equal(callsTo(env, BEAT).length, before + 1, 'one heartbeat');
    return state(env);
  }

  let s = await beat({}, unreachable, answer('accepted'));
  assert.equal(s.lastFailCode, 'SERVER_DOWN');
  near(s.lastFailAt, Date.now(), 'lastFailAt');
  near(s.lastBeatAt, Date.now(), 'lastBeatAt');
  assert.equal(s.attempts, 2);
  assert.equal(s.nextTryAt, later);
  assert.equal(s.lastBeatOkAt, undefined);
  assert.equal(callsTo(env, BATCH).length, 0);

  s = await beat({}, beatOk, fail(500, 'INTERNAL'));
  assert.equal(callsTo(env, BATCH).length, 1);
  assert.equal(s.lastFailCode, 'INTERNAL');
  assert.equal(s.attempts, 3);
  assert.equal(s.nextTryAt - s.lastFailAt, 600000);
  assert.equal(s.lastOkAt, 5);
  near(s.lastBeatOkAt, Date.now(), 'lastBeatOkAt');

  for (const code of ['ITEM_RETRY', 'INTERNAL']) {
    s = await beat({ lastFailCode: code }, beatOk, answer('accepted'));
    assert.equal(s.lastFailCode, code);
    assert.equal(s.nextTryAt, later, code);
    assert.equal(callsTo(env, BATCH).length, 1, code);
  }

  s = await beat({ lastFailAt: 1, lastFailCode: 'ITEM_RETRY' }, fail(500, 'INTERNAL'), answer('accepted'));
  assert.equal(s.lastFailAt, 1);
  assert.equal(s.lastFailCode, 'ITEM_RETRY');

  for (const code of ['SERVER_DOWN', 'PERMISSION_OFF']) {
    await env.setLocal({ inboundQueue: [item(code)] });
    s = await beat({ lastFailCode: code }, beatOk, answer('accepted'));
    assert.deepEqual(queueIds(env), [], code);
    assert.equal(s.attempts, 0, code);
    assert.equal(s.lastFailCode, null, code);
    assert.equal(s.nextTryAt, 0, code);
  }
});

// sw/inbound.js 의 모으기 시험: 이름 후보와 배지 이벤트가 대기열과 이름 미확인 기록에 쌓이는 것, 마감, Slack 과의 독립.
// 보내기는 보지 않는다.
const test = require('node:test');
const assert = require('node:assert');
const { makeEnv, OPTIONS_SENDER, fakeJwt, baseSettings, heartbeat, badgeReport, becomeOwner } = require('./swenv.js');

const IN = {
  state: 'in', idToken: fakeJwt({ sub: 'u1' }), refreshToken: 'R1', expiresAt: Date.now() + 3600000,
  email: 'a@clinicbridge.co.kr', name: null, role: 'counselor', updatedAt: 1
};
const EXPIRED = Object.assign({}, IN, { state: 'expired', idToken: '', refreshToken: '', expiresAt: 0 });
const EMPTY_LEDGER = { entries: [], pending: [] };
const CLOSE_AFTER_MS = 125000;

async function start(initial, opts) {
  const env = makeEnv(Object.assign({ settings: baseSettings(), auth: IN }, initial), opts);
  await env.settle();
  return env;
}
const candidate = (o) => Object.assign({
  type: 'LIST_CANDIDATE', asset_id: 'A1', channel: 'wec', sender: 'Emily Carter', preview: 'secret preview', time: '1:59 PM', at: Date.now()
}, o);
const sendCandidate = (env, o) => env.send(candidate(o), env.tabSender(1));
const sendBadge = (env, n, initial) => env.send(badgeReport('A1', n, initial), env.tabSender(5));
const nudge = (env) => env.send({ type: 'GET_QUICK_REPLIES' }, OPTIONS_SENDER);
async function watchBadges(env) {
  await becomeOwner(env, 5);
  await sendBadge(env, 0, true);
}

const queue = (env) => env.store().inboundQueue;
const entries = (env) => env.store().inboundLedger.entries;
const unnamedCounts = (env) => queue(env).filter((it) => it.kind === 'unnamed').map((it) => it.count);
const isInbound = (key) => key.startsWith('inbound');
// 처음 뜰 때 기본값을 넣는 쓰기도 들어 있으므로 from 뒤의 것만 본다.
const inboundWrites = (env, from) => env.writes.slice(from).filter((keys) => keys.some(isInbound));
async function makeDue(env) {
  const ledger = env.store().inboundLedger;
  const closeAt = Date.now();
  await env.setLocal({ inboundLedger: Object.assign({}, ledger, { entries: ledger.entries.map((e) => Object.assign({}, e, { closeAt })) }) });
}

test('1. a browser with Slack off still queues the named inbound, without the preview', async () => {
  const env = await start({ settings: baseSettings({ slackEnabled: false }) });
  // 실제 Chrome 의 randomUUID 는 crypto 에서 떼어 부르면 던진다.
  const { crypto } = env.ctx;
  crypto.randomUUID = function () {
    if (this !== crypto) throw new TypeError('Illegal invocation');
    return 'uuid-1';
  };
  const at = Date.now() - 5000;
  assert.deepEqual(await sendCandidate(env, { sender: '  Emily Carter ', at }), { ok: true });
  assert.equal(queue(env).length, 1);
  const { id, createdAt, ...rest } = queue(env)[0];
  assert.equal(id, 'uuid-1');
  assert.ok(Number.isFinite(createdAt), 'createdAt');
  assert.deepEqual(rest, { kind: 'named', assetId: 'A1', channel: 'wec', name: 'Emily Carter', detectedAt: at });
  assert.ok(!JSON.stringify(env.store()).includes('secret preview'), 'the preview is stored nowhere');
  assert.deepEqual(env.store().inboundLedger, EMPTY_LEDGER);
});

test('2. an expired login still queues; a browser that is logged out writes nothing and Slack goes out as before', async () => {
  const expired = await start({ auth: EXPIRED });
  await watchBadges(expired);
  await sendCandidate(expired);
  await sendBadge(expired, 2);
  assert.equal(queue(expired).length, 1);
  assert.deepEqual(entries(expired).map((e) => e.count), [2]);

  const out = await start({ auth: { state: 'out' } });
  await watchBadges(out);
  await sendCandidate(out);
  await sendBadge(out, 2);
  await nudge(out);
  await out.fireAlarm();
  // 하나뿐인 쓰기는 처음 뜰 때 기본값을 넣은 것이다.
  assert.deepEqual(out.writes.flat().filter(isInbound), ['inboundQueue', 'inboundState', 'inboundLedger']);
  assert.deepEqual(queue(out), []);
  assert.deepEqual(out.store().inboundLedger, EMPTY_LEDGER);
  assert.equal(out.fetches.length, 1);
  assert.equal(out.calls.length, 0);
});

test('3. the same name is queued once per channel', async () => {
  const env = await start({});
  await sendCandidate(env);
  await sendCandidate(env);
  await sendCandidate(env, { channel: 'instagram_direct' });
  assert.deepEqual(queue(env).map((it) => it.channel), ['wec', 'instagram_direct']);
});

test('4. a candidate of another account, with a blank name or of another channel is rejected and not queued', async () => {
  const env = await start({});
  const from = env.writes.length;
  for (const bad of [{ asset_id: 'A2' }, { sender: ' ' }, { channel: 'messenger' }]) {
    assert.deepEqual(await sendCandidate(env, bad), { ok: false, code: 'REJECTED' });
  }
  assert.deepEqual(queue(env), []);
  assert.deepEqual(inboundWrites(env, from), []);
});

test('5. a badge event opens an entry, a name fills it and the rest is queued as unnamed when it is due', async () => {
  // 보낼 때가 아니게 해서 모으기의 쓰기만 본다.
  const env = await start({ inboundState: { nextTryAt: Date.now() + 3600000 } });
  const logs = [];
  env.ctx.console.debug = env.ctx.console.log = (...args) => logs.push(args);
  await watchBadges(env);
  let from = env.writes.length;
  await sendBadge(env, 3);
  assert.equal(entries(env).length, 1);
  const { assetId, channel, count, names, at, closeAt } = entries(env)[0];
  assert.deepEqual({ assetId, channel, count, names }, { assetId: 'A1', channel: 'wec', count: 3, names: [] });
  assert.equal(closeAt - at, CLOSE_AFTER_MS);
  // 인입을 먼저 적고 Slack 대기열에 넣는다.
  const order = () => env.writes.slice(from).flat().filter((k) => isInbound(k) || k === 'slackQueue');
  assert.deepEqual(order().slice(0, 2), ['inboundLedger', 'slackQueue']);

  from = env.writes.length;
  await sendCandidate(env);
  assert.deepEqual(entries(env)[0].names, ['Emily Carter']);
  assert.deepEqual(inboundWrites(env, from), [['inboundQueue', 'inboundState', 'inboundLedger']], 'one save');
  assert.equal(order()[3], 'slackQueue');

  from = env.writes.length;
  await nudge(env);
  assert.deepEqual(inboundWrites(env, from), [], 'nothing is due yet');

  await makeDue(env);
  from = env.writes.length;
  await nudge(env);
  assert.deepEqual(queue(env).map((it) => it.kind), ['named', 'unnamed']);
  assert.deepEqual(unnamedCounts(env), [2]);
  assert.deepEqual(env.store().inboundLedger, EMPTY_LEDGER);
  assert.deepEqual(inboundWrites(env, from), [['inboundQueue', 'inboundLedger']], 'queued and removed in one save');
  assert.doesNotMatch(JSON.stringify(logs), /Emily Carter|secret preview|A1/);

  // 생존 신호로 온 배지에는 계정이 없다. 설정의 계정은 앞뒤 빈칸을 뗀 것을 쓴다.
  const viaHeartbeat = await start({ settings: baseSettings({ assetId: ' A1 ' }) });
  await watchBadges(viaHeartbeat);
  await viaHeartbeat.send(heartbeat({ ok: true, badges: { instagram_direct: 0, wec: 2 } }), viaHeartbeat.tabSender(5));
  assert.deepEqual(entries(viaHeartbeat).map((e) => ({ assetId: e.assetId, count: e.count })), [{ assetId: 'A1', count: 2 }]);
});

test('6. a name already queued today is not queued again but still fills the badge entry', async () => {
  const env = await start({});
  await watchBadges(env);
  await sendCandidate(env);
  await env.setLocal({ inboundLedger: EMPTY_LEDGER });
  await sendBadge(env, 1);
  await sendCandidate(env);
  assert.equal(queue(env).length, 1);
  assert.deepEqual(entries(env).map((e) => e.names), [['Emily Carter']]);
});

test('7. due entries are closed after a message, on the alarm and when the service worker starts', async () => {
  const env = await start({});
  await becomeOwner(env, 5);
  await sendBadge(env, 0, true);
  await sendBadge(env, 4, true);
  assert.deepEqual(unnamedCounts(env), [4], 'counted while away: within the same message');
  await sendBadge(env, 5);
  assert.deepEqual(unnamedCounts(env), [4], 'a new entry waits for names');
  await makeDue(env);
  await env.fireAlarm();
  assert.deepEqual(unnamedCounts(env), [4, 1]);
  assert.deepEqual(env.store().inboundLedger, EMPTY_LEDGER);

  await sendBadge(env, 7);
  await sendCandidate(env);
  assert.deepEqual(entries(env)[0].names, ['Emily Carter']);
  await env.setLocal({ auth: { state: 'out' } });
  await makeDue(env);
  await env.fireAlarm();
  assert.deepEqual(unnamedCounts(env), [4, 1, 1]);
  assert.deepEqual(env.store().inboundLedger, EMPTY_LEDGER);

  const at = Date.now() - 200000;
  const overdue = { id: 'e1', assetId: 'A1', channel: 'wec', count: 2, names: [], at, closeAt: at + CLOSE_AFTER_MS };
  const restarted = await start({ inboundLedger: { entries: [overdue], pending: [] } });
  assert.deepEqual(queue(restarted).map(({ kind, count, detectedAt }) => ({ kind, count, detectedAt })), [{ kind: 'unnamed', count: 2, detectedAt: at }]);
  assert.deepEqual(restarted.store().inboundLedger, EMPTY_LEDGER);
});

test('8. a browser that does not send Slack alerts keeps no ledger and queues names only', async () => {
  for (const off of [{ slackEnabled: false }, { slackWebhookUrl: '' }]) {
    const label = JSON.stringify(off);
    const env = await start({ settings: baseSettings(off) });
    await watchBadges(env);
    await sendBadge(env, 2);
    await sendCandidate(env);
    assert.deepEqual(env.store().inboundLedger, EMPTY_LEDGER, label);
    assert.deepEqual(queue(env).map((it) => it.kind), ['named'], label);
  }
});

test('9. Slack alerts go out even when the inbound code is missing or throws', async () => {
  const throwing = `MBX.sw.inbound = {
    onCandidate() { throw new Error('candidate'); },
    onBadge() { throw new Error('badge'); }
  };`;
  for (const [label, overrideFiles] of [
    ['no inboundq', { 'lib/inboundq.js': null }],
    ['no unnamed', { 'lib/unnamed.js': null }],
    ['no inbound', { 'sw/inbound.js': null }],
    ['throwing inbound', { 'sw/inbound.js': throwing }]
  ]) {
    const env = await start({}, { overrideFiles });
    await watchBadges(env);
    await sendBadge(env, 2);
    assert.deepEqual(env.store().slackQueue.map((it) => it.count), [2], label);
    assert.deepEqual(await sendCandidate(env), { ok: true }, label);
    assert.equal(env.fetches.length, 1, label);
    assert.ok(JSON.stringify(env.fetches[0]).includes('Emily Carter'), label);
  }
});

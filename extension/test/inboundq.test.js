const test = require('node:test');
const assert = require('node:assert/strict');
const Q = require('../lib/inboundq.js').inboundq;

const NOW = Date.parse('2026-12-16T05:00:00.000Z'); // KST 14:00
const HOUR = 3600000;
const KEY_16 = '2026-12-16|A1|wec|Emily Carter';
const KEY_17 = '2026-12-17|A1|wec|Emily Carter';
const NO_SEEN = { date: '', keys: [] };

const at = (hm) => Date.parse('2026-12-16T' + hm + ':00.000Z');
const named = (o) => Object.assign({ kind: 'named', assetId: 'A1', channel: 'wec', name: 'Emily Carter', detectedAt: NOW }, o);
const unnamed = (o) => Object.assign({ kind: 'unnamed', assetId: 'A1', channel: 'wec', count: 2, detectedAt: NOW }, o);
const queued = (id, o) => Object.assign({ id }, named({ name: 'Kim ' + id }), { createdAt: NOW }, o);

// lib 파일은 strict 모드가 아니라서 얼린 객체에 값을 적어도 던지지 않고 무시된다. 그래서 모든 시험이 얼린 입력을 주고 결과의 값까지 본다.
function freeze(v) {
  if (v && typeof v === 'object' && !Object.isFrozen(v)) {
    Object.freeze(v);
    Object.values(v).forEach(freeze);
  }
  return v;
}

const boxOf = (queue, state) => freeze({ queue, state: Object.assign({ seen: NO_SEEN }, state) });
const empty = (state) => boxOf([], state);

function ids() {
  let n = 0;
  return () => 'id-' + (++n);
}

// 항목을 차례로 넣는다. 넣은 시각을 주지 않으면 감지한 때에 넣은 것이다.
function put(box, item, newId, now) {
  return freeze(Q.enqueue(box, freeze(item), now === undefined ? item.detectedAt : now, newId));
}

const answers = (batch, statuses) => freeze(statuses.map((status, i) => ({ id: batch[i].id, status })));

test('1. enqueue stores both kinds and remembers today\'s name', () => {
  const newId = ids();
  const start = empty();
  const box = put(put(start, named(), newId), unnamed(), newId);
  assert.deepEqual(box, {
    queue: [
      { id: 'id-1', kind: 'named', assetId: 'A1', channel: 'wec', name: 'Emily Carter', detectedAt: NOW, createdAt: NOW },
      { id: 'id-2', kind: 'unnamed', assetId: 'A1', channel: 'wec', count: 2, detectedAt: NOW, createdAt: NOW },
    ],
    state: { seen: { date: '2026-12-16', keys: [KEY_16] } },
  });
  assert.deepEqual(start, { queue: [], state: { seen: { date: '', keys: [] } } });
  // createdAt은 넣은 시각이고 감지한 시각이 아니다
  const late = put(empty(), named({ detectedAt: NOW - 5000 }), ids(), NOW);
  assert.equal(late.queue[0].detectedAt, NOW - 5000);
  assert.equal(late.queue[0].createdAt, NOW);
});

test('2. a name already seen today is not queued again, anything else is', () => {
  const newId = ids();
  const one = put(empty(), named(), newId);
  const again = freeze(named({ detectedAt: NOW + 1000 }));
  assert.equal(Q.seenToday(one.state, again, NOW + 1000), true);
  assert.equal(put(one, again, newId), one);

  let box = one;
  for (const o of [{ channel: 'instagram_direct' }, { assetId: 'A2' }, { name: 'Emily Cartes' }]) {
    assert.equal(Q.seenToday(box.state, named(o), NOW), false, JSON.stringify(o));
    box = put(box, named(o), newId);
  }
  assert.deepEqual(box.queue.map((it) => it.id), ['id-1', 'id-2', 'id-3', 'id-4']);
  assert.equal(box.state.seen.keys.length, 4);

  const two = put(put(one, unnamed(), newId), unnamed(), newId);
  assert.equal(two.queue.length, 3);
  assert.equal(Q.seenToday(two.state, unnamed(), NOW), false);
  assert.equal(two.state, one.state);

  const sent = boxOf([], { seen: { date: '2026-12-16', keys: [KEY_16] } });
  assert.equal(put(sent, named(), newId), sent);
});

test('3. the KST day decides what counts as seen, by the server clock when this PC runs ahead', () => {
  const newId = ids();
  const first = put(empty(), named({ detectedAt: at('14:59') }), newId);
  assert.deepEqual(first.state.seen, { date: '2026-12-16', keys: [KEY_16] });
  assert.equal(Q.seenToday(first.state, named({ detectedAt: at('15:01') }), at('15:01')), false);
  const second = put(first, named({ detectedAt: at('15:01') }), newId);
  assert.equal(second.queue.length, 2);
  assert.deepEqual(second.state.seen, { date: '2026-12-17', keys: [KEY_17] });
  // 어제 감지한 것이 늦게 오면 견주지도 적지도 않는다
  assert.equal(Q.seenToday(second.state, named({ detectedAt: at('14:59') }), at('15:02')), false);
  const third = put(second, named({ detectedAt: at('14:59') }), newId, at('15:02'));
  assert.equal(third.queue.length, 3);
  assert.equal(third.queue[2].detectedAt, at('14:59'));
  assert.equal(third.state, second.state);

  const fast = empty({ clockSkewMs: -600000 });
  const before = put(fast, named({ detectedAt: at('15:05') }), newId);
  assert.equal(before.queue.length, 1);
  assert.deepEqual(before.state.seen, { date: '', keys: [] });
  assert.equal(before.state, fast.state);
  const after = put(before, named({ detectedAt: at('15:15') }), newId);
  assert.equal(after.queue.length, 2);
  assert.deepEqual(after.state, { clockSkewMs: -600000, seen: { date: '2026-12-17', keys: [KEY_17] } });
  assert.equal(put(after, named({ detectedAt: at('16:00') }), newId), after);

  const slow = put(empty({ clockSkewMs: 600000 }), named({ detectedAt: at('14:55') }), newId);
  assert.deepEqual(slow.state.seen, { date: '2026-12-16', keys: [KEY_16] });
});

test('4. an unreadable detection time becomes the time of queueing', () => {
  for (const bad of [NaN, 1e300, undefined, 'x']) {
    const box = put(empty(), named({ detectedAt: bad }), ids(), NOW);
    assert.equal(box.queue[0].detectedAt, NOW, String(bad));
    assert.deepEqual(box.state.seen, { date: '2026-12-16', keys: [KEY_16] }, String(bad));
    assert.equal(Q.seenToday(box.state, named({ detectedAt: bad }), NOW), true, String(bad));
    assert.equal(put(box, named({ detectedAt: bad }), ids(), NOW), box, String(bad));
  }
});

test('5. past 2000 items the oldest is dropped and counted', () => {
  assert.equal(Q.INBOUND_QUEUE_MAX, 2000);
  const full = Array.from({ length: 2000 }, (_, i) => queued('q' + i));
  const box = put(boxOf(full, { dropped: 1 }), named(), ids());
  assert.equal(box.queue.length, 2000);
  assert.equal(box.queue[0].id, 'q1');
  assert.equal(box.queue[1999].id, 'id-1');
  assert.equal(box.state.dropped, 2);
  // 한 건이 모자라면 버리지 않는다
  const fits = put(boxOf(full.slice(1), { dropped: 1 }), named(), ids());
  assert.equal(fits.queue[0].id, 'q1');
  assert.equal(fits.state.dropped, 1);
});

test('6. dropExpired drops items past 72 hours and forgets the names of another day', () => {
  assert.equal(Q.INBOUND_TTL_MS, 72 * HOUR);
  const a = queued('a', { createdAt: NOW - 72 * HOUR - 1 });
  const b = queued('b', { createdAt: NOW - 72 * HOUR });
  const c = queued('c');
  const older = queued('older', { createdAt: NOW - 73 * HOUR });
  const box = freeze(Q.dropExpired(boxOf([a, older, b, c], { dropped: 4 }), NOW));
  assert.deepEqual(box, { queue: [b, c], state: { seen: NO_SEEN, dropped: 6 } });
  assert.equal(Q.dropExpired(box, NOW), box);

  const yesterday = boxOf([], { seen: { date: '2026-12-15', keys: ['2026-12-15|A1|wec|Emily Carter'] } });
  const cleared = freeze(Q.dropExpired(yesterday, NOW));
  assert.deepEqual(cleared, { queue: [], state: { seen: { date: '', keys: [] } } });
  assert.equal(cleared.queue, yesterday.queue);
  assert.equal(Q.dropExpired(cleared, NOW), cleared);

  const today = boxOf([c], { seen: { date: '2026-12-16', keys: [KEY_16] } });
  assert.equal(Q.dropExpired(today, NOW), today);
  const bare = freeze({ queue: [], state: {} });
  assert.equal(Q.dropExpired(bare, NOW), bare);

  // 넣은 시각을 읽을 수 없으면 0으로 보아 버린다(끝없이 남지 않는다). dropped도 수가 아니면 0부터 센다
  const broken = Q.dropExpired(boxOf([queued('d', { createdAt: undefined }), c], { dropped: 'x' }), NOW);
  assert.deepEqual(broken, { queue: [c], state: { seen: NO_SEEN, dropped: 1 } });
});

test('7. pickBatch turns the oldest 100 items into request items', () => {
  assert.equal(Q.INBOUND_BATCH_MAX, 100);
  const newId = ids();
  const { queue } = put(put(empty(), named(), newId), unnamed(), newId);
  assert.deepEqual(Q.pickBatch(queue), [
    { id: 'id-1', kind: 'named', assetId: 'A1', channel: 'wec', detectedAt: '2026-12-16T05:00:00.000Z', name: 'Emily Carter' },
    { id: 'id-2', kind: 'unnamed', assetId: 'A1', channel: 'wec', detectedAt: '2026-12-16T05:00:00.000Z', count: 2 },
  ]);
  const many = freeze(Array.from({ length: 101 }, (_, i) => queued('q' + i)));
  assert.deepEqual(Q.pickBatch(many).map((it) => it.id), Array.from({ length: 100 }, (_, i) => 'q' + i));
  assert.deepEqual(Q.pickBatch(freeze([])), []);
  // 시각이 깨진 항목 하나가 던져서 묶음 전체를 막지 않는다
  const broken = freeze([queued('x', { detectedAt: undefined }), queued('y', { detectedAt: 1e300 }), queue[0]]);
  assert.deepEqual(Q.pickBatch(broken).map((it) => it.detectedAt), [
    '1970-01-01T00:00:00.000Z', '1970-01-01T00:00:00.000Z', '2026-12-16T05:00:00.000Z',
  ]);
});

test('8. a fully handled batch leaves by id and resets the waiting', () => {
  const newId = ids();
  const state = {
    attempts: 3, nextTryAt: NOW + 5, lastFailAt: NOW - 1, lastFailCode: 'SERVER_DOWN',
    sentDate: '2026-12-16', sentNamed: 10, sentUnnamed: 5, rejected: 1,
  };
  let box = empty(state);
  for (const item of [named({ name: 'A' }), named({ name: 'B' }), unnamed(), unnamed()]) box = put(box, item, newId);
  const batch = freeze(Q.pickBatch(box.queue));
  const late = put(box, unnamed({ count: 9 }), newId);
  const statuses = ['accepted', 'duplicate', 'accepted', 'rejected'];
  const done = Q.applyResults(late, batch, answers(batch, statuses), NOW + 100);
  assert.deepEqual(done.queue, [{ id: 'id-5', kind: 'unnamed', assetId: 'A1', channel: 'wec', count: 9, detectedAt: NOW, createdAt: NOW }]);
  assert.deepEqual(done.state, {
    seen: late.state.seen,
    attempts: 0, nextTryAt: 0, lastOkAt: NOW + 100, lastFailAt: NOW - 1, lastFailCode: 'SERVER_DOWN',
    sentDate: '2026-12-16', sentNamed: 11, sentUnnamed: 6, rejected: 2,
  });

  // 보내는 사이 앞의 항목이 한도로 버려졌어도 자리로 지우지 않는다. 짝은 순서로 맞추고 답의 id를 보지 않는다
  const shifted = freeze({ queue: late.queue.slice(1), state: late.state });
  const noIds = freeze(statuses.map((status) => ({ id: null, status })));
  assert.deepEqual(Q.applyResults(shifted, batch, noIds, NOW + 100), done);
});

test('9. anything but a final answer keeps the item and counts as a failure', () => {
  const newId = ids();
  let box = empty();
  for (const name of ['A', 'B', 'C']) box = put(box, named({ name }), newId);
  const batch = freeze(Q.pickBatch(box.queue));
  const next = Q.applyResults(box, batch, answers(batch, ['accepted', 'retry', 'weird']), NOW);
  assert.deepEqual(next.queue, box.queue.slice(1));
  assert.equal(next.state.sentNamed, 1);
  assert.equal(next.state.attempts, 1);
  assert.equal(next.state.nextTryAt, NOW + 30000);
  assert.equal(next.state.lastFailCode, 'ITEM_RETRY');
  assert.equal(next.state.lastFailAt, NOW);
  assert.equal('lastOkAt' in next.state, false);

  // 답이 없거나 비어 있는 자리도 남는다
  const holes = Q.applyResults(box, batch, freeze([null, { id: 'id-2' }]), NOW);
  assert.equal(holes.queue, box.queue);
  assert.equal(holes.state.sentNamed, 0);
  assert.equal(holes.state.lastFailCode, 'ITEM_RETRY');
});

test('10. applyFailure waits longer each time, up to an hour, and keeps the queue', () => {
  assert.deepEqual(Q.INBOUND_RETRY_DELAYS_MS, [30000, 120000, 600000, 1800000, 3600000]);
  const start = boxOf([queued('a')], {});
  const waits = [];
  let box = start;
  for (let i = 0; i < 7; i++) {
    box = freeze(Q.applyFailure(box, { code: 'LOGIN_REQUIRED' }, NOW));
    waits.push(box.state.nextTryAt - NOW);
  }
  assert.deepEqual(waits, [30000, 120000, 600000, 1800000, 3600000, 3600000, 3600000]);
  assert.deepEqual(box.state, {
    seen: NO_SEEN, attempts: 7, nextTryAt: NOW + 3600000, lastFailAt: NOW, lastFailCode: 'LOGIN_REQUIRED',
  });
  assert.equal(box.queue, start.queue);

  const limited = (retryAfterSec) => Q.applyFailure(start, { code: 'RATE_LIMITED', retryAfterSec }, NOW).state.nextTryAt;
  assert.equal(limited(90), NOW + 90000);
  assert.equal(limited(5), NOW + 30000);
  assert.equal(limited(1e12), NOW + HOUR);

  // 저장된 횟수가 0 이상의 정수가 아니면 0부터 센다.
  for (const attempts of ['x', -3, 0.5]) {
    const broken = Q.applyFailure(boxOf([], { attempts }), { code: 'SERVER_DOWN' }, NOW).state;
    assert.equal(broken.attempts, 1);
    assert.equal(broken.nextTryAt, NOW + 30000);
  }
});

test('11. the sent counts start over on a new KST day', () => {
  const newId = ids();
  const sendOne = (state) => {
    const box = put(empty(state), named(), newId);
    const batch = Q.pickBatch(box.queue);
    const s = Q.applyResults(box, batch, answers(batch, ['accepted']), NOW).state;
    return [s.sentDate, s.sentNamed, s.sentUnnamed, s.rejected];
  };
  assert.deepEqual(sendOne({ sentDate: '2026-12-15', sentNamed: 4, sentUnnamed: 2, rejected: 3 }), ['2026-12-16', 1, 0, 3]);
  // 처음 보내는 브라우저에는 네 값이 모두 없다
  assert.deepEqual(sendOne({}), ['2026-12-16', 1, 0, 0]);
  assert.deepEqual(sendOne({ sentDate: '2026-12-16', sentNamed: null, sentUnnamed: 'x', rejected: NaN }), ['2026-12-16', 1, 0, 0]);
});

test('12. readInbound falls back to an empty queue and state', () => {
  for (const st of [{}, undefined, { inboundQueue: 'x', inboundState: null }]) {
    assert.deepEqual(Q.readInbound(st), { queue: [], state: {} }, JSON.stringify(st));
  }
  const st = freeze({ inboundQueue: [1], inboundState: { attempts: 2 } });
  const box = Q.readInbound(st);
  assert.deepEqual(box, { queue: [1], state: { attempts: 2 } });
  assert.equal(box.queue, st.inboundQueue);
  assert.equal(box.state, st.inboundState);

  // 빈 저장소에서 읽은 것에 바로 넣을 수 있다
  const first = put(freeze(Q.readInbound({})), named(), ids());
  assert.deepEqual(first.state, { seen: { date: '2026-12-16', keys: [KEY_16] } });
});

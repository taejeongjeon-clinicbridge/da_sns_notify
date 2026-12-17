const test = require('node:test');
const assert = require('node:assert');
const U = require('../lib/unnamed.js').unnamed;

const T = Date.parse('2026-12-16T05:00:00.000Z');
const sec = (n) => T + n * 1000;
const EMPTY = { entries: [], pending: [] };

// 장면 하나. 이름을 적지 않은 후보는 N1, N2 …, 기록의 번호는 e1, e2 … 다. 부를 때마다 받은 ledger 가 그대로인지 본다.
function scene() {
  let ledger = U.readLedger(undefined);
  let names = 0;
  let ids = 0;
  const keep = (fn) => {
    const before = JSON.stringify(ledger);
    const out = fn(ledger);
    assert.equal(JSON.stringify(ledger), before, 'the input ledger must not change');
    return out;
  };
  return {
    get ledger() { return ledger; },
    badge(count, now, over) {
      const ev = Object.assign({ assetId: 'A1', channel: 'wec', count: count, kind: 'new' }, over);
      ledger = keep((l) => U.onBadge(l, ev, now, () => 'e' + (++ids)));
      return this;
    },
    name(now, over) {
      const c = Object.assign({ assetId: 'A1', channel: 'wec', name: 'N' + (++names) }, over);
      ledger = keep((l) => U.onCandidate(l, c, now));
      return this;
    },
    // 마감은 장면을 바꾸지 않는다. 이어서 부르려면 돌려준 ledger 를 본다.
    close(now) { return keep((l) => U.closeDue(l, now)); },
    counts() { return ledger.entries.map((e) => e.names.length); }
  };
}

const item = (count, at) => ({ kind: 'unnamed', assetId: 'A1', channel: 'wec', count: count, detectedAt: at });
const waiting = (name, at) => ({ assetId: 'A1', channel: 'wec', name: name, at: at });

test('1. a badge entry stays open for 125 seconds and then becomes one unnamed item', () => {
  // 부르는 쪽이 이벤트를 통째로 넘겨도 정해진 열쇠만 남고 시각은 now 다
  const s = scene().badge(3, T, { badgeValue: 7, manualHint: true, at: T - 9000 });
  assert.deepEqual(s.ledger, {
    entries: [{ id: 'e1', assetId: 'A1', channel: 'wec', count: 3, names: [], at: T, closeAt: T + 125000 }],
    pending: []
  });
  const early = s.close(T + 124999);
  assert.ok(early.ledger === s.ledger, 'nothing changed, so the same object comes back');
  assert.deepEqual(early.items, []);
  assert.deepEqual(s.close(T + 125000), { ledger: EMPTY, items: [item(3, T)] });
  // 마감이 된 것만 지우고 나머지는 남긴다
  s.badge(2, sec(10));
  const first = s.close(sec(125));
  assert.deepEqual(first.items, [item(3, T)]);
  assert.deepEqual(first.ledger.entries.map((e) => e.id), ['e2']);
});

test('2. the four examples of the product spec', () => {
  // 건수 3, 2분 안에 이름 하나
  assert.deepEqual(scene().badge(3, T).name(sec(60)).close(sec(125)).items, [item(2, T)]);
  // 이름이 먼저 오고 건수 3이 합쳐짐
  const merged = scene().name(T).badge(3, sec(2));
  assert.deepEqual(merged.ledger.pending, []);
  assert.deepEqual(merged.close(sec(127)).items, [item(2, sec(2))]);
  // 자리 비운 사이 4건은 기다리지 않는다
  assert.deepEqual(scene().badge(4, T, { kind: 'away' }).close(T), { ledger: EMPTY, items: [item(4, T)] });
  // 이름만
  assert.deepEqual(scene().name(T).close(sec(300)), { ledger: EMPTY, items: [] });
});

test('3. an entry whose names are all known is removed without an item', () => {
  assert.deepEqual(scene().badge(1, T).name(sec(1)).close(sec(125)), { ledger: EMPTY, items: [] });
});

test('4. names fill the oldest open entry first, and one name counts once per entry', () => {
  const s = scene().badge(1, T).badge(2, sec(10)).name(sec(20)).name(sec(21));
  assert.deepEqual(s.counts(), [1, 1]);
  s.name(sec(22)).name(sec(23));
  assert.deepEqual(s.counts(), [1, 2]);
  assert.equal(s.ledger.pending.length, 1);

  const emily = scene().badge(3, T);
  [1, 2, 3].forEach((n) => emily.name(sec(n), { name: 'Emily' }));
  assert.deepEqual(emily.ledger.entries[0].names, ['Emily']);
  assert.deepEqual(emily.ledger.pending, [waiting('Emily', sec(3))]);
  assert.deepEqual(emily.close(sec(125)).items, [item(2, T)]);
  // 그 고객이 또 써서 배지가 다시 오른 경우
  emily.badge(2, sec(4));
  assert.deepEqual(emily.ledger.entries.map((e) => e.names), [['Emily'], ['Emily']]);
});

test('5. a closed entry, another channel, another account and an away entry take no name', () => {
  assert.deepEqual(scene().badge(1, T).name(sec(125)).counts(), [0]);
  assert.deepEqual(scene().badge(1, T).name(sec(1), { channel: 'instagram_direct' }).counts(), [0]);
  assert.deepEqual(scene().badge(1, T).name(sec(1), { assetId: 'A2' }).counts(), [0]);
  assert.deepEqual(scene().badge(1, T, { kind: 'away' }).name(T).counts(), [0]);
  // 마감 1ms 전까지는 받는다
  assert.deepEqual(scene().badge(1, T).name(T + 124999).counts(), [1]);
});

test('6. a name that came first waits five seconds for its badge', () => {
  assert.deepEqual(scene().name(T).ledger, { entries: [], pending: [waiting('N1', T)] });
  assert.deepEqual(scene().name(T).badge(1, sec(5)).counts(), [1]);
  const late = scene().name(T).badge(1, sec(5) + 1);
  assert.deepEqual(late.counts(), [0]);
  assert.deepEqual(late.ledger.pending, []);
  // 다른 이름이 올 때도, 마감을 볼 때도 지난 것을 버린다
  assert.deepEqual(scene().name(T).name(sec(5) + 1).ledger.pending, [waiting('N2', sec(5) + 1)]);
  const ig = { channel: 'instagram_direct' };
  assert.deepEqual(scene().name(T).badge(1, sec(1), ig).name(sec(5) + 1, ig).ledger.pending, []);
  assert.deepEqual(scene().name(T).badge(1, sec(5) + 1, ig).ledger.pending, []);
  const held = scene().name(T);
  assert.ok(held.close(sec(5)).ledger === held.ledger);
  assert.deepEqual(held.close(sec(5) + 1), { ledger: EMPTY, items: [] });

  assert.deepEqual(scene().name(T).badge(1, sec(1), ig).counts(), [0]);
  assert.deepEqual(scene().name(T).badge(1, sec(1), { assetId: 'A2' }).counts(), [0]);
  const away = scene().name(T).badge(1, sec(1), { kind: 'away' });
  assert.deepEqual(away.counts(), [0]);
  assert.deepEqual(away.ledger.pending, [waiting('N1', T)]);

  // 이름이 같아도 계정이나 채널이 다르면 다른 고객이다
  const apart = scene().name(T, { name: 'Emily' }).name(T, { name: 'Emily', assetId: 'A2' })
    .name(T, { name: 'Emily', channel: 'instagram_direct' });
  assert.equal(apart.ledger.pending.length, 3);

  const both = scene().name(T).name(sec(1)).badge(3, sec(2));
  assert.deepEqual(both.ledger.entries[0].names, ['N1', 'N2']);
  assert.deepEqual(both.ledger.pending, []);
  const one = scene().name(T).name(sec(1)).badge(1, sec(2));
  assert.deepEqual(one.ledger.entries[0].names, ['N1']);
  assert.deepEqual(one.ledger.pending, [waiting('N2', sec(1))]);
});

test('7. a count over 500 is split, and a missing or broken ledger reads as empty', () => {
  const split = (count) => scene().badge(count, T, { kind: 'away' }).close(T).items;
  assert.deepEqual(split(900), [item(500, T), item(400, T)]);
  assert.deepEqual(split(500), [item(500, T)]);
  assert.deepEqual(split(1001), [item(500, T), item(500, T), item(1, T)]);

  assert.deepEqual(U.readLedger(undefined), EMPTY);
  assert.deepEqual(U.readLedger({ entries: 'x' }), EMPTY);
  assert.deepEqual(U.readLedger({ entries: [1], pending: [2] }), EMPTY);
  const entry = scene().badge(1, T).ledger.entries[0];
  const pending = waiting('N1', T);
  assert.deepEqual(U.readLedger({
    entries: [null, undefined, { ...entry, names: 'N1' }, { closeAt: T }, entry],
    pending: [null, undefined, pending]
  }), { entries: [entry], pending: [pending] });
});

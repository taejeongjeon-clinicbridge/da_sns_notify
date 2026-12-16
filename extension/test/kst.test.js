const test = require('node:test');
const assert = require('node:assert');
const K = require('../lib/kst.js');

const at = (iso) => Date.parse(iso);

test('kstDateOf turns over at 15:00 UTC', () => {
  assert.equal(K.kstDateOf(at('2026-12-15T14:59:00.000Z')), '2026-12-15');
  assert.equal(K.kstDateOf(at('2026-12-15T15:00:00.000Z')), '2026-12-16');
  assert.equal(K.kstDateOf(at('2026-12-15T15:01:00.000Z')), '2026-12-16');
});

test('kstDateOf crosses the year end and a leap day', () => {
  assert.equal(K.kstDateOf(at('2026-12-31T15:00:00.000Z')), '2027-01-01');
  assert.equal(K.kstDateOf(at('2028-02-28T15:00:00.000Z')), '2028-02-29');
});

test('kstWallToMs reads a KST wall time', () => {
  assert.equal(K.kstWallToMs('2026-12-16T14:00'), at('2026-12-16T05:00:00.000Z'));
  assert.equal(K.kstWallToMs('2026-12-16T00:30'), at('2026-12-15T15:30:00.000Z'));
});

test('kstWallToMs returns null for a wrong shape or a time that does not exist', () => {
  for (const bad of ['2026-12-16T24:00', '2026-12-16T10:60', '2026-12-16 14:00', '2026-12-16T14:00:00', '2026-02-30T10:00', '0026-12-16T14:00', '', undefined]) {
    assert.strictEqual(K.kstWallToMs(bad), null, String(bad));
  }
});

test('msToKstWall is the inverse of kstWallToMs', () => {
  assert.equal(K.msToKstWall(at('2026-12-16T05:00:00.000Z')), '2026-12-16T14:00');
  for (const w of ['2026-01-01T00:00', '2026-12-31T23:59', '2028-02-29T12:30']) {
    assert.equal(K.msToKstWall(K.kstWallToMs(w)), w);
  }
});

test('kstMdHm and kstHm format short labels', () => {
  assert.equal(K.kstMdHm(at('2026-12-15T00:12:00.000Z')), '12/15 09:12');
  assert.equal(K.kstMdHm(at('2026-01-03T01:30:00.000Z')), '1/3 10:30');
  assert.equal(K.kstHm(at('2026-12-15T00:12:00.000Z')), '09:12');
  assert.equal(K.kstHm(at('2026-12-15T15:05:00.000Z')), '00:05');
});

test('the text functions return an empty string for a time that is not a finite number', () => {
  assert.strictEqual(K.kstDateOf(NaN), '');
  assert.strictEqual(K.msToKstWall(undefined), '');
  assert.strictEqual(K.kstMdHm(Infinity), '');
  assert.strictEqual(K.kstHm('x'), '');
  assert.strictEqual(K.kstDateOf(Number.MAX_VALUE), '');
});

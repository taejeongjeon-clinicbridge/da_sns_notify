const test = require('node:test');
const assert = require('node:assert/strict');
const { priceEditor: price } = require('../lib/price-editor.js');

test('item snapshots retain event identity and distinguish an empty amount from zero', () => {
  const row = price.createItem({ name: '토닝', price: 80000, id: 'event', eventMonth: '2026-12' });
  const draft = price.copyItems([row]);
  draft[0].unitPrice = '0';
  draft[0].qty = '999';
  assert.equal(row.unitPrice, 80000);
  assert.equal(price.prepareItems(draft).total, 0);
  assert.deepEqual(price.prepareItems(draft).items[0], { ...row, unitPrice: 0, qty: 999 });
  assert.equal(price.prepareItems([]).total, null);
});

test('integer limits apply to signed prices and quantities, and item rows stop at 50', () => {
  const custom = { ...price.createItem(), name: ' 현장 할인 ', unitPrice: '-1000000000', qty: '999' };
  assert.equal(price.prepareItems([custom]).items[0].name, '현장 할인');
  assert.equal(price.prepareItems([custom]).total, -999_000_000_000);
  for (const unitPrice of ['1000000001', '-1000000001', '', '1.5', '1e2']) {
    assert.match(price.prepareItems([{ ...custom, unitPrice }]).error, /단가/);
  }
  for (const qty of ['', '0', '1000', '1.5']) {
    assert.match(price.prepareItems([{ ...custom, qty }]).error, /수량/);
  }
  assert.equal(price.prepareItems(Array(50).fill(custom)).items.length, 50);
  assert.match(price.prepareItems(Array(51).fill(custom)).error, /50줄/);
});

test('a matching event supersedes the common price while other months stay out', () => {
  const common = { name: '토닝', eventMonth: null };
  const december = { name: '토닝', eventMonth: '2026-12' };
  const january = { name: '필링', eventMonth: '2027-01' };
  assert.deepEqual(price.applicablePrices([december, common, january], '2026-12'), [december]);
  assert.deepEqual(price.applicablePrices([december, common, january], '2026-11'), [common]);
});

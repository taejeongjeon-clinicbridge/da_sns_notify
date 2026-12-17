import { describe, expect, it } from 'vitest';
import { amountOf } from './amount';
import type { Item } from './schemas/reservation';

const ITEM: Item = {
  name: '시술',
  unitPrice: 150_000,
  qty: 2,
  eventMonth: null,
  custom: true,
  priceItemId: null,
};

describe('amountOf', () => {
  it('1. 수량을 곱한 뒤 할인 금액까지 합한다', () => {
    expect(amountOf([ITEM, { ...ITEM, name: '할인', unitPrice: -30_000, qty: 1 }])).toBe(270_000);
  });

  it('2. 시술이 없으면 null, 무료 시술이 있으면 0을 돌려준다', () => {
    expect(amountOf([])).toBeNull();
    expect(amountOf([{ ...ITEM, unitPrice: 0 }])).toBe(0);
  });
});

import { describe, expect, it } from 'vitest';
import type { BookingInput } from './booking';
import { bookingMonthOf, matchItems, selectPriceRows } from './price-match';
import type { PriceItem } from './schemas/price';

const MONTH = '2026-12';
const TODAY = '2026-11-30';

function price(id: string, name: string, fields: Partial<PriceItem> = {}): PriceItem {
  return { id, name, price: 1_000, keywords: [], eventMonth: null, updatedAt: '2026-12-01T00:00:00Z', ...fields };
}

describe('가격표 매칭', () => {
  const common = price('regular', 'Laser', { keywords: ['IPL'] });
  const event = price('event', 'Laser', { price: 700, eventMonth: MONTH });
  const january = price('january', 'Peeling', { eventMonth: '2027-01' });

  it('이번 달 이벤트 가격에 공통 찾는 말을 이어 쓰고 한 줄만 반환한다', () => {
    expect(matchItems('ipl 또는 LASER', [event, common, january], MONTH)).toEqual([
      { name: 'Laser', unitPrice: 700, qty: 1, eventMonth: MONTH, custom: false, priceItemId: 'event' },
    ]);
    expect(event.keywords).toEqual([]);
  });

  it('이벤트 찾는 말이 있으면 그 말로 찾는다', () => {
    const prices = [common, { ...event, keywords: ['Glow'] }];
    expect(matchItems('IPL', prices, MONTH)).toEqual([]);
    expect(matchItems('glow', prices, MONTH).map((item) => item.priceItemId)).toEqual(['event']);
  });

  it('다른 달 이벤트를 제외하고 공통 가격을 선택한다', () => {
    expect(selectPriceRows([event, common, january], '2026-11')).toEqual([common]);
    expect(matchItems('Laser와 Peeling', [event, common, january], MONTH).map((item) => item.name))
      .toEqual(['Laser']);
    expect(matchItems('  ', [common], MONTH)).toEqual([]);
  });

  it('이름 순으로 정렬해 최대 50줄을 반환한다', () => {
    const prices = Array.from({ length: 51 }, (_, index) => {
      const name = String(index).padStart(2, '0');
      return price(name, name, { keywords: ['희망'] });
    });
    const expected = prices.slice(0, 50).map((item) => item.name);
    expect(matchItems('희망', [...prices].reverse(), MONTH).map((item) => item.name)).toEqual(expected);
  });
});

describe('가격을 적용할 예약 월', () => {
  const input: BookingInput = {
    status: 'reviewing',
    visitDate: null,
    confirmedAt: null,
    preferred1Date: null,
  };

  it.each([
    ['2026-12-31T14:59:59.999Z', '2026-12'],
    ['2026-12-31T15:00:00.000Z', '2027-01'],
  ])('확정 시각 %s의 한국 기준 월은 %s이다', (confirmedAt, month) => {
    expect(bookingMonthOf({ ...input, confirmedAt, preferred1Date: TODAY }, TODAY)).toBe(month);
  });

  it('방문 완료일, 첫 희망일, 한국 기준 오늘을 예약 상태에 맞게 쓴다', () => {
    expect(bookingMonthOf({
      ...input,
      status: 'visited',
      visitDate: '2026-10-03',
      confirmedAt: '2026-12-31T15:00Z',
    }, TODAY)).toBe('2026-10');
    expect(bookingMonthOf({ ...input, preferred1Date: '2027-02-01' }, TODAY)).toBe('2027-02');
    expect(bookingMonthOf(input, TODAY)).toBe('2026-11');
  });
});

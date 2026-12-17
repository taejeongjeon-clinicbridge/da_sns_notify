import { describe, expect, it } from 'vitest';
import { byChannel, byDemographic, byNationality, byProcedure } from './breakdowns';
import { cards, type AnalyticsFilter, type AnalyticsInput, type AnalyticsRow } from './metrics';
import type { Item } from './schemas/reservation';

const DAY = '2026-12-16';
const EARLIER = '2026-12-01';
const FILTER: AnalyticsFilter = { from: DAY, to: DAY, channel: 'all', basis: 'visit' };

function row(id: string, change: Partial<AnalyticsRow> = {}): AnalyticsRow {
  return {
    id, channel: 'wec', status: 'visited',
    registeredDate: DAY, visitDate: DAY, amount: null, items: [],
    nationality: '', gender: 'unknown', birthDate: null, interpreterRequired: 'unknown',
    cancelReason: null, everConfirmed: true, everVisited: true,
    ...change,
  };
}

function input(reservations: AnalyticsRow[]): AnalyticsInput {
  return { reservations, cells: [], unnamed: [], beats: [] };
}

function item(name: string, unitPrice: number, change: Partial<Item> = {}): Item {
  return { name, unitPrice, qty: 1, custom: false, eventMonth: null, priceItemId: null, ...change };
}

describe('byNationality', () => {
  it('실제 국적이 10개일 때 모름을 별도로 두고 나머지 국적의 객단가를 합산 후 계산한다', () => {
    const topEight = Array.from({ length: 8 }, (_, i) => [
      row(`${i}-a`, { nationality: `나라 ${i}`, amount: 100 }),
      row(`${i}-b`, { nationality: `나라 ${i}` }),
    ]).flat();
    const nine = [
      ...topEight,
      row('unknown', { nationality: ' ', amount: 0 }),
      row('ninth', { nationality: '아홉째', amount: 300, interpreterRequired: 'yes' }),
      row('old', { nationality: '아홉째', registeredDate: EARLIER, amount: 900, interpreterRequired: 'yes' }),
    ];
    expect(byNationality(input(nine), FILTER).slice(-2)).toEqual([
      { label: '아홉째', registered: 1, share: 1 / 18, interpreterRequired: 1, visited: 2, revenue: '1200', averageTicket: '600' },
      { label: '모름', registered: 1, share: 1 / 18, interpreterRequired: 0, visited: 1, revenue: '0', averageTicket: null },
    ]);

    const data = input([...nine, row('tenth', { nationality: '열째', amount: 1800 })]);
    const grouped = byNationality(data, FILTER);
    expect(grouped.slice(0, 8).map(({ label }) => label)).toEqual(topEight.filter((_, i) => i % 2 === 0).map((r) => r.nationality));
    expect(grouped.at(-2)).toEqual({
      label: '그 외 2개국', registered: 2, share: 2 / 19, interpreterRequired: 1,
      visited: 3, revenue: '3000', averageTicket: '1000',
    });
    expect(grouped.at(-1)?.label).toBe('모름');
    expect(grouped.reduce((sum, r) => sum + r.registered, 0)).toBe(cards(data, FILTER).registered);
    expect(grouped.reduce((sum, r) => sum + r.visited, 0)).toBe(cards(data, FILTER).visited);
    expect(grouped.reduce((sum, r) => sum + BigInt(r.revenue), 0n).toString()).toBe(cards(data, FILTER).revenue);
  });
});

describe('byProcedure', () => {
  it('저장된 시술 단가를 사용하고 예약마다 같은 시술은 한 번, 이벤트는 줄마다 센다', () => {
    const p = '스킨 케어';
    const data = input([
      row('a', { amount: 390, items: [
        item(p, 100, { qty: 2, eventMonth: '2026-12', priceItemId: 'price-a' }),
        item(p, 150, { eventMonth: '2026-11', priceItemId: 'price-b' }),
        item('추가 할인', -10, { custom: true }),
        item('현장 추가', 50, { custom: true }),
        item('현장 추가 시술', 0, { custom: true }),
      ] }),
      row('b', { amount: 250, items: [
        item(p, 200, { priceItemId: 'price-a' }),
        item('기타 시술', 50, { custom: true }),
        item('무료 시술', 0),
      ] }),
      row('cancelled', { status: 'cancelled', amount: 700, items: [item('취소한 시술', 700)] }),
    ]);
    const procedure = byProcedure(data, FILTER);
    expect(procedure.totalRevenue).toBe(cards(data, FILTER).revenue);
    expect(procedure.rows[0]).toEqual({
      label: p, kind: 'catalog', reservations: 2, quantity: 4, revenue: '550',
      share: 550 / 640, averageUnitPrice: '138', eventCount: 2,
    });
    expect(procedure.rows[1]).toMatchObject({ kind: 'catalog', label: '무료 시술', revenue: '0', averageUnitPrice: '0' });
    expect(procedure.rows.slice(2).map(({ kind }) => kind).sort()).toEqual(['addition', 'discount', 'manual']);
    expect(procedure.rows.filter(({ kind }) => kind !== 'catalog')).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: 'discount', revenue: '-10', share: -10 / 640, quantity: null, averageUnitPrice: null }),
      expect.objectContaining({ kind: 'addition', reservations: 1, revenue: '50', quantity: null, averageUnitPrice: null }),
      expect.objectContaining({ kind: 'manual', revenue: '50', quantity: null, averageUnitPrice: null }),
    ]));
  });

  it('순매출이 0 이하인 경우 비중을 표시하지 않는다', () => {
    const { rows, totalRevenue } = byProcedure(input([
      row('a', { amount: -5, items: [item('할인', -5, { custom: true }), item('0원', 0)] }),
    ]), FILTER);
    expect(totalRevenue).toBe('-5');
    expect(rows.map(({ share }) => share)).toEqual([null, null]);
  });
});

describe('byChannel', () => {
  it('선택과 상관없이 3행을 표시하고 인입당 매출은 등록일로 계산한다', () => {
    const data = input([
      row('ig', { channel: 'instagram_direct', registeredDate: EARLIER, amount: 90 }),
      row('wa-visit', { registeredDate: EARLIER, amount: 130 }),
      row('wa-registered', { visitDate: '2026-12-17', amount: 200 }),
    ]);
    data.cells = [{ date: DAY, hour: 9, channel: 'wec', count: 2 }];
    expect(byChannel(data, { ...FILTER, channel: 'wec' })).toEqual([
      { channel: 'instagram_direct', inbound: 0, registered: 0, bookingRate: null, visited: 1,
        revenue: '90', averageTicket: '90', revenuePerInbound: null },
      { channel: 'wec', inbound: 2, registered: 1, bookingRate: 0.5, visited: 1,
        revenue: '130', averageTicket: '130', revenuePerInbound: '100' },
      { channel: 'all', inbound: 2, registered: 1, bookingRate: 0.5, visited: 2,
        revenue: '220', averageTicket: '110', revenuePerInbound: '100' },
    ]);
  });
});

describe('byDemographic', () => {
  it('오늘 기준 만 나이 경계와 미래·미입력 생일을 구분하고 전체 등록·실적을 보존한다', () => {
    const data = input([
      row('29', { birthDate: '1996-12-17', gender: 'male', amount: 100 }),
      row('30', { birthDate: '1996-12-16', gender: 'female', amount: 200 }),
      row('39', { birthDate: '1986-12-17', gender: 'female', amount: 300, registeredDate: EARLIER }),
      row('40', { birthDate: '1986-12-16', gender: 'male', amount: 400 }),
      row('49', { birthDate: '1976-12-17', amount: 500 }),
      row('50', { birthDate: '1976-12-16', amount: 600 }),
      row('future', { birthDate: '2026-12-17', amount: 700 }),
      row('missing', { amount: 0 }),
    ]);
    const { gender, age } = byDemographic(data, FILTER, DAY);
    expect(gender.map(({ label, registered }) => [label, registered])).toEqual([['여', 1], ['남', 2], ['모름', 4]]);
    expect(age.map(({ label, registered, visited }) => [label, registered, visited])).toEqual([
      ['20대 이하', 1, 1], ['30대', 1, 2], ['40대', 2, 2], ['50대 이상', 1, 1], ['모름', 2, 2],
    ]);
    const expected = cards(data, FILTER);
    for (const rows of [gender, age]) {
      expect(rows.reduce((sum, r) => sum + r.registered, 0)).toBe(expected.registered);
      expect(rows.reduce((sum, r) => sum + r.visited, 0)).toBe(expected.visited);
      expect(rows.reduce((sum, r) => sum + BigInt(r.revenue), 0n).toString()).toBe(expected.revenue);
      expect(rows.reduce((sum, r) => sum + (r.share ?? 0), 0)).toBeCloseTo(1);
    }
  });
});

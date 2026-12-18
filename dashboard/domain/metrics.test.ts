import { describe, expect, it } from 'vitest';
import {
  cards, deltas, funnel, hasAnalyticsData,
  type AnalyticsFilter, type AnalyticsInput, type AnalyticsRow,
} from './metrics';

const DAY = '2026-12-16';
const PREVIOUS = '2026-12-15';
const FILTER: AnalyticsFilter = { from: DAY, to: DAY, channel: 'all', basis: 'registered' };

function row(id: string, change: Partial<AnalyticsRow> = {}): AnalyticsRow {
  return {
    id, channel: 'wec', status: 'reviewing',
    registeredDate: DAY, visitDate: null, amount: null, items: [],
    nationality: '', gender: 'unknown', birthDate: null, interpreterRequired: 'unknown',
    cancelReason: null, everConfirmed: false, everVisited: false,
    ...change,
  };
}

function input(change: Partial<AnalyticsInput> = {}): AnalyticsInput {
  return { reservations: [], cells: [], unnamed: [], beats: [], ...change };
}

describe('cards', () => {
  it('기준일 변경은 실적에만 적용하고 다른 날짜·채널의 인입은 제외한다', () => {
    const data = input({
      cells: [
        { date: DAY, hour: 8, channel: 'wec', count: 1 },
        { date: DAY, hour: 9, channel: 'instagram_direct', count: 10 },
        { date: PREVIOUS, hour: 8, channel: 'wec', count: 5 },
      ],
      unnamed: [{ date: DAY, channel: 'wec', count: 2 }],
      reservations: [
        row('confirmed', { status: 'confirmed', amount: 2000 }),
        row('zero', { status: 'visited', visitDate: DAY, amount: 0 }),
        row('missing', { status: 'visited', visitDate: DAY }),
        row('discounted', { status: 'visited', visitDate: DAY, amount: 899 }),
        row('discount', { status: 'visited', visitDate: DAY, amount: -100 }),
        row('old-registration', { status: 'visited', registeredDate: PREVIOUS, visitDate: DAY, amount: 3000 }),
        row('late-visit', { status: 'visited', visitDate: '2026-12-17', amount: 1000 }),
        row('cancelled', { status: 'cancelled', visitDate: DAY, amount: 5000, cancelReason: 'no_show' }),
        row('other-channel', { channel: 'instagram_direct', status: 'visited', visitDate: DAY, amount: 3000 }),
      ],
    });
    const filter = { ...FILTER, channel: 'wec' as const };
    const registered = cards(data, filter);
    expect(registered).toEqual({
      inbound: 1, instagram: 0, whatsapp: 1, registered: 7, bookingRate: 7,
      revenueOccurred: 3, revenueOccurrenceRate: 3, confirmed: 1,
      visited: 5, paidVisits: 2, revenue: '1799', averageTicket: '900',
    });
    expect(cards(data, { ...filter, basis: 'visit' })).toEqual({
      ...registered, confirmed: 0, revenue: '3799', averageTicket: '1900',
    });
  });

  it('안전한 정수 범위보다 큰 합계에는 마지막 1원까지 담는다', () => {
    const amount = 8_000_000_000_000_000;
    const data = input({ reservations: [
      row('a', { status: 'visited', visitDate: DAY, amount }),
      row('b', { status: 'visited', visitDate: DAY, amount }),
      row('c', { status: 'visited', visitDate: DAY, amount: 1 }),
    ] });
    expect(cards(data, FILTER)).toMatchObject({
      revenue: '16000000000000001', averageTicket: '5333333333333334', bookingRate: null,
    });
    expect(cards(input(), FILTER)).toMatchObject({
      revenue: '0', averageTicket: null, bookingRate: null, revenueOccurrenceRate: null,
    });
  });
});

describe('deltas', () => {
  const previousRange = { from: PREVIOUS, to: PREVIOUS };
  const visitFilter = { ...FILTER, basis: 'visit' as const };

  it('예약률은 %p로 비교하고 방문일 실적은 객단가를 반올림하기 전의 값으로 비교한다', () => {
    const previous = input({
      cells: [{ date: PREVIOUS, hour: 12, channel: 'wec', count: 4 }],
      reservations: [
        row('c', { status: 'visited', registeredDate: PREVIOUS, visitDate: PREVIOUS, amount: 1 }),
        row('d', { status: 'visited', registeredDate: PREVIOUS, visitDate: PREVIOUS, amount: 2 }),
      ],
    });
    const current = input({
      cells: [{ date: DAY, hour: 12, channel: 'wec', count: 4 }],
      reservations: [row('a', { status: 'visited', visitDate: DAY, amount: 2 })],
    });
    const result = deltas(current, previous, visitFilter, previousRange);
    expect(result.bookingRate).toEqual({ kind: 'percentagePoint', value: -25, previousValue: 0.5 });
    expect(result.visited).toEqual({ kind: 'percent', value: -50, previousValue: 2 });
    expect(result.revenue).toMatchObject({ kind: 'percent', previousValue: '3' });
    expect(result.revenue?.value).toBeCloseTo(-100 / 3);
    expect(result.averageTicket).toMatchObject({ kind: 'percent', previousValue: '2' });
    expect(result.averageTicket?.value).toBeCloseTo(100 / 3);
    expect(deltas(current, previous, FILTER, previousRange)).toMatchObject({
      bookingRate: result.bookingRate, visited: null, revenue: null, averageTicket: null,
    });
  });

  it('전기 0과 비율 분모 0을 숨기고 전기에 값이 있을 때 현재 0은 비교에 포함한다', () => {
    const previous = input({
      reservations: [row('a', { registeredDate: PREVIOUS, status: 'visited', visitDate: PREVIOUS, amount: 0 })],
    });
    expect(deltas(input(), previous, visitFilter, previousRange)).toEqual({
      inbound: null, bookingRate: null, revenue: null, averageTicket: null,
      registered: { kind: 'percent', value: -100, previousValue: 1 },
      visited: { kind: 'percent', value: -100, previousValue: 1 },
      confirmedOrVisited: { kind: 'percent', value: -100, previousValue: 1 },
    });
  });

  it('전기 양쪽 여유 구간의 감지 신호와 다른 채널의 자료를 전기 자료에서 뺀다', () => {
    const filter = { ...visitFilter, ...previousRange, channel: 'wec' as const };
    const data = input({
      cells: [{ date: PREVIOUS, hour: 9, channel: 'instagram_direct', count: 1 }],
      beats: [new Date('2026-12-14T14:59:59Z'), new Date('2026-12-15T15:00:00Z')],
    });
    expect(hasAnalyticsData(data, filter)).toBe(false);
    expect(hasAnalyticsData({ ...data, beats: [new Date('2026-12-14T15:00:00Z')] }, filter)).toBe(true);
    expect(hasAnalyticsData({ ...data, reservations: [
      row('old', { registeredDate: '2026-12-01', visitDate: PREVIOUS, status: 'visited' }),
    ] }, filter)).toBe(true);
    expect(hasAnalyticsData({ ...data, unnamed: [{ date: PREVIOUS, channel: 'wec', count: 1 }] }, filter)).toBe(true);
  });
});

it('방문일 기준 합계는 기간 내 확정 예약과 방문완료를 포함하며 매출은 방문완료만 센다', () => {
  const data = input({ reservations: [
    row('booked', { status: 'confirmed', registeredDate: PREVIOUS, visitDate: DAY, amount: 500 }),
    row('visited', { status: 'visited', visitDate: DAY, amount: 300 }),
    row('outside', { status: 'confirmed', visitDate: PREVIOUS }),
    row('cancelled', { status: 'cancelled', visitDate: DAY }),
  ] });
  const filter = { ...FILTER, basis: 'visit' as const };
  expect(cards(data, filter)).toMatchObject({ confirmed: 1, visited: 1, revenue: '300', averageTicket: '300' });
  expect(deltas(data, data, filter, { from: PREVIOUS, to: PREVIOUS }).confirmedOrVisited)
    .toEqual({ kind: 'percent', value: 100, previousValue: 1 });
});

describe('funnel', () => {
  it('등록일 기준으로 현재 상태는 하나씩 세고 이력은 취소 전 단계도 포함한다', () => {
    const data = input({ reservations: [
      row('reviewing', {}),
      row('confirmed', { status: 'confirmed', everConfirmed: true }),
      row('visited', { status: 'visited', visitDate: DAY, everConfirmed: true, everVisited: true }),
      row('no-show', { status: 'cancelled', cancelReason: 'no_show', everConfirmed: true, everVisited: true }),
      row('older', { registeredDate: PREVIOUS, status: 'visited', visitDate: DAY, everConfirmed: true, everVisited: true }),
    ] });
    const filter = { ...FILTER, basis: 'visit' as const };
    expect(funnel(data, filter, 'current')).toEqual([
      { key: 'inbound', count: 0, denominator: null, rate: null },
      { key: 'reviewing', count: 1, denominator: 'registered', rate: 0.25 },
      { key: 'confirmed', count: 1, denominator: 'registered', rate: 0.25 },
      { key: 'visited', count: 1, denominator: 'registered', rate: 0.25 },
      { key: 'cancelled', count: 1, denominator: 'registered', rate: 0.25 },
    ]);
    expect(funnel(data, filter, 'reached').map(step => step.count)).toEqual([0, 1, 3, 2, 1]);
    expect(funnel(input(), FILTER, 'current').map(({ rate }) => rate)).toEqual([null, null, null, null, null]);
  });
});

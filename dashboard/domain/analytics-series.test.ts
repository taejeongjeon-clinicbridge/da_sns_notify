import { describe, expect, it } from 'vitest';
import { analyticsHeatmap, analyticsRanges, analyticsSeries } from './analytics-series';
import { kstDateOf, kstWallToInstant } from './kst';
import type { AnalyticsFilter, AnalyticsInput, AnalyticsRow } from './metrics';
import { analyticsQuerySchema } from './schemas/analytics';

const empty: AnalyticsInput = { reservations: [], cells: [], unnamed: [], beats: [] };
const filter: AnalyticsFilter = { from: '2026-11-30', to: '2026-12-07', channel: 'all', basis: 'visit' };
const query = (raw: object) => analyticsQuerySchema.parse(raw);

describe('분석 기간', () => {
  it('KST 자정에 오늘과 전기 경계를 변경한다', () => {
    const options = query({ preset: 'last7' });
    const before = kstDateOf(new Date('2026-12-06T14:59:59Z'));
    const after = kstDateOf(new Date('2026-12-06T15:00:00Z'));
    expect(analyticsRanges(options, before)).toEqual({
      range: { from: '2026-11-30', to: '2026-12-06', dayCount: 7 },
      previous: { from: '2026-11-23', to: '2026-11-29', dayCount: 7 },
    });
    expect(analyticsRanges(options, after).range).toEqual({ from: '2026-12-01', to: '2026-12-07', dayCount: 7 });
  });

  it('역순·윤일·미래·지난달 말일·지원 연도 경계를 처리한다', () => {
    expect(analyticsRanges(query({ preset: 'custom', from: '2024-04-01', to: '2024-02-29' }), '2024-03-01').range)
      .toEqual({ from: '2024-02-29', to: '2024-03-01', dayCount: 2 });
    expect(analyticsRanges(query({ preset: 'custom', from: '2024-04-01', to: '2024-04-02' }), '2024-03-01').range.dayCount)
      .toBe(1);
    expect(analyticsRanges(query({ preset: 'week', from: '2026-12-28' }), '2026-12-02').range.from)
      .toBe('2026-11-30');
    expect(analyticsRanges(query({ preset: 'thisMonth' }), '2024-03-31').previous)
      .toEqual({ from: '2024-02-01', to: '2024-02-29', dayCount: 29 });
    expect(analyticsRanges(query({ preset: 'last7' }), '2000-01-07').previous).toBeNull();
  });

  it('월차를 목요일 기준으로 표시하고 범위에 잘리거나 오늘까지인 주를 표시한다', () => {
    const groups = analyticsSeries(empty, { ...filter, from: '2026-12-01', to: '2027-01-02' }, 'week', '2027-01-02');
    expect(groups.series.inbound[0]).toMatchObject({
      from: '2026-12-01', week: { year: 2026, month: 12, week: 1, start: '2026-11-30', end: '2026-12-06' },
      dayCount: 6, partial: true, ongoing: false,
    });
    expect(groups.table[0]).toMatchObject({
      to: '2027-01-02', week: { year: 2026, month: 12, week: 5, start: '2026-12-28', end: '2027-01-03' },
      dayCount: 6, partial: true, ongoing: true,
    });
  });
});

describe('분석 그래프와 표', () => {
  it('239분만 낮은 감지로 세고 0원·미입력 방문을 구분한다', () => {
    const signals = (date: string, minutes: number) => {
      const start = kstWallToInstant(`${date}T09:00`).getTime();
      return Array.from({ length: 25 }, (_, index) => new Date(start + Math.min(index * 10, minutes) * 60_000));
    };
    const row: AnalyticsRow = {
      id: 'first', channel: 'wec', status: 'visited', registeredDate: '2026-11-30', visitDate: '2026-12-01',
      amount: 0, items: [], nationality: '', gender: 'unknown', birthDate: null, interpreterRequired: 'unknown',
      cancelReason: null, everConfirmed: true, everVisited: true,
    };
    const input: AnalyticsInput = {
      ...empty,
      beats: [...signals('2026-11-30', 239), ...signals('2026-12-01', 240)],
      reservations: [row, { ...row, id: 'second', amount: null }],
    };
    const range = { ...filter, to: '2026-12-01' };
    const daily = analyticsSeries(input, range, 'day', range.to);
    expect(daily.table).toMatchObject([
      { registered: 0, visited: 2, detectedMinutes: 240, lowDetectionDays: 0, revenue: '0' },
      { registered: 2, visited: 0, detectedMinutes: 239, lowDetectionDays: 1, revenue: '0' },
    ]);
    expect(daily.notices).toMatchObject({ visitsWithoutAmount: 1, lowDetectionDays: 1 });
    expect(analyticsSeries(input, range, 'week', range.to).table[0])
      .toMatchObject({ detectedMinutes: 479, averageDetectedMinutes: 239.5 });
  });

  it('기간 속 요일 횟수와 야간 경계를 쓰고 피크 동점은 월요일의 이른 시간을 고른다', () => {
    const heat = analyticsHeatmap([
      { date: '2026-12-07', hour: 7, count: 2, channel: 'wec' },
      { date: '2026-12-07', hour: 8, count: 2, channel: 'wec' },
      { date: '2026-12-01', hour: 21, count: 1, channel: 'wec' },
      { date: '2026-12-01', hour: 22, count: 1, channel: 'wec' },
      { date: '2026-12-01', hour: 15, count: 8, channel: 'instagram_direct' },
    ], { ...filter, channel: 'wec' });
    expect(heat.weekdays[0]).toMatchObject({ weekday: 0, days: 2, total: 4, average: 2 });
    expect(heat.peak).toEqual({ weekday: 0, hour: 7, average: 1 });
    expect(heat.busiestWeekday).toEqual({ weekday: 0, average: 2 });
    expect(heat.overnight).toEqual({ count: 3, rate: 0.5 });
    expect(analyticsHeatmap([], filter)).toMatchObject({
      total: 0, peak: null, busiestWeekday: null, overnight: { count: 0, rate: null },
    });
  });
});

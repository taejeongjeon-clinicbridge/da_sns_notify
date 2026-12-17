import { describe, expect, it } from 'vitest';
import { kstDateOf } from './kst';
import { bucketsOf, monthWeekOf, monthWeeksAround, previousPeriod, resolvePeriod } from './period';

describe('monthWeekOf', () => {
  it('목요일이 속한 달을 기준으로 달과 해를 건너는 주차를 정한다', () => {
    expect(monthWeekOf('2026-11-30')).toEqual({
      year: 2026, month: 12, week: 1, start: '2026-11-30', end: '2026-12-06',
    });
    expect(monthWeekOf('2027-01-03')).toEqual({
      year: 2026, month: 12, week: 5, start: '2026-12-28', end: '2027-01-03',
    });
  });
});

describe('resolvePeriod', () => {
  it('KST 자정을 지나면 최근 범위가 하루 움직이고 항상 오늘을 포함한다', () => {
    const before = kstDateOf(new Date('2026-12-16T14:59:59Z'));
    const after = kstDateOf(new Date('2026-12-16T15:00:00Z'));
    expect(resolvePeriod('last7', before)).toEqual({ from: '2026-12-10', to: '2026-12-16' });
    expect(resolvePeriod('last7', after)).toEqual({ from: '2026-12-11', to: '2026-12-17' });
    expect(resolvePeriod('last30', after)).toEqual({ from: '2026-11-18', to: '2026-12-17' });
    expect(resolvePeriod('last60', after)).toEqual({ from: '2026-10-19', to: '2026-12-17' });
  });

  it('예약이 없어도 예약일 기준 윤년 2월은 말일까지 고른다', () => {
    expect(resolvePeriod('thisMonth', '2028-02-03', { allowFuture: true })).toEqual({
      from: '2028-02-01', to: '2028-02-29',
    });
    expect(resolvePeriod('thisMonth', '2028-02-03')).toEqual({
      from: '2028-02-01', to: '2028-02-03',
    });
  });

  it('직접 지정 날짜를 먼저 정렬한 뒤 상한을 적용한다', () => {
    const custom = { from: '2027-01-01', to: '2026-12-09' };
    expect(resolvePeriod('custom', '2026-12-17', { custom })).toEqual({
      from: '2026-12-09', to: '2026-12-17',
    });
    expect(resolvePeriod('custom', '2026-12-17', { custom, allowFuture: true })).toEqual({
      from: '2026-12-09', to: '2026-12-31',
    });
    expect(resolvePeriod('custom', '2026-12-17', {
      custom: { from: '2027-02-01', to: '2027-02-03' },
    })).toEqual({ from: '2026-12-17', to: '2026-12-17' });
  });

  it('먼 미래 예약의 주를 포함하고 등록일 기준으로 바꾸면 이번 주로 돌아온다', () => {
    const today = '2026-12-17';
    const options = { allowFuture: true, maxBookingDate: '2027-02-15' };
    const week = '2027-02-15';
    expect(monthWeeksAround(today, 2, options)[0]?.start).toBe(week);
    expect(monthWeeksAround(today, 2, { allowFuture: false }).map(({ start }) => start)).toEqual([
      '2026-12-14', '2026-12-07', '2026-11-30',
    ]);
    expect(monthWeeksAround(today, 1).map(({ start }) => start)).toEqual([
      '2026-12-21', '2026-12-14', '2026-12-07',
    ]);
    expect(resolvePeriod('custom', today, {
      ...options, custom: { from: '2026-12-20', to: '2027-03-01' },
    })).toEqual({ from: '2026-12-20', to: '2027-02-15' });
    expect(resolvePeriod('week', today, { ...options, week })).toEqual({
      from: '2027-02-15', to: '2027-02-15',
    });
    expect(resolvePeriod('week', today, { week })).toEqual({ from: '2026-12-14', to: today });
  });
});

describe('previousPeriod', () => {
  it('지난달에 없는 날짜는 말일로 맞춘다', () => {
    expect(previousPeriod('thisMonth', { from: '2028-03-01', to: '2028-03-31' })).toEqual({
      from: '2028-02-01', to: '2028-02-29',
    });
    expect(previousPeriod('thisMonth', { from: '2027-03-01', to: '2027-03-30' })).toEqual({
      from: '2027-02-01', to: '2027-02-28',
    });
  });

  it('주 선택은 같은 요일을, 다른 기간은 바로 앞의 같은 일수를 사용한다', () => {
    const range = { from: '2026-12-14', to: '2026-12-17' };
    expect(previousPeriod('week', range)).toEqual({ from: '2026-12-07', to: '2026-12-10' });
    expect(previousPeriod('custom', range)).toEqual({ from: '2026-12-10', to: '2026-12-13' });
  });
});

describe('bucketsOf', () => {
  it('범위 양쪽의 일부 주와 가운데의 온전한 주를 구분한다', () => {
    expect(bucketsOf({ from: '2026-12-02', to: '2026-12-15' }, 'week')).toEqual([
      { key: '2026-11-30', from: '2026-12-02', to: '2026-12-06', partial: true },
      { key: '2026-12-07', from: '2026-12-07', to: '2026-12-13', partial: false },
      { key: '2026-12-14', from: '2026-12-14', to: '2026-12-15', partial: true },
    ]);
    expect(bucketsOf({ from: '2028-02-29', to: '2028-03-01' }, 'day')).toEqual([
      { key: '2028-02-29', from: '2028-02-29', to: '2028-02-29', partial: false },
      { key: '2028-03-01', from: '2028-03-01', to: '2028-03-01', partial: false },
    ]);
  });
});

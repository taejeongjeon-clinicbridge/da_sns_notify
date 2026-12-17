import type { DateRange } from './detection';
import { addDays, kstStartOf, kstWeekdayOf } from './kst';

export type { DateRange } from './detection';

export type PeriodPreset = 'last7' | 'last30' | 'thisMonth' | 'last60' | 'week' | 'custom';
export type BucketUnit = 'day' | 'week';

export interface MonthWeek {
  year: number;
  month: number;
  week: number;
  start: string;
  end: string;
}

export interface PeriodLimitOptions {
  allowFuture?: boolean;
  maxBookingDate?: string | null;
}

export interface PeriodOptions extends PeriodLimitOptions {
  week?: string;
  custom?: DateRange;
}

export interface PeriodBucket extends DateRange {
  key: string;
  partial: boolean;
}

const RECENT_DAYS = { last7: 7, last30: 30, last60: 60 };
const DAY_MS = 86_400_000;

function monthStart(date: string): string {
  return `${date.slice(0, 7)}-01`;
}

function monthEnd(date: string): string {
  // A date 31 days after the first always falls in the next month.
  return addDays(monthStart(addDays(monthStart(date), 31)), -1);
}

export function periodEndLimit(today: string, opts: PeriodLimitOptions = {}): string {
  if (!opts.allowFuture) return today;
  const end = monthEnd(today);
  return opts.maxBookingDate && opts.maxBookingDate > end ? opts.maxBookingDate : end;
}

export function monthWeekOf(date: string): MonthWeek {
  const start = addDays(date, -kstWeekdayOf(date));
  const thursday = addDays(start, 3);
  const [year, month, day] = thursday.split('-').map(Number);
  return { year, month, week: Math.ceil(day / 7), start, end: addDays(start, 6) };
}

/** 앞뒤 주를 최신순으로 반환한다. 날짜 제한을 주면 선택 가능한 마지막 주까지 반환한다. */
export function monthWeeksAround(today: string, n: number, opts?: PeriodLimitOptions): MonthWeek[] {
  const currentStart = monthWeekOf(today).start;
  const earliest = addDays(currentStart, -n * 7);
  const latest = opts ? monthWeekOf(periodEndLimit(today, opts)).start : addDays(currentStart, n * 7);
  const weeks: MonthWeek[] = [];
  for (let date = latest; date >= earliest; date = addDays(date, -7)) {
    weeks.push(monthWeekOf(date));
  }
  return weeks;
}

export function resolvePeriod(preset: PeriodPreset, today: string, opts: PeriodOptions = {}): DateRange {
  if (preset === 'thisMonth') {
    return { from: monthStart(today), to: opts.allowFuture ? monthEnd(today) : today };
  }

  if (preset === 'week') {
    const limit = periodEndLimit(today, opts);
    const week = monthWeekOf(opts.week && opts.week <= limit ? opts.week : today);
    return { from: week.start, to: week.end < limit ? week.end : limit };
  }

  if (preset === 'custom') {
    const limit = periodEndLimit(today, opts);
    let { from, to } = opts.custom ?? { from: addDays(today, -13), to: today };
    if (from > to) [from, to] = [to, from];
    return { from: from > limit ? limit : from, to: to > limit ? limit : to };
  }

  return { from: addDays(today, 1 - RECENT_DAYS[preset]), to: today };
}

export function previousPeriod(preset: PeriodPreset, range: DateRange): DateRange {
  if (preset === 'week') {
    return { from: addDays(range.from, -7), to: addDays(range.to, -7) };
  }

  if (preset === 'thisMonth') {
    const last = addDays(monthStart(range.from), -1);
    const sameDay = (date: string): string => {
      const shifted = last.slice(0, 7) + date.slice(7);
      return shifted < last ? shifted : last;
    };
    return { from: sameDay(range.from), to: sameDay(range.to) };
  }

  const days = (kstStartOf(range.to).getTime() - kstStartOf(range.from).getTime()) / DAY_MS + 1;
  return { from: addDays(range.from, -days), to: addDays(range.from, -1) };
}

export function bucketsOf(range: DateRange, unit: BucketUnit): PeriodBucket[] {
  const buckets: PeriodBucket[] = [];
  for (let from = range.from; from <= range.to;) {
    const week = unit === 'week' ? monthWeekOf(from) : { start: from, end: from };
    const to = week.end < range.to ? week.end : range.to;
    buckets.push({ key: week.start, from, to, partial: from !== week.start || to !== week.end });
    if (to === range.to) break;
    from = addDays(to, 1);
  }
  return buckets;
}

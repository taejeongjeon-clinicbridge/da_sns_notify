import { coveredMinutesByDay, lowDetectionDays, type DateRange } from './detection';
import { inboundDays, inChannel, type InboundCell } from './inbound';
import { addDays, kstStartOf, kstWeekdayOf } from './kst';
import {
  basisDateOf, inAnalyticsRange, isRegistered, isVisited, ratio,
  type AnalyticsFilter, type AnalyticsHeatmap, type AnalyticsInput, type AnalyticsNotices,
  type AnalyticsRange, type AnalyticsSeries, type AnalyticsTableRow,
} from './metrics';
import { bucketsOf, monthWeekOf, previousPeriod, resolvePeriod, type BucketUnit } from './period';
import type { AnalyticsQuery } from './schemas/analytics';
import { dateSchema } from './schemas/date';

export function withDayCount(range: DateRange): AnalyticsRange {
  return {
    ...range,
    dayCount: (kstStartOf(range.to).getTime() - kstStartOf(range.from).getTime()) / 86_400_000 + 1,
  };
}

export function analyticsRanges(query: AnalyticsQuery, today: string) {
  const { preset, from, to } = query;
  const range = resolvePeriod(preset, today, { week: from, custom: from && to ? { from, to } : undefined });
  const previous = previousPeriod(preset, range);
  return {
    range: withDayCount(range),
    previous: dateSchema.safeParse(previous.from).success && dateSchema.safeParse(previous.to).success
      ? withDayCount(previous)
      : null,
  };
}

export function analyticsSeries(
  input: AnalyticsInput, filter: AnalyticsFilter, unit: BucketUnit, today: string,
): { series: AnalyticsSeries; table: AnalyticsTableRow[]; notices: AnalyticsNotices } {
  const minutesByDay = coveredMinutesByDay(input.beats, filter);
  const low = new Set(lowDetectionDays(minutesByDay));
  const days = inboundDays(
    inChannel(input.cells, filter.channel), inChannel(input.unnamed, filter.channel), minutesByDay, filter,
  );
  const byDate = new Map(days.map((day) => [day.date, {
    ...day, registered: 0, visited: 0, revenue: 0n, visitsWithoutAmount: 0,
  }]));
  const notices = { unnamed: 0, visitsWithoutAmount: 0, pendingVisits: 0, lowDetectionDays: low.size };

  for (const row of input.reservations) {
    if (isRegistered(row, filter)) {
      const day = byDate.get(row.registeredDate)!;
      day.registered++;
      if (row.status === 'reviewing' || row.status === 'confirmed') notices.pendingVisits++;
    }
    if (isVisited(row, filter)) {
      const day = byDate.get(basisDateOf(row, filter.basis)!)!;
      day.visited++;
      day.revenue += BigInt(row.amount ?? 0);
      if (row.amount === null) {
        day.visitsWithoutAmount++;
        notices.visitsWithoutAmount++;
      }
    }
  }

  const series: AnalyticsSeries = { inbound: [], performance: [] };
  const table: AnalyticsTableRow[] = [];
  for (const bucket of bucketsOf(filter, unit)) {
    const week = unit === 'week' ? monthWeekOf(bucket.key) : null;
    const common = {
      ...bucket, dayCount: withDayCount(bucket).dayCount,
      week, ongoing: week !== null && bucket.to === today && today < week.end,
    };
    const values = {
      instagram: 0, whatsapp: 0, unnamed: 0, lowDetectionDays: 0, detectedMinutes: 0,
      registered: 0, visited: 0, revenue: 0n, visitsWithoutAmount: 0,
    };
    for (let date = bucket.from; date <= bucket.to; date = addDays(date, 1)) {
      const day = byDate.get(date)!;
      values.instagram += day.instagram;
      values.whatsapp += day.whatsapp;
      values.unnamed += day.unnamedInstagram + day.unnamedWhatsapp;
      values.lowDetectionDays += Number(low.has(date));
      values.detectedMinutes += day.detectedMinutes;
      values.registered += day.registered;
      values.visited += day.visited;
      values.revenue += day.revenue;
      values.visitsWithoutAmount += day.visitsWithoutAmount;
    }
    notices.unnamed += values.unnamed;
    const inboundPoint = {
      ...common, instagram: values.instagram, whatsapp: values.whatsapp,
      unnamed: values.unnamed, lowDetectionDays: values.lowDetectionDays,
    };
    const revenue = values.revenue.toString();
    series.inbound.push(inboundPoint);
    series.performance.push({
      ...common, visited: values.visited, revenue, visitsWithoutAmount: values.visitsWithoutAmount,
    });
    table.push({
      ...inboundPoint, inbound: values.instagram + values.whatsapp, detectedMinutes: values.detectedMinutes,
      averageDetectedMinutes: values.detectedMinutes / common.dayCount,
      registered: values.registered, visited: values.visited, revenue,
    });
  }

  return { series, table: table.reverse(), notices };
}

export function analyticsHeatmap(cells: InboundCell[], filter: AnalyticsFilter): AnalyticsHeatmap {
  const weekdays = Array.from({ length: 7 }, (_, weekday) => ({
    weekday, days: 0, counts: Array<number>(24).fill(0), averages: Array<number>(24).fill(0), total: 0, average: 0,
  }));
  for (let date = filter.from; date <= filter.to; date = addDays(date, 1)) {
    weekdays[kstWeekdayOf(date)].days++;
  }

  let total = 0;
  let overnight = 0;
  for (const { date, hour, count } of inChannel(cells, filter.channel)) {
    if (!inAnalyticsRange(date, filter)) continue;
    const day = weekdays[kstWeekdayOf(date)];
    day.counts[hour] += count;
    day.total += count;
    total += count;
    if (hour >= 22 || hour < 8) overnight += count;
  }

  let peak: AnalyticsHeatmap['peak'] = null;
  let busiestWeekday: AnalyticsHeatmap['busiestWeekday'] = null;
  for (const day of weekdays) {
    day.average = ratio(day.total, day.days) ?? 0;
    if (day.average > (busiestWeekday?.average ?? 0)) {
      busiestWeekday = { weekday: day.weekday, average: day.average };
    }
    day.averages = day.counts.map((count, hour) => {
      const average = ratio(count, day.days) ?? 0;
      if (average > (peak?.average ?? 0)) peak = { weekday: day.weekday, hour, average };
      return average;
    });
  }
  return { weekdays, total, peak, busiestWeekday, overnight: { count: overnight, rate: ratio(overnight, total) } };
}

// 분석 화면이 읽는 값(구조 문서 5-2). 묶고 세는 규칙은 domain/ 에 있고 여기서는 읽어서 넘긴다.

import { analyticsRows } from '@/db/repos/analytics';
import { beats, namedCells, unnamedDays } from '@/db/repos/inbound';
import { analyticsHeatmap, analyticsRanges, analyticsSeries } from '@/domain/analytics-series';
import { byChannel, byDemographic, byNationality, byProcedure } from '@/domain/breakdowns';
import { beatWindow, coveredMinutesByDay, type DateRange } from '@/domain/detection';
import { inboundDays, inChannel, type InboundDay } from '@/domain/inbound';
import { addDays, kstDateOf, kstStartOf } from '@/domain/kst';
import {
  cards, deltas, funnel, hasAnalyticsData,
  type AnalyticsInput, type AnalyticsResponse, type AnalyticsRow,
} from '@/domain/metrics';
import type { AnalyticsQuery, InboundDailyQuery } from '@/domain/schemas/analytics';
import type { Ctx } from '@/server/http';

/** 감지 시간은 채널을 골라도 그대로다. */
export async function inboundDailyHandler(ctx: Ctx, query: InboundDailyQuery): Promise<{ days: InboundDay[] }> {
  const { from, to, channel } = query;
  const range = { from, to };
  const [cells, unnamed, beatTimes] = await Promise.all([
    namedCells(ctx.db, from, to),
    unnamedDays(ctx.db, from, to),
    beats(ctx.db, beatWindow(range)),
  ]);
  const minutesByDay = coveredMinutesByDay(beatTimes, range);
  return { days: inboundDays(inChannel(cells, channel), inChannel(unnamed, channel), minutesByDay, range) };
}

const READ_DAYS = 366;

async function readAnalytics(ctx: Ctx, range: DateRange): Promise<AnalyticsInput> {
  const reservations = new Map<string, AnalyticsRow>();
  const input: AnalyticsInput = { reservations: [], cells: [], unnamed: [], beats: [] };
  const window = beatWindow(range);
  let beatFrom = window.from;

  for (let from = range.from; from <= range.to;) {
    const limit = addDays(from, READ_DAYS - 1);
    const to = limit < range.to ? limit : range.to;
    for (const row of await analyticsRows(ctx.db, from, to)) {
      if (!reservations.has(row.id)) reservations.set(row.id, row);
    }
    for (const cell of await namedCells(ctx.db, from, to)) input.cells.push(cell);
    for (const day of await unnamedDays(ctx.db, from, to)) input.unnamed.push(day);

    const next = addDays(to, 1);
    const last = to === range.to;
    const beatTo = last ? window.to : kstStartOf(next);
    for (const beat of await beats(ctx.db, { from: beatFrom, to: beatTo, exclusiveEnd: !last })) {
      input.beats.push(beat);
    }
    beatFrom = beatTo;
    from = next;
  }
  input.reservations = [...reservations.values()];
  return input;
}

export async function analyticsHandler(ctx: Ctx, query: AnalyticsQuery): Promise<AnalyticsResponse> {
  const today = kstDateOf(ctx.now);
  const { range, previous } = analyticsRanges(query, today);
  const { basis, channel, unit, funnelMode } = query;
  const filter = { ...range, basis, channel };
  const input = await readAnalytics(ctx, { from: previous?.from ?? range.from, to: range.to });
  const previousRange = previous && hasAnalyticsData(input, { ...previous, basis, channel }) ? previous : null;
  return {
    range,
    previousRange,
    cards: cards(input, filter),
    deltas: deltas(input, previousRange ? input : null, filter, previousRange ?? undefined),
    ...analyticsSeries(input, filter, unit, today),
    heatmap: analyticsHeatmap(input.cells, filter),
    funnel: funnel(input, filter, funnelMode),
    breakdowns: {
      nationality: byNationality(input, filter),
      procedure: byProcedure(input, filter),
      channel: byChannel(input, filter),
      demographic: byDemographic(input, filter, today),
    },
  };
}

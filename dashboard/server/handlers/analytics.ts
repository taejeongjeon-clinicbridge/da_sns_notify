// 분석 화면이 읽는 값(구조 문서 5-2). 묶고 세는 규칙은 domain/ 에 있고 여기서는 읽어서 넘긴다.

import { beats, namedCells, unnamedDays } from '@/db/repos/inbound';
import { beatWindow, coveredMinutesByDay } from '@/domain/detection';
import { inboundDays, inChannel, type InboundDay } from '@/domain/inbound';
import type { InboundDailyQuery } from '@/domain/schemas/analytics';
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

// 분석 API 의 쿼리 모양(구조 문서 5-2).

import { z } from 'zod';
import { CHANNELS, type ChannelFilter } from '../inbound';
import { addDays } from '../kst';
import { dateSchema } from './date';

const MAX_DAYS = 366;

export const inboundDailyQuerySchema = z
  .strictObject({
    from: dateSchema,
    to: dateSchema,
    channel: z.enum(['all', ...CHANNELS]).default('all'),
  })
  .refine(({ from, to }) => from <= to, { path: ['to'], error: '끝 날짜가 시작 날짜보다 앞입니다.' })
  .refine(({ from, to }) => to < addDays(from, MAX_DAYS), {
    path: ['to'],
    error: `기간은 ${MAX_DAYS}일까지 고를 수 있습니다.`,
  });
export type InboundDailyQuery = { from: string; to: string; channel: ChannelFilter };

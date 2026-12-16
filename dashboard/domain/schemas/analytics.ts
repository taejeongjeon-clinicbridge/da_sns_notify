// 분석 API 의 쿼리 모양(구조 문서 5-2).

import { z } from 'zod';
import { CHANNELS, type ChannelFilter } from '../inbound';
import { addDays } from '../kst';

const MAX_DAYS = 366;

const DATE_ERROR = '날짜는 YYYY-MM-DD 로 적습니다.';

// abort 가 없으면 틀린 날짜로도 뒤의 refine 이 돌아 addDays 가 던지고, 400 이 아니라 500 이 된다.
const dateSchema = z.iso
  .date({ error: DATE_ERROR, abort: true })
  .refine((date) => date >= '2000-01-01' && date < '2100-01-01', { error: DATE_ERROR, abort: true });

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

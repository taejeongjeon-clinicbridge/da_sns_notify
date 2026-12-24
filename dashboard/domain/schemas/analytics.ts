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

/** 외부 매출 API. 기간을 생략하면 이번 달 1일부터 오늘까지다. */
export const externalRevenueQuerySchema = z
  .strictObject({
    from: dateSchema.optional(),
    to: dateSchema.optional(),
    basis: z.enum(['visit', 'registered']).default('visit'),
    channel: z.enum(['all', ...CHANNELS]).default('all'),
  })
  .superRefine(({ from, to }, ctx) => {
    if (!from && !to) return;
    const fail = (path: 'from' | 'to', message: string) => ctx.addIssue({ code: 'custom', path: [path], message });
    if (!from) fail('from', '시작 날짜를 입력해 주세요.');
    else if (!to) fail('to', '끝 날짜를 입력해 주세요.');
    else if (from > to) fail('to', '끝 날짜가 시작 날짜보다 앞입니다.');
    else if (to >= addDays(from, MAX_DAYS)) fail('to', `기간은 ${MAX_DAYS}일까지 고를 수 있습니다.`);
  });

export const analyticsQuerySchema = z.strictObject({
  preset: z.enum(['last7', 'last30', 'thisMonth', 'last60', 'week', 'custom'], { error: '기간 옵션을 다시 골라 주세요.' }).default('last30'),
  unit: z.enum(['day', 'week'], { error: '일별 또는 주별을 골라 주세요.' }).default('day'),
  basis: z.enum(['registered', 'visit'], { error: '등록일 또는 방문일을 골라 주세요.' }).default('registered'),
  channel: z.enum(['all', ...CHANNELS], { error: '채널을 다시 골라 주세요.' }).default('all'),
  funnelMode: z.enum(['current', 'reached'], { error: '현재 상태 또는 확정·방문 이력을 골라 주세요.' }).default('current'),
  from: dateSchema.optional(),
  to: dateSchema.optional(),
}, { error: '지원하지 않는 입력 항목이 있습니다.' }).superRefine(({ preset, from, to }, ctx) => {
  if (preset === 'custom') {
    if (!from) ctx.addIssue({ code: 'custom', path: ['from'], message: '시작 날짜를 입력해 주세요.' });
    if (!to) ctx.addIssue({ code: 'custom', path: ['to'], message: '끝 날짜를 입력해 주세요.' });
    return;
  }
  if (from && preset !== 'week') {
    ctx.addIssue({ code: 'custom', path: ['from'], message: '주차 또는 직접 지정 기간에서 시작 날짜를 고를 수 있습니다.' });
  }
  if (to) ctx.addIssue({ code: 'custom', path: ['to'], message: '직접 지정 기간에서 끝 날짜를 고를 수 있습니다.' });
});

export type AnalyticsQuery = z.infer<typeof analyticsQuerySchema>;

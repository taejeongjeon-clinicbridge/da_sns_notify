import { describe, expect, it } from 'vitest';
import { analyticsQuerySchema } from './analytics';

describe('분석 조회 옵션', () => {
  it('기본값을 사용하고 주차 선택이나 긴 직접 지정 기간을 받는다', () => {
    expect(analyticsQuerySchema.parse({})).toEqual({
      preset: 'last30', unit: 'day', basis: 'registered', channel: 'all', funnelMode: 'current',
    });
    expect(analyticsQuerySchema.safeParse({ preset: 'week' }).success).toBe(true);
    expect(analyticsQuerySchema.safeParse({ preset: 'week', from: '2026-11-30' }).success).toBe(true);
    expect(analyticsQuerySchema.safeParse({ preset: 'custom', from: '2000-01-01', to: '2099-12-31' }).success).toBe(true);
  });

  it.each([
    [{ preset: 'today' }, ['preset']],
    [{ unit: 'hour', basis: 'created', channel: 'other', funnelMode: 'all' }, ['unit', 'basis', 'channel', 'funnelMode']],
    [{ extra: 'yes' }, []],
    [{ preset: 'custom' }, ['from', 'to']],
    [{ from: '2026-11-30', to: '2026-12-01' }, ['from', 'to']],
    [{ preset: 'week', to: '2026-12-01' }, ['to']],
    [{ preset: 'custom', from: '2026-02-29', to: '2100-01-01' }, ['from', 'to']],
  ] as const)('잘못된 옵션 %j에 한국어 오류를 준다', (raw, paths) => {
    const parsed = analyticsQuerySchema.safeParse(raw);
    expect(parsed.success).toBe(false);
    expect(parsed.error?.issues.flatMap((issue) => issue.path)).toEqual(paths);
    for (const issue of parsed.error?.issues ?? []) expect(issue.message).toMatch(/[가-힣]/);
  });
});

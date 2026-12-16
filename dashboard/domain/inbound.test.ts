import { describe, expect, it } from 'vitest';
import { namedKey, normalizeName, resolveDetectedAt } from './inbound';

const NOW = new Date('2026-12-16T05:00:00.000Z');
const HOUR_MS = 3_600_000;
const fromNow = (ms: number): Date => new Date(NOW.getTime() + ms);

describe('normalizeName', () => {
  it('1. 앞뒤 공백만 지우고 안쪽 공백과 전화번호는 그대로 둔다', () => {
    expect(normalizeName('  Emily Carter\n')).toBe('Emily Carter');
    expect(normalizeName('+82 10-1234-5678')).toBe('+82 10-1234-5678');
    expect(normalizeName('Emily  Carter')).toBe('Emily  Carter');
    expect(normalizeName('   ')).toBe('');
  });
});

describe('resolveDetectedAt', () => {
  it('2. 지난 시각과 지금은 그대로 쓴다', () => {
    expect(resolveDetectedAt(fromNow(-HOUR_MS), NOW)).toEqual({ at: fromNow(-HOUR_MS) });
    expect(resolveDetectedAt(NOW, NOW)).toEqual({ at: NOW });
  });

  it('3. 미래의 시각은 지금으로 당긴다', () => {
    expect(resolveDetectedAt(fromNow(10 * HOUR_MS), NOW)).toEqual({ at: NOW });
  });

  it('4. 정확히 80시간 전은 받고 1ms 라도 넘으면 TOO_OLD', () => {
    expect(resolveDetectedAt(fromNow(-80 * HOUR_MS), NOW)).toEqual({ at: fromNow(-80 * HOUR_MS) });
    expect(resolveDetectedAt(fromNow(-80 * HOUR_MS - 1), NOW)).toEqual({ reject: 'TOO_OLD' });
  });
});

describe('namedKey', () => {
  it('5. KST 날짜·계정·채널·정리한 이름만 담고, 날짜는 KST 자정에 바뀐다', () => {
    const item = { assetId: '123', channel: 'wec', name: ' Kim ' } as const;
    expect(namedKey({ ...item, at: new Date('2026-12-15T14:59:59.999Z') })).toEqual({
      kstDate: '2026-12-15',
      assetId: '123',
      channel: 'wec',
      name: 'Kim',
    });
    expect(namedKey({ ...item, at: new Date('2026-12-15T15:00:00.000Z') }).kstDate).toBe('2026-12-16');
  });
});

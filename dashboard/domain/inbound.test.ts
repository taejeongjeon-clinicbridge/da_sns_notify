import { describe, expect, it } from 'vitest';
import {
  inboundDays,
  inChannel,
  namedKey,
  normalizeName,
  resolveDetectedAt,
  type InboundCell,
  type UnnamedDay,
} from './inbound';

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

describe('inboundDays', () => {
  it('6. 범위의 날짜마다 한 줄이고 없는 값은 0, 범위 밖은 빠지며, 이름 미확인은 인입에 더하지 않는다', () => {
    const cells: InboundCell[] = [
      { date: '2026-12-31', hour: 1, channel: 'wec', count: 2 },
      { date: '2026-12-31', hour: 5, channel: 'wec', count: 3 },
      { date: '2027-01-01', hour: 5, channel: 'instagram_direct', count: 1 },
      { date: '2027-01-02', hour: 5, channel: 'wec', count: 9 },
    ];
    const unnamed: UnnamedDay[] = [{ date: '2026-12-31', channel: 'instagram_direct', count: 4 }];
    const range = { from: '2026-12-31', to: '2027-01-01' };

    expect(inboundDays(cells, unnamed, new Map([['2026-12-31', 241]]), range)).toEqual([
      {
        date: '2026-12-31',
        instagram: 0,
        whatsapp: 5,
        unnamedInstagram: 4,
        unnamedWhatsapp: 0,
        detectedMinutes: 241,
      },
      {
        date: '2027-01-01',
        instagram: 1,
        whatsapp: 0,
        unnamedInstagram: 0,
        unnamedWhatsapp: 0,
        detectedMinutes: 0,
      },
    ]);

    expect(inChannel(cells, 'all')).toEqual(cells);
    expect(inChannel(cells, 'instagram_direct')).toEqual([cells[2]]);
  });
});

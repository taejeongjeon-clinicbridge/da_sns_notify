import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { saveNamed, saveUnnamed } from '@/db/repos/inbound';
import type { Ctx } from '@/server/http';
import { inboundBatchHandler } from './inbound';

vi.mock('@/db/repos/inbound', () => ({ saveNamed: vi.fn(), saveUnnamed: vi.fn() }));

const ctx = { identity: { userId: 'u1' }, db: {}, now: new Date('2026-12-16T05:00:00.000Z') } as unknown as Ctx;

const id = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const named = (n: number, o: Record<string, unknown> = {}) => ({
  id: id(n),
  kind: 'named',
  assetId: '123',
  channel: 'wec',
  name: `Guest ${n}`,
  detectedAt: '2026-12-16T05:00:00.000Z',
  ...o,
});
// pg 의 오류 글에는 저장하려던 값이 든다.
const sqlError = (code: string): Error => Object.assign(new Error('row (Emily Carter) ' + code), { code });

const lines: string[] = [];
const entries = (): unknown[] => lines.map((line) => JSON.parse(line) as unknown);

beforeEach(() => {
  vi.mocked(saveNamed).mockReset().mockResolvedValue('accepted');
  vi.mocked(saveUnnamed).mockReset().mockResolvedValue('accepted');
  vi.stubEnv('NODE_ENV', 'production');
  lines.length = 0;
  for (const method of ['log', 'warn', 'error'] as const) {
    vi.spyOn(console, method).mockImplementation((line: string) => void lines.push(line));
  }
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe('inboundBatchHandler', () => {
  it.each([
    [1, '22021'],
    [2, '22P02'],
  ])('%i. 값 때문에 난 DB 오류 %s → 그 항목만 INVALID, 다음 항목은 저장한다', async (_no, code) => {
    vi.mocked(saveNamed).mockRejectedValueOnce(sqlError(code));

    const { results } = await inboundBatchHandler(ctx, { items: [named(1), named(2)] });

    expect(results).toEqual([
      { id: id(1), status: 'rejected', reason: 'INVALID' },
      { id: id(2), status: 'accepted' },
    ]);
  });

  it.each([
    [3, '40001', sqlError('40001')],
    [4, '42P01', sqlError('42P01')],
    // 코드의 버그는 SQLSTATE 가 없어도 접속 실패가 아니다.
    [5, 'TypeError', new TypeError('x is not a function')],
    [5, 'RangeError', new RangeError('Invalid Date')],
    [5, 'ReferenceError', new ReferenceError('x is not defined')],
    [5, 'SyntaxError', new SyntaxError('Unexpected token')],
    [6, '53100', sqlError('53100')],
    [7, '23503', sqlError('23503')],
    [8, '23502', sqlError('23502')],
    [9, '23514', sqlError('23514')],
  ])('%i. 그 밖의 오류 %s → 그 항목만 retry, 다음 항목은 저장한다', async (_no, _label, err) => {
    vi.mocked(saveNamed).mockRejectedValueOnce(err);

    const { results } = await inboundBatchHandler(ctx, { items: [named(1), named(2)] });

    expect(results).toEqual([
      { id: id(1), status: 'retry' },
      { id: id(2), status: 'accepted' },
    ]);
    expect(entries()).toEqual([{ level: 'error', time: expect.any(String), code: 'INBOUND_RETRY', count: 1 }]);
  });

  it.each([
    [10, 'ECONNREFUSED', sqlError('ECONNREFUSED')],
    // localhost 는 주소가 둘(::1, 127.0.0.1)이라 거절이 묶여서 온다.
    [10, 'AggregateError', Object.assign(new AggregateError([sqlError('ECONNREFUSED')]), { code: 'ECONNREFUSED' })],
    [11, 'code 없음', new Error('timeout exceeded when trying to connect')],
    [12, 'EPIPE', sqlError('EPIPE')],
    [13, '08006', sqlError('08006')],
    [14, '57P01', sqlError('57P01')],
    [15, '57P03', sqlError('57P03')],
    [16, '53300', sqlError('53300')],
    [16, '57014', sqlError('57014')],
    [16, '28000', sqlError('28000')],
    [16, '28P01', sqlError('28P01')],
    [16, '3D000', sqlError('3D000')],
  ])('%i. 접속 실패(%s) → 남은 항목은 보지도 시도하지도 않고 모두 retry', async (_no, _label, err) => {
    vi.mocked(saveNamed).mockResolvedValueOnce('accepted').mockRejectedValueOnce(err);

    const { results } = await inboundBatchHandler(ctx, { items: [named(1), named(2), named(3), { id: id(4) }, 'x'] });

    expect(results).toEqual([
      { id: id(1), status: 'accepted' },
      { id: id(2), status: 'retry' },
      { id: id(3), status: 'retry' },
      { id: id(4), status: 'retry' },
      { id: null, status: 'retry' },
    ]);
    expect(saveNamed).toHaveBeenCalledTimes(2);
    expect(entries()).toEqual([{ level: 'error', time: expect.any(String), code: 'INBOUND_DB_DOWN', count: 4 }]);
    expect(lines.join('\n')).not.toMatch(/Emily|Guest/);
  });

  it('17. 형식 오류는 나머지를 막지 않고, id 는 받은 그대로(글자가 아니면 null) 돌려준다', async () => {
    const items = [named(1, { id: 'id-1' }), { id: 5 }, null, 'x', [], named(2, { preview: 'hi' }), named(3)];

    const { serverTime, results } = await inboundBatchHandler(ctx, { items });

    expect(serverTime).toBe('2026-12-16T05:00:00.000Z');
    expect(results).toEqual([
      ...['id-1', null, null, null, null, id(2)].map((given) => ({ id: given, status: 'rejected', reason: 'INVALID' })),
      { id: id(3), status: 'accepted' },
    ]);
    expect(saveNamed).toHaveBeenCalledTimes(1);
    expect(entries()).toEqual([{ level: 'warn', time: expect.any(String), code: 'INBOUND_REJECTED', count: 6 }]);
  });
});

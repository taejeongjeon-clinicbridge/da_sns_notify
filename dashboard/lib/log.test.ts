import { describe, expect, it, vi } from 'vitest';
import { createLogger, LOG_KEYS } from './log';

type Level = 'info' | 'warn' | 'error';

const NOW = new Date('2026-12-16T05:00:00.000Z');
const DEV = { NODE_ENV: 'development' };
const PROD = { NODE_ENV: 'production' };

function capture(env = DEV) {
  const lines: { level: Level; line: string }[] = [];
  const logger = createLogger((level, line) => lines.push({ level, line }), () => NOW, env);
  const parsed = () => lines.map(({ line }) => JSON.parse(line) as Record<string, unknown>);
  return { logger, lines, parsed };
}

describe('createLogger', () => {
  it('허용 키는 route, method, status, ms, userId, code, count 뿐이다', () => {
    expect(LOG_KEYS).toEqual(['route', 'method', 'status', 'ms', 'userId', 'code', 'count']);
  });

  it('12. 허용 키가 아닌 것은 버린다', () => {
    const { logger, lines, parsed } = capture();
    logger.info({
      route: '/api/me',
      method: 'GET',
      status: 200,
      ms: 12,
      name: 'Emily',
      phone: '010',
      body: { a: 1 },
      token: 'x',
    });

    expect(lines).toHaveLength(1);
    expect(lines[0]!.line).not.toContain('\n');
    const [entry] = parsed();
    expect(Object.keys(entry!)).toEqual(['level', 'time', 'route', 'method', 'status', 'ms']);
    expect(entry).toMatchObject({ route: '/api/me', method: 'GET', status: 200, ms: 12 });
  });

  it('13. 모양이 틀린 값은 빠진다', () => {
    const { logger, parsed } = capture();
    logger.warn({
      code: 'Emily Carter',
      route: '/api/me?email=a@b.c',
      userId: 'abc',
      status: '200',
      ms: Number.NaN,
      count: Number.POSITIVE_INFINITY,
      method: 'get',
    });
    expect(Object.keys(parsed()[0]!)).toEqual(['level', 'time']);
  });

  it('13. 문자열이 아닌 code·route 와 객체 값도 빠진다', () => {
    const { logger, parsed } = capture();
    logger.error({ code: 404, route: { toString: () => '/api/me' }, userId: null, count: '3' });
    expect(Object.keys(parsed()[0]!)).toEqual(['level', 'time']);
  });

  it('13. 모양이 맞는 userId·code·count 는 적는다', () => {
    const { logger, parsed } = capture();
    const userId = '3f2504e0-4f89-41d3-9a0c-0305e82c3301';
    logger.info({ route: '/api/reservations/[id]', userId, code: 'TOKEN_EXPIRED', count: 0 });
    expect(parsed()[0]).toEqual({
      level: 'info',
      time: NOW.toISOString(),
      route: '/api/reservations/[id]',
      userId,
      code: 'TOKEN_EXPIRED',
      count: 0,
    });
  });

  it('14. time 은 넣어 준 now 의 ISO 글자, level 은 부른 함수와 같다', () => {
    const { logger, lines, parsed } = capture();
    logger.info({});
    logger.warn({});
    logger.error({});

    expect(lines.map(({ level }) => level)).toEqual(['info', 'warn', 'error']);
    expect(parsed()).toEqual([
      { level: 'info', time: '2026-12-16T05:00:00.000Z' },
      { level: 'warn', time: '2026-12-16T05:00:00.000Z' },
      { level: 'error', time: '2026-12-16T05:00:00.000Z' },
    ]);
  });

  it('15. debugError: 운영이면 sink 를 부르지 않는다', () => {
    const sink = vi.fn();
    createLogger(sink, () => NOW, PROD).debugError(new Error('boom'));
    expect(sink).not.toHaveBeenCalled();
  });

  it('15. debugError: 개발이면 error sink 로 stack 을 한 번 낸다', () => {
    const sink = vi.fn();
    createLogger(sink, () => NOW, DEV).debugError(new Error('boom'));
    expect(sink).toHaveBeenCalledTimes(1);
    expect(sink.mock.calls[0]![0]).toBe('error');
    expect(sink.mock.calls[0]![1]).toContain('boom');
  });
});

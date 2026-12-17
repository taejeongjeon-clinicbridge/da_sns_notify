import { afterEach, describe, expect, it, vi } from 'vitest';
import { ConfigError, loadJobSecret } from '@/lib/config';
import { createAutoVisitRoute } from './auto-visit';
import { EMPTY_SEGMENT, publicRoute } from './http';

const SECRET = 'k'.repeat(40);

function makeRequest(headers?: HeadersInit) {
  return new Request('http://localhost:3000/api/jobs/auto-visit', { method: 'POST', headers });
}

function setup(secret = () => SECRET) {
  const getDb = vi.fn(() => { throw new Error('비밀값을 확인하기 전에 DB를 불렀습니다.'); });
  const route = publicRoute(createAutoVisitRoute({ secret, getDb }));
  const info = vi.spyOn(console, 'log').mockImplementation(() => {});
  const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
  return { route, getDb, info, errors };
}

afterEach(() => vi.restoreAllMocks());

describe('자동 방문완료 비밀값', () => {
  it('1. 개발 값의 공백을 지우고 운영에서는 32자부터 받는다', () => {
    expect(loadJobSecret({ JOB_SECRET: ' local-job-secret ' })).toBe('local-job-secret');
    for (const value of [undefined, '', '  ']) {
      const load = () => loadJobSecret({ JOB_SECRET: value });
      expect(load).toThrow(ConfigError);
      expect(load).toThrow('JOB_SECRET: 값이 필요합니다.');
    }
    const production = { NODE_ENV: 'production' };
    const minimum = 'k'.repeat(32);
    expect(loadJobSecret({ ...production, JOB_SECRET: minimum })).toBe(minimum);
    for (const value of ['k'.repeat(31), 'local-job-secret']) {
      const load = () => loadJobSecret({ ...production, JOB_SECRET: value });
      expect(load).toThrow(ConfigError);
      expect(load).toThrow('JOB_SECRET: 운영에서는 32자 이상이어야 합니다.');
    }
  });

  it.each([
    [2, '헤더 없음', undefined],
    [3, '빈 값', { 'x-job-secret': '' }],
    [4, '길이가 같은 다른 값', { 'x-job-secret': SECRET.slice(0, -1) + 'x' }],
    [5, '끝 글자가 빠진 값', { 'x-job-secret': SECRET.slice(0, -1) }],
    [6, '끝에 한 글자가 더 붙은 값', { 'x-job-secret': SECRET + 'x' }],
    [7, 'Authorization 헤더에 넣은 값', { Authorization: 'Bearer ' + SECRET }],
  ] as const)('%i. %s 요청은 DB에 닿기 전에 거절한다', async (_number, _label, headers) => {
    const { route, getDb, info, errors } = setup();
    const result = await route(makeRequest(headers), EMPTY_SEGMENT);

    expect(result.status).toBe(401);
    expect(await result.json()).toMatchObject({ error: { code: 'UNAUTHENTICATED' } });
    expect(getDb).not.toHaveBeenCalled();
    expect(JSON.stringify(info.mock.calls)).not.toContain(SECRET);
    expect(errors).not.toHaveBeenCalled();
  });

  it('8. 서버에서 비밀값을 읽을 수 없으면 모든 요청을 거절하고 오류 코드만 남긴다', async () => {
    const { route, getDb, info, errors } = setup(() => loadJobSecret({}));
    for (const value of ['', 'undefined', SECRET]) {
      const result = await route(makeRequest({ 'x-job-secret': value }), EMPTY_SEGMENT);
      expect(result.status).toBe(401);
      expect(await result.json()).toMatchObject({ error: { code: 'UNAUTHENTICATED' } });
    }

    expect(getDb).not.toHaveBeenCalled();
    expect(errors.mock.calls.map(([line]) => {
      const { time, ...fields } = JSON.parse(line);
      expect(time).toEqual(expect.any(String));
      return fields;
    })).toEqual(Array.from({ length: 3 }, () => ({ level: 'error', code: 'JOB_NOT_CONFIGURED' })));
    expect(JSON.stringify(info.mock.calls)).not.toContain(SECRET);
  });
});

describe('Vercel Cron 호출', () => {
  const url = 'https://dashboard.example.com/api/jobs/auto-visit';
  it('GET은 전용 Bearer 값만 받고 HEAD는 변경을 실행하지 않는다', async () => {
    const getDb = vi.fn(() => { throw new Error('DB 호출 금지'); });
    const route = publicRoute(createAutoVisitRoute({ getDb, cronSecret: () => SECRET }));
    for (const req of [
      new Request(url),
      new Request(url, { headers: { 'x-job-secret': SECRET } }),
      new Request(url, { headers: { authorization: 'Bearer wrong' } }),
    ]) {
      expect((await route(req, EMPTY_SEGMENT)).status).toBe(401);
    }
    const head = new Request(url, { method: 'HEAD', headers: { authorization: 'Bearer ' + SECRET } });
    expect((await route(head, EMPTY_SEGMENT)).status).toBe(405);
    expect(getDb).not.toHaveBeenCalled();
  });
});

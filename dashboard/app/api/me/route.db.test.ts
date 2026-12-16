import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { EMPTY_SEGMENT, type RouteFn } from '@/server/http';
import { useLocalAuthEnv } from '@/test/local-auth';
import { getTestDb } from '@/test/setup-db';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const API_URL = 'http://localhost:3000/api/me';

// 이름만 use 로 시작하는 vitest 도우미다. React hook 이 아니다.
// eslint-disable-next-line react-hooks/rules-of-hooks
const env = useLocalAuthEnv();
let GET: RouteFn;
beforeAll(async () => {
  ({ GET } = await import('./route'));
});

// 기본 배선의 로그는 console 로 나간다. 받아 두고 시험에서 본다.
const lines: string[] = [];
beforeEach(() => {
  lines.length = 0;
  for (const method of ['log', 'warn', 'error'] as const) {
    vi.spyOn(console, method).mockImplementation((line: string) => void lines.push(line));
  }
});
afterEach(() => {
  vi.restoreAllMocks();
});

const call = (headers: Record<string, string> = {}): Promise<Response> =>
  GET(new Request(API_URL, { headers }), EMPTY_SEGMENT);
const bearer = (token: string): Promise<Response> => call({ authorization: `Bearer ${token}` });

interface Me {
  user: { id: string; email: string; name: string | null; role: string };
  serverTime: string;
}

async function expectError(res: Response, status: number, code: string): Promise<void> {
  expect(res.status).toBe(status);
  expect(await res.json()).toMatchObject({ error: { code } });
  expect(await getTestDb().selectFrom('users').selectAll().execute()).toEqual([]);
}

describe('GET /api/me', () => {
  it('14. 익스텐션의 bearer 토큰 → 200, 나의 정보와 서버 시각', async () => {
    const before = Date.now();
    const res = await bearer(env.tokensFor({ audience: 'local-ext', name: 'Emily Carter' }).idToken);

    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    const body = (await res.json()) as Me;
    expect(body).toEqual({
      user: {
        id: expect.stringMatching(UUID_RE),
        email: 'dev@clinicbridge.co.kr',
        name: 'Emily Carter',
        role: 'counselor',
      },
      serverTime: expect.any(String),
    });
    expect(new Date(body.serverTime).toISOString()).toBe(body.serverTime);
    expect(Date.parse(body.serverTime)).toBeGreaterThanOrEqual(before);
    expect(Date.parse(body.serverTime)).toBeLessThanOrEqual(Date.now());

    const row = await getTestDb().selectFrom('users').selectAll().executeTakeFirstOrThrow();
    expect(row.id).toBe(body.user.id);

    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0]!)).toMatchObject({ route: '/api/me', method: 'GET', status: 200, userId: body.user.id });
    expect(lines[0]).not.toMatch(/emily|clinicbridge/i);
  });

  it('15. 웹의 mbx_id 쿠키 → 200', async () => {
    const res = await call({ cookie: `mbx_id=${env.tokensFor().idToken}` });

    expect(res.status).toBe(200);
    expect(((await res.json()) as Me).user).toMatchObject({ email: 'dev@clinicbridge.co.kr', name: null });
  });

  it('16. 토큰 없음 → 401 UNAUTHENTICATED, 만료 → 401 TOKEN_EXPIRED', async () => {
    await expectError(await call(), 401, 'UNAUTHENTICATED');

    const twoHoursAgo = new Date(Date.now() - 2 * 3_600_000);
    await expectError(await bearer(env.tokensFor({ now: twoHoursAgo }).idToken), 401, 'TOKEN_EXPIRED');
  });

  it('17. admin 그룹 → role admin, 회사 밖 이메일 → 403', async () => {
    const outsider = await bearer(env.tokensFor({ email: 'x@gmail.com' }).idToken);
    await expectError(outsider, 403, 'FORBIDDEN');

    const res = await bearer(env.tokensFor({ groups: ['admin'] }).idToken);
    expect(((await res.json()) as Me).user.role).toBe('admin');
  });

  // 같은 사람을 시험마다 새로 만든다: users 는 시험마다 비워지므로 캐시가 남으면 행이 생기지 않는다.
  it.each([1, 2])('useLocalAuthEnv 는 시험마다 신원 캐시를 비운다 (%i)', async () => {
    const res = await bearer(env.tokensFor().idToken);

    const { user } = (await res.json()) as Me;
    const rows = await getTestDb().selectFrom('users').select('id').execute();
    expect(rows).toEqual([{ id: user.id }]);
  });
});

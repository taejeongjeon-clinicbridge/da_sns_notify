// 익스텐션 로그인이 끝까지 이어지는지 본다: start → token → /api/me → refresh → /api/me.
// 경로 파일을 기본 배선 그대로 부른다(설정은 환경 값, 신원과 users 는 시험 DB).

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { identityFromToken } from '@/lib/auth/identity';
import { challengeOf } from '@/lib/auth/oauth';
import { EMPTY_SEGMENT, type RouteFn } from '@/server/http';
import { setupLocalAuthEnv } from '@/test/local-auth';
import { getTestDb } from '@/test/setup-db';

// 구현은 그대로 두고 부른 인자만 엿본다.
vi.mock('@/lib/auth/identity', { spy: true });

const ORIGIN = 'http://localhost:3000'; // setupLocalAuthEnv 의 APP_ORIGIN
const R = 'https://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.chromiumapp.org/auth'; // setupLocalAuthEnv 의 EXT_REDIRECT_URIS
const EMAIL = 'dev@clinicbridge.co.kr';
const VERIFIER = 'v'.repeat(43);
const STATE = 'st-0123456789_ABCDEF';

setupLocalAuthEnv();
let start: RouteFn;
let token: RouteFn;
let refresh: RouteFn;
let logout: RouteFn;
let me: RouteFn;
beforeAll(async () => {
  ({ POST: start } = await import('./start/route'));
  ({ POST: token } = await import('./token/route'));
  ({ POST: refresh } = await import('./refresh/route'));
  ({ POST: logout } = await import('./logout/route'));
  ({ GET: me } = await import('../../me/route'));
});

// 기본 배선의 로그는 console 로 나간다. 받아 두고 시험에서 본다.
const lines: string[] = [];
beforeEach(() => {
  vi.clearAllMocks();
  lines.length = 0;
  for (const method of ['log', 'warn', 'error'] as const) {
    vi.spyOn(console, method).mockImplementation((line: string) => void lines.push(line));
  }
});
afterEach(() => {
  vi.restoreAllMocks();
});

interface Tokens {
  idToken: string;
  refreshToken: string;
  expiresIn: number;
}

/** 로그인 칸을 내고, 돌아온 code 를 service worker 처럼 토큰으로 바꾼다. */
async function logIn(email: string): Promise<{ code: string; res: Response }> {
  const form = new URLSearchParams({ redirect_uri: R, code_challenge: challengeOf(VERIFIER), state: STATE, email });
  const started = await start(
    new Request(`${ORIGIN}/api/auth/extension/start`, { method: 'POST', headers: { origin: ORIGIN }, body: form }),
    EMPTY_SEGMENT,
  );
  expect(started.status).toBe(303);
  const back = new URL(started.headers.get('location')!);
  expect(back.origin + back.pathname).toBe(R);
  expect(back.searchParams.get('state')).toBe(STATE);

  const code = back.searchParams.get('code')!;
  return { code, res: await postJson(token, 'token', { code, codeVerifier: VERIFIER, redirectUri: R }) };
}

function postJson(route: RouteFn, name: string, body: unknown): Promise<Response> {
  const init = { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) };
  return route(new Request(`${ORIGIN}/api/auth/extension/${name}`, init), EMPTY_SEGMENT);
}

const getMe = (idToken: string): Promise<Response> =>
  me(new Request(`${ORIGIN}/api/me`, { headers: { authorization: `Bearer ${idToken}` } }), EMPTY_SEGMENT);

const userEmails = async (): Promise<string[]> =>
  (await getTestDb().selectFrom('users').select('email').execute()).map((row) => row.email);

describe('익스텐션 로그인 (로컬)', () => {
  it('13. start → token → /api/me', async () => {
    const { code, res } = await logIn(EMAIL);

    expect(res.status).toBe(200);
    const tokens = (await res.json()) as Tokens;
    expect(tokens).toEqual({ idToken: expect.any(String), refreshToken: expect.any(String), expiresIn: 3600 });
    // 토큰을 돌려주기 전에 신원을 확인하면서 사람을 적었다.
    expect(await userEmails()).toEqual([EMAIL]);

    const meRes = await getMe(tokens.idToken);
    expect(meRes.status).toBe(200);
    expect(await meRes.json()).toMatchObject({ user: { email: EMAIL, role: 'counselor' } });
    expect(await userEmails()).toEqual([EMAIL]);

    expect(lines).toHaveLength(3);
    for (const secret of [code, VERIFIER, STATE, tokens.idToken, tokens.refreshToken, EMAIL]) {
      expect(lines.join('\n')).not.toContain(secret);
    }
  });

  it('13. 기본 checkIdentity 는 받은 ID 토큰을 bearer 로 확인한다', async () => {
    const { idToken } = (await (await logIn(EMAIL)).res.json()) as Tokens;

    expect(identityFromToken).toHaveBeenCalledExactlyOnceWith(idToken, 'bearer');
  });

  it('14. 회사 밖 이메일 → token 이 403, 토큰도 사람도 남지 않는다', async () => {
    const { res } = await logIn('x@gmail.com');

    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: { code: 'FORBIDDEN', message: expect.any(String) } });
    expect(await userEmails()).toEqual([]);
    expect(lines.join('\n')).not.toContain('gmail');
  });

  it('15. refresh 로 받은 새 ID 토큰으로도 /api/me → 200', async () => {
    const before = (await (await logIn(EMAIL)).res.json()) as Tokens;

    const res = await postJson(refresh, 'refresh', { refreshToken: before.refreshToken });

    expect(res.status).toBe(200);
    const renewed = (await res.json()) as Partial<Tokens>;
    expect(renewed).toEqual({ idToken: expect.any(String), expiresIn: 3600 });
    expect(renewed.idToken).not.toBe(before.idToken);

    const meRes = await getMe(renewed.idToken!);
    expect(meRes.status).toBe(200);
    expect(await meRes.json()).toMatchObject({ user: { email: EMAIL } });
    expect(await userEmails()).toEqual([EMAIL]);
  });

  it('16. logout → 204, 빈 본문', async () => {
    const { refreshToken } = (await (await logIn(EMAIL)).res.json()) as Tokens;
    lines.length = 0;

    const res = await postJson(logout, 'logout', { refreshToken });

    expect(res.status).toBe(204);
    expect(await res.text()).toBe('');
    expect(lines).toHaveLength(1);
    expect(lines[0]).not.toContain(refreshToken);
  });
});

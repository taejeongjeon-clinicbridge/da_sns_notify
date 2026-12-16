import { describe, expect, it } from 'vitest';
import { devSubOf } from '@/lib/auth/dev-token';
import type { FetchLike } from '@/lib/auth/oauth';
import { createLogger } from '@/lib/log';
import { setupLocalAuthEnv } from '@/test/local-auth';
import { getTestDb } from '@/test/setup-db';
import { C } from '@/test/web-auth-fakes';
import { createWebAuth } from './auth-web';
import { createRouteKit, EMPTY_SEGMENT } from './http';

const ORIGIN = 'http://localhost:3000'; // setupLocalAuthEnv 의 APP_ORIGIN

const env = setupLocalAuthEnv();

/** login 부터 callback 까지 돈다. 코드 교환은 idToken 을 돌려준다. checkIdentity 는 넣지 않는다(기본값을 본다). */
async function logIn(idToken: string) {
  const lines: string[] = [];
  const logger = createLogger((_level, line) => lines.push(line), undefined, { NODE_ENV: 'production' });
  const fetchImpl: FetchLike = async () => ({
    status: 200,
    json: async () => ({ id_token: idToken, expires_in: 3600, refresh_token: 'cognito.refresh.token' }),
  });
  // 로그인 흐름만 Cognito 설정으로 돈다. 받은 토큰의 검증은 환경의 로컬 발급자로 한다.
  const { login, callback } = createWebAuth({ authConfig: () => C, fetchImpl, logger });
  const { publicRoute } = createRouteKit({ logger });

  const started = await publicRoute(login)(new Request(`${ORIGIN}/api/auth/login?next=/reservations`), EMPTY_SEGMENT);
  const state = new URL(started.headers.get('location')!).searchParams.get('state')!;
  const cookie = started.headers.getSetCookie()[0]!.split(';')[0]!;
  lines.length = 0;

  const res = await publicRoute(callback)(
    new Request(`${ORIGIN}/api/auth/callback?code=abc&state=${state}`, { headers: { cookie } }),
    EMPTY_SEGMENT,
  );
  return {
    status: res.status,
    location: res.headers.get('location'),
    cookies: res.headers.getSetCookie().map((line) => line.split(';')[0]),
    warned: lines.map((line) => JSON.parse(line) as Record<string, unknown>).filter((l) => l.level === 'warn'),
    lines,
  };
}

const userRows = () => getTestDb().selectFrom('users').select(['auth_sub', 'email', 'name', 'role']).execute();

describe('callback 의 기본 checkIdentity', () => {
  it('회사 이메일 → 세션 쿠키를 달고 users 행을 만든다', async () => {
    const { idToken } = env.tokensFor({ name: '김직원', groups: ['admin'] });

    const res = await logIn(idToken);

    expect(res).toMatchObject({ status: 302, location: `${ORIGIN}/reservations`, warned: [] });
    expect(res.cookies).toEqual([`mbx_id=${idToken}`, 'mbx_rt=cognito.refresh.token', 'mbx_oauth=']);
    expect(await userRows()).toEqual([
      { auth_sub: devSubOf('dev@clinicbridge.co.kr'), email: 'dev@clinicbridge.co.kr', name: '김직원', role: 'admin' },
    ]);
    expect(res.lines.join('\n')).not.toMatch(/clinicbridge|김직원/);
  });

  it.each([
    ['회사 밖 이메일', { email: 'x@gmail.com' }, 'forbidden', 'LOGIN_FORBIDDEN'],
    ['확인되지 않은 회사 이메일', { emailVerified: false }, 'forbidden', 'LOGIN_FORBIDDEN'],
    ['만료된 토큰', { now: new Date(Date.now() - 2 * 3_600_000) }, 'failed', 'LOGIN_FAILED'],
  ])('%s → 쿠키도 행도 없다', async (_name, over, reason, code) => {
    const res = await logIn(env.tokensFor(over).idToken);

    expect(res).toMatchObject({
      status: 302,
      location: `${ORIGIN}/login?error=${reason}`,
      cookies: ['mbx_oauth='],
      warned: [{ route: '/api/auth/callback', code }],
    });
    expect(await userRows()).toEqual([]);
    expect(res.lines.join('\n')).not.toMatch(/gmail|clinicbridge/);
  });
});

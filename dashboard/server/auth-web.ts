// 웹 로그인 쪽 경로의 본문(구조 문서 4-1, 5-1). 경로 파일은 이것을 publicRoute 로 감싸기만 한다.
// 토큰은 쿠키로만 나간다. 응답 본문과 로그에 넣지 않는다.
// 로컬과 운영의 갈림은 설정(cfg.mode)과 localEnabled 뿐이다. 운영에서 AUTH_MODE=local 이면
// authConfig 가 던져 refresh·logout 은 500, devLogin 은 404 다(의도한 닫힌 실패, 4-3).

import { NextResponse } from 'next/server';
import { z } from 'zod';
import { clearSessionCookies, readCookie, REFRESH_COOKIE, setSessionCookies } from '@/lib/auth/cookies';
import { issueLocalTokens, loadLocalSigner, refreshLocalTokens, type LocalSigner } from '@/lib/auth/dev-token';
import { identityFromToken } from '@/lib/auth/identity';
import { refreshTokens, revokeRefreshToken, type FetchLike, type TokenSet } from '@/lib/auth/oauth';
import {
  isLocalAuthEnabled,
  loadAppConfig,
  loadAuthConfig,
  LOCAL_WEB_CLIENT_ID,
  type AppConfig,
  type AuthConfig,
} from '@/lib/config';
import { AppError, appError, toErrorBody } from './errors';
import { assertSameOrigin, type RouteFn } from './http';

export interface WebAuthDeps {
  authConfig: () => AuthConfig;
  appConfig: () => AppConfig;
  localEnabled: () => boolean;
  localSigner: () => LocalSigner;
  /** Cognito 호출. 없으면 oauth.ts 의 기본값. */
  fetchImpl?: FetchLike;
  /** 로그인 callback 이 쿠키를 달기 전에 부른다(Task 10). 받을 수 없는 사람이면 던진다. */
  checkIdentity: (idToken: string) => Promise<void>;
  now: () => Date;
}
export interface WebAuth {
  devLogin: RouteFn;
  refresh: RouteFn;
  logout: RouteFn;
}

// 경로 파일이 import 될 때 만들어진다. 설정과 키는 요청이 올 때 읽는다.
const defaultDeps: WebAuthDeps = {
  authConfig: () => loadAuthConfig(),
  appConfig: () => loadAppConfig(),
  localEnabled: () => isLocalAuthEnabled(),
  localSigner: () => loadLocalSigner(loadAuthConfig()),
  checkIdentity: async (idToken) => {
    await identityFromToken(idToken, 'cookie');
  },
  now: () => new Date(),
};

const DevLoginBody = z.strictObject({
  email: z.email(),
  name: z.string().min(1).max(100).optional(),
  role: z.enum(['counselor', 'admin']).default('counselor'),
  emailVerified: z.boolean().default(true),
});

export function createWebAuth(deps: Partial<WebAuthDeps> = {}): WebAuth {
  const d: WebAuthDeps = { ...defaultDeps, ...deps };

  function refreshSession(cfg: AuthConfig, refreshToken: string): Promise<TokenSet> {
    return cfg.mode === 'local'
      ? refreshLocalTokens(d.localSigner(), { refreshToken, audience: LOCAL_WEB_CLIENT_ID, now: d.now() })
      : refreshTokens(cfg, { client: 'web', refreshToken }, d.fetchImpl);
  }

  return {
    /** 로컬 전용. 이메일 도메인은 보지 않는다: 막는 것은 매 요청의 identityFrom 이다. */
    async devLogin(req) {
      if (!d.localEnabled()) throw appError('NOT_FOUND');
      assertSameOrigin(req, d.appConfig().appOrigin);

      const body = DevLoginBody.safeParse(await readJson(req));
      if (!body.success) throw appError('VALIDATION');
      const { email, name, role, emailVerified } = body.data;

      const tokens = issueLocalTokens(d.localSigner(), {
        audience: LOCAL_WEB_CLIENT_ID,
        profile: { email, name: name ?? null, emailVerified, groups: role === 'admin' ? ['admin'] : [] },
        now: d.now(),
      });
      const res = noContent();
      setSessionCookies(res, tokens);
      return res;
    },

    async refresh(req) {
      assertSameOrigin(req, d.appConfig().appOrigin);
      const cfg = d.authConfig();
      const refreshToken = readCookie(req, REFRESH_COOKIE);
      try {
        if (!refreshToken) throw appError('REFRESH_INVALID');
        const tokens = await refreshSession(cfg, refreshToken);
        const res = noContent();
        setSessionCookies(res, tokens);
        return res;
      } catch (err) {
        // 거절된 갱신만 세션을 끝낸다. Cognito 장애나 설정 오류로는 쿠키를 지우지 않는다.
        if (!(err instanceof AppError) || err.code !== 'REFRESH_INVALID') throw err;
        // 던지면 publicRoute 가 응답을 새로 만들어 쿠키를 지울 수 없다.
        const { status, body } = toErrorBody(err);
        const res = NextResponse.json(body, { status });
        clearSessionCookies(res);
        return res;
      }
    },

    async logout(req) {
      assertSameOrigin(req, d.appConfig().appOrigin);
      const cfg = d.authConfig();
      const refreshToken = readCookie(req, REFRESH_COOKIE);
      // 시도만 한다: 폐기가 실패해도 revokeRefreshToken 은 던지지 않는다.
      if (cfg.mode === 'cognito' && refreshToken) {
        await revokeRefreshToken(cfg, { client: 'web', refreshToken }, d.fetchImpl);
      }
      const res = noContent();
      clearSessionCookies(res);
      return res;
    },
  };
}

export const webAuth: WebAuth = createWebAuth();

function noContent(): NextResponse {
  return new NextResponse(null, { status: 204 });
}

/** JSON 이 아니면 VALIDATION. 모양은 부르는 쪽의 schema 가 본다. */
async function readJson(req: Request): Promise<unknown> {
  const text = await req.text();
  try {
    return JSON.parse(text);
  } catch {
    throw appError('VALIDATION');
  }
}

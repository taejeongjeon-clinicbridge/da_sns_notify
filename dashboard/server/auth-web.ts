// 웹 로그인 쪽 경로의 본문(구조 문서 4-1, 5-1). 경로 파일은 이것을 publicRoute 로 감싸기만 한다.
// 토큰은 쿠키로만 나간다. 응답 본문과 로그에 넣지 않는다.
// 로컬과 운영의 갈림은 설정(cfg.mode)과 localEnabled 뿐이다. 운영에서 AUTH_MODE=local 이면
// authConfig 가 던져 devLogin 만 404 이고 나머지는 500 이다(의도한 닫힌 실패, 4-3).

import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  clearFlowCookie,
  clearSessionCookies,
  OAUTH_COOKIE,
  readCookie,
  REFRESH_COOKIE,
  setFlowCookie,
  setSessionCookies,
  SUPABASE_OAUTH_COOKIE,
} from '@/lib/auth/cookies';
import { issueLocalTokens, loadLocalSigner, refreshLocalTokens, type LocalSigner } from '@/lib/auth/dev-token';
import { identityFromToken } from '@/lib/auth/identity';
import {
  buildAuthorizeUrl,
  exchangeCode,
  makePkce,
  makeState,
  refreshTokens,
  revokeRefreshToken,
  webRedirectUri,
  type FetchLike,
  type TokenSet,
} from '@/lib/auth/oauth';
import {
  isLocalAuthEnabled,
  loadAppConfig,
  loadAuthConfig,
  LOCAL_WEB_CLIENT_ID,
  type AppConfig,
  type AuthConfig,
} from '@/lib/config';
import { log, type Logger } from '@/lib/log';
import { AppError, appError, toErrorBody } from './errors';
import { assertSameOrigin, readJsonObject, type RouteFn } from './http';

export interface WebAuthDeps {
  authConfig: () => AuthConfig;
  appConfig: () => AppConfig;
  localEnabled: () => boolean;
  localSigner: () => LocalSigner;
  /** 인증 서버 호출. 없으면 oauth.ts 의 기본값. */
  fetchImpl?: FetchLike;
  /** callback 이 세션 쿠키를 달기 전에 부른다. 받을 수 없는 사람이면 던진다. */
  checkIdentity: (idToken: string) => Promise<void>;
  now: () => Date;
  /** 실패한 callback 의 이유 한 줄과, 예상 못 한 오류의 debugError 만 남긴다. 요청마다의 줄은 publicRoute 가 남긴다. */
  logger: Logger;
}
export interface WebAuth {
  devLogin: RouteFn;
  refresh: RouteFn;
  logout: RouteFn;
  login: RouteFn;
  callback: RouteFn;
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
  logger: log,
};

const DevLoginBody = z.strictObject({
  email: z.email(),
  name: z.string().min(1).max(100).optional(),
  role: z.enum(['counselor', 'admin']).default('counselor'),
  emailVerified: z.boolean().default(true),
});

/** login 이 mbx_oauth 쿠키에 넣고 callback 이 꺼내는 값. */
const LoginFlow = z.object({ state: z.string().min(1), verifier: z.string().min(1), next: z.string() });
type LoginFlow = z.infer<typeof LoginFlow>;

// 실패한 callback 의 이유(/login?error=<이유>)와 로그의 code. 302 만으로는 성공과 실패를 가를 수 없어 로그에 남긴다.
const LOGIN_FAILURE_CODES = {
  state: 'LOGIN_STATE',
  denied: 'LOGIN_DENIED',
  failed: 'LOGIN_FAILED',
  forbidden: 'LOGIN_FORBIDDEN',
} as const;
type LoginFailure = keyof typeof LOGIN_FAILURE_CODES;

export const DEFAULT_AFTER_LOGIN = '/analytics';
const NEXT_MAX = 2000;
// 우리 사이트 안의 경로만. 브라우저는 `\` 를 `/` 로 읽고 탭과 줄바꿈을 지운다(`/<탭>/evil.com` → `//evil.com`).
const NEXT_RE = /^\/(?![/\\])\P{Cc}*$/u;

/** 로그인 뒤 돌아갈 경로. 받을 수 없는 값이면 기본 화면. */
export function safeNextPath(next: string | null | undefined): string {
  if (!next || next.length > NEXT_MAX || !NEXT_RE.test(next)) return DEFAULT_AFTER_LOGIN;
  // 점 구간을 풀면 `//evil.com` 이 되는 값도 막는다(`/.//evil.com`).
  return new URL(next, 'http://next.invalid').pathname.startsWith('//') ? DEFAULT_AFTER_LOGIN : next;
}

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

      const body = DevLoginBody.safeParse(await readJsonObject(req));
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
        if (cfg.mode === 'supabase') {
          try {
            await d.checkIdentity(tokens.idToken);
          } catch (err) {
            if (err instanceof AppError && err.code === 'FORBIDDEN') throw appError('REFRESH_INVALID');
            throw err;
          }
        }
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
      if (cfg.mode !== 'local' && refreshToken) {
        await revokeRefreshToken(cfg, { client: 'web', refreshToken }, d.fetchImpl);
      }
      const res = noContent();
      clearSessionCookies(res);
      if (cfg.mode === 'supabase') clearFlowCookie(res, SUPABASE_OAUTH_COOKIE);
      return res;
    },

    /** 로컬은 개발 로그인 칸이 있는 로그인 화면으로, 운영은 Cognito 로 보낸다. */
    async login(req) {
      const cfg = d.authConfig();
      const { appOrigin } = d.appConfig();
      const next = safeNextPath(new URL(req.url).searchParams.get('next'));
      if (cfg.mode === 'local') return found(`${appOrigin}/login?${new URLSearchParams({ next })}`);

      const state = makeState();
      const { verifier, challenge } = makePkce();
      const res = found(
        buildAuthorizeUrl(cfg, {
          client: 'web',
          redirectUri: webRedirectUri(appOrigin),
          state,
          codeChallenge: challenge,
        }),
      );
      const flowCookie = cfg.mode === 'supabase' ? SUPABASE_OAUTH_COOKIE : OAUTH_COOKIE;
      setFlowCookie(res, flowCookie, encodeFlow({ state, verifier, next }));
      return res;
    },

    /** 어느 단계든 실패하면 그 뒤 단계를 하지 않는다. 설정 오류만 302 가 아니라 500 이다. */
    async callback(req) {
      const cfg = d.authConfig();
      if (cfg.mode === 'local') throw appError('NOT_FOUND'); // 돌아올 Cognito 가 없다.
      const { appOrigin } = d.appConfig();
      const flowCookie = cfg.mode === 'supabase' ? SUPABASE_OAUTH_COOKIE : OAUTH_COOKIE;

      const fail = (reason: LoginFailure): NextResponse => {
        d.logger.warn({ route: '/api/auth/callback', code: LOGIN_FAILURE_CODES[reason] });
        const res = found(`${appOrigin}/login?error=${reason}`);
        clearFlowCookie(res, flowCookie);
        return res;
      };

      const query = new URL(req.url).searchParams;
      const flow = decodeFlow(readCookie(req, flowCookie));
      if (cfg.mode === 'supabase' && (!flow || query.get('state') !== flow.state)) return fail('state');
      if (query.has('error')) return fail('denied');
      const code = query.get('code');
      if (!flow || query.get('state') !== flow.state || !code) return fail('state');

      let tokens: TokenSet;
      try {
        tokens = await exchangeCode(
          cfg,
          { client: 'web', code, codeVerifier: flow.verifier, redirectUri: webRedirectUri(appOrigin) },
          d.fetchImpl,
        );
        await d.checkIdentity(tokens.idToken);
      } catch (err) {
        if (!(err instanceof AppError)) d.logger.debugError(err);
        return fail(err instanceof AppError && err.code === 'FORBIDDEN' ? 'forbidden' : 'failed');
      }

      // 쿠키도 브라우저가 보낸 값이다. next 를 다시 거른다.
      const res = found(`${appOrigin}${safeNextPath(flow.next)}`);
      // refresh_token 이 오지 않으면 앞 사람의 mbx_rt 가 남는다. 먼저 지우고, 온 값이 같은 이름을 덮는다.
      clearSessionCookies(res);
      setSessionCookies(res, tokens);
      clearFlowCookie(res, flowCookie);
      return res;
    },
  };
}

export const webAuth: WebAuth = createWebAuth();

function noContent(): NextResponse {
  return new NextResponse(null, { status: 204 });
}

function found(location: string): NextResponse {
  return NextResponse.redirect(location, { status: 302, headers: { 'Referrer-Policy': 'no-referrer' } });
}

function encodeFlow(flow: LoginFlow): string {
  return Buffer.from(JSON.stringify(flow)).toString('base64url');
}

/** 없거나 읽을 수 없거나 모양이 다르면 null. */
function decodeFlow(cookie: string | null): LoginFlow | null {
  if (!cookie) return null;
  try {
    return LoginFlow.parse(JSON.parse(Buffer.from(cookie, 'base64url').toString()));
  } catch {
    return null;
  }
}

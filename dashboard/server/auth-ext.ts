// 익스텐션 로그인 쪽 경로의 본문(구조 문서 4-2, 5-1). 경로 파일은 이것을 publicRoute 로 감싸기만 한다.
// 익스텐션은 launchWebAuthFlow 로 start 를 열고 redirect_uri(https://<확장 ID>.chromiumapp.org/auth)에서 code 를 받는다.
// 보내는 곳은 언제나 EXT_REDIRECT_URIS 에 글자 그대로 있는 주소다. 로컬이든 중계든 이 검사를 지난다.
// 그 code 를 service worker 가 token 으로 바꾸고, refresh 로 이어 쓰고, logout 으로 끝낸다. 이 셋은 JSON 만 주고받는다:
// 쿠키를 쓰지 않으므로 Origin 을 보지 않는다.
// code·state·code_challenge·토큰은 로그에 넣지 않고, CORS 헤더를 달지 않는다.

import { NextResponse } from 'next/server';
import { z } from 'zod';
import { clearFlowCookie, EXT_COOKIE, readCookie, setFlowCookie, SUPABASE_EXT_COOKIE } from '@/lib/auth/cookies';
import {
  issueLocalCode,
  issueLocalTokens,
  loadLocalSigner,
  redeemLocalCode,
  refreshLocalTokens,
  type LocalSigner,
} from '@/lib/auth/dev-token';
import { identityFromToken } from '@/lib/auth/identity';
import {
  buildAuthorizeUrl,
  exchangeCode,
  extRelayRedirectUri,
  refreshTokens,
  revokeRefreshToken,
  type FetchLike,
  type TokenSet,
} from '@/lib/auth/oauth';
import {
  isLocalAuthEnabled,
  loadAppConfig,
  loadAuthConfig,
  LOCAL_EXT_CLIENT_ID,
  type AppConfig,
  type AuthConfig,
} from '@/lib/config';
import { AppError, appError, toErrorBody } from './errors';
import { assertSameOrigin, parseInput, readJsonObject, type RouteFn } from './http';

export interface ExtAuthDeps {
  authConfig: () => AuthConfig;
  appConfig: () => AppConfig;
  localEnabled: () => boolean;
  localSigner: () => LocalSigner;
  /** 인증 서버 호출. 없으면 oauth.ts 의 기본값. */
  fetchImpl?: FetchLike;
  /** token 이 토큰을 돌려주기 전에 부른다. 받을 수 없는 사람이면 던진다. */
  checkIdentity: (idToken: string) => Promise<void>;
  now: () => Date;
}
export interface ExtAuth {
  start: RouteFn;
  startLocalSubmit: RouteFn;
  callback: RouteFn;
  token: RouteFn;
  refresh: RouteFn;
  logout: RouteFn;
}

// 경로 파일이 import 될 때 만들어진다. 설정과 키는 요청이 올 때 읽는다.
const defaultDeps: ExtAuthDeps = {
  authConfig: () => loadAuthConfig(),
  appConfig: () => loadAppConfig(),
  localEnabled: () => isLocalAuthEnabled(),
  localSigner: () => loadLocalSigner(loadAuthConfig()),
  checkIdentity: async (idToken) => {
    await identityFromToken(idToken, 'bearer');
  },
  now: () => new Date(),
};

const START_PATH = '/api/auth/extension/start';
const LOCAL_LOGIN_TITLE = '로컬 개발용 로그인 (익스텐션)';

const BAD_FORMAT = '형식이 올바르지 않습니다.';
const URI_NOT_ALLOWED = '허용하지 않은 주소입니다.';
const State = z.string(BAD_FORMAT).regex(/^[A-Za-z0-9_-]{16,128}$/, BAD_FORMAT);

/** start 의 쿼리와 로컬 폼이 함께 쓰는 값. 주소는 앞부분이 아니라 글자 전체가 목록의 것과 같아야 한다. */
const startParams = (app: AppConfig) =>
  z.object({
    redirect_uri: z.string(BAD_FORMAT).refine((uri) => app.extRedirectUris.includes(uri), URI_NOT_ALLOWED),
    code_challenge: z.string(BAD_FORMAT).regex(/^[A-Za-z0-9_-]{43}$/, BAD_FORMAT),
    state: State,
  });
type StartParams = z.infer<ReturnType<typeof startParams>>;

const localForm = (app: AppConfig) =>
  startParams(app)
    .extend({
      email: z.email(BAD_FORMAT),
      role: z.enum(['counselor', 'admin'], BAD_FORMAT).default('counselor'),
    })
    .strict();

/** 중계 로그인 동안 mbx_ext 에 두는 것. 서명이 없으므로 돌아올 때 redirectUri 를 목록과 다시 맞춘다. */
const RelayFlow = z.object({ state: State, redirectUri: z.string() });
type RelayFlow = z.infer<typeof RelayFlow>;

const TokenBody = z.strictObject({
  code: z.string(BAD_FORMAT).min(1, BAD_FORMAT).max(4096, BAD_FORMAT),
  codeVerifier: z.string(BAD_FORMAT).regex(/^[A-Za-z0-9._~-]{43,128}$/, BAD_FORMAT),
  redirectUri: z.string(BAD_FORMAT),
});
type TokenBody = z.infer<typeof TokenBody>;

/** refresh 와 logout 이 함께 쓴다. */
const RefreshTokenBody = z.strictObject({
  refreshToken: z.string(BAD_FORMAT).min(1, BAD_FORMAT).max(8192, BAD_FORMAT),
});

export function createExtAuth(deps: Partial<ExtAuthDeps> = {}): ExtAuth {
  const d: ExtAuthDeps = { ...defaultDeps, ...deps };

  async function redeemCode(cfg: AuthConfig, app: AppConfig, body: TokenBody): Promise<TokenSet> {
    if (cfg.mode === 'local') {
      const signer = d.localSigner();
      const profile = await redeemLocalCode(signer, body);
      return issueLocalTokens(signer, { audience: LOCAL_EXT_CLIENT_ID, profile, now: d.now() });
    }
    const relay = cfg.mode === 'supabase' || app.extAuthRelay;
    const redirectUri = relay ? extRelayRedirectUri(app.appOrigin) : body.redirectUri;
    return exchangeCode(cfg, { ...body, client: 'ext', redirectUri }, d.fetchImpl);
  }

  return {
    /** Cognito 로 보낸다. 로컬이면 같은 주소가 개발용 로그인 칸을 보여 준다. */
    async start(req) {
      const cfg = d.authConfig();
      const app = d.appConfig();
      const params = parseInput(startParams(app), Object.fromEntries(new URL(req.url).searchParams));

      if (cfg.mode === 'local') return localLoginPage(app, params);

      const relay = cfg.mode === 'supabase' || app.extAuthRelay;
      const flowCookie = cfg.mode === 'supabase' ? SUPABASE_EXT_COOKIE : EXT_COOKIE;
      const { redirect_uri: redirectUri, code_challenge: codeChallenge, state } = params;
      const res = NextResponse.redirect(
        buildAuthorizeUrl(cfg, {
          client: 'ext',
          redirectUri: relay ? extRelayRedirectUri(app.appOrigin) : redirectUri,
          state,
          codeChallenge,
        }),
        302,
      );
      if (relay) setFlowCookie(res, flowCookie, encodeRelayFlow({ state, redirectUri }));
      return res;
    },

    /** 로컬 전용. 이메일 도메인은 보지 않는다: 막는 것은 token 의 checkIdentity 다. */
    async startLocalSubmit(req) {
      if (!d.localEnabled()) throw appError('NOT_FOUND');
      const app = d.appConfig();
      assertSameOrigin(req, app.appOrigin);

      const form = parseInput(localForm(app), Object.fromEntries(new URLSearchParams(await req.text())));
      const code = issueLocalCode(d.localSigner(), {
        profile: { email: form.email, name: null, emailVerified: true, groups: form.role === 'admin' ? ['admin'] : [] },
        redirectUri: form.redirect_uri,
        codeChallenge: form.code_challenge,
        now: d.now(),
      });
      return NextResponse.redirect(withQuery(form.redirect_uri, { code, state: form.state }), 303);
    },

    /** 인증 서버에서 돌아온 코드를 등록된 확장 프로그램 주소로 보낸다. */
    async callback(req) {
      const app = d.appConfig();
      const cfg = d.authConfig();
      const flowCookie = cfg.mode === 'supabase' ? SUPABASE_EXT_COOKIE : EXT_COOKIE;
      if (cfg.mode !== 'supabase' && !app.extAuthRelay) throw appError('NOT_FOUND');

      const target = relayTarget(req, app, flowCookie);
      if (target === null) {
        // 던지면 publicRoute 가 응답을 새로 만들어 쿠키를 지울 수 없다.
        const { status, body } = toErrorBody(appError('VALIDATION'));
        const res = NextResponse.json(body, { status });
        clearFlowCookie(res, flowCookie);
        return res;
      }
      const res = NextResponse.redirect(target, { status: 302, headers: { 'Referrer-Policy': 'no-referrer' } });
      clearFlowCookie(res, flowCookie);
      return res;
    },

    /** 받을 수 없는 사람(회사 밖 이메일 등)이면 토큰을 돌려주지 않는다. */
    async token(req) {
      const cfg = d.authConfig();
      const body = parseInput(TokenBody, await readJsonObject(req));
      const app = d.appConfig();
      if (!app.extRedirectUris.includes(body.redirectUri)) {
        throw appError('VALIDATION', undefined, { redirectUri: URI_NOT_ALLOWED });
      }

      const { idToken, refreshToken, expiresIn } = await redeemCode(cfg, app, body);
      if (refreshToken === undefined) throw appError('INTERNAL');
      await d.checkIdentity(idToken);
      return NextResponse.json({ idToken, refreshToken, expiresIn });
    },

    /** 세션을 갱신하고 Supabase 사용자는 현재 접근 권한을 다시 확인한다. */
    async refresh(req) {
      const cfg = d.authConfig();
      const { refreshToken } = parseInput(RefreshTokenBody, await readJsonObject(req));
      const renewed: TokenSet =
        cfg.mode === 'local'
          ? await refreshLocalTokens(d.localSigner(), { refreshToken, audience: LOCAL_EXT_CLIENT_ID, now: d.now() })
          : await refreshTokens(cfg, { client: 'ext', refreshToken }, d.fetchImpl);
      if (cfg.mode === 'supabase') {
        try {
          await d.checkIdentity(renewed.idToken);
        } catch (err) {
          if (err instanceof AppError && err.code === 'FORBIDDEN') throw appError('REFRESH_INVALID');
          throw err;
        }
      }
      // 새 갱신 토큰은 회전이 켜졌을 때만 온다. 없으면 키도 없다.
      return NextResponse.json(renewed);
    },

    async logout(req) {
      const cfg = d.authConfig();
      const { refreshToken } = parseInput(RefreshTokenBody, await readJsonObject(req));
      // 시도만 한다: 폐기가 실패해도 revokeRefreshToken 은 던지지 않는다.
      if (cfg.mode !== 'local') await revokeRefreshToken(cfg, { client: 'ext', refreshToken }, d.fetchImpl);
      return new NextResponse(null, { status: 204 });
    },
  };
}

export const extAuth: ExtAuth = createExtAuth();

/** 중계 콜백이 보낼 주소. 쿠키의 로그인과 맞지 않거나 전할 것이 없으면 null. */
function relayTarget(req: Request, app: AppConfig, flowCookie: string): URL | null {
  const query = new URL(req.url).searchParams;
  const flow = decodeRelayFlow(readCookie(req, flowCookie));
  if (flow === null || flow.state !== query.get('state') || !app.extRedirectUris.includes(flow.redirectUri)) return null;

  const error = query.get('error');
  if (error !== null) return withQuery(flow.redirectUri, { error, state: flow.state });
  const code = query.get('code');
  return code ? withQuery(flow.redirectUri, { code, state: flow.state }) : null;
}

function encodeRelayFlow(flow: RelayFlow): string {
  return Buffer.from(JSON.stringify(flow)).toString('base64url');
}

function decodeRelayFlow(cookie: string | null): RelayFlow | null {
  if (cookie === null) return null;
  try {
    return RelayFlow.parse(JSON.parse(Buffer.from(cookie, 'base64url').toString('utf8')));
  } catch {
    return null;
  }
}

/** 검사를 지난 주소에만 쓴다. */
function withQuery(redirectUri: string, params: Record<string, string>): URL {
  const url = new URL(redirectUri);
  for (const [name, value] of Object.entries(params)) url.searchParams.set(name, value);
  return url;
}

function localLoginPage(app: AppConfig, params: StartParams): NextResponse {
  const hidden = Object.entries(params).map(
    ([name, value]) => `<input type="hidden" name="${escapeHtml(name)}" value="${escapeHtml(value)}">`,
  );
  const html = `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${LOCAL_LOGIN_TITLE}</title>
</head>
<body>
<h1>${LOCAL_LOGIN_TITLE}</h1>
<form method="post" action="${START_PATH}">
${hidden.join('\n')}
<p><label for="email">이메일</label>
<input type="email" id="email" name="email" required value="${escapeHtml(`dev@${app.allowedEmailDomain}`)}"></p>
<p><label for="role">권한</label>
<select id="role" name="role">
<option value="counselor">상담사</option>
<option value="admin">관리자</option>
</select></p>
<button type="submit">로그인</button>
</form>
</body>
</html>
`;
  return new NextResponse(html, { headers: { 'content-type': 'text/html; charset=utf-8' } });
}

const HTML_ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => HTML_ESCAPES[char]!);
}

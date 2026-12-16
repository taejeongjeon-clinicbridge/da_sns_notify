// 익스텐션 로그인 쪽 경로의 본문(구조 문서 4-2, 5-1). 경로 파일은 이것을 publicRoute 로 감싸기만 한다.
// 익스텐션은 launchWebAuthFlow 로 start 를 열고 redirect_uri(https://<확장 ID>.chromiumapp.org/auth)에서 code 를 받는다.
// 보내는 곳은 언제나 EXT_REDIRECT_URIS 에 글자 그대로 있는 주소다. 로컬이든 중계든 이 검사를 지난다.
// code·state·code_challenge 는 로그에 넣지 않고, CORS 헤더를 달지 않는다.

import { NextResponse } from 'next/server';
import { z } from 'zod';
import { clearFlowCookie, EXT_COOKIE, readCookie, setFlowCookie } from '@/lib/auth/cookies';
import { issueLocalCode, loadLocalSigner, type LocalSigner } from '@/lib/auth/dev-token';
import { identityFromToken } from '@/lib/auth/identity';
import { buildAuthorizeUrl, extRelayRedirectUri, type FetchLike } from '@/lib/auth/oauth';
import { isLocalAuthEnabled, loadAppConfig, loadAuthConfig, type AppConfig, type AuthConfig } from '@/lib/config';
import { appError, toErrorBody } from './errors';
import { assertSameOrigin, type RouteFn } from './http';

export interface ExtAuthDeps {
  authConfig: () => AuthConfig;
  appConfig: () => AppConfig;
  localEnabled: () => boolean;
  localSigner: () => LocalSigner;
  /** Cognito 호출. 없으면 oauth.ts 의 기본값. */
  fetchImpl?: FetchLike;
  /** token 이 토큰을 돌려주기 전에 부른다(Task 13). 받을 수 없는 사람이면 던진다. */
  checkIdentity: (idToken: string) => Promise<void>;
  now: () => Date;
}
export interface ExtAuth {
  start: RouteFn;
  startLocalSubmit: RouteFn;
  callback: RouteFn;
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
const State = z.string(BAD_FORMAT).regex(/^[A-Za-z0-9_-]{16,128}$/, BAD_FORMAT);

/** start 의 쿼리와 로컬 폼이 함께 쓰는 값. 주소는 앞부분이 아니라 글자 전체가 목록의 것과 같아야 한다. */
const startParams = (app: AppConfig) =>
  z.object({
    redirect_uri: z.string(BAD_FORMAT).refine((uri) => app.extRedirectUris.includes(uri), '허용하지 않은 주소입니다.'),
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

export function createExtAuth(deps: Partial<ExtAuthDeps> = {}): ExtAuth {
  const d: ExtAuthDeps = { ...defaultDeps, ...deps };

  return {
    /** Cognito 로 보낸다. 로컬이면 같은 주소가 개발용 로그인 칸을 보여 준다. */
    async start(req) {
      const cfg = d.authConfig();
      const app = d.appConfig();
      const params = parse(startParams(app), new URL(req.url).searchParams);

      if (cfg.mode === 'local') return localLoginPage(app, params);

      const { redirect_uri: redirectUri, code_challenge: codeChallenge, state } = params;
      const res = NextResponse.redirect(
        buildAuthorizeUrl(cfg, {
          client: 'ext',
          redirectUri: app.extAuthRelay ? extRelayRedirectUri(app.appOrigin) : redirectUri,
          state,
          codeChallenge,
        }),
        302,
      );
      if (app.extAuthRelay) setFlowCookie(res, EXT_COOKIE, encodeRelayFlow({ state, redirectUri }));
      return res;
    },

    /** 로컬 전용. 이메일 도메인은 보지 않는다: 막는 것은 token 의 checkIdentity 다. */
    async startLocalSubmit(req) {
      if (!d.localEnabled()) throw appError('NOT_FOUND');
      const app = d.appConfig();
      assertSameOrigin(req, app.appOrigin);

      const form = parse(localForm(app), new URLSearchParams(await req.text()));
      const code = issueLocalCode(d.localSigner(), {
        profile: { email: form.email, name: null, emailVerified: true, groups: form.role === 'admin' ? ['admin'] : [] },
        redirectUri: form.redirect_uri,
        codeChallenge: form.code_challenge,
        now: d.now(),
      });
      return NextResponse.redirect(withQuery(form.redirect_uri, { code, state: form.state }), 303);
    },

    /** Cognito 가 chromiumapp.org 주소를 받지 않을 때의 대안(EXT_AUTH_RELAY=1). 쿼리로 받은 주소로는 보내지 않는다. */
    async callback(req) {
      const app = d.appConfig();
      if (!app.extAuthRelay) throw appError('NOT_FOUND');

      const target = relayTarget(req, app);
      if (target === null) {
        // 던지면 publicRoute 가 응답을 새로 만들어 쿠키를 지울 수 없다.
        const { status, body } = toErrorBody(appError('VALIDATION'));
        const res = NextResponse.json(body, { status });
        clearFlowCookie(res, EXT_COOKIE);
        return res;
      }
      const res = NextResponse.redirect(target, 302);
      clearFlowCookie(res, EXT_COOKIE);
      return res;
    },
  };
}

export const extAuth: ExtAuth = createExtAuth();

/** 중계 콜백이 보낼 주소. 쿠키의 로그인과 맞지 않거나 전할 것이 없으면 null. */
function relayTarget(req: Request, app: AppConfig): URL | null {
  const query = new URL(req.url).searchParams;
  const flow = decodeRelayFlow(readCookie(req, EXT_COOKIE));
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

/** 어긋난 이름을 모두 fields 에 모아 VALIDATION 으로 던진다. 모르는 이름은 `_`. */
function parse<T>(schema: z.ZodType<T>, params: URLSearchParams): T {
  const parsed = schema.safeParse(Object.fromEntries(params));
  if (parsed.success) return parsed.data;
  const fields = parsed.error.issues.map((issue) => [issue.path.join('.') || '_', issue.message]);
  throw appError('VALIDATION', undefined, Object.fromEntries(fields));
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

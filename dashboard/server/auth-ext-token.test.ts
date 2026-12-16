import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { devSubOf, generateDevKeyPair, issueLocalTokens, type LocalSigner } from '@/lib/auth/dev-token';
import { challengeOf, type FetchLike } from '@/lib/auth/oauth';
import { createVerifier } from '@/lib/auth/verifier';
import {
  ConfigError,
  LOCAL_EXT_CLIENT_ID,
  LOCAL_WEB_CLIENT_ID,
  type AppConfig,
  type AuthConfig,
} from '@/lib/config';
import { createLogger } from '@/lib/log';
import { createExtAuth, extAuth, type ExtAuth, type ExtAuthDeps } from './auth-ext';
import { appError } from './errors';
import { createRouteKit, EMPTY_SEGMENT } from './http';

const LOCAL_ORIGIN = 'http://localhost:3000';
const PROD_ORIGIN = 'https://app.example.com';
const COGNITO_DOMAIN = 'x.auth.ap-northeast-2.amazoncognito.com';

const R = 'https://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.chromiumapp.org/auth';
const R2 = 'https://bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb.chromiumapp.org/auth';
const V = 'v'.repeat(43);
const ST = 'st-0123456789_ABCDEF';
const EMAIL = 'dev@clinicbridge.co.kr';

/** 로컬 설정. 키 파일은 읽지 않는다(서명자를 시험이 넣는다). */
const L: AuthConfig = {
  mode: 'local',
  issuer: 'http://localhost:3000/local-issuer',
  jwksUri: 'http://localhost:3000/local-issuer/.well-known/jwks.json',
  webClientId: LOCAL_WEB_CLIENT_ID,
  extClientId: LOCAL_EXT_CLIENT_ID,
  cognito: null,
  local: { jwksFile: '.dev/jwks.json', privateKeyFile: '.dev/private.pem' },
};

/** 운영 설정. */
const C: AuthConfig = {
  mode: 'cognito',
  issuer: 'https://cognito-idp.ap-northeast-2.amazonaws.com/ap-northeast-2_AbCd12345',
  jwksUri: 'https://cognito-idp.ap-northeast-2.amazonaws.com/ap-northeast-2_AbCd12345/.well-known/jwks.json',
  webClientId: 'web123',
  extClientId: 'ext456',
  cognito: { region: 'ap-northeast-2', userPoolId: 'ap-northeast-2_AbCd12345', domain: COGNITO_DOMAIN },
  local: null,
};

const signer: LocalSigner = { ...generateDevKeyPair(), issuer: L.issuer };
const verify = createVerifier(L, { jwks: signer.jwks });

type Reply = { status: number; body?: unknown } | { reject: unknown };
const TOKENS = { id_token: 'i', access_token: 'a', expires_in: 3600, refresh_token: 'r' };

/** 받은 주소와 폼 본문을 기록하고 정해 준 응답을 돌려준다. */
function fakeFetch(reply: Reply = { status: 200, body: TOKENS }) {
  const calls: { url: string; form: Record<string, string> }[] = [];
  const fetchImpl: FetchLike = async (url, init) => {
    calls.push({ url, form: Object.fromEntries(new URLSearchParams(init.body)) });
    if ('reject' in reply) throw reply.reject;
    return { status: reply.status, json: async () => reply.body };
  };
  return { fetchImpl, calls };
}

interface SetupOptions {
  app?: Partial<AppConfig>;
  deps?: Partial<ExtAuthDeps>;
}

/** 기본 fetchImpl 은 부르면 던진다: Cognito 로 나가는 시험만 fakeFetch 를 넣는다. */
function setup(cfg: AuthConfig, { app, deps: over }: SetupOptions = {}) {
  const deps = {
    authConfig: () => cfg,
    appConfig: () => ({
      appOrigin: cfg.mode === 'local' ? LOCAL_ORIGIN : PROD_ORIGIN,
      allowedEmailDomain: 'clinicbridge.co.kr',
      extRedirectUris: [R],
      extAuthRelay: false,
      ...app,
    }),
    localEnabled: () => cfg.mode === 'local',
    localSigner: vi.fn(() => signer),
    fetchImpl: vi.fn<FetchLike>(async () => {
      throw new Error('이 시험은 Cognito 를 부르지 않는다.');
    }),
    checkIdentity: vi.fn<ExtAuthDeps['checkIdentity']>(async () => {}),
    now: () => new Date(),
    ...over,
  };
  return { ...wrap(createExtAuth(deps)), deps };
}

/** 경로 파일처럼 publicRoute 로 감싼 핸들러와 모은 로그 줄. */
function wrap(auth: ExtAuth) {
  const lines: string[] = [];
  const logger = createLogger((_level, line) => lines.push(line), undefined, { NODE_ENV: 'production' });
  const { publicRoute } = createRouteKit({ logger });
  const call = (name: keyof ExtAuth) => (req: Request) => publicRoute(auth[name])(req, EMPTY_SEGMENT);
  return { submit: call('startLocalSubmit'), token: call('token'), refresh: call('refresh'), logout: call('logout'), lines };
}

type RouteName = 'token' | 'refresh' | 'logout';
const ROUTES: RouteName[] = ['token', 'refresh', 'logout'];

/** Origin 을 달지 않는다. body 가 글자면 그대로 보낸다. */
function request(name: RouteName, body: unknown, headers: Record<string, string> = {}): Request {
  return new Request(`${LOCAL_ORIGIN}/api/auth/extension/${name}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

const CODE_BODY = { code: 'the-code', codeVerifier: V, redirectUri: R };
const REFRESH_BODY = { refreshToken: 'the-refresh-token' };
const GOOD_BODY = { token: CODE_BODY, refresh: REFRESH_BODY, logout: REFRESH_BODY };

/** 로컬 로그인 칸을 내고 받은 code. */
async function localCode(over: Record<string, string> = {}, options: SetupOptions = {}): Promise<string> {
  const form = { redirect_uri: R, code_challenge: challengeOf(V), state: ST, email: EMAIL, ...over };
  const res = await setup(L, options).submit(
    new Request(`${LOCAL_ORIGIN}/api/auth/extension/start`, {
      method: 'POST',
      headers: { origin: LOCAL_ORIGIN },
      body: new URLSearchParams(form),
    }),
  );
  expect(res.status).toBe(303);
  return new URL(res.headers.get('location')!).searchParams.get('code')!;
}

const localTokens = (audience: string, now = new Date()) =>
  issueLocalTokens(signer, { audience, profile: { email: EMAIL, name: null, emailVerified: true, groups: [] }, now });

/** 오류 본문. fieldNames 를 주면 fields 의 이름이 정확히 그것이다. */
async function expectError(res: Response, status: number, code: string, fieldNames: string[] = []): Promise<void> {
  expect(res.status).toBe(status);
  const { error } = await res.json();
  expect(error).toMatchObject({ code, message: expect.any(String) });
  expect(Object.keys(error.fields ?? {}).sort()).toEqual([...fieldNames].sort());
}

/** 로그는 요청마다 한 줄이고 비밀 글자가 없다. 응답에 CORS 헤더도 쿠키도 없다. */
function expectQuiet(res: Response, lines: string[], secrets: string[] = []): void {
  expect(lines).toHaveLength(1);
  for (const secret of secrets) expect(lines[0]).not.toContain(secret);
  expect([...res.headers.keys()].filter((name) => name.startsWith('access-control-'))).toEqual([]);
  expect(res.headers.getSetCookie()).toEqual([]);
  expect(res.headers.get('cache-control')).toBe('no-store');
}

beforeEach(() => {
  vi.stubEnv('AUTH_MODE', 'local');
});
afterEach(() => {
  vi.unstubAllEnvs();
});

describe('token (로컬)', () => {
  // 로컬의 code 는 익스텐션 주소에 묶여 있다. 중계 설정이 켜져 있어도 같다.
  it.each([false, true])('1. 로그인 칸의 code → 익스텐션용 토큰 (중계 %s)', async (extAuthRelay) => {
    const now = new Date(Date.now() - 60_000);
    const options = { app: { extAuthRelay }, deps: { now: () => now } };
    const code = await localCode({ role: 'admin' }, options);
    const { token, lines, deps } = setup(L, options);

    const res = await token(request('token', { ...CODE_BODY, code }));

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual({ idToken: expect.any(String), refreshToken: expect.any(String), expiresIn: 3600 });
    expect(body.refreshToken).not.toBe('');
    expect(await verify(body.idToken)).toMatchObject({
      aud: 'local-ext',
      sub: devSubOf(EMAIL),
      email: EMAIL,
      'cognito:groups': ['admin'],
      iat: Math.floor(now.getTime() / 1000),
    });
    expect(deps.checkIdentity).toHaveBeenCalledExactlyOnceWith(body.idToken);
    expectQuiet(res, lines, [code, V, body.idToken, body.refreshToken, EMAIL]);
  });

  it('2. 시작할 때와 다른 codeVerifier·redirectUri, code 가 아닌 글자 → 401', async () => {
    const code = await localCode();
    const { token, deps } = setup(L, { app: { extRedirectUris: [R, R2] } });

    for (const over of [{ codeVerifier: 'w'.repeat(43) }, { redirectUri: R2 }, { code: 'garbage' }]) {
      await expectError(await token(request('token', { ...CODE_BODY, code, ...over })), 401, 'UNAUTHENTICATED');
    }
    expect(deps.checkIdentity).not.toHaveBeenCalled();
  });
});

describe('token 의 입력', () => {
  const MODES: [string, AuthConfig][] = [
    ['로컬', L],
    ['Cognito', C],
  ];

  describe.each(MODES)('%s', (_mode, cfg) => {
    it.each<[string, Record<string, unknown>]>([
      ['code', { code: undefined }],
      ['code', { code: '' }],
      ['code', { code: 'c'.repeat(4097) }],
      ['code', { code: 1 }],
      ['codeVerifier', { codeVerifier: undefined }],
      ['codeVerifier', { codeVerifier: 'v'.repeat(42) }],
      ['codeVerifier', { codeVerifier: 'v'.repeat(129) }],
      ['codeVerifier', { codeVerifier: `${V}+` }],
      ['codeVerifier', { codeVerifier: `${V}\n` }],
      ['redirectUri', { redirectUri: undefined }],
      ['redirectUri', { redirectUri: '' }],
      ['redirectUri', { redirectUri: `${R}/x` }],
      ['redirectUri', { redirectUri: R.toUpperCase() }],
      ['redirectUri', { redirectUri: 'https://evil.example/auth' }],
      ['_', { extra: 1 }],
      // 본문의 모양을 먼저, 허용 목록을 나중에 본다.
      ['code', { code: '', redirectUri: 'https://evil.example/auth' }],
    ])('2. %s 이 틀림 → 400, 토큰을 만들지도 받지도 않는다 (%#)', async (name, over) => {
      const { token, lines, deps } = setup(cfg);

      const res = await token(request('token', { ...CODE_BODY, ...over }));

      await expectError(res, 400, 'VALIDATION', [name]);
      expect(deps.localSigner).not.toHaveBeenCalled();
      expect(deps.fetchImpl).not.toHaveBeenCalled();
      expectQuiet(res, lines, ['the-code', V, 'evil']);
    });
  });

  it('2. 가장 긴 code 와 codeVerifier, 허용한 글자는 받는다', async () => {
    const { fetchImpl, calls } = fakeFetch();
    const code = 'c'.repeat(4096);
    const codeVerifier = 'Az09._~-'.repeat(16);

    const res = await setup(C, { deps: { fetchImpl } }).token(request('token', { ...CODE_BODY, code, codeVerifier }));

    expect(res.status).toBe(200);
    expect(calls[0]!.form).toMatchObject({ code, code_verifier: codeVerifier });
  });

  it('허용 목록이 비어 있으면 어떤 주소도 받지 않는다', async () => {
    const res = await setup(C, { app: { extRedirectUris: [] } }).token(request('token', CODE_BODY));
    await expectError(res, 400, 'VALIDATION', ['redirectUri']);
  });
});

describe('token (Cognito)', () => {
  it('6. 익스텐션 client 로 code 를 바꾼다', async () => {
    const { fetchImpl, calls } = fakeFetch();
    const { token, lines, deps } = setup(C, { deps: { fetchImpl } });

    const res = await token(request('token', CODE_BODY));

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ idToken: 'i', refreshToken: 'r', expiresIn: 3600 });
    expect(calls).toEqual([
      {
        url: `https://${COGNITO_DOMAIN}/oauth2/token`,
        form: {
          grant_type: 'authorization_code',
          client_id: 'ext456',
          code: 'the-code',
          code_verifier: V,
          redirect_uri: R,
        },
      },
    ]);
    expect(deps.checkIdentity).toHaveBeenCalledExactlyOnceWith('i');
    expect(deps.localSigner).not.toHaveBeenCalled();
    expectQuiet(res, lines, ['the-code', V]);
  });

  it('7. 중계 켜짐 → Cognito 에는 중계 주소를 보낸다. 요청의 주소는 그대로 목록과 맞춘다', async () => {
    const { fetchImpl, calls } = fakeFetch();
    const { token } = setup(C, { app: { extAuthRelay: true }, deps: { fetchImpl } });
    const relayUri = 'https://app.example.com/api/auth/extension/callback';

    expect((await token(request('token', CODE_BODY))).status).toBe(200);
    expect(calls.map(({ form }) => form.redirect_uri)).toEqual([relayUri]);

    await expectError(await token(request('token', { ...CODE_BODY, redirectUri: relayUri })), 400, 'VALIDATION', [
      'redirectUri',
    ]);
    expect(calls).toHaveLength(1);
  });

  it.each<[string, Reply, number, string]>([
    ['refresh_token 없음', { status: 200, body: { ...TOKENS, refresh_token: undefined } }, 500, 'INTERNAL'],
    ['invalid_grant', { status: 400, body: { error: 'invalid_grant' } }, 401, 'UNAUTHENTICATED'],
    ['invalid_client', { status: 400, body: { error: 'invalid_client' } }, 500, 'INTERNAL'],
    ['연결 실패', { reject: new TypeError('fetch failed') }, 500, 'INTERNAL'],
  ])('8. %s → 토큰을 돌려주지 않는다', async (_name, reply, status, code) => {
    const { token, lines } = setup(C, { deps: { fetchImpl: fakeFetch(reply).fetchImpl } });

    const res = await token(request('token', CODE_BODY));

    await expectError(res, status, code);
    expect(JSON.parse(lines[0]!)).toMatchObject({ status, code });
    expectQuiet(res, lines, ['the-code', V]);
  });
});

describe('token 의 checkIdentity', () => {
  const SECRET = { id_token: 'secret.id.token', expires_in: 3600, refresh_token: 'secret.refresh.token' };

  it.each<[string, string, AuthConfig, unknown, number, string]>([
    ['FORBIDDEN', '로컬', L, appError('FORBIDDEN'), 403, 'FORBIDDEN'],
    ['FORBIDDEN', 'Cognito', C, appError('FORBIDDEN'), 403, 'FORBIDDEN'],
    ['DB 오류', '로컬', L, new Error('connect ECONNREFUSED'), 500, 'INTERNAL'],
    ['DB 오류', 'Cognito', C, new Error('connect ECONNREFUSED'), 500, 'INTERNAL'],
    ['UNAUTHENTICATED', 'Cognito', C, appError('UNAUTHENTICATED'), 401, 'UNAUTHENTICATED'],
  ])('9. %s 를 던지면 그 오류로 끝나고 토큰이 새지 않는다 (%s)', async (_what, _mode, cfg, thrown, status, code) => {
    const checkIdentity = vi.fn<ExtAuthDeps['checkIdentity']>(async () => {
      throw thrown;
    });
    const { fetchImpl } = fakeFetch({ status: 200, body: SECRET });
    const { token, lines } = setup(cfg, { deps: { checkIdentity, fetchImpl } });

    const res = await token(request('token', { ...CODE_BODY, code: await localCode() }));

    const text = await res.clone().text();
    await expectError(res, status, code);
    const idToken = checkIdentity.mock.calls[0]![0];
    expect(idToken).not.toBe('');
    for (const secret of [idToken, SECRET.refresh_token]) expect(text).not.toContain(secret);
    expectQuiet(res, lines, [idToken, SECRET.refresh_token]);
  });
});

describe('refresh (로컬)', () => {
  it('3. 새 ID 토큰만 돌려준다. 사람과 aud 는 그대로다', async () => {
    const { idToken: before, refreshToken } = localTokens(LOCAL_EXT_CLIENT_ID, new Date(Date.now() - 2 * 3_600_000));
    const now = new Date(Date.now() - 60_000);
    const { refresh, lines } = setup(L, { deps: { now: () => now } });

    const res = await refresh(request('refresh', { refreshToken }));

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual({ idToken: expect.any(String), expiresIn: 3600 });
    expect(body.idToken).not.toBe(before);
    expect(await verify(body.idToken)).toMatchObject({
      aud: 'local-ext',
      sub: devSubOf(EMAIL),
      email: EMAIL,
      iat: Math.floor(now.getTime() / 1000),
    });
    expectQuiet(res, lines, [refreshToken, body.idToken, EMAIL]);
  });

  it('4. 익스텐션의 갱신 토큰이 아니면 401 REFRESH_INVALID', async () => {
    const ext = localTokens(LOCAL_EXT_CLIENT_ID);
    const { refresh } = setup(L);

    for (const [name, refreshToken] of Object.entries({
      garbage: 'garbage',
      '웹의 갱신 토큰': localTokens(LOCAL_WEB_CLIENT_ID).refreshToken,
      'ID 토큰': ext.idToken,
      '로그인 code': await localCode(),
      '만료된 갱신 토큰': localTokens(LOCAL_EXT_CLIENT_ID, new Date(Date.now() - 31 * 86_400_000)).refreshToken,
    })) {
      const res = await refresh(request('refresh', { refreshToken }));
      expect(res.status, name).toBe(401);
      await expectError(res, 401, 'REFRESH_INVALID');
    }
  });
});

describe('refresh (Cognito)', () => {
  it.each<[string, string | undefined, object]>([
    ['꺼짐', undefined, { idToken: 'i', expiresIn: 3600 }],
    ['켜짐', 'r2', { idToken: 'i', expiresIn: 3600, refreshToken: 'r2' }],
  ])('10. 회전 %s', async (_name, refresh_token, expected) => {
    const { fetchImpl, calls } = fakeFetch({ status: 200, body: { ...TOKENS, refresh_token } });
    const { refresh, lines, deps } = setup(C, { deps: { fetchImpl } });

    const res = await refresh(request('refresh', REFRESH_BODY));

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(expected);
    expect(calls).toEqual([
      {
        url: `https://${COGNITO_DOMAIN}/oauth2/token`,
        form: { grant_type: 'refresh_token', client_id: 'ext456', refresh_token: 'the-refresh-token' },
      },
    ]);
    expect(deps.localSigner).not.toHaveBeenCalled();
    expectQuiet(res, lines, ['the-refresh-token', 'r2']);
  });

  it.each<[string, Reply, number, string]>([
    ['invalid_grant', { status: 400, body: { error: 'invalid_grant' } }, 401, 'REFRESH_INVALID'],
    // 익스텐션은 5xx 에서 로그인을 끝내지 않는다. 장애를 거절로 바꾸지 않는다.
    ['Cognito 장애', { status: 503, body: {} }, 500, 'INTERNAL'],
    ['연결 실패', { reject: new TypeError('fetch failed') }, 500, 'INTERNAL'],
  ])('10. %s', async (_name, reply, status, code) => {
    const res = await setup(C, { deps: { fetchImpl: fakeFetch(reply).fetchImpl } }).refresh(request('refresh', REFRESH_BODY));
    await expectError(res, status, code);
  });
});

describe('logout', () => {
  async function expectNoContent(res: Response): Promise<void> {
    expect(res.status).toBe(204);
    expect(await res.text()).toBe('');
  }

  it('5. 로컬: 아무것도 하지 않고 204', async () => {
    const { logout, lines, deps } = setup(L);

    const res = await logout(request('logout', REFRESH_BODY));

    await expectNoContent(res);
    expect(deps.localSigner).not.toHaveBeenCalled();
    expect(deps.fetchImpl).not.toHaveBeenCalled();
    expectQuiet(res, lines, ['the-refresh-token']);
  });

  it.each<[string, Reply]>([
    ['성공', { status: 200 }],
    ['거절', { status: 400, body: { error: 'invalid_request' } }],
    ['연결 실패', { reject: new TypeError('fetch failed') }],
  ])('11. Cognito: 폐기를 시도하고 204 (%s)', async (_name, reply) => {
    const { fetchImpl, calls } = fakeFetch(reply);
    const { logout, lines } = setup(C, { deps: { fetchImpl } });

    const res = await logout(request('logout', REFRESH_BODY));

    await expectNoContent(res);
    expect(calls).toEqual([
      { url: `https://${COGNITO_DOMAIN}/oauth2/revoke`, form: { token: 'the-refresh-token', client_id: 'ext456' } },
    ]);
    expectQuiet(res, lines, ['the-refresh-token']);
  });
});

describe.each(['refresh', 'logout'] as const)('%s 의 입력', (name) => {
  it.each<[string, Record<string, unknown>]>([
    ['refreshToken', {}],
    ['refreshToken', { refreshToken: '' }],
    ['refreshToken', { refreshToken: 'r'.repeat(8193) }],
    ['refreshToken', { refreshToken: null }],
    ['_', { ...REFRESH_BODY, extra: 1 }],
  ])('%s 이 틀림 → 400, Cognito 를 부르지 않는다 (%#)', async (field, body) => {
    const { [name]: call, deps } = setup(C);

    await expectError(await call(request(name, body)), 400, 'VALIDATION', [field]);
    expect(deps.fetchImpl).not.toHaveBeenCalled();
  });

  it('가장 긴 refreshToken 은 받는다', async () => {
    const { fetchImpl, calls } = fakeFetch();
    const res = await setup(C, { deps: { fetchImpl } })[name](request(name, { refreshToken: 'r'.repeat(8192) }));

    expect(res.ok).toBe(true);
    expect(calls).toHaveLength(1);
  });
});

describe.each(ROUTES)('%s 의 공통 규칙', (name) => {
  it.each(['{"code":', '', '[]', 'null'])('본문이 JSON 객체가 아님 %j → 400', async (body) => {
    const { [name]: call, lines } = setup(C);

    const res = await call(request(name, body));

    await expectError(res, 400, 'VALIDATION');
    expectQuiet(res, lines);
  });

  // 쿠키를 쓰지 않는 경로라 Origin 으로 막지 않는다. CORS 헤더가 없으니 다른 사이트의 화면은 응답을 읽지 못한다.
  it.each<[string, Record<string, string>]>([
    ['Origin 없음', {}],
    ['익스텐션', { origin: 'chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' }],
    ['다른 사이트', { origin: 'https://evil.example' }],
  ])('12. %s → 403 이 아니고, CORS 헤더도 쿠키도 없다', async (_name, headers) => {
    const { [name]: call, lines } = setup(C, { deps: { fetchImpl: fakeFetch().fetchImpl } });

    const res = await call(request(name, GOOD_BODY[name], headers));

    expect(res.ok).toBe(true);
    expectQuiet(res, lines);
  });

  it('인증 설정이 틀리면 본문을 보기 전에 500', async () => {
    const authConfig = () => {
      throw new ConfigError('AUTH_MODE: x');
    };
    const { [name]: call } = setup(C, { deps: { authConfig } });
    const req = request(name, '{');

    await expectError(await call(req), 500, 'INTERNAL');
    expect(req.bodyUsed).toBe(false);
  });

  it('운영에서 AUTH_MODE=local 이면 기본 배선은 500', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('APP_ORIGIN', PROD_ORIGIN);
    vi.stubEnv('ALLOWED_EMAIL_DOMAIN', 'clinicbridge.co.kr');
    vi.stubEnv('EXT_REDIRECT_URIS', R);
    const { [name]: call } = wrap(extAuth);

    await expectError(await call(request(name, GOOD_BODY[name])), 500, 'INTERNAL');
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { generateDevKeyPair, redeemLocalCode, type LocalSigner } from '@/lib/auth/dev-token';
import { challengeOf } from '@/lib/auth/oauth';
import {
  ConfigError,
  LOCAL_EXT_CLIENT_ID,
  LOCAL_WEB_CLIENT_ID,
  type AppConfig,
  type AuthConfig,
} from '@/lib/config';
import { createLogger } from '@/lib/log';
import { createExtAuth, extAuth, type ExtAuth, type ExtAuthDeps } from './auth-ext';
import { createRouteKit, EMPTY_SEGMENT } from './http';

const LOCAL_ORIGIN = 'http://localhost:3000';
const PROD_ORIGIN = 'https://app.example.com';
const START = '/api/auth/extension/start';
const CALLBACK = '/api/auth/extension/callback';

const R = 'https://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.chromiumapp.org/auth';
const V = 'v'.repeat(43);
const CH = challengeOf(V);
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
  cognito: {
    region: 'ap-northeast-2',
    userPoolId: 'ap-northeast-2_AbCd12345',
    domain: 'x.auth.ap-northeast-2.amazoncognito.com',
  },
  local: null,
};

const signer: LocalSigner = { ...generateDevKeyPair(), issuer: L.issuer };

interface SetupOptions {
  app?: Partial<AppConfig>;
  deps?: Partial<ExtAuthDeps>;
}

/** 경로 파일처럼 publicRoute 로 감싼 세 핸들러, 엿볼 수 있는 deps, 모은 로그 줄. */
function setup(cfg: AuthConfig, { app, deps: over }: SetupOptions = {}) {
  const appConfig: AppConfig = {
    appOrigin: cfg.mode === 'local' ? LOCAL_ORIGIN : PROD_ORIGIN,
    allowedEmailDomain: 'clinicbridge.co.kr',
    extRedirectUris: [R],
    extAuthRelay: false,
    ...app,
  };
  const deps = {
    authConfig: vi.fn(() => cfg),
    appConfig: vi.fn(() => appConfig),
    localEnabled: vi.fn(() => cfg.mode === 'local'),
    localSigner: vi.fn(() => signer),
    checkIdentity: vi.fn(async () => {}),
    now: () => new Date(),
    ...over,
  };
  return { ...wrap(createExtAuth(deps)), deps };
}

function wrap(auth: ExtAuth) {
  const lines: string[] = [];
  const logger = createLogger((_level, line) => lines.push(line), undefined, { NODE_ENV: 'production' });
  const { publicRoute } = createRouteKit({ logger });
  const call = (name: keyof ExtAuth) => (req: Request) => publicRoute(auth[name])(req, EMPTY_SEGMENT);
  return { start: call('start'), submit: call('startLocalSubmit'), callback: call('callback'), lines };
}

type Params = Record<string, string | undefined>;
const GOOD: Params = { redirect_uri: R, code_challenge: CH, state: ST };

/** undefined 인 키는 뺀다. */
function encode(params: Params): URLSearchParams {
  const q = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) if (value !== undefined) q.set(key, value);
  return q;
}

const startRequest = (over: Params = {}): Request =>
  new Request(`${LOCAL_ORIGIN}${START}?${encode({ ...GOOD, ...over })}`);

/** origin 이 null 이면 Origin 을 달지 않는다. */
function submitRequest(over: Params = {}, origin: string | null = LOCAL_ORIGIN): Request {
  const req = new Request(`${LOCAL_ORIGIN}${START}`, {
    method: 'POST',
    body: encode({ ...GOOD, email: EMAIL, ...over }),
  });
  if (origin !== null) req.headers.set('origin', origin);
  return req;
}

function callbackRequest(query: Params, cookie?: string): Request {
  return new Request(`${PROD_ORIGIN}${CALLBACK}?${encode(query)}`, {
    headers: cookie === undefined ? {} : { cookie: `other=1; mbx_ext=${cookie}` },
  });
}

const flowCookie = (value: unknown): string => Buffer.from(JSON.stringify(value)).toString('base64url');

/** 응답의 Set-Cookie: 이름 → 값과 속성. */
function cookiesOf(res: Response): Record<string, { value: string; attrs: string[] }> {
  return Object.fromEntries(
    res.headers.getSetCookie().map((line) => {
      const [pair = '', ...attrs] = line.split('; ');
      const eq = pair.indexOf('=');
      return [pair.slice(0, eq), { value: pair.slice(eq + 1), attrs }];
    }),
  );
}

const CLEARED = { mbx_ext: { value: '', attrs: expect.arrayContaining(['Path=/api/auth', 'Max-Age=0']) } };

/** 오류 본문이고 아무 데로도 보내지 않는다. fieldNames 를 주면 fields 의 이름이 정확히 그것이다. */
async function expectError(res: Response, status: number, code: string, fieldNames: string[] = []): Promise<void> {
  expect(res.status).toBe(status);
  expect(res.headers.has('location')).toBe(false);
  const { error } = await res.json();
  expect(error).toMatchObject({ code, message: expect.any(String) });
  expect(Object.keys(error.fields ?? {}).sort()).toEqual([...fieldNames].sort());
}

function locationOf(res: Response): URL {
  return new URL(res.headers.get('location')!);
}

/** 로그는 요청마다 한 줄이고 비밀 글자가 없다. CORS 헤더도 없다. */
function expectQuiet(res: Response, lines: string[], secrets: string[]): void {
  expect(lines).toHaveLength(1);
  for (const secret of secrets) expect(lines[0]).not.toContain(secret);
  expect([...res.headers.keys()].filter((name) => name.startsWith('access-control-'))).toEqual([]);
  expect(res.headers.get('cache-control')).toBe('no-store');
}

beforeEach(() => {
  vi.stubEnv('AUTH_MODE', 'local');
});
afterEach(() => {
  vi.unstubAllEnvs();
});

const MODES: [string, AuthConfig, SetupOptions][] = [
  ['로컬', L, {}],
  ['Cognito', C, {}],
  ['Cognito + 중계', C, { app: { extAuthRelay: true } }],
];

describe.each(MODES)('start 의 공통 검증 (%s)', (_mode, cfg, options) => {
  it.each([
    ['뒤에 더 붙음', `${R}/x`],
    ['다른 호스트', 'https://evil.example/auth'],
    ['앞부분만', R.slice(0, -1)],
    ['대소문자가 다름', R.toUpperCase()],
    ['뒤 공백', `${R} `],
    ['빈 값', ''],
    ['없음', undefined],
  ])('1. redirect_uri: %s → 400, 보내지 않는다', async (_name, redirect_uri) => {
    const res = await setup(cfg, options).start(startRequest({ redirect_uri }));

    await expectError(res, 400, 'VALIDATION', ['redirect_uri']);
    expect(res.headers.getSetCookie()).toEqual([]);
  });

  it.each<[string, Params]>([
    ['code_challenge', { code_challenge: CH.slice(1) }],
    ['code_challenge', { code_challenge: `${CH}A` }],
    ['code_challenge', { code_challenge: `${CH.slice(1)}=` }],
    ['code_challenge', { code_challenge: undefined }],
    ['state', { state: 'abcde' }],
    ['state', { state: 'a'.repeat(129) }],
    ['state', { state: `${ST}<` }],
    ['state', { state: undefined }],
  ])('2. %s 이 틀림 %j → 400', async (name, over) => {
    await expectError(await setup(cfg, options).start(startRequest(over)), 400, 'VALIDATION', [name]);
  });

  it('2. 틀린 이름을 모두 알린다', async () => {
    const res = await setup(cfg, options).start(new Request(`${LOCAL_ORIGIN}${START}`));
    await expectError(res, 400, 'VALIDATION', ['redirect_uri', 'code_challenge', 'state']);
  });
});

it('허용 목록이 비어 있으면 어떤 주소도 받지 않는다', async () => {
  const res = await setup(C, { app: { extRedirectUris: [] } }).start(startRequest());
  await expectError(res, 400, 'VALIDATION', ['redirect_uri']);
});

describe('start (Cognito)', () => {
  it('3. 중계 꺼짐 → 익스텐션 client 로 302, 쿠키 없음', async () => {
    const { start, lines } = setup(C);

    const res = await start(startRequest());

    expect(res.status).toBe(302);
    const location = locationOf(res);
    expect(location.origin + location.pathname).toBe('https://x.auth.ap-northeast-2.amazoncognito.com/oauth2/authorize');
    expect(Object.fromEntries(location.searchParams)).toMatchObject({
      client_id: 'ext456',
      redirect_uri: R,
      state: ST,
      code_challenge: CH,
      code_challenge_method: 'S256',
      identity_provider: 'Google',
    });
    expect(res.headers.getSetCookie()).toEqual([]);
    expectQuiet(res, lines, [ST, CH, 'chromiumapp']);
  });

  it('4. 중계 켜짐 → 중계 주소로 302, mbx_ext 에 state 와 redirectUri', async () => {
    const { start, lines } = setup(C, { app: { extAuthRelay: true } });

    const res = await start(startRequest());

    expect(res.status).toBe(302);
    expect(Object.fromEntries(locationOf(res).searchParams)).toMatchObject({
      client_id: 'ext456',
      redirect_uri: 'https://app.example.com/api/auth/extension/callback',
      state: ST,
      code_challenge: CH,
    });
    const { mbx_ext } = cookiesOf(res);
    expect(mbx_ext!.attrs).toEqual(
      expect.arrayContaining(['Path=/api/auth', 'Max-Age=600', 'HttpOnly', 'Secure', 'SameSite=lax']),
    );
    expect(JSON.parse(Buffer.from(mbx_ext!.value, 'base64url').toString('utf8'))).toEqual({
      state: ST,
      redirectUri: R,
    });
    expectQuiet(res, lines, [ST, CH, mbx_ext!.value]);
  });
});

describe('callback', () => {
  const relay: SetupOptions = { app: { extAuthRelay: true } };
  const COOKIE = flowCookie({ state: ST, redirectUri: R });

  it('5. start 가 단 쿠키와 같은 state → 쿠키 안의 주소로 302, 쿠키를 지운다', async () => {
    const cookie = cookiesOf(await setup(C, relay).start(startRequest())).mbx_ext!.value;
    const { callback, lines } = setup(C, relay);

    const res = await callback(callbackRequest({ code: 'abc', state: ST }, cookie));

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe(`${R}?code=abc&state=${ST}`);
    expect(cookiesOf(res)).toEqual(CLEARED);
    expectQuiet(res, lines, ['abc', ST, cookie]);
  });

  it('5. 쿼리로 받은 주소는 보지 않고, code 는 쿼리 값으로만 들어간다', async () => {
    const code = 'a&state=x#y z';
    const res = await setup(C, relay).callback(
      callbackRequest({ code, state: ST, redirect_uri: 'https://evil.example/auth' }, COOKIE),
    );

    const location = locationOf(res);
    expect(location.origin + location.pathname).toBe(R);
    expect([...location.searchParams]).toEqual([
      ['code', code],
      ['state', ST],
    ]);
  });

  it.each<[string, Params, string | undefined]>([
    ['state 가 다름', { code: 'abc', state: `${ST}x` }, COOKIE],
    ['state 없음', { code: 'abc' }, COOKIE],
    ['쿠키 없음', { code: 'abc', state: ST }, undefined],
    ['빈 쿠키', { code: 'abc', state: ST }, ''],
    ['쿠키가 JSON 이 아님', { code: 'abc', state: ST }, 'garbage'],
    ['쿠키가 null', { code: 'abc', state: ST }, flowCookie(null)],
    ['쿠키에 redirectUri 없음', { code: 'abc', state: ST }, flowCookie({ state: ST })],
    ['쿠키와 쿼리의 state 가 둘 다 빔', { code: 'abc', state: '' }, flowCookie({ state: '', redirectUri: R })],
    [
      '쿠키의 redirectUri 가 목록에 없음',
      { code: 'abc', state: ST },
      flowCookie({ state: ST, redirectUri: 'https://evil.example/auth' }),
    ],
    ['쿠키의 redirectUri 가 앞부분만 같음', { code: 'abc', state: ST }, flowCookie({ state: ST, redirectUri: `${R}/x` })],
    ['error 여도 state 가 다름', { error: 'access_denied', state: `${ST}x` }, COOKIE],
    ['code 도 error 도 없음', { state: ST }, COOKIE],
    ['빈 code', { code: '', state: ST }, COOKIE],
  ])('6. %s → 400, 보내지 않고 쿠키를 지운다', async (_name, query, cookie) => {
    const { callback, lines } = setup(C, relay);

    const res = await callback(callbackRequest(query, cookie));

    await expectError(res, 400, 'VALIDATION');
    expect(cookiesOf(res)).toEqual(CLEARED);
    expectQuiet(res, lines, ['abc', ST]);
  });

  it('6. 중계 꺼짐 → 맞는 쿠키가 있어도 404, 쿠키를 건드리지 않는다', async () => {
    const res = await setup(C).callback(callbackRequest({ code: 'abc', state: ST }, COOKIE));

    await expectError(res, 404, 'NOT_FOUND');
    expect(res.headers.getSetCookie()).toEqual([]);
  });

  it('7. error 가 오면 code 대신 error 를 돌려준다', async () => {
    const res = await setup(C, relay).callback(
      callbackRequest({ error: 'access_denied', code: 'abc', error_description: 'x', state: ST }, COOKIE),
    );

    expect(res.status).toBe(302);
    expect([...locationOf(res).searchParams]).toEqual([
      ['error', 'access_denied'],
      ['state', ST],
    ]);
    expect(cookiesOf(res)).toEqual(CLEARED);
  });
});

describe('start (로컬)', () => {
  it('8. 개발용 로그인 칸', async () => {
    const { start, deps, lines } = setup(L);

    const res = await start(startRequest());

    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('text/html; charset=utf-8');
    const html = await res.text();
    expect(html).toContain('<title>로컬 개발용 로그인 (익스텐션)</title>');
    expect(html).toContain('<form method="post" action="/api/auth/extension/start">');
    expect(html).toMatch(/<input [^>]*name="email"[^>]* value="dev@clinicbridge\.co\.kr"/);
    for (const [name, value] of Object.entries(GOOD)) {
      expect(html).toContain(`<input type="hidden" name="${name}" value="${value}">`);
    }
    expect(html).toContain('<select id="role" name="role">');
    expect(html).toContain('<option value="counselor">');
    expect(html).toContain('<option value="admin">');

    // 칸을 보여 주기만 한다. 코드를 만들지 않는다.
    expect(deps.localSigner).not.toHaveBeenCalled();
    expect(res.headers.getSetCookie()).toEqual([]);
    expectQuiet(res, lines, [ST, CH]);
  });

  it('8. 넣는 값을 모두 이스케이프 한다', async () => {
    const uri = `${R}?a=1&b="><script>'`;
    const { start } = setup(L, { app: { extRedirectUris: [uri], allowedEmailDomain: `x"><script>&'` } });

    const html = await (await start(startRequest({ redirect_uri: uri }))).text();

    expect(html).toContain(`value="${R}?a=1&amp;b=&quot;&gt;&lt;script&gt;&#39;"`);
    expect(html).toContain('value="dev@x&quot;&gt;&lt;script&gt;&amp;&#39;"');
    expect(html).not.toContain('<script');
  });
});

describe('startLocalSubmit', () => {
  it.each([
    [undefined, []],
    ['counselor', []],
    ['admin', ['admin']],
  ])('9. role=%s → 303, 바꾸면 그 사람이 나오는 code', async (role, groups) => {
    const { submit, lines } = setup(L);

    const res = await submit(submitRequest({ role }));

    expect(res.status).toBe(303);
    const location = locationOf(res);
    expect(location.origin + location.pathname).toBe(R);
    expect([...location.searchParams.keys()]).toEqual(['code', 'state']);
    expect(location.searchParams.get('state')).toBe(ST);
    const code = location.searchParams.get('code')!;
    await expect(redeemLocalCode(signer, { code, codeVerifier: V, redirectUri: R })).resolves.toEqual({
      email: EMAIL,
      name: null,
      emailVerified: true,
      groups,
    });
    expect(res.headers.getSetCookie()).toEqual([]);
    expectQuiet(res, lines, [code, ST, CH, EMAIL]);
  });

  it('9. 코드의 시각은 deps.now 에서 온다', async () => {
    const { submit } = setup(L, { deps: { now: () => new Date(Date.now() - 6 * 60_000) } });

    const code = locationOf(await submit(submitRequest())).searchParams.get('code')!;

    await expect(redeemLocalCode(signer, { code, codeVerifier: V, redirectUri: R })).rejects.toMatchObject({
      code: 'UNAUTHENTICATED',
    });
  });

  it.each<[string, Params]>([
    ['redirect_uri', { redirect_uri: `${R}/x` }],
    ['redirect_uri', { redirect_uri: 'https://evil.example/auth' }],
    ['redirect_uri', { redirect_uri: undefined }],
    ['code_challenge', { code_challenge: CH.slice(1) }],
    ['state', { state: 'abcde' }],
    ['role', { role: 'owner' }],
    ['role', { role: '' }],
    ['email', { email: 'x' }],
    ['email', { email: undefined }],
    ['_', { emailVerified: 'false' }],
  ])('10. %s 이 틀림 %j → 400, 코드를 만들지 않는다', async (name, over) => {
    const { submit, deps } = setup(L);

    await expectError(await submit(submitRequest(over)), 400, 'VALIDATION', [name]);
    expect(deps.localSigner).not.toHaveBeenCalled();
  });

  it.each([null, 'null', 'http://evil.example', R])('10. Origin 이 %s → 403', async (origin) => {
    const { submit, deps } = setup(L);

    await expectError(await submit(submitRequest({}, origin)), 403, 'FORBIDDEN');
    expect(deps.localSigner).not.toHaveBeenCalled();
  });

  it.each([
    ['로컬 설정', L],
    ['운영 설정', C],
  ])('10. 로컬 인증이 꺼져 있으면 404, 설정도 서명자도 본문도 읽지 않는다 (%s)', async (_name, cfg) => {
    const { submit, deps } = setup(cfg, { deps: { localEnabled: () => false } });
    const req = submitRequest({ redirect_uri: undefined }, null);

    await expectError(await submit(req), 404, 'NOT_FOUND');
    expect(deps.authConfig).not.toHaveBeenCalled();
    expect(deps.appConfig).not.toHaveBeenCalled();
    expect(deps.localSigner).not.toHaveBeenCalled();
    expect(req.bodyUsed).toBe(false);
  });
});

describe('닫힌 실패', () => {
  it('인증 설정이 틀리면 start 는 요청을 보기 전에 500', async () => {
    const authConfig = () => {
      throw new ConfigError('AUTH_MODE: x');
    };
    const { start } = setup(C, { deps: { authConfig } });

    await expectError(await start(startRequest()), 500, 'INTERNAL');
    await expectError(await start(startRequest({ redirect_uri: 'https://evil.example/auth' })), 500, 'INTERNAL');
  });

  it('운영에서 AUTH_MODE=local 이면 기본 배선의 start 는 500, startLocalSubmit 은 404', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('APP_ORIGIN', PROD_ORIGIN);
    vi.stubEnv('ALLOWED_EMAIL_DOMAIN', 'clinicbridge.co.kr');
    vi.stubEnv('EXT_REDIRECT_URIS', R);
    const { start, submit } = wrap(extAuth);

    await expectError(await start(startRequest()), 500, 'INTERNAL');
    await expectError(await submit(submitRequest({}, PROD_ORIGIN)), 404, 'NOT_FOUND');
  });
});

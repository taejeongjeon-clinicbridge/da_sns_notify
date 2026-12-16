import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { generateDevKeyPair, type LocalSigner } from '@/lib/auth/dev-token';
import type { FetchLike } from '@/lib/auth/oauth';
import { createVerifier } from '@/lib/auth/verifier';
import {
  ConfigError,
  LOCAL_EXT_CLIENT_ID,
  LOCAL_WEB_CLIENT_ID,
  type AppConfig,
  type AuthConfig,
} from '@/lib/config';
import { createLogger } from '@/lib/log';
import { createWebAuth, webAuth, type WebAuth, type WebAuthDeps } from './auth-web';
import { createRouteKit, EMPTY_SEGMENT } from './http';

const ORIGIN = 'http://localhost:3000';
const EMAIL = 'dev@clinicbridge.co.kr';
const COGNITO_DOMAIN = 'x.auth.ap-northeast-2.amazoncognito.com';

/** 로컬 설정. 키 파일은 읽지 않는다(서명자와 JWKS 를 시험이 넣는다). */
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

const APP: AppConfig = {
  appOrigin: ORIGIN,
  allowedEmailDomain: 'clinicbridge.co.kr',
  extRedirectUris: [],
  extAuthRelay: false,
};

const signer: LocalSigner = { ...generateDevKeyPair(), issuer: L.issuer };
const verify = createVerifier(L, { jwks: signer.jwks });

// 검증기는 만료를 실제 시계로 본다. 그래서 고정한 날짜가 아니라 지금보다 조금 앞선 시각을 넣는다.
const NOW = new Date(Date.now() - 60_000);
const NOW_SEC = Math.floor(NOW.getTime() / 1000);

type Reply = { status: number; body?: unknown } | { reject: unknown };

/** 받은 주소와 폼 본문을 기록하고 정해 준 응답을 돌려준다. */
function fakeFetch(reply: Reply) {
  const calls: { url: string; form: Record<string, string> }[] = [];
  const impl: FetchLike = async (url, init) => {
    calls.push({ url, form: Object.fromEntries(new URLSearchParams(init.body)) });
    if ('reject' in reply) throw reply.reject;
    return { status: reply.status, json: async () => reply.body };
  };
  return { impl, calls };
}

/** 경로 파일처럼 publicRoute 로 감싼 세 핸들러, 엿볼 수 있는 deps, 모은 로그 줄. */
function setup(cfg: AuthConfig, over: Partial<WebAuthDeps> = {}) {
  const deps = {
    authConfig: vi.fn(() => cfg),
    appConfig: vi.fn(() => APP),
    localEnabled: vi.fn(() => true),
    localSigner: vi.fn(() => signer),
    now: () => NOW,
    ...over,
  };
  return { ...wrap(createWebAuth(deps)), deps };
}

function wrap(auth: WebAuth) {
  const lines: string[] = [];
  const logger = createLogger((_level, line) => lines.push(line), undefined, { NODE_ENV: 'production' });
  const { publicRoute } = createRouteKit({ logger });
  const call = (name: 'devLogin' | 'refresh' | 'logout') => (req: Request) => publicRoute(auth[name])(req, EMPTY_SEGMENT);
  return { devLogin: call('devLogin'), refresh: call('refresh'), logout: call('logout'), lines };
}

interface PostInit {
  body?: string;
  cookie?: string;
  /** null 이면 Origin 을 달지 않는다. */
  origin?: string | null;
}
function post(path: string, { body, cookie, origin = ORIGIN }: PostInit = {}): Request {
  const headers = new Headers();
  if (origin !== null) headers.set('origin', origin);
  if (cookie !== undefined) headers.set('cookie', cookie);
  return new Request(`${ORIGIN}${path}`, { method: 'POST', headers, body });
}
const loginRequest = (body: unknown): Request => post('/api/dev/login', { body: JSON.stringify(body) });
const refreshRequest = (init?: PostInit): Request => post('/api/auth/refresh', init);
const logoutRequest = (init?: PostInit): Request => post('/api/auth/logout', init);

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

const CLEARED = {
  mbx_id: { value: '', attrs: expect.arrayContaining(['Path=/', 'Max-Age=0']) },
  mbx_rt: { value: '', attrs: expect.arrayContaining(['Path=/api/auth', 'Max-Age=0']) },
};

async function expectError(res: Response, status: number, code: string): Promise<void> {
  expect(res.status).toBe(status);
  expect(await res.json()).toEqual({ error: { code, message: expect.any(String) } });
}

/** 204 이고 본문이 비었다(토큰은 쿠키로만 나간다). */
async function expectNoContent(res: Response): Promise<void> {
  expect(res.status).toBe(204);
  expect(await res.text()).toBe('');
}

/** 로그는 요청마다 한 줄이고 비밀 글자가 없다. */
function expectCleanLog(lines: string[], secrets: string[]): void {
  expect(lines).toHaveLength(1);
  for (const secret of secrets) expect(lines[0]).not.toContain(secret);
}

/** 로컬로 로그인해 받은 두 토큰. */
async function localSession(): Promise<{ idToken: string; refreshToken: string }> {
  const { mbx_id, mbx_rt } = cookiesOf(await setup(L).devLogin(loginRequest({ email: EMAIL })));
  return { idToken: mbx_id!.value, refreshToken: mbx_rt!.value };
}

beforeEach(() => {
  vi.stubEnv('AUTH_MODE', 'local');
});
afterEach(() => {
  vi.unstubAllEnvs();
});

describe('devLogin', () => {
  it('1. 이메일만 → 204, 검증기를 지나는 mbx_id 와 mbx_rt', async () => {
    const { devLogin, lines } = setup(L);

    const res = await devLogin(loginRequest({ email: EMAIL }));

    await expectNoContent(res);
    expect(res.headers.getSetCookie()).toHaveLength(2);
    const { mbx_id, mbx_rt } = cookiesOf(res);
    expect(mbx_id!.attrs).toEqual(expect.arrayContaining(['Path=/', 'Max-Age=3600', 'HttpOnly', 'Secure']));
    expect(mbx_rt!.attrs).toEqual(
      expect.arrayContaining(['Path=/api/auth', 'Max-Age=2592000', 'HttpOnly', 'Secure']),
    );

    const claims = await verify(mbx_id!.value);
    expect(claims).toMatchObject({ email: EMAIL, email_verified: true, aud: 'local-web', iat: NOW_SEC });
    expect(claims).not.toHaveProperty('cognito:groups');
    expect(claims).not.toHaveProperty('name');

    expectCleanLog(lines, [EMAIL, mbx_id!.value, mbx_rt!.value]);
  });

  it('2. role, emailVerified, name 이 토큰에 들어간다', async () => {
    const { devLogin } = setup(L);
    const claimsFor = async (body: unknown) => verify(cookiesOf(await devLogin(loginRequest(body))).mbx_id!.value);

    expect((await claimsFor({ email: EMAIL, role: 'admin' }))['cognito:groups']).toEqual(['admin']);
    expect(await claimsFor({ email: EMAIL, role: 'counselor' })).not.toHaveProperty('cognito:groups');
    expect((await claimsFor({ email: EMAIL, emailVerified: false })).email_verified).toBe(false);
    expect((await claimsFor({ email: EMAIL, name: '김직원' })).name).toBe('김직원');
  });

  it('2. 회사 밖 이메일도 토큰은 받는다(막는 것은 매 요청의 신원 확인이다)', async () => {
    const res = await setup(L).devLogin(loginRequest({ email: 'x@gmail.com' }));

    expect(res.status).toBe(204);
    expect((await verify(cookiesOf(res).mbx_id!.value)).email).toBe('x@gmail.com');
  });

  it.each([
    ['로컬 설정', L],
    ['운영 설정', C],
  ])('3. 로컬 인증이 꺼져 있으면 404, 설정도 서명자도 본문도 읽지 않는다 (%s)', async (_name, cfg) => {
    const { devLogin, deps } = setup(cfg, { localEnabled: () => false });
    const req = post('/api/dev/login', { body: '{', origin: null });

    const res = await devLogin(req);

    await expectError(res, 404, 'NOT_FOUND');
    expect(res.headers.getSetCookie()).toEqual([]);
    expect(deps.localSigner).not.toHaveBeenCalled();
    expect(deps.authConfig).not.toHaveBeenCalled();
    expect(deps.appConfig).not.toHaveBeenCalled();
    expect(req.bodyUsed).toBe(false);
  });

  it.each([null, 'http://evil.example'])('4. Origin 이 %s → 403, 쿠키 없음', async (origin) => {
    const { devLogin, deps } = setup(L);

    const res = await devLogin(post('/api/dev/login', { body: JSON.stringify({ email: EMAIL }), origin }));

    await expectError(res, 403, 'FORBIDDEN');
    expect(res.headers.getSetCookie()).toEqual([]);
    expect(deps.localSigner).not.toHaveBeenCalled();
  });

  it.each([
    ['이메일 모양이 아님', JSON.stringify({ email: 'x' })],
    ['이메일 없음', JSON.stringify({})],
    ['모르는 키', JSON.stringify({ email: 'a@b.co', extra: 1 })],
    ['빈 이름', JSON.stringify({ email: 'a@b.co', name: '' })],
    ['101자 이름', JSON.stringify({ email: 'a@b.co', name: 'a'.repeat(101) })],
    ['모르는 역할', JSON.stringify({ email: 'a@b.co', role: 'owner' })],
    ['JSON 이 아님', '{'],
    ['빈 본문', ''],
    ['null', 'null'],
    ['배열', JSON.stringify([{ email: 'a@b.co' }])],
  ])('5. %s → 400 VALIDATION', async (_name, body) => {
    const res = await setup(L).devLogin(post('/api/dev/login', { body }));

    await expectError(res, 400, 'VALIDATION');
    expect(res.headers.getSetCookie()).toEqual([]);
  });
});

describe('refresh (로컬)', () => {
  it('6. 갱신 토큰 → 204, 같은 사람의 새 mbx_id 만', async () => {
    const { idToken, refreshToken } = await localSession();
    const { refresh, lines } = setup(L);

    const res = await refresh(refreshRequest({ cookie: `mbx_rt=${refreshToken}` }));

    await expectNoContent(res);
    const cookies = cookiesOf(res);
    expect(Object.keys(cookies)).toEqual(['mbx_id']);
    expect(cookies.mbx_id!.attrs).toEqual(expect.arrayContaining(['Path=/', 'Max-Age=3600']));
    expect(cookies.mbx_id!.value).not.toBe(idToken);
    const claims = await verify(cookies.mbx_id!.value);
    expect(claims).toMatchObject({ sub: (await verify(idToken)).sub, email: EMAIL, aud: 'local-web', iat: NOW_SEC });
    expectCleanLog(lines, [EMAIL, refreshToken, cookies.mbx_id!.value]);
  });

  it('7. 쿠키 없음 · 깨진 토큰 · ID 토큰 → 401 REFRESH_INVALID, 두 쿠키를 지운다', async () => {
    const { idToken } = await localSession();

    for (const cookie of [undefined, 'mbx_rt=', 'mbx_rt=garbage', `mbx_rt=${idToken}`, `mbx_id=${idToken}`]) {
      const res = await setup(L).refresh(refreshRequest({ cookie }));

      await expectError(res, 401, 'REFRESH_INVALID');
      expect(cookiesOf(res)).toEqual(CLEARED);
    }
  });
});

describe('refresh · logout 의 순서', () => {
  it.each([
    ['refresh', null],
    ['refresh', 'http://evil.example'],
    ['logout', null],
    ['logout', 'http://evil.example'],
  ] as const)('8. %s: Origin 이 %s → 403, 설정을 읽기 전에 막고 쿠키를 건드리지 않는다', async (name, origin) => {
    const { [name]: run, deps } = setup(L);

    const res = await run(post(`/api/auth/${name}`, { origin, cookie: 'mbx_rt=r' }));

    await expectError(res, 403, 'FORBIDDEN');
    expect(res.headers.getSetCookie()).toEqual([]);
    expect(deps.authConfig).not.toHaveBeenCalled();
  });

  it.each(['refresh', 'logout'] as const)('%s: 설정이 틀리면 쿠키가 없어도 500', async (name) => {
    const { [name]: run } = setup(L, {
      authConfig: () => {
        throw new ConfigError('AUTH_MODE');
      },
    });

    const res = await run(post(`/api/auth/${name}`));

    await expectError(res, 500, 'INTERNAL');
    expect(res.headers.getSetCookie()).toEqual([]);
  });
});

describe('logout (로컬)', () => {
  it.each([undefined, 'mbx_id=i; mbx_rt=r'])('9. 쿠키 %s → 204, 두 쿠키 삭제, 밖으로 나가지 않는다', async (cookie) => {
    const { impl, calls } = fakeFetch({ status: 200 });

    const res = await setup(L, { fetchImpl: impl }).logout(logoutRequest({ cookie }));

    await expectNoContent(res);
    expect(cookiesOf(res)).toEqual(CLEARED);
    expect(calls).toEqual([]);
  });
});

describe('refresh (Cognito)', () => {
  const TOKENS = { id_token: 'new.id.token', access_token: 'a', expires_in: 1800 };
  const cookie = 'mbx_id=old.id.token; mbx_rt=cognito.refresh.token';

  it('10. 200 → 204, 받은 만료 시간의 새 mbx_id 만', async () => {
    const { impl, calls } = fakeFetch({ status: 200, body: TOKENS });
    const { refresh, lines, deps } = setup(C, { fetchImpl: impl });

    const res = await refresh(refreshRequest({ cookie }));

    await expectNoContent(res);
    expect(cookiesOf(res)).toEqual({
      mbx_id: { value: 'new.id.token', attrs: expect.arrayContaining(['Path=/', 'Max-Age=1800']) },
    });
    expect(calls).toEqual([
      {
        url: `https://${COGNITO_DOMAIN}/oauth2/token`,
        form: { grant_type: 'refresh_token', client_id: 'web123', refresh_token: 'cognito.refresh.token' },
      },
    ]);
    expect(deps.localSigner).not.toHaveBeenCalled();
    expectCleanLog(lines, ['new.id.token', 'old.id.token', 'cognito.refresh.token']);
  });

  it('11. 새 갱신 토큰이 오면 mbx_rt 도 바꾼다', async () => {
    const { impl } = fakeFetch({ status: 200, body: { ...TOKENS, refresh_token: 'r2' } });

    const res = await setup(C, { fetchImpl: impl }).refresh(refreshRequest({ cookie }));

    expect(res.status).toBe(204);
    expect(cookiesOf(res)).toMatchObject({
      mbx_id: { value: 'new.id.token' },
      mbx_rt: { value: 'r2', attrs: expect.arrayContaining(['Path=/api/auth', 'Max-Age=2592000']) },
    });
  });

  it('12. invalid_grant → 401 REFRESH_INVALID, 두 쿠키 삭제', async () => {
    const { impl } = fakeFetch({ status: 400, body: { error: 'invalid_grant' } });

    const res = await setup(C, { fetchImpl: impl }).refresh(refreshRequest({ cookie }));

    await expectError(res, 401, 'REFRESH_INVALID');
    expect(cookiesOf(res)).toEqual(CLEARED);
  });

  it.each<[string, Reply]>([
    ['500', { status: 500, body: {} }],
    ['네트워크 오류', { reject: new TypeError('fetch failed') }],
  ])('12. Cognito 가 %s → 500 INTERNAL, 쿠키를 지우지 않는다', async (_name, reply) => {
    const res = await setup(C, { fetchImpl: fakeFetch(reply).impl }).refresh(refreshRequest({ cookie }));

    await expectError(res, 500, 'INTERNAL');
    expect(res.headers.getSetCookie()).toEqual([]);
  });

  it('쿠키가 없으면 Cognito 를 부르지 않고 401', async () => {
    const { impl, calls } = fakeFetch({ status: 200, body: TOKENS });

    const res = await setup(C, { fetchImpl: impl }).refresh(refreshRequest());

    await expectError(res, 401, 'REFRESH_INVALID');
    expect(cookiesOf(res)).toEqual(CLEARED);
    expect(calls).toEqual([]);
  });
});

describe('logout (Cognito)', () => {
  it.each<[string, Reply]>([
    ['200', { status: 200 }],
    ['400', { status: 400, body: { error: 'invalid_request' } }],
    ['reject', { reject: new TypeError('fetch failed') }],
  ])('13. 갱신 토큰을 폐기하고 204, 두 쿠키 삭제 (폐기 응답: %s)', async (_name, reply) => {
    const { impl, calls } = fakeFetch(reply);
    const { logout, lines } = setup(C, { fetchImpl: impl });

    const res = await logout(logoutRequest({ cookie: 'mbx_rt=cognito.refresh.token' }));

    await expectNoContent(res);
    expect(cookiesOf(res)).toEqual(CLEARED);
    expect(calls).toEqual([
      {
        url: `https://${COGNITO_DOMAIN}/oauth2/revoke`,
        form: { token: 'cognito.refresh.token', client_id: 'web123' },
      },
    ]);
    expectCleanLog(lines, ['cognito.refresh.token']);
  });

  it('폐기 요청이 끝날 때까지 기다린 뒤 답한다', async () => {
    let finishRevoke!: () => void;
    const fetchImpl = vi.fn<FetchLike>(
      () =>
        new Promise((resolve) => {
          finishRevoke = () => resolve({ status: 200, json: async () => ({}) });
        }),
    );
    let answered = false;

    const pending = setup(C, { fetchImpl }).logout(logoutRequest({ cookie: 'mbx_rt=cognito.refresh.token' }));
    void pending.then(() => {
      answered = true;
    });
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(answered).toBe(false);

    finishRevoke();
    const res = await pending;
    await expectNoContent(res);
    expect(cookiesOf(res)).toEqual(CLEARED);
  });

  it.each([undefined, 'mbx_rt=', 'mbx_id=i'])('14. mbx_rt 가 없으면(%s) 폐기하지 않고 204', async (cookie) => {
    const { impl, calls } = fakeFetch({ status: 200 });

    const res = await setup(C, { fetchImpl: impl }).logout(logoutRequest({ cookie }));

    await expectNoContent(res);
    expect(cookiesOf(res)).toEqual(CLEARED);
    expect(calls).toEqual([]);
  });
});

describe('webAuth (기본 deps)', () => {
  it('운영에서 AUTH_MODE=local 이면 devLogin 은 404, refresh · logout 은 500', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('APP_ORIGIN', 'https://app.example.com');
    vi.stubEnv('ALLOWED_EMAIL_DOMAIN', 'clinicbridge.co.kr');
    const { devLogin, refresh, logout } = wrap(webAuth);
    const origin = 'https://app.example.com';

    const login = await devLogin(post('/api/dev/login', { origin, body: JSON.stringify({ email: EMAIL }) }));
    await expectError(login, 404, 'NOT_FOUND');
    expect(login.headers.getSetCookie()).toEqual([]);

    for (const res of [await refresh(refreshRequest({ origin })), await logout(logoutRequest({ origin }))]) {
      await expectError(res, 500, 'INTERNAL');
      expect(res.headers.getSetCookie()).toEqual([]);
    }
  });
});

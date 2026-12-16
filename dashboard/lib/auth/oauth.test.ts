import { afterEach, describe, expect, it, vi } from 'vitest';
import { type AuthConfig, ConfigError, LOCAL_EXT_CLIENT_ID, LOCAL_WEB_CLIENT_ID } from '@/lib/config';
import { AppError, ERROR_STATUS, type ErrorCode } from '@/server/errors';
import {
  type FetchLike,
  OAUTH_SCOPE,
  OAUTH_TIMEOUT_MS,
  buildAuthorizeUrl,
  challengeOf,
  exchangeCode,
  extRelayRedirectUri,
  makePkce,
  makeState,
  refreshTokens,
  revokeRefreshToken,
  webRedirectUri,
} from './oauth';

const DOMAIN = 'x.auth.ap-northeast-2.amazoncognito.com';
const TOKEN_URL = `https://${DOMAIN}/oauth2/token`;
const REVOKE_URL = `https://${DOMAIN}/oauth2/revoke`;
const FORM = 'application/x-www-form-urlencoded';
const BASE64URL_32_BYTES = /^[A-Za-z0-9_-]{43}$/;

/** 운영 설정. */
const C: AuthConfig = {
  mode: 'cognito',
  issuer: 'https://cognito-idp.ap-northeast-2.amazonaws.com/ap-northeast-2_AbCd12345',
  jwksUri: 'https://cognito-idp.ap-northeast-2.amazonaws.com/ap-northeast-2_AbCd12345/.well-known/jwks.json',
  webClientId: 'web123',
  extClientId: 'ext456',
  cognito: { region: 'ap-northeast-2', userPoolId: 'ap-northeast-2_AbCd12345', domain: DOMAIN },
  local: null,
};

/** 로컬 설정(Cognito 없음). */
const L: AuthConfig = {
  mode: 'local',
  issuer: 'http://localhost:3000/local-issuer',
  jwksUri: 'http://localhost:3000/local-issuer/.well-known/jwks.json',
  webClientId: LOCAL_WEB_CLIENT_ID,
  extClientId: LOCAL_EXT_CLIENT_ID,
  cognito: null,
  local: { jwksFile: '.dev/jwks.json', privateKeyFile: '.dev/private.pem' },
};

type Init = Parameters<FetchLike>[1];
type Reply = { status: number; body?: unknown } | { reject: unknown };

/** 받은 url·init 을 기록하고 정해 준 응답을 돌려준다. body 가 없으면 json() 이 실패한다(빈 본문). */
function fakeFetch(reply: Reply) {
  const calls: Array<{ url: string; init: Init }> = [];
  const impl: FetchLike = async (url, init) => {
    calls.push({ url, init });
    if ('reject' in reply) throw reply.reject;
    return {
      status: reply.status,
      json: async () => {
        if (!('body' in reply)) throw new SyntaxError('Unexpected end of JSON input');
        return reply.body;
      },
    };
  };
  return { impl, calls };
}

function formOf(init: Init): Record<string, string> {
  return Object.fromEntries(new URLSearchParams(init.body));
}

function formKeyCount(init: Init): number {
  return [...new URLSearchParams(init.body).keys()].length;
}

async function expectAppError(promise: Promise<unknown>, code: ErrorCode): Promise<AppError> {
  const err = await promise.then(
    () => {
      throw new Error('reject 되어야 한다');
    },
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(AppError);
  expect(err).toMatchObject({ code, status: ERROR_STATUS[code] });
  return err as AppError;
}

const EXCHANGE = { client: 'web', code: 'the-code', codeVerifier: 'the-verifier', redirectUri: 'https://app.example.com/api/auth/callback' } as const;
const TOKENS_200 = { id_token: 'i', access_token: 'a', refresh_token: 'r', token_type: 'Bearer', expires_in: 3600 };

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('PKCE·state', () => {
  it('1. challengeOf 는 RFC 7636 부록 B 의 값을 낸다', () => {
    expect(challengeOf('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk')).toBe(
      'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM',
    );
  });

  it('2. makePkce 는 43자 base64url verifier 와 그 challenge 를, makeState 는 43자 base64url 을 매번 새로 만든다', () => {
    const a = makePkce();
    const b = makePkce();
    expect(a.verifier).toMatch(BASE64URL_32_BYTES);
    expect(a.challenge).toBe(challengeOf(a.verifier));
    expect(b.verifier).toMatch(BASE64URL_32_BYTES);
    expect(b.challenge).toBe(challengeOf(b.verifier));
    expect(a.verifier).not.toBe(b.verifier);

    const s1 = makeState();
    const s2 = makeState();
    expect(s1).toMatch(BASE64URL_32_BYTES);
    expect(s2).toMatch(BASE64URL_32_BYTES);
    expect(s1).not.toBe(s2);
  });
});

describe('buildAuthorizeUrl', () => {
  it('3. web: Cognito /oauth2/authorize 에 정확히 9개 쿼리를 붙인다', () => {
    const redirectUri = 'https://app.example.com/api/auth/callback';
    const url = new URL(buildAuthorizeUrl(C, { client: 'web', redirectUri, state: 'S', codeChallenge: 'CH' }));

    expect(url.origin + url.pathname).toBe('https://x.auth.ap-northeast-2.amazoncognito.com/oauth2/authorize');
    expect(url.hash).toBe('');
    expect([...url.searchParams.keys()]).toHaveLength(9);
    expect(Object.fromEntries(url.searchParams)).toStrictEqual({
      response_type: 'code',
      client_id: 'web123',
      redirect_uri: redirectUri,
      scope: 'openid email profile',
      state: 'S',
      code_challenge_method: 'S256',
      code_challenge: 'CH',
      identity_provider: 'Google',
      prompt: 'select_account',
    });
    expect(OAUTH_SCOPE).toBe('openid email profile');
  });

  it('3-1. 쿼리 값의 특수 문자는 이스케이프되어 그대로 돌아온다', () => {
    const redirectUri = 'https://abc.chromiumapp.org/auth?x=1&y=2#f';
    const state = 'a&b=c d+e';
    const url = new URL(buildAuthorizeUrl(C, { client: 'web', redirectUri, state, codeChallenge: 'CH' }));

    expect(url.hash).toBe('');
    expect([...url.searchParams.keys()]).toHaveLength(9);
    expect(url.searchParams.get('redirect_uri')).toBe(redirectUri);
    expect(url.searchParams.get('state')).toBe(state);
  });

  it('4. ext: client_id 는 익스텐션 client', () => {
    const url = new URL(
      buildAuthorizeUrl(C, { client: 'ext', redirectUri: 'https://abc.chromiumapp.org/auth', state: 'S', codeChallenge: 'CH' }),
    );
    expect(url.searchParams.get('client_id')).toBe('ext456');
  });

  it('5. 로컬 설정(cognito: null)이면 ConfigError', () => {
    expect(() =>
      buildAuthorizeUrl(L, { client: 'web', redirectUri: 'http://localhost:3000/api/auth/callback', state: 'S', codeChallenge: 'CH' }),
    ).toThrow(ConfigError);
  });
});

describe('cognito: null 이면 네 함수 모두 ConfigError', () => {
  it('5-1. exchangeCode·refreshTokens·revokeRefreshToken 은 ConfigError 로 reject 하고 fetch 를 부르지 않는다', async () => {
    const fake = fakeFetch({ status: 200, body: TOKENS_200 });

    await expect(exchangeCode(L, EXCHANGE, fake.impl)).rejects.toBeInstanceOf(ConfigError);
    await expect(refreshTokens(L, { client: 'web', refreshToken: 'rt' }, fake.impl)).rejects.toBeInstanceOf(ConfigError);
    await expect(revokeRefreshToken(L, { client: 'web', refreshToken: 'rt' }, fake.impl)).rejects.toBeInstanceOf(ConfigError);
    expect(fake.calls).toHaveLength(0);
  });
});

describe('exchangeCode', () => {
  it('6. 성공: TokenSet 으로 옮기고 access_token 은 버린다. 요청은 form POST, Authorization 없음', async () => {
    const fake = fakeFetch({ status: 200, body: TOKENS_200 });

    const tokens = await exchangeCode(C, EXCHANGE, fake.impl);

    expect(tokens).toStrictEqual({ idToken: 'i', refreshToken: 'r', expiresIn: 3600 });
    expect(fake.calls).toHaveLength(1);
    const { url, init } = fake.calls[0];
    expect(url).toBe('https://x.auth.ap-northeast-2.amazoncognito.com/oauth2/token');
    expect(init.method).toBe('POST');
    expect(init.headers).toStrictEqual({ 'Content-Type': FORM });
    expect(Object.keys(init.headers).map((k) => k.toLowerCase())).not.toContain('authorization');
    expect(formKeyCount(init)).toBe(5);
    expect(formOf(init)).toStrictEqual({
      grant_type: 'authorization_code',
      client_id: 'web123',
      code: 'the-code',
      redirect_uri: 'https://app.example.com/api/auth/callback',
      code_verifier: 'the-verifier',
    });
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it('6-1. ext client 는 익스텐션 client_id 로 바꾼다', async () => {
    const fake = fakeFetch({ status: 200, body: TOKENS_200 });
    await exchangeCode(C, { ...EXCHANGE, client: 'ext' }, fake.impl);
    expect(formOf(fake.calls[0].init).client_id).toBe('ext456');
  });

  it('7-1. 400 invalid_grant → UNAUTHENTICATED', async () => {
    const fake = fakeFetch({ status: 400, body: { error: 'invalid_grant' } });
    await expectAppError(exchangeCode(C, EXCHANGE, fake.impl), 'UNAUTHENTICATED');
  });

  it.each(['invalid_request', 'invalid_client', 'unauthorized_client', 'unsupported_grant_type'])(
    '7-2. 400 %s → INTERNAL',
    async (error) => {
      const fake = fakeFetch({ status: 400, body: { error } });
      await expectAppError(exchangeCode(C, EXCHANGE, fake.impl), 'INTERNAL');
    },
  );

  it.each([
    ['500 JSON', { status: 500, body: { error: 'server_error' } }],
    ['500 본문 없음', { status: 500 }],
    ['401 invalid_grant', { status: 401, body: { error: 'invalid_grant' } }],
    ['400 JSON 아님', { status: 400 }],
    ['200 JSON 아님', { status: 200 }],
  ] as const)('7-3. %s → INTERNAL', async (_name, reply) => {
    const fake = fakeFetch(reply);
    await expectAppError(exchangeCode(C, EXCHANGE, fake.impl), 'INTERNAL');
  });

  it('7-4. fetch 가 reject 하면 INTERNAL 이고 원래 오류 글은 싣지 않는다', async () => {
    const fake = fakeFetch({ reject: new TypeError('fetch failed: secret-code-123') });
    const err = await expectAppError(exchangeCode(C, EXCHANGE, fake.impl), 'INTERNAL');
    expect(err.message).not.toContain('secret-code-123');
    expect(err.cause).toBeUndefined();
  });

  it('7-5. 시간 초과(TimeoutError)도 INTERNAL', async () => {
    const fake = fakeFetch({ reject: new DOMException('The operation was aborted due to timeout', 'TimeoutError') });
    await expectAppError(exchangeCode(C, EXCHANGE, fake.impl), 'INTERNAL');
  });

  it('7-6. fetchImpl 이 동기로 던져도 INTERNAL', async () => {
    const impl: FetchLike = () => {
      throw new Error('boom');
    };
    await expectAppError(exchangeCode(C, EXCHANGE, impl), 'INTERNAL');
  });

  it.each([
    ['id_token 없음', { access_token: 'a', refresh_token: 'r', expires_in: 3600 }],
    ['id_token 빈 글자', { id_token: '', access_token: 'a', expires_in: 3600 }],
    ['id_token 이 숫자', { id_token: 1, access_token: 'a', expires_in: 3600 }],
    ['expires_in 없음', { id_token: 'i', access_token: 'a' }],
    ['expires_in 0', { id_token: 'i', access_token: 'a', expires_in: 0 }],
    ['expires_in 음수', { id_token: 'i', access_token: 'a', expires_in: -1 }],
    ['expires_in 이 글자', { id_token: 'i', access_token: 'a', expires_in: '3600' }],
    ['expires_in 이 정수 아님', { id_token: 'i', access_token: 'a', refresh_token: 'r', expires_in: 3600.5 }],
    ['refresh_token 이 숫자', { id_token: 'i', access_token: 'a', refresh_token: 5, expires_in: 3600 }],
    ['refresh_token 빈 글자', { id_token: 'i', access_token: 'a', refresh_token: '', expires_in: 3600 }],
    ['본문이 null', null],
    ['본문이 배열', []],
  ] as const)('7-7. 200 인데 모양이 틀림(%s) → INTERNAL', async (_name, body) => {
    const fake = fakeFetch({ status: 200, body });
    await expectAppError(exchangeCode(C, EXCHANGE, fake.impl), 'INTERNAL');
  });
});

describe('refreshTokens', () => {
  it('8. 성공(회전 꺼짐): refreshToken 키가 없다. 본문은 grant_type·client_id·refresh_token', async () => {
    const fake = fakeFetch({ status: 200, body: { id_token: 'i2', access_token: 'a', expires_in: 3600 } });

    const tokens = await refreshTokens(C, { client: 'ext', refreshToken: 'rt-old' }, fake.impl);

    expect(tokens).toStrictEqual({ idToken: 'i2', expiresIn: 3600 });
    expect('refreshToken' in tokens).toBe(false);
    const { url, init } = fake.calls[0];
    expect(url).toBe(TOKEN_URL);
    expect(init.method).toBe('POST');
    expect(init.headers).toStrictEqual({ 'Content-Type': FORM });
    expect(formKeyCount(init)).toBe(3);
    expect(formOf(init)).toStrictEqual({ grant_type: 'refresh_token', client_id: 'ext456', refresh_token: 'rt-old' });
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it('9. 성공(회전 켜짐): 새 refresh_token 을 돌려준다', async () => {
    const fake = fakeFetch({
      status: 200,
      body: { id_token: 'i2', access_token: 'a', refresh_token: 'r2', token_type: 'Bearer', expires_in: 3600 },
    });
    const tokens = await refreshTokens(C, { client: 'web', refreshToken: 'rt-old' }, fake.impl);
    expect(tokens).toStrictEqual({ idToken: 'i2', refreshToken: 'r2', expiresIn: 3600 });
    expect(formOf(fake.calls[0].init).client_id).toBe('web123');
  });

  it('10-1. 400 invalid_grant → REFRESH_INVALID(401)', async () => {
    const fake = fakeFetch({ status: 400, body: { error: 'invalid_grant' } });
    const err = await expectAppError(refreshTokens(C, { client: 'ext', refreshToken: 'rt' }, fake.impl), 'REFRESH_INVALID');
    expect(err.status).toBe(401);
  });

  it.each([
    ['500', { status: 500 }],
    ['400 invalid_client', { status: 400, body: { error: 'invalid_client' } }],
    ['400 JSON 아님', { status: 400 }],
    ['200 id_token 없음', { status: 200, body: { access_token: 'a', expires_in: 3600 } }],
    ['fetch reject', { reject: new TypeError('fetch failed') }],
    ['시간 초과', { reject: new DOMException('timeout', 'TimeoutError') }],
  ] as const)('10-2. %s → INTERNAL', async (_name, reply) => {
    const fake = fakeFetch(reply);
    await expectAppError(refreshTokens(C, { client: 'ext', refreshToken: 'rt' }, fake.impl), 'INTERNAL');
  });
});

describe('revokeRefreshToken', () => {
  it('11-1. /oauth2/revoke 에 token·client_id 를 form POST 한다', async () => {
    const fake = fakeFetch({ status: 200 });

    await expect(revokeRefreshToken(C, { client: 'web', refreshToken: 'rt-x' }, fake.impl)).resolves.toBeUndefined();

    expect(fake.calls).toHaveLength(1);
    const { url, init } = fake.calls[0];
    expect(url).toBe(REVOKE_URL);
    expect(init.method).toBe('POST');
    expect(init.headers).toStrictEqual({ 'Content-Type': FORM });
    expect(formKeyCount(init)).toBe(2);
    expect(formOf(init)).toStrictEqual({ token: 'rt-x', client_id: 'web123' });
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it('11-2. ext client 는 익스텐션 client_id', async () => {
    const fake = fakeFetch({ status: 200 });
    await revokeRefreshToken(C, { client: 'ext', refreshToken: 'rt-x' }, fake.impl);
    expect(formOf(fake.calls[0].init).client_id).toBe('ext456');
  });

  it.each([
    ['400', { status: 400, body: { error: 'invalid_request' } }],
    ['500', { status: 500 }],
    ['fetch reject', { reject: new TypeError('fetch failed') }],
    ['시간 초과', { reject: new DOMException('timeout', 'TimeoutError') }],
  ] as const)('11-3. %s 여도 resolve 한다', async (_name, reply) => {
    const fake = fakeFetch(reply);
    await expect(revokeRefreshToken(C, { client: 'web', refreshToken: 'rt' }, fake.impl)).resolves.toBeUndefined();
    expect(fake.calls).toHaveLength(1);
  });

  it('11-4. fetchImpl 이 동기로 던져도 resolve 한다', async () => {
    const impl: FetchLike = () => {
      throw new Error('boom');
    };
    await expect(revokeRefreshToken(C, { client: 'web', refreshToken: 'rt' }, impl)).resolves.toBeUndefined();
  });
});

describe('redirect 주소', () => {
  it('12. webRedirectUri·extRelayRedirectUri', () => {
    expect(webRedirectUri('https://app.example.com')).toBe('https://app.example.com/api/auth/callback');
    expect(extRelayRedirectUri('https://app.example.com')).toBe('https://app.example.com/api/auth/extension/callback');
    expect(webRedirectUri('http://localhost:3000')).toBe('http://localhost:3000/api/auth/callback');
  });
});

describe('시간 제한과 기본 fetch', () => {
  it('13. 호출마다 AbortSignal.timeout(5000) 을 새로 만들어 넘긴다', async () => {
    const timeout = vi.spyOn(AbortSignal, 'timeout');
    const fake = fakeFetch({ status: 200, body: TOKENS_200 });

    await exchangeCode(C, EXCHANGE, fake.impl);
    await refreshTokens(C, { client: 'web', refreshToken: 'rt' }, fake.impl);
    await revokeRefreshToken(C, { client: 'web', refreshToken: 'rt' }, fake.impl);

    expect(OAUTH_TIMEOUT_MS).toBe(5000);
    expect(timeout).toHaveBeenCalledTimes(3);
    for (const call of timeout.mock.calls) expect(call).toStrictEqual([5000]);
    const signals = fake.calls.map((c) => c.init.signal);
    expect(signals).toStrictEqual(timeout.mock.results.map((r) => r.value));
    expect(new Set(signals).size).toBe(3);
  });

  it('14. fetchImpl 을 주지 않으면 전역 fetch 를 부른다(전역 fetch 는 가짜로 바꿔 둔다)', async () => {
    const fake = fakeFetch({ status: 200, body: TOKENS_200 });
    const globalFetch = vi.fn(fake.impl);
    vi.stubGlobal('fetch', globalFetch);

    const tokens = await exchangeCode(C, EXCHANGE);
    await refreshTokens(C, { client: 'web', refreshToken: 'rt' });
    await revokeRefreshToken(C, { client: 'web', refreshToken: 'rt' });

    expect(tokens).toStrictEqual({ idToken: 'i', refreshToken: 'r', expiresIn: 3600 });
    expect(globalFetch).toHaveBeenCalledTimes(3);
    expect(fake.calls.map((c) => c.url)).toStrictEqual([TOKEN_URL, TOKEN_URL, REVOKE_URL]);
  });

  it('15. 기본 fetch 는 redirect 를 따라가지 않는다(redirect: error). 그 실패는 INTERNAL, 폐기는 resolve', async () => {
    const inits: RequestInit[] = [];
    // redirect: 'error' 인 fetch 가 307/308 을 받았을 때처럼 TypeError 로 reject 한다.
    const globalFetch = vi.fn(async (_url: string, init: RequestInit) => {
      inits.push(init);
      throw new TypeError('fetch failed: unexpected redirect');
    });
    vi.stubGlobal('fetch', globalFetch);

    await expectAppError(exchangeCode(C, EXCHANGE), 'INTERNAL');
    await expectAppError(refreshTokens(C, { client: 'web', refreshToken: 'rt' }), 'INTERNAL');
    await expect(revokeRefreshToken(C, { client: 'web', refreshToken: 'rt' })).resolves.toBeUndefined();

    expect(inits).toHaveLength(3);
    for (const init of inits) {
      expect(init.redirect).toBe('error');
      expect(init.method).toBe('POST');
      expect(init.headers).toStrictEqual({ 'Content-Type': FORM });
      expect(init.signal).toBeInstanceOf(AbortSignal);
    }
  });
});

describe('본문 인코딩', () => {
  it('16. code·codeVerifier·refreshToken 에 든 &, =, + 가 form 본문에서 그대로 돌아온다', async () => {
    const tricky = 'a&b=c+d e%2B';
    const fake = fakeFetch({ status: 200, body: TOKENS_200 });

    await exchangeCode(C, { ...EXCHANGE, code: tricky, codeVerifier: `v${tricky}` }, fake.impl);
    await refreshTokens(C, { client: 'web', refreshToken: `r${tricky}` }, fake.impl);
    await revokeRefreshToken(C, { client: 'web', refreshToken: `t${tricky}` }, fake.impl);

    const [exchange, refresh, revoke] = fake.calls.map((c) => c.init);
    expect(formKeyCount(exchange)).toBe(5);
    expect(formOf(exchange).code).toBe(tricky);
    expect(formOf(exchange).code_verifier).toBe(`v${tricky}`);
    expect(formKeyCount(refresh)).toBe(3);
    expect(formOf(refresh).refresh_token).toBe(`r${tricky}`);
    expect(formKeyCount(revoke)).toBe(2);
    expect(formOf(revoke).token).toBe(`t${tricky}`);
  });
});

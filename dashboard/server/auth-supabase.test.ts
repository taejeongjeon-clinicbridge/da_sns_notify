import { afterEach, describe, expect, it, vi } from 'vitest';
import { SUPABASE_EXT_COOKIE, SUPABASE_OAUTH_COOKIE } from '@/lib/auth/cookies';
import { challengeOf, type FetchLike } from '@/lib/auth/oauth';
import { createVerifier } from '@/lib/auth/verifier';
import { loadAuthConfig, type AppConfig } from '@/lib/config';
import { cookiesOf } from '@/test/web-auth-fakes';
import { createExtAuth } from './auth-ext';
import { createWebAuth } from './auth-web';
import { appError } from './errors';
import { EMPTY_SEGMENT } from './http';

const key = 'sb_publishable_test-key';
const appOrigin = 'https://app.example.com';
const extensionRedirect = 'https://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.chromiumapp.org/auth';

const cfg = loadAuthConfig({
  NODE_ENV: 'production',
  AUTH_MODE: 'supabase',
  SUPABASE_URL: 'https://project.supabase.co',
  SUPABASE_PUBLISHABLE_KEY: key,
});

const app: AppConfig = {
  appOrigin,
  allowedEmailDomain: 'example.com',
  extRedirectUris: [extensionRedirect],
  extAuthRelay: false,
};

const fakeTokens = { access_token: 'access.token.issued', refresh_token: 'rotated-token', expires_in: 3600 };

function setup() {
  const fetchImpl = vi.fn<FetchLike>().mockResolvedValue({ status: 200, json: async () => fakeTokens });
  const checkIdentity = vi.fn<(accessToken: string) => Promise<void>>().mockResolvedValue(undefined);
  const deps = { authConfig: () => cfg, appConfig: () => app, fetchImpl, checkIdentity };
  return { fetchImpl, checkIdentity, web: createWebAuth(deps), ext: createExtAuth(deps) };
}

function cookieFrom(res: Response, name: string, inspect?: (value: string) => void): string {
  const cookie = cookiesOf(res)[name]!;
  expect(cookie.attrs.map((attr) => attr.toLowerCase())).toEqual(expect.arrayContaining(['path=/', 'httponly', 'secure', 'samesite=lax']));
  inspect?.(cookie.value);
  return `${name}=${cookie.value}`;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Supabase 로그인', () => {
  it('웹 쿠키 및 state와 맞는 코드만 같은 PKCE verifier로 교환한다', async () => {
    const { web, fetchImpl, checkIdentity } = setup();
    const start = await web.login(new Request(`${appOrigin}/api/auth/login?next=/reservations`), EMPTY_SEGMENT);
    const authorization = new URL(start.headers.get('location')!);
    expect(authorization.origin + authorization.pathname).toBe(`${cfg.issuer}/authorize`);
    expect(authorization.searchParams.get('provider')).toBe('google');
    expect(authorization.searchParams.get('code_challenge_method')).toBe('s256');
    const callback = new URL(authorization.searchParams.get('redirect_to')!);
    expect(callback.origin + callback.pathname).toBe(`${appOrigin}/api/auth/callback`);

    let verifier = '';
    const cookie = cookieFrom(start, SUPABASE_OAUTH_COOKIE, (value) => {
      verifier = JSON.parse(Buffer.from(value, 'base64url').toString()).verifier;
    });
    expect(authorization.searchParams.get('code_challenge')).toBe(challengeOf(verifier));

    const invalid = await web.callback(
      new Request(`${appOrigin}/api/auth/callback?code=unexpected`, { headers: { cookie } }),
      EMPTY_SEGMENT,
    );
    expect(invalid.headers.get('location')).toBe(`${appOrigin}/login?error=state`);
    expect(fetchImpl).not.toHaveBeenCalled();

    callback.searchParams.set('code', 'valid-code');
    const signedIn = await web.callback(new Request(callback, { headers: { cookie } }), EMPTY_SEGMENT);
    expect(signedIn.headers.get('location')).toBe(`${appOrigin}/reservations`);
    expect(fetchImpl).toHaveBeenCalledWith(`${cfg.issuer}/token?grant_type=pkce`, expect.objectContaining({
      headers: expect.objectContaining({ apikey: key }),
      body: JSON.stringify({ auth_code: 'valid-code', code_verifier: verifier }),
    }));
    expect(checkIdentity).toHaveBeenCalledWith(fakeTokens.access_token);
    expect(cookiesOf(signedIn).mbx_id?.value).toBe(fakeTokens.access_token);
    expect(cookiesOf(signedIn)[SUPABASE_OAUTH_COOKIE]?.value).toBe('');
  });

  it('확장 프로그램은 허용 주소로만 코드를 중계하고 기존 토큰 필드와 로컬 로그아웃 범위를 쓴다', async () => {
    const { ext, fetchImpl } = setup();
    const state = 'extension-state-1234';
    const verifier = 'v'.repeat(43);
    const params = new URLSearchParams({
      redirect_uri: extensionRedirect,
      code_challenge: challengeOf(verifier),
      state,
    });
    const start = await ext.start(new Request(`${appOrigin}/api/auth/extension/start?${params}`), EMPTY_SEGMENT);
    const cookie = cookieFrom(start, SUPABASE_EXT_COOKIE);
    const authorization = new URL(start.headers.get('location')!);
    const callback = new URL(authorization.searchParams.get('redirect_to')!);
    expect(callback.origin + callback.pathname).toBe(`${appOrigin}/api/auth/extension/callback`);
    expect(callback.searchParams.get('state')).toBe(state);
    callback.searchParams.set('code', 'returned-code');
    callback.searchParams.set('redirect_uri', 'https://elsewhere.example.com/auth');
    const relay = await ext.callback(new Request(callback, { headers: { cookie } }), EMPTY_SEGMENT);
    expect(relay.headers.get('location')).toBe(`${extensionRedirect}?code=returned-code&state=${state}`);

    const exchange = await ext.token(extensionPost('token', { code: 'returned-code', codeVerifier: verifier, redirectUri: extensionRedirect }), EMPTY_SEGMENT);
    expect(await exchange.json()).toEqual({ idToken: fakeTokens.access_token, refreshToken: fakeTokens.refresh_token, expiresIn: 3600 });

    const logout = await ext.logout(extensionPost('logout', { refreshToken: fakeTokens.refresh_token }), EMPTY_SEGMENT);
    expect(logout.status).toBe(204);
    expect(fetchImpl).toHaveBeenCalledWith(`${cfg.issuer}/token?grant_type=refresh_token`, expect.objectContaining({
      body: JSON.stringify({ refresh_token: fakeTokens.refresh_token }),
    }));
    expect(fetchImpl).toHaveBeenCalledWith(`${cfg.issuer}/logout?scope=local`, expect.objectContaining({
      headers: expect.objectContaining({ Authorization: `Bearer ${fakeTokens.access_token}` }),
    }));
  });

  it('갱신된 토큰의 접근 권한을 검사하고 세션 종료와 공급자 장애를 구분한다', async () => {
    const { ext, fetchImpl, checkIdentity } = setup();
    const refresh = () => ext.refresh(extensionPost('refresh', { refreshToken: 'old-token' }), EMPTY_SEGMENT);
    checkIdentity.mockRejectedValueOnce(appError('FORBIDDEN'));
    await expect(refresh()).rejects.toMatchObject({ code: 'REFRESH_INVALID' });

    fetchImpl.mockResolvedValueOnce({ status: 400, json: async () => ({ code: 'refresh_token_already_used' }) });
    await expect(refresh()).rejects.toMatchObject({ code: 'REFRESH_INVALID' });

    fetchImpl.mockResolvedValueOnce({ status: 503, json: async () => ({}) });
    await expect(refresh()).rejects.toMatchObject({ code: 'INTERNAL' });
  });

  it('토큰과 프로필의 임의 관리자 표시를 버리고 인증 서버 앱 설정을 쓴다', async () => {
    const sub = 'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa';
    const sessionId = 'bbbbbbbb-bbbb-4bbb-abbb-bbbbbbbbbbbb';
    const payload = {
      sub, iss: cfg.issuer, aud: 'authenticated', role: 'authenticated', session_id: sessionId,
      exp: Math.floor(Date.now() / 1000) + 300,
      app_metadata: { role: 'admin' },
    };
    const jwt = `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode(payload)}.c2ln`;
    const user = {
      id: sub,
      email: 'staff@example.com',
      email_confirmed_at: '2026-12-17T00:00:00Z',
      user_metadata: { name: '직원', role: 'admin' },
      app_metadata: { provider: 'google', role: 'counselor' },
    };
    const fetchUser = vi.fn()
      .mockResolvedValueOnce(Response.json(user))
      .mockResolvedValueOnce(Response.json({ ...user, app_metadata: { provider: 'email', role: 'admin' } }));
    vi.stubGlobal('fetch', fetchUser);

    const verify = createVerifier(cfg);
    await expect(verify(jwt)).resolves.toMatchObject({
      sub, email: user.email, email_verified: true, appRole: 'counselor',
    });
    expect(fetchUser).toHaveBeenCalledWith(`${cfg.issuer}/user`, expect.objectContaining({
      cache: 'no-store',
      headers: expect.objectContaining({ apikey: key, Authorization: `Bearer ${jwt}` }),
    }));
    await expect(verify(jwt)).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });
});

function extensionPost(path: string, data: Record<string, string>): Request {
  return new Request(`${appOrigin}/api/auth/extension/${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(data),
  });
}

function encode(value: unknown): string {
  return Buffer.from(JSON.stringify(value)).toString('base64url');
}

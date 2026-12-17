// 서버와 Supabase Auth 사이에서 PKCE 코드와 세션을 교환한다.
import { decomposeUnverifiedJwt } from 'aws-jwt-verify/jwt';
import { z } from 'zod';
import { ConfigError, type AuthConfig } from '@/lib/config';
import { appError } from '@/server/errors';
import type { FetchLike, TokenSet } from './oauth';
import type { Claims } from './verifier';

export const OAUTH_TIMEOUT_MS = 5000;

const TokenResponse = z.object({
  access_token: z.string().min(1),
  refresh_token: z.string().regex(/^[A-Za-z0-9_-]+$/),
  expires_in: z.number().int().positive(),
});
const API_VERSION = { 'X-Supabase-Api-Version': '2024-01-01' };
const ErrorResponse = z.object({
  code: z.unknown(),
  error_code: z.string().optional(),
  error: z.string().optional(),
});
const UserResponse = z.object({
  id: z.uuid(),
  email: z.string().nullable().optional(),
  email_confirmed_at: z.iso.datetime({ offset: true }).nullable().optional(),
  app_metadata: z.object({ provider: z.unknown(), role: z.unknown() }),
  user_metadata: z.object({ name: z.unknown().optional(), full_name: z.unknown().optional() }).nullable().optional(),
});
const AccessClaims = z.object({
  iss: z.string(),
  sub: z.uuid(),
  aud: z.literal('authenticated'),
  exp: z.number().int(),
  role: z.literal('authenticated'),
  session_id: z.uuid(),
});
const REFRESH_ERRORS = new Set([
  'refresh_token_not_found',
  'refresh_token_already_used',
  'session_expired',
  'session_not_found',
  'user_banned',
  'user_not_found',
]);
const CODE_ERRORS = new Set(['bad_code_verifier', 'flow_state_not_found', 'flow_state_expired']);

export function buildSupabaseAuthorizeUrl(
  cfg: AuthConfig,
  p: { redirectUri: string; state: string; codeChallenge: string },
): string {
  // Supabase가 Google과 자체 state를 주고받는다. 우리 state는 콜백 주소에 담는다.
  const callback = new URL(p.redirectUri);
  callback.searchParams.set('state', p.state);
  const url = new URL(`${cfg.issuer}/authorize`);
  url.search = new URLSearchParams({
    provider: 'google',
    redirect_to: callback.href,
    code_challenge: p.codeChallenge,
    code_challenge_method: 's256',
    prompt: 'select_account',
  }).toString();
  return url.href;
}

export async function exchangeSupabaseCode(
  cfg: AuthConfig,
  code: string,
  codeVerifier: string,
  fetchImpl: FetchLike,
): Promise<TokenSet> {
  return requestTokens(cfg, 'pkce', { auth_code: code, code_verifier: codeVerifier }, fetchImpl);
}

export async function refreshSupabaseTokens(
  cfg: AuthConfig,
  refreshToken: string,
  fetchImpl: FetchLike,
): Promise<TokenSet> {
  return requestTokens(cfg, 'refresh_token', { refresh_token: refreshToken }, fetchImpl);
}

export async function revokeSupabaseSession(
  cfg: AuthConfig,
  refreshToken: string,
  fetchImpl: FetchLike,
): Promise<void> {
  try {
    // 로그아웃 API는 액세스 토큰을 받는다. 만료된 웹 세션이나 확장 프로그램도 폐기할 수 있게 갱신한다.
    const tokens = await refreshSupabaseTokens(cfg, refreshToken, fetchImpl);
    await fetchImpl(`${cfg.issuer}/logout?scope=local`, {
      method: 'POST',
      headers: { ...API_VERSION, apikey: publishableKeyOf(cfg), Authorization: `Bearer ${tokens.idToken}` },
      body: '',
      signal: AbortSignal.timeout(OAUTH_TIMEOUT_MS),
    });
  } catch {
    // 공급자 장애가 있어도 호출 측은 저장된 토큰을 지운다.
  }
}

export async function verifySupabaseAccessToken(cfg: AuthConfig, jwt: string): Promise<Claims> {
  const key = publishableKeyOf(cfg);
  let claims: z.infer<typeof AccessClaims>;
  try {
    claims = AccessClaims.parse(decomposeUnverifiedJwt(jwt).payload);
    if (claims.iss !== cfg.issuer) throw appError('UNAUTHENTICATED');
  } catch {
    throw appError('UNAUTHENTICATED');
  }

  let res: Response;
  try {
    res = await fetch(`${cfg.issuer}/user`, {
      headers: { ...API_VERSION, apikey: key, Authorization: `Bearer ${jwt}` },
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(OAUTH_TIMEOUT_MS),
    });
  } catch {
    throw appError('INTERNAL');
  }

  if (res.status === 401 || res.status === 403 || res.status === 400) {
    const error = await readError(res);
    const code = error?.code;
    // 만료 모양의 토큰도 접근을 허용하지 않는다. 클라이언트에 갱신 시도만 요청한다.
    if (code === 'bad_jwt' && claims.exp <= Math.floor(Date.now() / 1000)) {
      throw appError('TOKEN_EXPIRED');
    }
    if (!code) throw appError('INTERNAL');
    throw appError('UNAUTHENTICATED');
  }
  if (!res.ok) throw appError('INTERNAL');

  let user: z.infer<typeof UserResponse>;
  try {
    user = UserResponse.parse(await res.json());
  } catch {
    throw appError('INTERNAL');
  }
  if (user.id !== claims.sub) throw appError('UNAUTHENTICATED');
  if (user.app_metadata.provider !== 'google') throw appError('FORBIDDEN');
  if (claims.exp <= Math.floor(Date.now() / 1000)) throw appError('TOKEN_EXPIRED');

  // 서명과 세션은 Auth API가 검증한다. 권한은 API가 읽어 준 최신 앱 메타데이터로 정한다.
  return {
    sub: user.id,
    iss: claims.iss,
    aud: claims.aud,
    exp: claims.exp,
    token_use: 'access',
    email: user.email,
    email_verified: Boolean(user.email_confirmed_at),
    name: typeof user.user_metadata?.name === 'string' ? user.user_metadata.name : user.user_metadata?.full_name,
    appRole: typeof user.app_metadata.role === 'string' ? user.app_metadata.role : undefined,
  };
}

async function requestTokens(
  cfg: AuthConfig,
  grant: 'pkce' | 'refresh_token',
  body: Record<string, string>,
  fetchImpl: FetchLike,
): Promise<TokenSet> {
  const key = publishableKeyOf(cfg);
  let res: Awaited<ReturnType<FetchLike>>;
  try {
    res = await fetchImpl(`${cfg.issuer}/token?grant_type=${grant}`, {
      method: 'POST',
      headers: { ...API_VERSION, apikey: key, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(OAUTH_TIMEOUT_MS),
    });
  } catch {
    throw appError('INTERNAL');
  }

  if (res.status === 200) {
    try {
      const tokens = TokenResponse.parse(await res.json());
      return { idToken: tokens.access_token, refreshToken: tokens.refresh_token, expiresIn: tokens.expires_in };
    } catch {
      throw appError('INTERNAL');
    }
  }
  if ([400, 401, 403, 404, 422].includes(res.status)) {
    const error = await readError(res);
    const codes = grant === 'pkce' ? CODE_ERRORS : REFRESH_ERRORS;
    if (error?.invalidGrant || codes.has(error?.code ?? '')) {
      throw appError(grant === 'pkce' ? 'UNAUTHENTICATED' : 'REFRESH_INVALID');
    }
  }
  throw appError('INTERNAL');
}

async function readError(res: { json(): Promise<unknown> }) {
  try {
    const error = ErrorResponse.safeParse(await res.json()).data;
    return {
      code: typeof error?.code === 'string' ? error.code : error?.error_code,
      invalidGrant: error?.error === 'invalid_grant',
    };
  } catch {
    return undefined;
  }
}

function publishableKeyOf(cfg: AuthConfig): string {
  if (cfg.supabase === undefined) throw new ConfigError('SUPABASE_PUBLISHABLE_KEY: 값이 필요합니다.');
  return cfg.supabase.publishableKey;
}

// Cognito OAuth 도우미(구조 문서 4-1 웹 로그인, 4-2 익스텐션). 서버가 직접 하는 인증 코드 + PKCE 흐름.
// 비밀값 없는 app client 라서 Authorization 헤더를 보내지 않는다.
// 이 파일은 로그를 남기지 않는다. 토큰·코드·응답 본문·원래 오류 글을 밖으로 내보내지 않는다.

import { createHash, randomBytes } from 'node:crypto';
import { z } from 'zod';
import { type AuthConfig, ConfigError } from '@/lib/config';
import { type ErrorCode, appError } from '@/server/errors';
import {
  buildSupabaseAuthorizeUrl,
  exchangeSupabaseCode,
  OAUTH_TIMEOUT_MS,
  refreshSupabaseTokens,
  revokeSupabaseSession,
} from './supabase';

export type OAuthClient = 'web' | 'ext';
export interface TokenSet {
  idToken: string;
  refreshToken?: string;
  expiresIn: number;
}
export type FetchLike = (
  url: string,
  init: { method: 'POST'; headers: Record<string, string>; body: string; signal: AbortSignal },
) => Promise<{ status: number; json(): Promise<unknown> }>;
export const OAUTH_SCOPE = 'openid email profile';
export { OAUTH_TIMEOUT_MS };

const FORM_CONTENT_TYPE = 'application/x-www-form-urlencoded';

// 부를 때 전역 fetch 를 찾는다(시험에서 바꿔 끼울 수 있다).
// redirect 를 따라가지 않는다: 307/308 이 코드·verifier·갱신 토큰이 든 본문을 다른 주소로 다시 보내지 않게 한다.
// 이때 fetch 는 TypeError 로 reject 하고, 다른 fetch 실패처럼 INTERNAL 이 된다(폐기는 삼킨다).
const globalFetch: FetchLike = (url, init) => fetch(url, { ...init, redirect: 'error' });

// zod 는 모르는 키를 버린다(access_token, token_type).
// 작업 글이 열어 둔 경계는 더 막는 쪽으로 정했다(Global Constraints 15):
// expires_in 은 정수(쿠키 Max-Age 로 쓰인다), refresh_token 은 있으면 빈 글자가 아니다(멀쩡한 토큰을 덮지 않게).
const TokenResponse = z.object({
  id_token: z.string().min(1),
  expires_in: z.number().int().positive(),
  refresh_token: z.string().min(1).optional(),
});
const ErrorResponse = z.object({ error: z.string() });

/** 임의 32바이트의 base64url(43자). */
export function makeState(): string {
  return randomBytes(32).toString('base64url');
}

export function makePkce(): { verifier: string; challenge: string } {
  const verifier = randomBytes(32).toString('base64url');
  return { verifier, challenge: challengeOf(verifier) };
}

/** RFC 7636 S256: base64url(sha256(verifier)). */
export function challengeOf(verifier: string): string {
  return createHash('sha256').update(verifier).digest('base64url');
}

export function webRedirectUri(appOrigin: string): string {
  return new URL('/api/auth/callback', appOrigin).href;
}

export function extRelayRedirectUri(appOrigin: string): string {
  return new URL('/api/auth/extension/callback', appOrigin).href;
}

export function buildAuthorizeUrl(
  cfg: AuthConfig,
  p: { client: OAuthClient; redirectUri: string; state: string; codeChallenge: string },
): string {
  if (cfg.mode === 'supabase') return buildSupabaseAuthorizeUrl(cfg, p);
  const url = cognitoUrl(cfg, '/oauth2/authorize');
  const q = url.searchParams;
  q.set('response_type', 'code');
  q.set('client_id', clientIdOf(cfg, p.client));
  q.set('redirect_uri', p.redirectUri);
  q.set('scope', OAUTH_SCOPE);
  q.set('state', p.state);
  q.set('code_challenge_method', 'S256');
  q.set('code_challenge', p.codeChallenge);
  q.set('identity_provider', 'Google');
  // 로그아웃은 Cognito 와 Google 의 세션을 끝내지 않는다. 이것이 없으면 다음 사람이 앞 사람으로 조용히 로그인된다.
  q.set('prompt', 'select_account');
  return url.href;
}

/** 400 invalid_grant → UNAUTHENTICATED, 그 밖의 실패는 INTERNAL. */
export async function exchangeCode(
  cfg: AuthConfig,
  p: { client: OAuthClient; code: string; codeVerifier: string; redirectUri: string },
  fetchImpl: FetchLike = globalFetch,
): Promise<TokenSet> {
  if (cfg.mode === 'supabase') return exchangeSupabaseCode(cfg, p.code, p.codeVerifier, fetchImpl);
  const url = cognitoUrl(cfg, '/oauth2/token');
  const body = new URLSearchParams({
    grant_type: 'authorization_code',
    client_id: clientIdOf(cfg, p.client),
    code: p.code,
    redirect_uri: p.redirectUri,
    code_verifier: p.codeVerifier,
  });
  return requestTokens(url, body, fetchImpl, 'UNAUTHENTICATED');
}

/** 400 invalid_grant → REFRESH_INVALID, 그 밖의 실패는 INTERNAL. refreshToken 은 회전이 켜졌을 때만 온다. */
export async function refreshTokens(
  cfg: AuthConfig,
  p: { client: OAuthClient; refreshToken: string },
  fetchImpl: FetchLike = globalFetch,
): Promise<TokenSet> {
  if (cfg.mode === 'supabase') return refreshSupabaseTokens(cfg, p.refreshToken, fetchImpl);
  const url = cognitoUrl(cfg, '/oauth2/token');
  const body = new URLSearchParams({
    grant_type: 'refresh_token',
    client_id: clientIdOf(cfg, p.client),
    refresh_token: p.refreshToken,
  });
  return requestTokens(url, body, fetchImpl, 'REFRESH_INVALID');
}

/** 시도만 한다. Cognito 설정이 없을 때(ConfigError) 말고는 reject 하지 않는다. */
export async function revokeRefreshToken(
  cfg: AuthConfig,
  p: { client: OAuthClient; refreshToken: string },
  fetchImpl: FetchLike = globalFetch,
): Promise<void> {
  if (cfg.mode === 'supabase') return revokeSupabaseSession(cfg, p.refreshToken, fetchImpl);
  const url = cognitoUrl(cfg, '/oauth2/revoke');
  const body = new URLSearchParams({ token: p.refreshToken, client_id: clientIdOf(cfg, p.client) });
  try {
    // 200 은 빈 본문이라 읽지 않는다.
    await postForm(url, body, fetchImpl);
  } catch {
    // 폐기 실패는 부르는 쪽의 흐름(로그아웃)을 막지 않는다.
  }
}

async function requestTokens(
  url: URL,
  body: URLSearchParams,
  fetchImpl: FetchLike,
  invalidGrantCode: ErrorCode,
): Promise<TokenSet> {
  let status: number;
  let json: unknown;
  try {
    const res = await postForm(url, body, fetchImpl);
    status = res.status;
    json = await res.json();
  } catch {
    // 네트워크 오류, 시간 초과, JSON 아님. 원래 오류(글·cause)는 싣지 않는다.
    throw appError('INTERNAL');
  }

  if (status === 200) {
    const parsed = TokenResponse.safeParse(json);
    if (!parsed.success) throw appError('INTERNAL');
    const { id_token, expires_in, refresh_token } = parsed.data;
    return {
      idToken: id_token,
      expiresIn: expires_in,
      ...(refresh_token !== undefined ? { refreshToken: refresh_token } : {}),
    };
  }
  if (status === 400 && ErrorResponse.safeParse(json).data?.error === 'invalid_grant') {
    throw appError(invalidGrantCode);
  }
  throw appError('INTERNAL');
}

function postForm(url: URL, body: URLSearchParams, fetchImpl: FetchLike) {
  return fetchImpl(url.href, {
    method: 'POST',
    headers: { 'Content-Type': FORM_CONTENT_TYPE },
    body: body.toString(),
    signal: AbortSignal.timeout(OAUTH_TIMEOUT_MS),
  });
}

/** `https://<cfg.cognito.domain><path>`. 로컬 설정(cognito: null)이면 ConfigError. */
function cognitoUrl(cfg: AuthConfig, path: string): URL {
  if (cfg.cognito === null) {
    throw new ConfigError('AUTH_MODE: Cognito 로그인은 cognito 모드에서만 쓸 수 있습니다.');
  }
  return new URL(path, `https://${cfg.cognito.domain}`);
}

function clientIdOf(cfg: AuthConfig, client: OAuthClient): string {
  return client === 'web' ? cfg.webClientId : cfg.extClientId;
}

// ID 토큰 검증기는 이것 하나다(구조 문서 4-1, 4-3). 로컬과 운영은 같은 코드를 지나고 발급자만 다르다.
// 서명(JWKS)·iss·aud ∈ {웹, 익스텐션 client id}·token_use === 'id'·만료를 aws-jwt-verify 가 본다.
// 만료된 진짜 토큰만 TOKEN_EXPIRED 이고, 토큰이 틀린 그 밖의 실패는 UNAUTHENTICATED 다.
// 설정된 JWKS 를 받지 못하거나 그 겉모양이 틀리면 토큰 탓이 아니므로 INTERNAL 이다(다시 로그인해도 풀리지 않는다).
// 풀 ID 를 잘못 적으면 진짜 토큰의 iss 가 설정과 달라 401 이다. 리전만 틀리면 풀 ID 앞부분과 어긋나 ConfigError(500) 다.
// 설정 문제(loadAuthConfig 실패, 로컬 JWKS 파일 없음)는 ConfigError 로 그대로 던진다(요청은 500, 열리지 않는다).

import { readFileSync } from 'node:fs';
import { JwtVerifier } from 'aws-jwt-verify';
import { FetchError, JwksValidationError, JwtExpiredError } from 'aws-jwt-verify/error';
import { SimpleJwksCache, assertIsJwks, type Jwks } from 'aws-jwt-verify/jwk';
import { decomposeUnverifiedJwt } from 'aws-jwt-verify/jwt';
import type { JwtPayload } from 'aws-jwt-verify/jwt-model';
import { ConfigError, loadAuthConfig, type AuthConfig } from '@/lib/config';
import { appError } from '@/server/errors';
import { verifySupabaseAccessToken } from './supabase';

export interface Claims {
  sub: string;
  iss: string;
  aud: string;
  exp: number;
  iat?: number;
  token_use: 'id' | 'access';
  // 판정은 identity.ts 가 한다.
  email?: unknown;
  email_verified?: unknown;
  name?: unknown;
  'cognito:groups'?: unknown;
  appRole?: string;
}

export type VerifyFn = (jwt: string) => Promise<Claims>;

/** aws-jwt-verify 5.2.1 의 Fetcher 에 넘길 수 있는 모양. */
export interface JwksFetcher {
  fetch(uri: string): Promise<ArrayBuffer>;
}

/** 항상 던지는 fetcher. 로컬 발급자의 토큰을 보는 곳(여기와 dev-token.ts)은 모두 이것을 쓴다. */
export const localNeverFetches: JwksFetcher = {
  fetch: async () => {
    throw new Error('로컬 발급자의 JWKS 는 네트워크로 받지 않습니다.');
  },
};

export function createVerifier(
  cfg: AuthConfig,
  deps: { jwks?: { keys: Array<Record<string, unknown>> }; fetcher?: JwksFetcher } = {},
): VerifyFn {
  if (cfg.mode === 'supabase') return (jwt) => verifySupabaseAccessToken(cfg, jwt);
  // 로컬은 주어진 fetcher 도 쓰지 않는다. cognito 는 주어진 것, 없으면 라이브러리 기본값.
  const fetcher = cfg.mode === 'local' ? localNeverFetches : deps.fetcher;
  const verifier = JwtVerifier.create(
    {
      issuer: cfg.issuer,
      audience: [cfg.webClientId, cfg.extClientId],
      jwksUri: cfg.jwksUri,
      customJwtCheck: ({ payload }) => {
        if (payload.token_use !== 'id') throw new Error('token_use');
      },
    },
    { jwksCache: new SimpleJwksCache({ fetcher }) },
  );

  if (cfg.mode === 'local') verifier.cacheJwks(localJwks(cfg, deps.jwks));

  return async (jwt) => {
    try {
      // 발급자가 다르면 JWKS 를 받으러 나가기 전에 거절한다. 라이브러리도 뒤에서 iss 를 다시 본다.
      if (decomposeUnverifiedJwt(jwt).payload.iss !== cfg.issuer) throw new Error('iss');
      return toClaims(await verifier.verify(jwt));
    } catch (err) {
      // 라이브러리는 서명을 먼저 보고 만료를 본다: JwtExpiredError 면 서명은 맞았다.
      if (err instanceof JwtExpiredError) throw appError('TOKEN_EXPIRED');
      // 모르는 kid(KidNotFoundInJwksError, WaitPeriodNotYetEndedJwkError)는 남이 만든 토큰으로도 나므로 아래의 401 이다.
      if (err instanceof FetchError || err instanceof JwksValidationError) throw appError('INTERNAL');
      throw appError('UNAUTHENTICATED');
    }
  };
}

let defaultVerifier: VerifyFn | null = null;

/** 기본 검증기. 처음 불릴 때 만들어 기억한다. 설정이 던지면 그대로 던지고 기억하지 않는다. */
export async function verifyIdToken(jwt: string): Promise<Claims> {
  if (defaultVerifier === null) defaultVerifier = createVerifier(loadAuthConfig());
  return defaultVerifier(jwt);
}

/** deps.jwks 또는 cfg.local.jwksFile 의 JWKS. JSON 으로 한 번 옮긴 뒤 assertIsJwks 로 확인한다. */
function localJwks(cfg: AuthConfig, jwks: { keys: Array<Record<string, unknown>> } | undefined): Jwks {
  try {
    const parsed = JSON.parse(jwks !== undefined ? JSON.stringify(jwks) : readLocalJwksFile(cfg));
    assertIsJwks(parsed);
    return parsed;
  } catch {
    throw new ConfigError('AUTH_JWKS_FILE: JWKS 를 읽을 수 없습니다. dashboard/ 에서 pnpm dev:keys 로 만드세요.');
  }
}

function readLocalJwksFile(cfg: AuthConfig): string {
  if (cfg.local === null) throw new Error('local');
  return readFileSync(cfg.local.jwksFile, 'utf8');
}

/**
 * 라이브러리는 exp 가 없으면 만료를 보지 않고, aud 가 배열이어도 받는다.
 * Claims 의 모양에 맞지 않는 토큰은 서명이 맞아도 받지 않는다.
 */
function toClaims(payload: JwtPayload): Claims {
  const { sub, iss, aud, exp, iat, token_use: tokenUse } = payload;
  if (
    typeof sub !== 'string' ||
    sub === '' ||
    typeof iss !== 'string' ||
    typeof aud !== 'string' ||
    typeof exp !== 'number' ||
    (iat !== undefined && typeof iat !== 'number') ||
    tokenUse !== 'id'
  ) {
    throw new Error('claims');
  }

  const claims: Claims = { sub, iss, aud, exp, token_use: tokenUse };
  if (iat !== undefined) claims.iat = iat;
  if (payload.email !== undefined) claims.email = payload.email;
  if (payload.email_verified !== undefined) claims.email_verified = payload.email_verified;
  if (payload.name !== undefined) claims.name = payload.name;
  if (payload['cognito:groups'] !== undefined) claims['cognito:groups'] = payload['cognito:groups'];
  return claims;
}

// 로컬 개발용 토큰을 만드는 유일한 모듈(구조 문서 4-3).
// 서명자를 읽는 loadLocalSigner, 토큰을 만드는 issueLocalTokens·refreshLocalTokens, 익스텐션 로그인 코드를 만들고 바꾸는
// issueLocalCode·redeemLocalCode 는 저마다 requireLocalAuth 로 시작한다: 서명자를 손으로 만들어 넘겨도
// 로컬 인증이 꺼져 있으면 ConfigError 다.
// generateDevKeyPair(pnpm dev:keys 가 쓴다)와 signDevJwt(위 함수들과 시험이 쓴다)에는 관문이 없다.
// 검증은 여기서 하지 않는다: 로컬 ID 토큰도 운영과 같은 verifier.ts 를 지난다.
// 키 글은 node:crypto 의 export·createPrivateKey 에만 맡기고 이 파일에 PEM 머리글을 적지 않는다(Task 14 check:prod).

import { createHash, createPrivateKey, generateKeyPairSync, randomBytes, randomUUID, sign } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { JwtVerifier } from 'aws-jwt-verify';
import { SimpleJwksCache, assertIsJwks } from 'aws-jwt-verify/jwk';
import type { JwtPayload } from 'aws-jwt-verify/jwt-model';
import { z } from 'zod';
import { ConfigError, isLocalAuthEnabled, LOCAL_EXT_CLIENT_ID, type AuthConfig, type Env } from '@/lib/config';
import { appError } from '@/server/errors';
import { challengeOf } from './oauth';
import { localNeverFetches } from './verifier';

export const LOCAL_ID_TOKEN_TTL_SEC = 3600;
export const LOCAL_REFRESH_TOKEN_TTL_SEC = 2592000; // 30일
export const LOCAL_CODE_TTL_SEC = 300;

export interface DevKeyPair {
  kid: string;
  privateKeyPem: string;
  jwks: { keys: Array<Record<string, unknown>> };
}
export interface LocalSigner extends DevKeyPair {
  issuer: string;
}
export interface DevProfile {
  email: string;
  name: string | null;
  emailVerified: boolean;
  groups: string[];
}
export interface LocalTokens {
  idToken: string;
  refreshToken: string;
  expiresIn: number;
}

const DEV_KEYS_HINT = 'dashboard/ 에서 pnpm dev:keys 로 만드세요.';

export function generateDevKeyPair(kid: string = `dev-${randomBytes(4).toString('hex')}`): DevKeyPair {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const privateKeyPem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
  const jwk = { ...publicKey.export({ format: 'jwk' }), kid, alg: 'RS256', use: 'sig' };
  return { kid, privateKeyPem, jwks: { keys: [jwk] } };
}

export function signDevJwt(key: Pick<DevKeyPair, 'kid' | 'privateKeyPem'>, payload: Record<string, unknown>): string {
  const header = { alg: 'RS256', typ: 'JWT', kid: key.kid };
  const signingInput = `${base64url(header)}.${base64url(payload)}`;
  const signature = sign('sha256', Buffer.from(signingInput), createPrivateKey(key.privateKeyPem));
  return `${signingInput}.${signature.toString('base64url')}`;
}

/** 'local-' + sha256(소문자 email) 의 앞 32 hex. */
export function devSubOf(email: string): string {
  return `local-${createHash('sha256').update(email.toLowerCase()).digest('hex').slice(0, 32)}`;
}

/** 로컬 인증이 켜진 로컬 설정에서만 키 파일 두 개를 읽는다. 아니면 ConfigError. */
export function loadLocalSigner(cfg: AuthConfig, env?: Env): LocalSigner {
  requireLocalAuth(env);
  if (cfg.mode !== 'local' || cfg.local === null) throw localAuthOff();

  let privateKeyPem: string;
  try {
    privateKeyPem = readFileSync(cfg.local.privateKeyFile, 'utf8');
    createPrivateKey(privateKeyPem);
  } catch {
    throw new ConfigError(`DEV_JWT_PRIVATE_KEY_FILE: 개인 키를 읽을 수 없습니다. ${DEV_KEYS_HINT}`);
  }

  let jwks: DevKeyPair['jwks'];
  let kid: string;
  try {
    const parsed = JSON.parse(readFileSync(cfg.local.jwksFile, 'utf8'));
    assertIsJwks(parsed);
    const first = parsed.keys[0];
    if (first === undefined || typeof first.kid !== 'string' || first.kid === '') {
      throw new Error('kid');
    }
    kid = first.kid;
    jwks = { keys: parsed.keys.map((k) => ({ ...k })) };
  } catch {
    throw new ConfigError(`AUTH_JWKS_FILE: JWKS 를 읽을 수 없습니다. ${DEV_KEYS_HINT}`);
  }

  return { kid, privateKeyPem, jwks, issuer: cfg.issuer };
}

/** 로컬 인증이 꺼져 있으면 ConfigError. 시각은 p.now 에서만 얻는다. */
export function issueLocalTokens(
  signer: LocalSigner,
  p: { audience: string; profile: DevProfile; now: Date },
  env?: Env,
): LocalTokens {
  requireLocalAuth(env);
  const iat = epochSec(p.now);
  const person = personClaims(p.profile);
  return {
    idToken: signIdToken(signer, p.audience, person, iat),
    refreshToken: signDevJwt(signer, {
      iss: signer.issuer,
      aud: p.audience,
      ...person,
      token_use: 'refresh',
      iat,
      exp: iat + LOCAL_REFRESH_TOKEN_TTL_SEC,
      jti: randomUUID(),
    }),
    expiresIn: LOCAL_ID_TOKEN_TTL_SEC,
  };
}

/**
 * 로컬 인증이 꺼져 있으면 토큰을 보기 전에 ConfigError(REFRESH_INVALID 로 바꾸지 않는다).
 * 갱신 토큰의 서명·iss·aud·만료·token_use 는 aws-jwt-verify 가 본다(만료는 실제 시계).
 * 어느 하나라도 어긋나면 REFRESH_INVALID. 새 ID 토큰의 시각만 p.now 에서 얻는다.
 */
export async function refreshLocalTokens(
  signer: LocalSigner,
  p: { refreshToken: string; audience: string; now: Date },
  env?: Env,
): Promise<{ idToken: string; expiresIn: number }> {
  requireLocalAuth(env);
  const verifier = createLocalVerifier(signer, p.audience, 'refresh');
  let payload: JwtPayload;
  try {
    payload = await verifier.verify(p.refreshToken);
  } catch {
    throw appError('REFRESH_INVALID');
  }
  // 라이브러리는 exp 가 없으면 만료를 보지 않는다. 만료 없는 토큰과 사람을 알 수 없는 토큰은 받지 않는다.
  const { sub, email } = payload;
  if (typeof payload.exp !== 'number' || typeof sub !== 'string' || sub === '' || typeof email !== 'string') {
    throw appError('REFRESH_INVALID');
  }

  const person: Record<string, unknown> = { sub, email, email_verified: payload.email_verified };
  if (payload.name !== undefined) person.name = payload.name;
  if (payload['cognito:groups'] !== undefined) person['cognito:groups'] = payload['cognito:groups'];

  return {
    idToken: signIdToken(signer, p.audience, person, epochSec(p.now)),
    expiresIn: LOCAL_ID_TOKEN_TTL_SEC,
  };
}

// 서명·iss·aud·만료·token_use 는 검증기가 본다. 라이브러리는 exp 가 없으면 만료를 보지 않으므로 여기서 있어야 한다.
const LocalCodeClaims = z.object({
  exp: z.number(),
  email: z.string().min(1),
  email_verified: z.boolean(),
  name: z.string().optional(),
  'cognito:groups': z.array(z.string()).optional(),
  redirect_uri: z.string(),
  code_challenge: z.string(),
});

/** 익스텐션 로그인의 인증 코드(로컬용). 로컬 인증이 꺼져 있으면 ConfigError. 시각은 p.now 에서만 얻는다. */
export function issueLocalCode(
  signer: LocalSigner,
  p: { profile: DevProfile; redirectUri: string; codeChallenge: string; now: Date },
  env?: Env,
): string {
  requireLocalAuth(env);
  const iat = epochSec(p.now);
  return signDevJwt(signer, {
    iss: signer.issuer,
    aud: LOCAL_EXT_CLIENT_ID,
    token_use: 'code',
    ...personClaims(p.profile),
    redirect_uri: p.redirectUri,
    code_challenge: p.codeChallenge,
    iat,
    exp: iat + LOCAL_CODE_TTL_SEC,
    jti: randomUUID(),
  });
}

/**
 * 로컬 인증이 꺼져 있으면 코드를 보기 전에 ConfigError(UNAUTHENTICATED 로 바꾸지 않는다).
 * 코드가 우리 것이 아니거나, 만료됐거나(실제 시계), redirectUri·codeVerifier 가 시작할 때와 다르면 UNAUTHENTICATED.
 * 쓴 코드를 기억하지 않는다: 만료 전에는 같은 코드를 다시 바꿀 수 있다(로컬 전용).
 */
export async function redeemLocalCode(
  signer: LocalSigner,
  p: { code: string; codeVerifier: string; redirectUri: string },
  env?: Env,
): Promise<DevProfile> {
  requireLocalAuth(env);
  const verifier = createLocalVerifier(signer, LOCAL_EXT_CLIENT_ID, 'code');

  let payload: JwtPayload;
  try {
    payload = await verifier.verify(p.code);
  } catch {
    throw appError('UNAUTHENTICATED');
  }
  const claims = LocalCodeClaims.safeParse(payload).data;
  if (
    claims === undefined ||
    claims.redirect_uri !== p.redirectUri ||
    claims.code_challenge !== challengeOf(p.codeVerifier)
  ) {
    throw appError('UNAUTHENTICATED');
  }

  return {
    email: claims.email,
    name: claims.name ?? null,
    emailVerified: claims.email_verified,
    groups: claims['cognito:groups'] ?? [],
  };
}

/** 로컬 토큰의 관문. env 를 주지 않으면 lib/config.ts 가 실제 환경을 읽는다. */
function requireLocalAuth(env: Env | undefined): void {
  if (!isLocalAuthEnabled(env)) throw localAuthOff();
}

function localAuthOff(): ConfigError {
  return new ConfigError('AUTH_MODE: 로컬 토큰은 운영이 아닌 AUTH_MODE=local 에서만 만듭니다.');
}

/** 이 서명자가 그 aud·token_use 로 서명한 것만 받는 검증기. ID 토큰은 여기가 아니라 verifier.ts 가 본다. */
function createLocalVerifier(signer: LocalSigner, audience: string, tokenUse: 'refresh' | 'code') {
  const verifier = JwtVerifier.create(
    {
      issuer: signer.issuer,
      audience,
      customJwtCheck: ({ payload }) => {
        if (payload.token_use !== tokenUse) throw new Error('token_use');
      },
    },
    // 로컬은 JWKS 를 받으러 나가지 않는다: kid 가 없으면 이 fetcher 가 던진다.
    { jwksCache: new SimpleJwksCache({ fetcher: localNeverFetches }) },
  );
  const parsed = JSON.parse(JSON.stringify(signer.jwks));
  assertIsJwks(parsed);
  verifier.cacheJwks(parsed);
  return verifier;
}

/** 사람을 나타내는 claim. 이름이 없거나 그룹이 비면 그 키를 넣지 않는다. */
function personClaims(profile: DevProfile): Record<string, unknown> {
  return {
    sub: devSubOf(profile.email),
    email: profile.email,
    email_verified: profile.emailVerified,
    ...(profile.name !== null && { name: profile.name }),
    ...(profile.groups.length > 0 && { 'cognito:groups': [...profile.groups] }),
  };
}

function signIdToken(signer: LocalSigner, audience: string, person: Record<string, unknown>, iat: number): string {
  return signDevJwt(signer, {
    iss: signer.issuer,
    aud: audience,
    ...person,
    token_use: 'id',
    iat,
    exp: iat + LOCAL_ID_TOKEN_TTL_SEC,
    jti: randomUUID(),
  });
}

function epochSec(date: Date): number {
  return Math.floor(date.getTime() / 1000);
}

function base64url(value: unknown): string {
  return Buffer.from(JSON.stringify(value)).toString('base64url');
}

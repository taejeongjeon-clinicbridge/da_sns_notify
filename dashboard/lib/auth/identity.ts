// 요청의 신원을 정하는 유일한 입구(구조 문서 4-1).
// 토큰 검증은 verifier.ts 가 하고, 여기서는 회사 이메일과 권한을 매 요청 토큰에서 판정한다.
// users 캐시는 DB 쓰기를 줄일 뿐이다: 판정은 캐시를 보지 않는다.

import { getDb, type Db } from '@/db/client';
import { upsertUserBySub } from '@/db/repos/users';
import { validTemporarySession } from './temporary';
import { loadAppConfig, loadAuthConfig, temporaryAccess } from '@/lib/config';
import { appError } from '@/server/errors';
import { ID_COOKIE, readCookie } from './cookies';
import { verifyIdToken, type Claims, type VerifyFn } from './verifier';

export type Role = 'counselor' | 'admin';
export interface Identity {
  userId: string;
  sub: string;
  email: string;
  name: string | null;
  role: Role;
  via: 'cookie' | 'bearer';
}

export interface CachedUser {
  userId: string;
  email: string;
  name: string | null;
  role: Role;
  at: Date;
}
export interface UserIdCache {
  get(sub: string, now: Date): CachedUser | undefined;
  set(sub: string, v: CachedUser): void;
}

export interface IdentityDeps {
  authConfig: () => unknown;
  verify: VerifyFn;
  db: () => Db;
  allowedEmailDomain: () => string;
  now: () => Date;
  cache: UserIdCache;
}

const USER_CACHE_TTL_MS = 600_000; // 10분
const USER_CACHE_MAX = 1000;
const NAME_MAX = 200;

/** 인스턴스 메모리의 캐시. max 를 넘으면 가장 먼저 넣은 것부터 버린다. */
export function createUserIdCache(ttlMs: number = USER_CACHE_TTL_MS, max: number = USER_CACHE_MAX): UserIdCache {
  const entries = new Map<string, CachedUser>();
  return {
    get(sub, now) {
      const hit = entries.get(sub);
      return hit !== undefined && now.getTime() - hit.at.getTime() < ttlMs ? hit : undefined;
    },
    set(sub, v) {
      entries.delete(sub);
      entries.set(sub, v);
      for (const oldest of entries.keys()) {
        if (entries.size <= max) break;
        entries.delete(oldest);
      }
    },
  };
}

let defaultCache = createUserIdCache();

/** 모듈에 하나 있는 기본 캐시를 비운다. 시험 도우미만 부른다. */
export function resetIdentityCacheForTests(): void {
  defaultCache = createUserIdCache();
}

function defaultDeps(): IdentityDeps {
  return {
    authConfig: loadAuthConfig,
    verify: verifyIdToken,
    db: getDb,
    allowedEmailDomain: () => loadAppConfig().allowedEmailDomain,
    now: () => new Date(),
    cache: defaultCache,
  };
}

/** Authorization 헤더가 있으면 그것만 본다. 모양이 틀려도 쿠키로 넘어가지 않는다. */
export function readCredential(req: Request): { token: string; via: 'cookie' | 'bearer' } | null {
  const authorization = req.headers.get('authorization');
  if (authorization !== null) {
    const token = /^Bearer (\S+)$/.exec(authorization)?.[1];
    return token === undefined ? null : { token, via: 'bearer' };
  }
  const token = readCookie(req, ID_COOKIE);
  return token ? { token, via: 'cookie' } : null;
}

export async function identityFromToken(
  token: string | null | undefined,
  via: 'cookie' | 'bearer',
  deps: Partial<IdentityDeps> = {},
): Promise<Identity> {
  const { authConfig, verify, db, allowedEmailDomain, now: clock, cache } = { ...defaultDeps(), ...deps };

  // 값은 쓰지 않는다. 설정이 틀리면 토큰 없는 요청도 401 이 아니라 500 이어야 한다(구조 문서 4-3).
  authConfig();
  if (!token) throw appError('UNAUTHENTICATED');
  let sub: string;
  let user: Pick<Identity, 'email' | 'name' | 'role'>;
  if (token.startsWith('temp.') || token.startsWith('temp-ext.')) {
    const access = temporaryAccess();
    if (!access || !validTemporarySession(token, access, via)) throw appError('UNAUTHENTICATED');
    sub = 'temporary:web:' + access.role;
    user = { email: 'temporary@access.invalid', name: '임시 접속', role: access.role };
  } else {
    const claims = await verify(token);
    const email = companyEmailOf(claims, allowedEmailDomain());
    if (email === null) throw appError('FORBIDDEN');
    sub = claims.sub;
    user = { email, name: nameOf(claims), role: roleOf(claims) };
  }
  const now = clock();

  const cached = cache.get(sub, now);
  if (cached && cached.email === user.email && cached.name === user.name && cached.role === user.role) {
    return { userId: cached.userId, sub, ...user, via };
  }
  const { id: userId } = await upsertUserBySub(db(), { authSub: sub, ...user, now });
  cache.set(sub, { userId, ...user, at: now });
  return { userId, sub, ...user, via };
}

export async function identityFrom(req: Request, deps?: Partial<IdentityDeps>): Promise<Identity> {
  const credential = readCredential(req);
  return identityFromToken(credential?.token, credential?.via ?? 'cookie', deps);
}

/** 확인된(boolean true) 회사 이메일이면 소문자로 바꾼 값, 아니면 null. */
function companyEmailOf(claims: Claims, allowedDomain: string): string | null {
  if (typeof claims.email !== 'string' || claims.email_verified !== true) return null;
  const email = claims.email.toLowerCase();
  const [local, domain, ...rest] = email.split('@');
  return local !== '' && domain === allowedDomain.toLowerCase() && rest.length === 0 ? email : null;
}

function roleOf(claims: Claims): Role {
  if (claims.token_use === 'access') return claims.appRole === 'admin' ? 'admin' : 'counselor';
  const groups = claims['cognito:groups'];
  return Array.isArray(groups) && groups.includes('admin') ? 'admin' : 'counselor';
}

/** 앞뒤 공백을 뺀 이름. 글자(code point) 단위로 잘라 이모지를 반으로 가르지 않는다. */
function nameOf(claims: Claims): string | null {
  if (typeof claims.name !== 'string') return null;
  return Array.from(claims.name.trim()).slice(0, NAME_MAX).join('') || null;
}

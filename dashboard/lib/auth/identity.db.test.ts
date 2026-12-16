import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { sql } from 'kysely';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { UserRow } from '@/db/types';
import { ConfigError, type AuthConfig } from '@/lib/config';
import { AppError, type ErrorCode } from '@/server/errors';
import { getTestDb } from '@/test/setup-db';
import { generateDevKeyPair, issueLocalTokens, signDevJwt } from './dev-token';
import {
  createUserIdCache,
  identityFrom,
  identityFromToken,
  readCredential,
  resetIdentityCacheForTests,
  type CachedUser,
  type IdentityDeps,
} from './identity';
import { createVerifier } from './verifier';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const API_URL = 'http://localhost:3000/api/x';
const ISSUER = 'http://localhost:3000/dev-issuer';
const L: AuthConfig = {
  mode: 'local',
  issuer: ISSUER,
  jwksUri: `${ISSUER}/.well-known/jwks.json`,
  webClientId: 'local-web',
  extClientId: 'local-ext',
  cognito: null,
  local: { jwksFile: '/nonexistent/.dev/jwks.json', privateKeyFile: '/nonexistent/.dev/private.pem' },
};

const key = generateDevKeyPair();
const T0 = new Date('2026-12-16T05:00:00.000Z');
const minutesAfter = (n: number): Date => new Date(T0.getTime() + n * 60_000);

// cache 를 뺀 공통 deps. 시험마다 새 cache 를 붙인다.
const baseDeps: Omit<IdentityDeps, 'cache'> = {
  authConfig: () => L,
  verify: createVerifier(L, { jwks: key.jwks }),
  db: getTestDb,
  allowedEmailDomain: () => 'clinicbridge.co.kr',
  now: () => T0,
};
let deps: IdentityDeps;
beforeEach(() => {
  deps = { ...baseDeps, cache: createUserIdCache() };
});

/** 올바른 ID 토큰. 값을 undefined 로 덮으면 그 claim 이 빠진다. */
function idToken(over: Record<string, unknown> = {}): string {
  const iat = Math.floor(Date.now() / 1000);
  return signDevJwt(key, {
    iss: ISSUER,
    aud: 'local-web',
    sub: 'sub-a',
    email: 'a@clinicbridge.co.kr',
    email_verified: true,
    name: '김직원',
    token_use: 'id',
    iat,
    exp: iat + 3600,
    ...over,
  });
}

function request(headers: Record<string, string> = {}): Request {
  return new Request(API_URL, { headers });
}
const bearer = (token: string): Request => request({ authorization: `Bearer ${token}` });

async function users(): Promise<UserRow[]> {
  return getTestDb().selectFrom('users').selectAll().orderBy('auth_sub').execute();
}
async function countUsers(): Promise<unknown> {
  const { rows } = await sql<{ c: unknown }>`select count(*) as c from users`.execute(getTestDb());
  return rows[0]!.c;
}

async function rejection(p: Promise<unknown>): Promise<unknown> {
  return p.then(
    () => new Error('resolved, expected a rejection'),
    (e: unknown) => e,
  );
}
async function expectAppError(p: Promise<unknown>, code: ErrorCode, status: number): Promise<void> {
  const err = await rejection(p);
  expect(err).toBeInstanceOf(AppError);
  expect(err).toMatchObject({ code, status });
}

const FORBIDDEN_EMAILS: Array<[string, Record<string, unknown>]> = [
  ['another domain', { email: 'a@gmail.com' }],
  ['the company domain as a prefix', { email: 'a@clinicbridge.co.kr.evil.com' }],
  ['two @', { email: 'a@evil.com@clinicbridge.co.kr' }],
  ['no email claim', { email: undefined }],
];
const FORBIDDEN_VERIFIED: Array<[string, Record<string, unknown>]> = [
  ['false', { email_verified: false }],
  ['no claim', { email_verified: undefined }],
  ["the text 'true'", { email_verified: 'true' }],
];

describe('readCredential', () => {
  it('reads a bearer token', () => {
    expect(readCredential(bearer('x.y.z'))).toEqual({ token: 'x.y.z', via: 'bearer' });
  });

  it('reads the id cookie only without an Authorization header', () => {
    expect(readCredential(request({ cookie: 'a=1; mbx_id=x.y.z' }))).toEqual({ token: 'x.y.z', via: 'cookie' });
    expect(readCredential(request({ authorization: 'Bearer q', cookie: 'mbx_id=x' }))).toEqual({
      token: 'q',
      via: 'bearer',
    });
  });

  it.each(['', 'Bearer', 'Bearer a b', 'Bearer  a', 'Basic xxx', 'xBearer a', 'Bearer a, Bearer b'])(
    'returns null for the Authorization header %j and does not fall back to the cookie',
    (authorization) => {
      expect(readCredential(request({ authorization, cookie: 'mbx_id=x.y.z' }))).toBeNull();
    },
  );

  it('returns null without credentials or with an empty id cookie', () => {
    expect(readCredential(request())).toBeNull();
    expect(readCredential(request({ cookie: 'mbx_id=; mbx_rt=r' }))).toBeNull();
  });
});

describe('identityFrom', () => {
  it('returns the identity of a bearer token and stores the user', async () => {
    const identity = await identityFrom(bearer(idToken()), deps);

    expect(identity).toEqual({
      userId: expect.stringMatching(UUID_RE),
      sub: 'sub-a',
      email: 'a@clinicbridge.co.kr',
      name: '김직원',
      role: 'counselor',
      via: 'bearer',
    });
    expect(await users()).toEqual([
      expect.objectContaining({
        id: identity.userId,
        auth_sub: 'sub-a',
        email: 'a@clinicbridge.co.kr',
        name: '김직원',
        role: 'counselor',
        last_seen_at: T0,
      }),
    ]);
  });

  it('accepts the same token from the id cookie', async () => {
    const identity = await identityFrom(request({ cookie: `mbx_id=${idToken()}` }), deps);
    expect(identity).toMatchObject({ sub: 'sub-a', via: 'cookie' });
  });

  it('accepts a token from the local issuer', async () => {
    const { idToken: token } = issueLocalTokens(
      { ...key, issuer: ISSUER },
      {
        audience: 'local-ext',
        profile: { email: 'dev@clinicbridge.co.kr', name: null, emailVerified: true, groups: ['admin'] },
        now: new Date(),
      },
      { AUTH_MODE: 'local' },
    );
    expect(await identityFrom(bearer(token), deps)).toMatchObject({
      email: 'dev@clinicbridge.co.kr',
      name: null,
      role: 'admin',
    });
  });

  it('uses the bearer token when the cookie belongs to someone else', async () => {
    const other = idToken({ sub: 'sub-b', email: 'b@clinicbridge.co.kr' });
    const identity = await identityFrom(
      request({ authorization: `Bearer ${idToken()}`, cookie: `mbx_id=${other}` }),
      deps,
    );
    expect(identity).toMatchObject({ sub: 'sub-a', email: 'a@clinicbridge.co.kr', via: 'bearer' });
    expect((await users()).map((u) => u.auth_sub)).toEqual(['sub-a']);
  });

  it('rejects a malformed Authorization header even with a good cookie, and no credentials at all', async () => {
    await expectAppError(
      identityFrom(request({ authorization: 'Basic xxx', cookie: `mbx_id=${idToken()}` }), deps),
      'UNAUTHENTICATED',
      401,
    );
    await expectAppError(identityFrom(request(), deps), 'UNAUTHENTICATED', 401);
    for (const token of [null, undefined, '']) {
      await expectAppError(identityFromToken(token, 'cookie', deps), 'UNAUTHENTICATED', 401);
    }
  });

  it('passes the verifier errors through', async () => {
    const past = Math.floor(Date.now() / 1000) - 7200;
    await expectAppError(identityFrom(bearer(idToken({ iat: past, exp: past + 3600 })), deps), 'TOKEN_EXPIRED', 401);
    await expectAppError(identityFrom(bearer('not-a-jwt'), deps), 'UNAUTHENTICATED', 401);

    const config = new ConfigError('AUTH_JWKS_FILE');
    const verify = () => Promise.reject(config);
    expect(await rejection(identityFrom(bearer(idToken()), { ...deps, verify }))).toBe(config);
    expect(await countUsers()).toBe(0);
  });
});

describe('company email', () => {
  it.each(FORBIDDEN_EMAILS)('rejects %s', async (_label, over) => {
    await expectAppError(identityFrom(bearer(idToken(over)), deps), 'FORBIDDEN', 403);
  });

  it.each([
    ['an empty local part', '@clinicbridge.co.kr'],
    ['a second @ after the company domain', 'a@clinicbridge.co.kr@evil.com'],
    ['no @', 'clinicbridge.co.kr'],
    ['a subdomain', 'a@sub.clinicbridge.co.kr'],
    ['the company domain as a suffix', 'a@evilclinicbridge.co.kr'],
    ['a trailing space', 'a@clinicbridge.co.kr '],
    ['an array', ['a@clinicbridge.co.kr']],
  ])('rejects %s', async (_label, email) => {
    await expectAppError(identityFrom(bearer(idToken({ email })), deps), 'FORBIDDEN', 403);
  });

  it('compares in lower case and stores the lower-case email', async () => {
    const identity = await identityFrom(bearer(idToken({ email: 'A@ClinicBridge.co.kr' })), {
      ...deps,
      allowedEmailDomain: () => 'CLINICBRIDGE.co.kr',
    });
    expect(identity.email).toBe('a@clinicbridge.co.kr');
    expect((await users())[0]!.email).toBe('a@clinicbridge.co.kr');
  });

  it.each(FORBIDDEN_VERIFIED)('rejects email_verified: %s', async (_label, over) => {
    await expectAppError(identityFrom(bearer(idToken(over)), deps), 'FORBIDDEN', 403);
  });

  // 시험 사이에 users 를 비우므로 거절과 세기를 한 it 안에서 한다.
  it('writes nothing to users when it rejects', async () => {
    for (const [, over] of [...FORBIDDEN_EMAILS, ...FORBIDDEN_VERIFIED]) {
      await expectAppError(identityFrom(bearer(idToken(over)), deps), 'FORBIDDEN', 403);
    }
    expect(await countUsers()).toBe(0);

    await identityFrom(bearer(idToken()), deps);
    expect(await countUsers()).toBe(1);
  });
});

describe('role and name', () => {
  it.each([
    [['admin'], 'admin'],
    [['counselor', 'admin'], 'admin'],
    [['counselor'], 'counselor'],
    [undefined, 'counselor'],
    ['admin', 'counselor'],
  ])('maps cognito:groups %j to %s', async (groups, role) => {
    const identity = await identityFrom(bearer(idToken({ 'cognito:groups': groups })), deps);
    expect(identity.role).toBe(role);
    expect((await users())[0]!.role).toBe(role);
  });

  it.each([
    ['  김직원 ', '김직원'],
    ['가'.repeat(201), '가'.repeat(200)],
    ['   ', null],
    [undefined, null],
    [123, null],
  ])('maps the name claim %j to %j', async (name, expected) => {
    const identity = await identityFrom(bearer(idToken({ name })), deps);
    expect(identity.name).toBe(expected);
    expect((await users())[0]!.name).toBe(expected);
  });

  it('does not cut a character outside the BMP in half at the 200 limit', async () => {
    const identity = await identityFrom(bearer(idToken({ name: `${'a'.repeat(199)}😀b` })), deps);
    expect(identity.name).toBe(`${'a'.repeat(199)}😀`);
  });
});

describe('user cache', () => {
  it('writes to users again only after 10 minutes', async () => {
    const token = idToken();
    const at = (now: Date) => identityFrom(bearer(token), { ...deps, now: () => now });

    const first = await at(T0);
    const second = await at(minutesAfter(1));
    expect(second).toEqual(first);
    expect((await users())[0]!.last_seen_at).toEqual(T0);

    await at(minutesAfter(11));
    expect((await users())[0]!.last_seen_at).toEqual(minutesAfter(11));
  });

  it('takes the role from the token even while the user is cached', async () => {
    await identityFrom(bearer(idToken()), deps);
    const identity = await identityFrom(bearer(idToken({ 'cognito:groups': ['admin'] })), {
      ...deps,
      now: () => minutesAfter(1),
    });
    expect(identity.role).toBe('admin');
    expect((await users())[0]!.role).toBe('admin');

    const back = await identityFrom(bearer(idToken()), { ...deps, now: () => minutesAfter(2) });
    expect(back.role).toBe('counselor');
    expect((await users())[0]!.role).toBe('counselor');
  });

  it('rejects a cached user as soon as the token says the email is not verified', async () => {
    await identityFrom(bearer(idToken()), deps);
    expect(deps.cache.get('sub-a', T0)).toBeDefined();

    const unverified = identityFrom(bearer(idToken({ email_verified: false })), { ...deps, now: () => minutesAfter(1) });
    await expectAppError(unverified, 'FORBIDDEN', 403);
  });

  it.each([
    ['email', { email: 'new@clinicbridge.co.kr' }],
    ['name', { name: '박직원' }],
  ])('writes a changed %s at once', async (field, over) => {
    await identityFrom(bearer(idToken()), deps);
    await identityFrom(bearer(idToken(over)), { ...deps, now: () => minutesAfter(1) });
    expect(await users()).toEqual([expect.objectContaining({ [field]: Object.values(over)[0] })]);
  });

  it('keeps one entry per sub', async () => {
    const a = await identityFrom(bearer(idToken()), deps);
    const b = await identityFrom(bearer(idToken({ sub: 'sub-b' })), deps);
    expect(b.userId).not.toBe(a.userId);
    expect((await identityFrom(bearer(idToken()), deps)).userId).toBe(a.userId);
  });

  it('uses one cache for the whole module by default and resets it for tests', async () => {
    resetIdentityCacheForTests();
    const token = idToken();
    const call = () => identityFrom(bearer(token), baseDeps);

    await call();
    expect(await countUsers()).toBe(1);
    await getTestDb().deleteFrom('users').execute();
    // 캐시가 남아 있으면 쓰지 않는다.
    await call();
    expect(await countUsers()).toBe(0);

    resetIdentityCacheForTests();
    await call();
    expect(await countUsers()).toBe(1);
    resetIdentityCacheForTests();
  });
});

describe('createUserIdCache', () => {
  const entry = (userId: string, at: Date): CachedUser => ({ userId, email: 'e', name: null, role: 'counselor', at });

  it('forgets an entry when the ttl has passed', () => {
    const cache = createUserIdCache();
    cache.set('a', entry('1', T0));
    expect(cache.get('a', new Date(minutesAfter(10).getTime() - 1))?.userId).toBe('1');
    expect(cache.get('a', minutesAfter(10))).toBeUndefined();
  });

  it('drops the oldest entry above max', () => {
    const cache = createUserIdCache(600_000, 2);
    cache.set('a', entry('1', T0));
    cache.set('b', entry('2', T0));
    cache.set('a', entry('1', minutesAfter(1)));
    cache.set('c', entry('3', minutesAfter(1)));
    expect(['a', 'b', 'c'].map((sub) => cache.get(sub, minutesAfter(1))?.userId)).toEqual(['1', undefined, '3']);
  });
});

describe('configuration', () => {
  it('raises a configuration error with or without a token', async () => {
    const bad = new Error('bad config');
    const authConfig = () => {
      throw bad;
    };
    expect(await rejection(identityFrom(request(), { ...deps, authConfig }))).toBe(bad);
    expect(await rejection(identityFrom(bearer(idToken()), { ...deps, authConfig }))).toBe(bad);
    expect(await countUsers()).toBe(0);
  });

  describe('default deps', () => {
    let dir: string;
    beforeEach(() => {
      dir = mkdtempSync(path.join(tmpdir(), 'identity-'));
      const jwksFile = path.join(dir, 'jwks.json');
      writeFileSync(jwksFile, JSON.stringify(key.jwks));
      vi.stubEnv('AUTH_MODE', 'local');
      vi.stubEnv('AUTH_ISSUER', ISSUER);
      vi.stubEnv('AUTH_JWKS_FILE', jwksFile);
      vi.stubEnv('DEV_JWT_PRIVATE_KEY_FILE', path.join(dir, 'private.pem'));
      vi.stubEnv('APP_ORIGIN', 'http://localhost:3000');
      vi.stubEnv('ALLOWED_EMAIL_DOMAIN', 'clinicbridge.co.kr');
      resetIdentityCacheForTests();
    });
    afterEach(() => {
      vi.unstubAllEnvs();
      resetIdentityCacheForTests();
      rmSync(dir, { recursive: true, force: true });
    });

    it('come from the environment, the shared verifier and the app database', async () => {
      const before = Date.now();
      const identity = await identityFrom(bearer(idToken()));
      const [row] = await users();
      expect(row!.id).toBe(identity.userId);
      expect(row!.last_seen_at.getTime()).toBeGreaterThanOrEqual(before);
      await expectAppError(identityFrom(bearer(idToken({ email: 'a@gmail.com' }))), 'FORBIDDEN', 403);
      await expectAppError(identityFrom(request()), 'UNAUTHENTICATED', 401);
    });

    it('raise ConfigError for every request in production with local auth', async () => {
      vi.stubEnv('NODE_ENV', 'production');
      expect(await rejection(identityFrom(request()))).toBeInstanceOf(ConfigError);
      expect(await rejection(identityFrom(bearer(idToken())))).toBeInstanceOf(ConfigError);
      expect(await countUsers()).toBe(0);
    });
  });
});

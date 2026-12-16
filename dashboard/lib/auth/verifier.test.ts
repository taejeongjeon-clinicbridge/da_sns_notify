import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { FetchError, NonRetryableFetchError } from 'aws-jwt-verify/error';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ConfigError, type AuthConfig } from '@/lib/config';
import { AppError } from '@/server/errors';
import { generateDevKeyPair, signDevJwt, type DevKeyPair } from './dev-token';
import { createVerifier, type JwksFetcher } from './verifier';

const LOCAL_ISSUER = 'http://localhost:3000/dev-issuer';
const L: AuthConfig = {
  mode: 'local',
  issuer: LOCAL_ISSUER,
  jwksUri: `${LOCAL_ISSUER}/.well-known/jwks.json`,
  webClientId: 'local-web',
  extClientId: 'local-ext',
  cognito: null,
  local: { jwksFile: '/nonexistent/.dev/jwks.json', privateKeyFile: '/nonexistent/.dev/private.pem' },
};

const COGNITO_ISSUER = 'https://cognito-idp.ap-northeast-2.amazonaws.com/ap-northeast-2_TestPool1';
const C: AuthConfig = {
  mode: 'cognito',
  issuer: COGNITO_ISSUER,
  jwksUri: `${COGNITO_ISSUER}/.well-known/jwks.json`,
  webClientId: 'web123',
  extClientId: 'ext456',
  cognito: {
    region: 'ap-northeast-2',
    userPoolId: 'ap-northeast-2_TestPool1',
    domain: 'test-pool.auth.ap-northeast-2.amazoncognito.com',
  },
  local: null,
};

const key = generateDevKeyPair();

function nowSec(): number {
  return Math.floor(Date.now() / 1000);
}

function idPayload(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  const iat = nowSec();
  return {
    iss: LOCAL_ISSUER,
    aud: 'local-web',
    sub: 'local-0123456789abcdef0123456789abcdef',
    token_use: 'id',
    email: 'a@b.co',
    email_verified: true,
    iat,
    exp: iat + 3600,
    ...overrides,
  };
}

function b64url(value: unknown): string {
  return Buffer.from(JSON.stringify(value)).toString('base64url');
}

async function expectAuthError(p: Promise<unknown>, code: 'UNAUTHENTICATED' | 'TOKEN_EXPIRED'): Promise<void> {
  const err = await p.then(
    () => new Error('resolved, expected a rejection'),
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(AppError);
  expect(err).toMatchObject({ code, status: 401 });
}

function countingFetcher(jwks: DevKeyPair['jwks']): { fetcher: JwksFetcher; calls: string[] } {
  const calls: string[] = [];
  const fetcher: JwksFetcher = {
    fetch: async (uri: string) => {
      calls.push(uri);
      return new TextEncoder().encode(JSON.stringify(jwks)).buffer;
    },
  };
  return { fetcher, calls };
}

describe('createVerifier — local issuer', () => {
  const verify = createVerifier(L, { jwks: key.jwks });

  it('1. accepts a valid ID token for either allowed client id', async () => {
    const claims = await verify(signDevJwt(key, idPayload()));
    expect(claims).toMatchObject({
      sub: 'local-0123456789abcdef0123456789abcdef',
      iss: LOCAL_ISSUER,
      aud: 'local-web',
      email: 'a@b.co',
      email_verified: true,
      token_use: 'id',
    });
    expect(typeof claims.exp).toBe('number');

    const ext = await verify(signDevJwt(key, idPayload({ aud: 'local-ext' })));
    expect(ext.aud).toBe('local-ext');
  });

  it('2. rejects an audience that is not one of the two client ids', async () => {
    await expectAuthError(verify(signDevJwt(key, idPayload({ aud: 'other' }))), 'UNAUTHENTICATED');
  });

  it('3. rejects another issuer even when signed with the trusted key', async () => {
    await expectAuthError(verify(signDevJwt(key, idPayload({ iss: 'https://evil.example' }))), 'UNAUTHENTICATED');
  });

  it('4. reports an ID token that expired 10 seconds ago as TOKEN_EXPIRED', async () => {
    const iat = nowSec() - 3610;
    await expectAuthError(verify(signDevJwt(key, idPayload({ iat, exp: iat + 3600 }))), 'TOKEN_EXPIRED');
  });

  it('5. rejects access and refresh tokens', async () => {
    await expectAuthError(verify(signDevJwt(key, idPayload({ token_use: 'access' }))), 'UNAUTHENTICATED');
    await expectAuthError(verify(signDevJwt(key, idPayload({ token_use: 'refresh' }))), 'UNAUTHENTICATED');
    await expectAuthError(verify(signDevJwt(key, idPayload({ token_use: undefined }))), 'UNAUTHENTICATED');
  });

  it('6. rejects a token signed by another key, whether or not its kid is known', async () => {
    const sameKid = generateDevKeyPair(key.kid);
    await expectAuthError(verify(signDevJwt(sameKid, idPayload())), 'UNAUTHENTICATED');
    const unknownKid = generateDevKeyPair();
    await expectAuthError(verify(signDevJwt(unknownKid, idPayload())), 'UNAUTHENTICATED');
  });

  it('7. rejects malformed tokens and alg none', async () => {
    await expectAuthError(verify(''), 'UNAUTHENTICATED');
    await expectAuthError(verify('abc'), 'UNAUTHENTICATED');
    await expectAuthError(verify('a.b'), 'UNAUTHENTICATED');
    const unsigned = `${b64url({ alg: 'none' })}.${b64url(idPayload())}.`;
    await expectAuthError(verify(unsigned), 'UNAUTHENTICATED');
    const noneWithKid = `${b64url({ alg: 'none', typ: 'JWT', kid: key.kid })}.${b64url(idPayload())}.c2ln`;
    await expectAuthError(verify(noneWithKid), 'UNAUTHENTICATED');
  });

  it('8. reports an expired token with a bad signature as UNAUTHENTICATED, not TOKEN_EXPIRED', async () => {
    const iat = nowSec() - 3610;
    const forged = signDevJwt(generateDevKeyPair(key.kid), idPayload({ iat, exp: iat + 3600 }));
    await expectAuthError(verify(forged), 'UNAUTHENTICATED');
  });

  it('rejects a validly signed token that has no exp, no sub, or an array aud', async () => {
    await expectAuthError(verify(signDevJwt(key, idPayload({ exp: undefined }))), 'UNAUTHENTICATED');
    await expectAuthError(verify(signDevJwt(key, idPayload({ sub: undefined }))), 'UNAUTHENTICATED');
    await expectAuthError(verify(signDevJwt(key, idPayload({ sub: '' }))), 'UNAUTHENTICATED');
    await expectAuthError(verify(signDevJwt(key, idPayload({ aud: ['local-web'] }))), 'UNAUTHENTICATED');
  });

  it('never calls a fetcher in local mode, even when one is passed', async () => {
    const { fetcher, calls } = countingFetcher(generateDevKeyPair().jwks);
    const withFetcher = createVerifier(L, { jwks: key.jwks, fetcher });
    await expectAuthError(withFetcher(signDevJwt(generateDevKeyPair(), idPayload())), 'UNAUTHENTICATED');
    expect(calls).toHaveLength(0);
  });

  it('reads the JWKS from cfg.local.jwksFile when no jwks is passed', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'verifier-test-'));
    try {
      const jwksFile = path.join(dir, 'jwks.json');
      writeFileSync(jwksFile, JSON.stringify(key.jwks));
      const fromFile = createVerifier({ ...L, local: { jwksFile, privateKeyFile: path.join(dir, 'private.pem') } });
      const claims = await fromFile(signDevJwt(key, idPayload()));
      expect(claims.sub).toBe('local-0123456789abcdef0123456789abcdef');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('throws ConfigError (not an auth error) when the local JWKS file is missing or invalid', () => {
    expect(() => createVerifier(L)).toThrow(ConfigError);
    expect(() => createVerifier(L)).toThrow(/pnpm dev:keys/);
    expect(() => createVerifier({ ...L, local: null })).toThrow(ConfigError);

    const dir = mkdtempSync(path.join(tmpdir(), 'verifier-test-'));
    try {
      const jwksFile = path.join(dir, 'jwks.json');
      writeFileSync(jwksFile, '{"keys": "nope"}');
      expect(() => createVerifier({ ...L, local: { jwksFile, privateKeyFile: jwksFile } })).toThrow(ConfigError);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('createVerifier — Cognito issuer', () => {
  const cognitoPayload = (overrides: Record<string, unknown> = {}) =>
    idPayload({ iss: COGNITO_ISSUER, aud: 'web123', sub: 'cognito-sub-1', ...overrides });

  it('9. fetches the JWKS once from the configured URI and caches it', async () => {
    const { fetcher, calls } = countingFetcher(key.jwks);
    const verify = createVerifier(C, { fetcher });

    const claims = await verify(signDevJwt(key, cognitoPayload()));
    expect(claims).toMatchObject({ sub: 'cognito-sub-1', aud: 'web123', iss: COGNITO_ISSUER, token_use: 'id' });
    expect(calls).toEqual([C.jwksUri]);

    await verify(signDevJwt(key, cognitoPayload({ aud: 'ext456' })));
    expect(calls).toHaveLength(1);
  });

  it('10. rejects a locally issued token without fetching, even if its key is in the JWKS', async () => {
    const { fetcher, calls } = countingFetcher(key.jwks);
    const verify = createVerifier(C, { fetcher });
    await expectAuthError(verify(signDevJwt(key, idPayload({ aud: 'web123' }))), 'UNAUTHENTICATED');
    expect(calls).toHaveLength(0);
  });

  it.each<[string, JwksFetcher['fetch']]>([
    ['the fetch fails', async (uri) => Promise.reject(new FetchError(uri, 'ECONNREFUSED'))],
    ['the pool does not exist', async (uri) => Promise.reject(new NonRetryableFetchError(uri, 'Status code is 404'))],
    ['the body is not JSON', async () => new TextEncoder().encode('<html>').buffer],
    ['the body is not a JWKS', async () => new TextEncoder().encode('{"message":"x"}').buffer],
  ])('11. is INTERNAL every time, not 401, when the configured JWKS cannot be read: %s', async (_name, fetch) => {
    const verify = createVerifier(C, { fetcher: { fetch } });
    for (let i = 0; i < 2; i += 1) {
      await expect(verify(signDevJwt(key, cognitoPayload()))).rejects.toMatchObject({
        name: 'AppError',
        code: 'INTERNAL',
        status: 500,
      });
    }
  });

  it('11. keeps an unknown kid UNAUTHENTICATED, also while the library refuses to fetch again', async () => {
    const { fetcher, calls } = countingFetcher(key.jwks);
    const verify = createVerifier(C, { fetcher });
    const forged = signDevJwt(generateDevKeyPair(), cognitoPayload());

    await expectAuthError(verify(forged), 'UNAUTHENTICATED');
    await expectAuthError(verify(forged), 'UNAUTHENTICATED');
    expect(calls).toHaveLength(1);
  });
});

describe('verifyIdToken', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it('throws the config error as is and does not remember it; the next call builds the verifier', async () => {
    const { verifyIdToken } = await import('./verifier');

    vi.stubEnv('AUTH_MODE', '');
    await expect(verifyIdToken(signDevJwt(key, idPayload()))).rejects.toBeInstanceOf(ConfigError);

    const dir = mkdtempSync(path.join(tmpdir(), 'verifier-test-'));
    try {
      const jwksFile = path.join(dir, 'jwks.json');
      writeFileSync(jwksFile, JSON.stringify(key.jwks));
      vi.stubEnv('NODE_ENV', 'test');
      vi.stubEnv('AUTH_MODE', 'local');
      vi.stubEnv('AUTH_ISSUER', LOCAL_ISSUER);
      vi.stubEnv('AUTH_JWKS_FILE', jwksFile);
      vi.stubEnv('DEV_JWT_PRIVATE_KEY_FILE', path.join(dir, 'private.pem'));

      const claims = await verifyIdToken(signDevJwt(key, idPayload({ aud: 'local-ext' })));
      expect(claims.aud).toBe('local-ext');
      await expectAuthError(verifyIdToken('abc'), 'UNAUTHENTICATED');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

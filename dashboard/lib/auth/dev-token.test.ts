import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { ConfigError, type AuthConfig } from '@/lib/config';
import { AppError } from '@/server/errors';
import {
  LOCAL_ID_TOKEN_TTL_SEC,
  LOCAL_REFRESH_TOKEN_TTL_SEC,
  devSubOf,
  generateDevKeyPair,
  issueLocalTokens,
  loadLocalSigner,
  refreshLocalTokens,
  signDevJwt,
  type DevProfile,
  type LocalSigner,
} from './dev-token';
import { createVerifier } from './verifier';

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

const LOCAL_ENV = { NODE_ENV: 'development', AUTH_MODE: 'local' };

const signer: LocalSigner = { ...generateDevKeyPair(), issuer: LOCAL_ISSUER };
const verify = createVerifier(L, { jwks: signer.jwks });

const profile: DevProfile = {
  email: 'Staff@Clinic.example',
  name: '김직원',
  emailVerified: true,
  groups: ['admin'],
};

function decodePart(jwt: string, index: 0 | 1): Record<string, unknown> {
  return JSON.parse(Buffer.from(jwt.split('.')[index], 'base64url').toString('utf8'));
}

async function expectRefreshInvalid(p: Promise<unknown>): Promise<void> {
  const err = await p.then(
    () => new Error('resolved, expected a rejection'),
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(AppError);
  expect(err).toMatchObject({ code: 'REFRESH_INVALID', status: 401 });
}

describe('generateDevKeyPair / signDevJwt', () => {
  it('makes an RS256 signing JWK with the given kid or a random dev- kid', () => {
    const pair = generateDevKeyPair('fixed-kid');
    expect(pair.kid).toBe('fixed-kid');
    expect(pair.privateKeyPem.startsWith('-----BEGIN PRIVATE KEY-----')).toBe(true);
    expect(pair.jwks.keys).toHaveLength(1);
    expect(pair.jwks.keys[0]).toMatchObject({ kty: 'RSA', alg: 'RS256', use: 'sig', kid: 'fixed-kid' });
    expect(pair.jwks.keys[0]).not.toHaveProperty('d');

    expect(generateDevKeyPair().kid).toMatch(/^dev-[0-9a-f]{8}$/);
  });

  it('writes the RS256 header with typ and kid', () => {
    const jwt = signDevJwt(signer, { hello: 'world' });
    expect(decodePart(jwt, 0)).toEqual({ alg: 'RS256', typ: 'JWT', kid: signer.kid });
    expect(decodePart(jwt, 1)).toEqual({ hello: 'world' });
  });
});

describe('issueLocalTokens', () => {
  it('12. issues an ID token that the shared verifier accepts', async () => {
    const tokens = issueLocalTokens(signer, { audience: 'local-ext', profile, now: new Date() });
    expect(tokens.expiresIn).toBe(LOCAL_ID_TOKEN_TTL_SEC);
    expect(LOCAL_ID_TOKEN_TTL_SEC).toBe(3600);

    const claims = await verify(tokens.idToken);
    expect(claims).toMatchObject({
      iss: LOCAL_ISSUER,
      aud: 'local-ext',
      sub: devSubOf(profile.email),
      token_use: 'id',
      email: profile.email,
      email_verified: true,
      name: '김직원',
      'cognito:groups': ['admin'],
    });
  });

  it('takes the times from p.now only and sets both lifetimes', () => {
    const now = new Date('2026-12-16T03:04:05.987Z');
    const tokens = issueLocalTokens(signer, { audience: 'local-web', profile, now });
    const iat = Math.floor(now.getTime() / 1000);

    const id = decodePart(tokens.idToken, 1);
    expect(id).toMatchObject({ iat, exp: iat + 3600, token_use: 'id' });
    expect(id.jti).toMatch(/^[0-9a-f-]{36}$/);

    const refresh = decodePart(tokens.refreshToken, 1);
    expect(LOCAL_REFRESH_TOKEN_TTL_SEC).toBe(2592000);
    expect(refresh).toMatchObject({
      iss: LOCAL_ISSUER,
      aud: 'local-web',
      sub: devSubOf(profile.email),
      token_use: 'refresh',
      email: profile.email,
      email_verified: true,
      name: '김직원',
      'cognito:groups': ['admin'],
      iat,
      exp: iat + 2592000,
    });
    expect(refresh.jti).not.toBe(id.jti);
  });

  it('leaves out name when null and cognito:groups when empty', () => {
    const tokens = issueLocalTokens(signer, {
      audience: 'local-web',
      profile: { email: 'a@b.co', name: null, emailVerified: false, groups: [] },
      now: new Date(),
    });
    for (const jwt of [tokens.idToken, tokens.refreshToken]) {
      const payload = decodePart(jwt, 1);
      expect(payload).not.toHaveProperty('name');
      expect(payload).not.toHaveProperty('cognito:groups');
      expect(payload.email_verified).toBe(false);
    }
  });

  it('13. the refresh token cannot be used as an ID token', async () => {
    const tokens = issueLocalTokens(signer, { audience: 'local-web', profile, now: new Date() });
    const err = await verify(tokens.refreshToken).then(
      () => new Error('resolved, expected a rejection'),
      (e: unknown) => e,
    );
    expect(err).toBeInstanceOf(AppError);
    expect(err).toMatchObject({ code: 'UNAUTHENTICATED', status: 401 });
  });
});

describe('refreshLocalTokens', () => {
  it('14. issues a new ID token for the same person and audience', async () => {
    const first = issueLocalTokens(signer, { audience: 'local-web', profile, now: new Date() });
    const firstClaims = await verify(first.idToken);

    const refreshed = await refreshLocalTokens(signer, {
      refreshToken: first.refreshToken,
      audience: 'local-web',
      now: new Date(),
    });
    expect(refreshed.expiresIn).toBe(3600);
    expect(refreshed.idToken).not.toBe(first.idToken);

    const claims = await verify(refreshed.idToken);
    expect(claims.sub).toBe(firstClaims.sub);
    expect(claims.email).toBe(firstClaims.email);
    expect(claims.email_verified).toBe(firstClaims.email_verified);
    expect(claims.name).toBe(firstClaims.name);
    expect(claims['cognito:groups']).toEqual(firstClaims['cognito:groups']);
    expect(claims.aud).toBe('local-web');
    expect(claims.token_use).toBe('id');
  });

  it('15. rejects anything that is not our own unexpired refresh token for that audience', async () => {
    const now = new Date();
    const tokens = issueLocalTokens(signer, { audience: 'local-web', profile, now });
    const refresh = (refreshToken: string, audience = 'local-web') =>
      refreshLocalTokens(signer, { refreshToken, audience, now });

    await expectRefreshInvalid(refresh(tokens.idToken));
    await expectRefreshInvalid(refresh(tokens.refreshToken, 'local-ext'));

    const sameKid: LocalSigner = { ...generateDevKeyPair(signer.kid), issuer: LOCAL_ISSUER };
    await expectRefreshInvalid(refresh(issueLocalTokens(sameKid, { audience: 'local-web', profile, now }).refreshToken));
    const otherKid: LocalSigner = { ...generateDevKeyPair(), issuer: LOCAL_ISSUER };
    await expectRefreshInvalid(refresh(issueLocalTokens(otherKid, { audience: 'local-web', profile, now }).refreshToken));

    const monthAgo = new Date(now.getTime() - 31 * 24 * 3600 * 1000);
    await expectRefreshInvalid(refresh(issueLocalTokens(signer, { audience: 'local-web', profile, now: monthAgo }).refreshToken));

    await expectRefreshInvalid(refresh('garbage'));
    await expectRefreshInvalid(refresh(''));
  });

  it('rejects a refresh token from another issuer or without exp, sub or email', async () => {
    const iat = Math.floor(Date.now() / 1000);
    const base = {
      iss: LOCAL_ISSUER,
      aud: 'local-web',
      sub: devSubOf('a@b.co'),
      token_use: 'refresh',
      email: 'a@b.co',
      email_verified: true,
      iat,
      exp: iat + 600,
    };
    const refresh = (payload: Record<string, unknown>) =>
      refreshLocalTokens(signer, { refreshToken: signDevJwt(signer, payload), audience: 'local-web', now: new Date() });

    await expect(refresh(base)).resolves.toMatchObject({ expiresIn: 3600 });
    await expectRefreshInvalid(refresh({ ...base, iss: 'https://evil.example' }));
    await expectRefreshInvalid(refresh({ ...base, exp: undefined }));
    await expectRefreshInvalid(refresh({ ...base, sub: undefined }));
    await expectRefreshInvalid(refresh({ ...base, email: undefined }));
  });
});

describe('devSubOf', () => {
  it('16. is local- plus 32 hex of sha256 of the lowercased email', () => {
    expect(devSubOf('A@B.co')).toBe(devSubOf('a@b.co'));
    expect(devSubOf('a@b.co')).toMatch(/^local-[0-9a-f]{32}$/);
    expect(devSubOf('a@b.co')).not.toBe(devSubOf('c@b.co'));
  });
});

describe('loadLocalSigner', () => {
  it('17. refuses cognito config, production, and missing key files', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'dev-token-test-'));
    try {
      // 키 파일이 실제로 있어도 막혀야 한다: 아래 거절은 파일이 아니라 모드 검사에서 나온다.
      const pair = generateDevKeyPair();
      const local = { privateKeyFile: path.join(dir, 'private.pem'), jwksFile: path.join(dir, 'jwks.json') };
      writeFileSync(local.privateKeyFile, pair.privateKeyPem, { mode: 0o600 });
      writeFileSync(local.jwksFile, JSON.stringify(pair.jwks));
      const withFiles: AuthConfig = { ...L, local };
      expect(loadLocalSigner(withFiles, LOCAL_ENV).kid).toBe(pair.kid);

      const gate = /AUTH_MODE/;
      expect(() => loadLocalSigner(C, LOCAL_ENV)).toThrow(ConfigError);
      expect(() => loadLocalSigner({ ...C, local }, LOCAL_ENV)).toThrow(gate);
      // env 를 주지 않으면 process.env 를 본다.
      vi.stubEnv('AUTH_MODE', 'cognito');
      expect(() => loadLocalSigner(withFiles)).toThrow(gate);
      vi.stubEnv('AUTH_MODE', 'local');
      expect(loadLocalSigner(withFiles).kid).toBe(pair.kid);
      vi.unstubAllEnvs();
      expect(() => loadLocalSigner(withFiles, { NODE_ENV: 'production', AUTH_MODE: 'local' })).toThrow(ConfigError);
      expect(() => loadLocalSigner(withFiles, { NODE_ENV: 'production', AUTH_MODE: 'local' })).toThrow(gate);
      expect(() => loadLocalSigner(withFiles, { NODE_ENV: 'development', AUTH_MODE: 'cognito' })).toThrow(gate);
      expect(() => loadLocalSigner({ ...L, local: null }, LOCAL_ENV)).toThrow(ConfigError);
    } finally {
      vi.unstubAllEnvs();
      rmSync(dir, { recursive: true, force: true });
    }

    expect(() => loadLocalSigner(L, LOCAL_ENV)).toThrow(ConfigError);
    expect(() => loadLocalSigner(L, LOCAL_ENV)).toThrow(/pnpm dev:keys/);
  });

  it('reads both key files and signs tokens the verifier accepts', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'dev-token-test-'));
    try {
      const pair = generateDevKeyPair();
      const privateKeyFile = path.join(dir, 'private.pem');
      const jwksFile = path.join(dir, 'jwks.json');
      writeFileSync(privateKeyFile, pair.privateKeyPem, { mode: 0o600 });
      writeFileSync(jwksFile, JSON.stringify(pair.jwks));
      const cfg: AuthConfig = { ...L, local: { jwksFile, privateKeyFile } };

      const loaded = loadLocalSigner(cfg, LOCAL_ENV);
      expect(loaded.issuer).toBe(LOCAL_ISSUER);
      expect(loaded.kid).toBe(pair.kid);
      expect(loaded.jwks).toEqual(pair.jwks);

      const tokens = issueLocalTokens(loaded, { audience: 'local-web', profile, now: new Date() });
      const claims = await createVerifier(cfg)(tokens.idToken);
      expect(claims.email).toBe(profile.email);

      writeFileSync(jwksFile, '{"keys": []}');
      expect(() => loadLocalSigner(cfg, LOCAL_ENV)).toThrow(ConfigError);
      writeFileSync(jwksFile, 'not json');
      expect(() => loadLocalSigner(cfg, LOCAL_ENV)).toThrow(ConfigError);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

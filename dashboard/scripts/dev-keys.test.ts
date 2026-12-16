import { chmodSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { writeDevKeys } from './dev-keys';

let dir: string;

beforeEach(() => {
  dir = path.join(mkdtempSync(path.join(tmpdir(), 'dev-keys-test-')), '.dev');
});

afterEach(() => {
  rmSync(path.dirname(dir), { recursive: true, force: true });
});

function read(name: string): string {
  return readFileSync(path.join(dir, name), 'utf8');
}

function kidOf(): unknown {
  return JSON.parse(read('jwks.json')).keys[0].kid;
}

describe('writeDevKeys', () => {
  it('18. writes a 0600 PKCS#8 private key and a public-only JWKS', () => {
    expect(writeDevKeys(dir)).toEqual({ created: true });

    expect(read('private.pem').startsWith('-----BEGIN PRIVATE KEY-----')).toBe(true);
    expect(statSync(path.join(dir, 'private.pem')).mode & 0o777).toBe(0o600);

    const jwks = JSON.parse(read('jwks.json'));
    expect(jwks.keys).toHaveLength(1);
    expect(jwks.keys[0]).toMatchObject({ kty: 'RSA', alg: 'RS256', use: 'sig' });
    expect(typeof jwks.keys[0].kid).toBe('string');
    expect(jwks.keys[0]).not.toHaveProperty('d');
  });

  it('19. keeps existing keys unless forced', () => {
    writeDevKeys(dir);
    const pem = read('private.pem');
    const jwks = read('jwks.json');
    const kid = kidOf();

    expect(writeDevKeys(dir)).toEqual({ created: false });
    expect(read('private.pem')).toBe(pem);
    expect(read('jwks.json')).toBe(jwks);

    expect(writeDevKeys(dir, { force: true })).toEqual({ created: true });
    expect(kidOf()).not.toBe(kid);
    expect(read('private.pem')).not.toBe(pem);
  });

  it('keeps the private key at 0600 when --force replaces a looser file', () => {
    writeDevKeys(dir);
    writeFileSync(path.join(dir, 'private.pem'), 'old');
    chmodSync(path.join(dir, 'private.pem'), 0o644);

    writeDevKeys(dir, { force: true });
    expect(statSync(path.join(dir, 'private.pem')).mode & 0o777).toBe(0o600);
  });

  it('makes a fresh pair when only one of the two files exists', () => {
    writeDevKeys(dir);
    const kid = kidOf();
    rmSync(path.join(dir, 'private.pem'));

    expect(writeDevKeys(dir)).toEqual({ created: true });
    expect(kidOf()).not.toBe(kid);
    expect(read('private.pem').startsWith('-----BEGIN PRIVATE KEY-----')).toBe(true);
  });
});

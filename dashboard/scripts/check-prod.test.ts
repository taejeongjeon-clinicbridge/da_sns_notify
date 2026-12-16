import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { findForbidden, FORBIDDEN_NEEDLES } from './check-prod.mjs';

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'check-prod-test-'));
});

afterEach(() => {
  vi.restoreAllMocks();
  rmSync(dir, { recursive: true, force: true });
});

function write(file: string, text: string): string {
  const full = path.join(dir, file);
  mkdirSync(path.dirname(full), { recursive: true });
  writeFileSync(full, text);
  return full;
}

describe('findForbidden', () => {
  it('1. reports every file that holds a forbidden string, at any depth', async () => {
    const issuer = write('a/x.js', 'foo dev-issuer bar');
    write('a/b/y.txt', 'clean');
    const key = write('z.pem', '-----BEGIN PRIVATE KEY-----');

    const found = await findForbidden(dir, FORBIDDEN_NEEDLES);

    expect(found).toHaveLength(2);
    expect(found).toEqual(
      expect.arrayContaining([
        { file: issuer, needle: 'dev-issuer' },
        { file: key, needle: 'BEGIN PRIVATE KEY' },
      ]),
    );
  });

  it('reports each forbidden string of one file', async () => {
    const file = write('deep/er/both.js', 'BEGIN PRIVATE KEY dev-issuer dev-issuer');

    const found = await findForbidden(dir, FORBIDDEN_NEEDLES);

    expect(found).toHaveLength(2);
    expect(found).toEqual(
      expect.arrayContaining([
        { file, needle: 'dev-issuer' },
        { file, needle: 'BEGIN PRIVATE KEY' },
      ]),
    );
  });

  it.each([
    'BEGIN PRIVATE KEY',
    'BEGIN RSA PRIVATE KEY',
    'BEGIN EC PRIVATE KEY',
    'BEGIN ENCRYPTED PRIVATE KEY',
    'BEGIN OPENSSH PRIVATE KEY',
  ])('finds a key that starts with %s', async (needle) => {
    const file = write('key.js', `const key = "-----${needle}-----\\nMII";`);

    await expect(findForbidden(dir, FORBIDDEN_NEEDLES)).resolves.toEqual([{ file, needle }]);
  });

  it('2. returns [] for a clean folder and rejects for a missing one', async () => {
    write('a/b/y.txt', 'clean');

    await expect(findForbidden(dir, FORBIDDEN_NEEDLES)).resolves.toEqual([]);
    await expect(findForbidden(path.join(dir, 'missing'), FORBIDDEN_NEEDLES)).rejects.toThrow('ENOENT');
  });
});

describe('check-prod.mjs', () => {
  it('3. does not run the check when it is only imported', async () => {
    const out = vi.spyOn(console, 'log').mockImplementation(() => {});
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});

    vi.resetModules();
    await import('./check-prod.mjs');

    expect(out).not.toHaveBeenCalled();
    expect(err).not.toHaveBeenCalled();
    expect(process.exitCode).toBeUndefined();
  });
});

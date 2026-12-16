import { execFile } from 'node:child_process';
import { copyFile, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sql } from 'kysely';
import { afterEach, describe, expect, it } from 'vitest';
import { loadDbConfig } from '../lib/config';
import { getTestDb } from '../test/setup-db';
import { runMigrations } from './migrate';

const MIGRATIONS_DIR = fileURLToPath(new URL('../db/migrations', import.meta.url));
const DASHBOARD_DIR = fileURLToPath(new URL('..', import.meta.url));
const MIGRATE_SCRIPT = fileURLToPath(new URL('./migrate.ts', import.meta.url));
const TMP_TABLE = 'schema_migrations_tmp';

interface CliResult {
  exitCode: number | null;
  stdout: string;
  stderr: string;
}

/** 실제 CLI(scripts/migrate.ts 직접 실행)를 시험 DB 로만 돌린다. */
function runCli(args: string[]): Promise<CliResult> {
  const url = testUrl();
  return new Promise((resolve) => {
    execFile(
      process.execPath,
      ['--import', 'tsx', MIGRATE_SCRIPT, ...args],
      { cwd: DASHBOARD_DIR, env: { ...process.env, DATABASE_URL: url, DATABASE_URL_TEST: url }, timeout: 20_000 },
      (err, stdout, stderr) => {
        const exitCode = err === null ? 0 : typeof err.code === 'number' ? err.code : null;
        resolve({ exitCode, stdout, stderr });
      },
    );
  });
}

// setup-db 가 DATABASE_URL 을 시험 DB 주소로 덮어썼다.
const testUrl = () => loadDbConfig().url;

async function migrationFiles(): Promise<string[]> {
  return (await readdir(MIGRATIONS_DIR)).filter((name) => name.endsWith('.sql')).sort();
}

async function tmpTableNames(): Promise<string[] | null> {
  const db = getTestDb();
  const exists = await sql<{ t: string | null }>`select to_regclass(${`public.${TMP_TABLE}`}) as t`.execute(db);
  if (exists.rows[0]?.t === null) return null;
  const { rows } = await sql<{ name: string }>`select name from ${sql.table(TMP_TABLE)} order by name`.execute(db);
  return rows.map((row) => row.name);
}

async function regclass(name: string): Promise<string | null> {
  const { rows } = await sql<{ t: string | null }>`select to_regclass(${name})::text as t`.execute(getTestDb());
  return rows[0]?.t ?? null;
}

describe('runMigrations', () => {
  const tmpDirs: string[] = [];

  async function tmpMigrations(files: Record<string, string>): Promise<string> {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'inbound-migrate-'));
    tmpDirs.push(dir);
    for (const [name, text] of Object.entries(files)) await writeFile(path.join(dir, name), text);
    return dir;
  }

  afterEach(async () => {
    await sql`drop table if exists tmp_a, tmp_b, tmp_cli, schema_migrations_tmp`.execute(getTestDb());
    await Promise.all(tmpDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
  });

  it('has applied every file in db/migrations, in name order, starting with 0001_users.sql', async () => {
    const files = await migrationFiles();
    const { rows } = await sql<{ name: string }>`select name from schema_migrations order by name`.execute(getTestDb());
    expect(rows.map((row) => row.name)).toEqual(files);
    expect(files[0]).toBe('0001_users.sql');
  });

  it('applies nothing on a second run and lists every file as skipped', async () => {
    const result = await runMigrations({ connectionString: testUrl() });
    expect(result).toEqual({ applied: [], skipped: await migrationFiles() });
  });

  it('keeps the files before a failing one and rolls the failing one back', async () => {
    const dir = await tmpMigrations({
      '0001_ok.sql': 'create table tmp_a (id int);',
      '0002_bad.sql': 'create table tmp_b (id int); select 1/0;',
    });
    await expect(runMigrations({ connectionString: testUrl(), dir, table: TMP_TABLE })).rejects.toThrow();
    expect(await regclass('public.tmp_a')).not.toBeNull();
    expect(await regclass('public.tmp_b')).toBeNull();
    expect(await tmpTableNames()).toEqual(['0001_ok.sql']);
  });

  it('applies nothing when a file name does not match NNNN_name.sql', async () => {
    const dir = await tmpMigrations({ '1_bad.sql': 'create table tmp_a (id int);' });
    await expect(runMigrations({ connectionString: testUrl(), dir, table: TMP_TABLE })).rejects.toThrow('1_bad.sql');
    expect(await regclass('public.tmp_a')).toBeNull();
    expect((await tmpTableNames()) ?? []).toEqual([]);
  });

  it('throws when a recorded migration has no file', async () => {
    const dir = await tmpMigrations({ '0001_ok.sql': 'create table tmp_a (id int);' });
    await runMigrations({ connectionString: testUrl(), dir, table: TMP_TABLE });
    await rm(path.join(dir, '0001_ok.sql'));
    await writeFile(path.join(dir, '0002_next.sql'), 'create table tmp_b (id int);');
    await expect(runMigrations({ connectionString: testUrl(), dir, table: TMP_TABLE })).rejects.toThrow('0001_ok.sql');
    expect(await regclass('public.tmp_b')).toBeNull();
  });

  it('throws when a pending file sorts before the last applied one', async () => {
    const dir = await tmpMigrations({ '0002_ok.sql': 'create table tmp_a (id int);' });
    await runMigrations({ connectionString: testUrl(), dir, table: TMP_TABLE });
    await writeFile(path.join(dir, '0001_late.sql'), 'create table tmp_b (id int);');
    await expect(runMigrations({ connectionString: testUrl(), dir, table: TMP_TABLE })).rejects.toThrow('0001_late.sql');
    expect(await regclass('public.tmp_b')).toBeNull();
    expect(await tmpTableNames()).toEqual(['0002_ok.sql']);
  });

  it('reports the files it applied through log', async () => {
    const dir = await tmpMigrations({ '0001_ok.sql': 'create table tmp_a (id int);' });
    const lines: string[] = [];
    const result = await runMigrations({ connectionString: testUrl(), dir, table: TMP_TABLE, log: (line) => lines.push(line) });
    expect(result).toEqual({ applied: ['0001_ok.sql'], skipped: [] });
    expect(lines).toEqual(['applied 0001_ok.sql']);
  });
});

describe('migrate CLI', () => {
  const SECRET = 'secret-value-123';
  const tmpDirs: string[] = [];

  /** db/migrations 를 그대로 옮기고(이미 적용됨) 그 뒤에 실패하는 파일 하나를 둔 임시 폴더. */
  async function failingDir(): Promise<string> {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'inbound-migrate-cli-'));
    tmpDirs.push(dir);
    for (const name of await migrationFiles()) await copyFile(path.join(MIGRATIONS_DIR, name), path.join(dir, name));
    await writeFile(path.join(dir, '9999_cli_fail.sql'), `create table tmp_cli (id int);\nselect '${SECRET}'::date;\n`);
    return dir;
  }

  afterEach(async () => {
    await sql`drop table if exists tmp_cli`.execute(getTestDb());
    await Promise.all(tmpDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
  });

  it('prints only the file, SQLSTATE and position of a failing migration, and rolls it back', { timeout: 30_000 }, async () => {
    const dir = await failingDir();
    const { exitCode, stdout, stderr } = await runCli(['--test', `--dir=${dir}`]);
    expect(exitCode).toBe(1);
    expect(stderr).toMatch(/^migrate failed: .*9999_cli_fail\.sql.*SQLSTATE 22007, position \d+/);
    expect(stdout + stderr).not.toContain(SECRET);
    expect(stdout + stderr).not.toContain('invalid input syntax');
    expect(stdout + stderr).not.toContain(testUrl());
    expect(await regclass('public.tmp_cli')).toBeNull();
    const { rows } = await sql<{ name: string }>`select name from schema_migrations order by name`.execute(getTestDb());
    expect(rows.map((row) => row.name)).toEqual(await migrationFiles());
  });

  it('prints the Postgres message as well with --verbose, still without the address', { timeout: 30_000 }, async () => {
    const dir = await failingDir();
    const { exitCode, stdout, stderr } = await runCli(['--test', '--verbose', `--dir=${dir}`]);
    expect(exitCode).toBe(1);
    expect(stderr).toMatch(/^migrate failed: .*9999_cli_fail\.sql.*SQLSTATE 22007, position \d+/);
    expect(stderr).toContain(SECRET);
    expect(stdout + stderr).not.toContain(testUrl());
    expect(await regclass('public.tmp_cli')).toBeNull();
  });

  it('refuses an argument it does not know, before connecting', { timeout: 30_000 }, async () => {
    const dir = await failingDir();
    const { exitCode, stdout, stderr } = await runCli(['--tset', `--dir=${dir}`]);
    expect(exitCode).toBe(1);
    expect(stderr).toMatch(/^migrate failed: /);
    expect(stdout + stderr).not.toContain('--tset');
    expect(await regclass('public.tmp_cli')).toBeNull();
  });
});

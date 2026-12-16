import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sql } from 'kysely';
import { afterEach, describe, expect, it } from 'vitest';
import { loadDbConfig } from '../lib/config';
import { getTestDb } from '../test/setup-db';
import { runMigrations } from './migrate';

const MIGRATIONS_DIR = fileURLToPath(new URL('../db/migrations', import.meta.url));
const TMP_TABLE = 'schema_migrations_tmp';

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
    await sql`drop table if exists tmp_a, tmp_b, schema_migrations_tmp`.execute(getTestDb());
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

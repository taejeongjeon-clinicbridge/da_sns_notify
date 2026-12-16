// 순수 SQL 마이그레이션 실행기. Kysely 의 Migrator 는 TS 파일만 다뤄서 직접 쓴다.
// pnpm db:migrate → DATABASE_URL, pnpm db:migrate:test(--test) → DATABASE_URL_TEST. 접속 주소는 찍지 않는다.
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { ConfigError, loadDbConfig } from '../lib/config';

export interface MigrateOptions {
  connectionString: string;
  dir?: string;
  table?: string;
  log?: (line: string) => void;
}

const DEFAULT_DIR = fileURLToPath(new URL('../db/migrations', import.meta.url));
const DEFAULT_TABLE = 'schema_migrations';
const FILE_RE = /^\d{4}_[a-z0-9_]+\.sql$/;

class MigrationError extends Error {
  constructor(message: string, options?: { cause: unknown }) {
    super(message, options);
    this.name = 'MigrationError';
  }
}

export async function runMigrations(opts: MigrateOptions): Promise<{ applied: string[]; skipped: string[] }> {
  const dir = opts.dir ?? DEFAULT_DIR;
  const log = opts.log ?? (() => {});
  // 이름이 틀린 파일이 하나라도 있으면 접속하기 전에 멈춘다.
  const files = await migrationFiles(dir);

  const client = new pg.Client({ connectionString: opts.connectionString });
  const table = client.escapeIdentifier(opts.table ?? DEFAULT_TABLE);
  await client.connect();
  try {
    // 두 실행이 겹치지 않게 한다. 연결이 닫히면 잠금도 풀린다.
    await client.query('select pg_advisory_lock(727001)');
    try {
      return await applyPending(client, table, dir, files, log);
    } finally {
      await quietly(client.query('select pg_advisory_unlock(727001)'));
    }
  } finally {
    await quietly(client.end());
  }
}

/** dir 의 .sql 파일 이름을 이름순으로. 형식이 틀린 이름이 있으면 던진다. */
async function migrationFiles(dir: string): Promise<string[]> {
  const names = (await readdir(dir)).filter((name) => name.endsWith('.sql')).sort();
  const bad = names.filter((name) => !FILE_RE.test(name));
  if (bad.length > 0) {
    throw new MigrationError(`이름이 NNNN_이름.sql 형식이 아닌 파일이 있어 아무것도 적용하지 않았습니다: ${bad.join(', ')}`);
  }
  return names;
}

async function applyPending(
  client: pg.Client,
  table: string,
  dir: string,
  files: string[],
  log: (line: string) => void,
): Promise<{ applied: string[]; skipped: string[] }> {
  await client.query(
    `create table if not exists ${table} (name text primary key, applied_at timestamptz not null default now())`,
  );
  const { rows } = await client.query<{ name: string }>(`select name from ${table}`);
  const done = rows.map((row) => row.name).sort();
  const doneSet = new Set(done);
  const fileSet = new Set(files);

  const missing = done.filter((name) => !fileSet.has(name));
  if (missing.length > 0) {
    throw new MigrationError(`적용 기록은 있는데 파일이 없습니다: ${missing.join(', ')}`);
  }
  const pending = files.filter((name) => !doneSet.has(name));
  const last = done.at(-1);
  const early = last === undefined ? [] : pending.filter((name) => name < last);
  if (early.length > 0) {
    throw new MigrationError(`이미 적용한 ${last} 보다 앞서는 새 파일이 있습니다: ${early.join(', ')}`);
  }

  const applied: string[] = [];
  for (const name of pending) {
    const text = await readFile(path.join(dir, name), 'utf8');
    await client.query('begin');
    try {
      // 인자 없는 query 는 여러 문장을 한 번에 보낸다.
      await client.query(text);
      await client.query(`insert into ${table}(name) values ($1)`, [name]);
      await client.query('commit');
    } catch (err) {
      await quietly(client.query('rollback'));
      throw new MigrationError(`${name} 을(를) 적용하지 못해 되돌렸습니다.`, { cause: err });
    }
    applied.push(name);
    log(`applied ${name}`);
  }
  return { applied, skipped: files.filter((name) => doneSet.has(name)) };
}

/** 정리 단계의 실패가 원래 오류를 가리지 않게 한다. */
async function quietly(promise: Promise<unknown>): Promise<void> {
  try {
    await promise;
  } catch {
    // 연결이 이미 끊겼으면 잠금과 트랜잭션은 서버가 정리한다.
  }
}

/** 찍어도 되는 글만 고른다. Node 의 접속·URL 오류는 주소(비밀번호 포함)를 들고 있어 code 만 찍는다. */
function errorText(err: unknown): string {
  if (err instanceof ConfigError) return err.message;
  if (err instanceof pg.DatabaseError) return `${err.code ?? ''} ${err.message}`.trim();
  if (err instanceof MigrationError) {
    return err.cause === undefined ? err.message : `${err.message} (${errorText(err.cause)})`;
  }
  const code = typeof err === 'object' && err !== null ? (err as { code?: unknown }).code : undefined;
  return typeof code === 'string' ? code : '알 수 없는 오류';
}

async function main(): Promise<void> {
  const config = loadDbConfig();
  let connectionString = config.url;
  if (process.argv.includes('--test')) {
    if (config.testUrl === null) throw new ConfigError('DATABASE_URL_TEST: 값이 필요합니다.');
    connectionString = config.testUrl;
  }
  const { applied } = await runMigrations({ connectionString, log: (line) => console.log(line) });
  if (applied.length === 0) console.log('nothing to apply');
}

// 직접 실행했을 때만 돈다(시험이 import 해도 돌지 않는다).
const entry = process.argv[1];
if (entry !== undefined && path.resolve(entry) === fileURLToPath(import.meta.url)) {
  main().catch((err: unknown) => {
    console.error(`migrate failed: ${errorText(err)}`);
    process.exitCode = 1;
  });
}

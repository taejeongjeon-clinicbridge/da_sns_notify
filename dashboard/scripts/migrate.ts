// 순수 SQL 마이그레이션 실행기. Kysely 의 Migrator 는 TS 파일만 다뤄서 직접 쓴다.
// pnpm db:migrate → DIRECT_URL 또는 DATABASE_URL, pnpm db:migrate:test(--test) → DATABASE_URL_TEST.
// 접속 주소는 찍지 않는다.
// 실패하면 파일 이름·SQLSTATE·position 만 찍는다. Postgres 오류 글까지 보려면 운영자가 --verbose 를 붙인다.
// --dir=<폴더> 는 db/migrations 대신 읽을 폴더다. 임시 폴더로 시험하려는 것이라 --test 와 함께일 때만 받는다.
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { getSupabaseConnection, SUPABASE_SCHEMA } from '../db/supabase';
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

  const supabase = getSupabaseConnection(opts.connectionString);
  if (supabase?.transactionPooler) {
    throw new MigrationError('마이그레이션의 DIRECT_URL에는 Supabase 직접 연결 또는 5432번 세션 풀러 주소가 필요합니다.');
  }
  const client = new pg.Client({ connectionString: opts.connectionString, ssl: supabase ? true : undefined });
  // 질의 사이에 연결이 끊기면 pg 가 client 에 error 를 낸다. 리스너가 없으면 프로세스가 죽으므로 받아만 두고,
  // 다음 질의의 실패로 정해 둔 길(rollback·던지기)을 간다.
  client.on('error', () => {});
  const table = client.escapeIdentifier(opts.table ?? DEFAULT_TABLE);
  const schema = supabase ? client.escapeIdentifier(SUPABASE_SCHEMA) : undefined;
  try {
    await client.connect();
    // 두 실행이 겹치지 않게 한다. 연결이 닫히면 잠금도 풀린다.
    await client.query('select pg_advisory_lock(727001)');
    try {
      if (schema) {
        await client.query(`create schema if not exists ${schema}`);
        await client.query(`revoke all on schema ${schema} from public`);
      }
      return await applyPending(client, schema ? `${schema}.${table}` : table, schema, dir, files, log);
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
  schema: string | undefined,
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
      if (schema) await client.query(`set local search_path to ${schema}`);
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

const SQLSTATE_RE = /^[0-9A-Z]{5}$/;
const POSITION_RE = /^\d{1,9}$/;

/**
 * 찍어도 되는 글만 고른다. 접속 주소는 어느 경우에도 찍지 않는다.
 * - Postgres 오류: SQLSTATE 와 position 만. 글(message)에는 데이터 값이 들 수 있어 --verbose 일 때만 붙이고, detail 은 찍지 않는다.
 * - Node 의 접속·URL 오류: 주소(비밀번호 포함)를 들고 있어 code 만.
 */
function errorText(err: unknown, verbose: boolean): string {
  if (err instanceof ConfigError) return err.message;
  if (err instanceof MigrationError) {
    return err.cause === undefined ? err.message : `${err.message} (${errorText(err.cause, verbose)})`;
  }
  if (err instanceof pg.DatabaseError) {
    const parts = [`SQLSTATE ${err.code !== undefined && SQLSTATE_RE.test(err.code) ? err.code : '?'}`];
    if (err.position !== undefined && POSITION_RE.test(err.position)) parts.push(`position ${err.position}`);
    if (verbose) parts.push(err.message);
    return parts.join(', ');
  }
  const code = typeof err === 'object' && err !== null ? (err as { code?: unknown }).code : undefined;
  return typeof code === 'string' ? code : '알 수 없는 오류';
}

interface CliArgs {
  test: boolean;
  verbose: boolean;
  dir: string | undefined;
}

/**
 * --test, --verbose, --dir=<폴더> 만 받는다(pnpm 이 넘기는 -- 는 건너뛴다).
 * 모르는 인자는 값을 찍지 않고 던진다. --tset 같은 오타가 개발 DB 로 가지 않게 한다.
 * --test 없는 --dir 도 던진다. 다른 폴더의 파일 이름이 DATABASE_URL 의 schema_migrations 에 적히면 다음 실행이 멈춘다.
 */
function parseArgs(args: string[]): CliArgs {
  const parsed: CliArgs = { test: false, verbose: false, dir: undefined };
  for (const arg of args) {
    if (arg === '--') continue;
    if (arg === '--test') parsed.test = true;
    else if (arg === '--verbose') parsed.verbose = true;
    else if (arg.startsWith('--dir=') && arg.length > '--dir='.length) parsed.dir = path.resolve(arg.slice('--dir='.length));
    else throw new MigrationError('인자는 --test, --verbose, --dir=<폴더> 만 받습니다.');
  }
  if (parsed.dir !== undefined && !parsed.test) {
    throw new MigrationError('--dir=<폴더> 는 --test 와 함께일 때만 받습니다.');
  }
  return parsed;
}

async function main(args: CliArgs): Promise<void> {
  const connectionString = args.test
    ? process.env.DATABASE_URL_TEST?.trim()
    : process.env.DIRECT_URL?.trim() || loadDbConfig().url;
  if (!connectionString) throw new ConfigError('DATABASE_URL_TEST: 값이 필요합니다.');
  const { applied } = await runMigrations({ connectionString, dir: args.dir, log: (line) => console.log(line) });
  if (applied.length === 0) console.log('nothing to apply');
}

// 직접 실행했을 때만 돈다(시험이 import 해도 돌지 않는다).
const entry = process.argv[1];
if (entry !== undefined && path.resolve(entry) === fileURLToPath(import.meta.url)) {
  const argv = process.argv.slice(2);
  const verbose = argv.includes('--verbose');
  Promise.resolve()
    .then(() => main(parseArgs(argv)))
    .catch((err: unknown) => {
      console.error(`migrate failed: ${errorText(err, verbose)}`);
      process.exitCode = 1;
    });
}

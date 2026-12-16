// db project 의 setupFiles. 시험 파일마다 먼저 돈다.
// 시험 DB 가 아니면 접속하기 전에 멈추고, 시험 사이 격리는 truncate 로 한다(트랜잭션 되돌리기를 쓰지 않는다).
import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach } from 'vitest';
import { closeDb, type Db, getDb } from '../db/client';
import { runMigrations } from '../scripts/migrate';
import { assertTestDatabaseUrl, DEFAULT_TEST_DATABASE_URL } from './db-guard';

const url = process.env.DATABASE_URL_TEST ?? DEFAULT_TEST_DATABASE_URL;
assertTestDatabaseUrl(url);
// 시험 안의 코드가 getDb() 를 불러도 개발 DB 에 닿지 않게 한다.
process.env.DATABASE_URL = url;

/** 시험이 쓰는 접속. 대상 코드가 부르는 getDb() 와 같은 pool 이다. */
export function getTestDb(): Db {
  return getDb();
}

beforeAll(async () => {
  // 주소 검사와 별개로, 실제로 붙은 DB 의 이름을 마이그레이션 전에 한 번 더 본다.
  const { rows } = await sql<{ name: string }>`select current_database() as name`.execute(getTestDb());
  if (!rows[0]?.name.endsWith('_test')) {
    throw new Error('접속한 DB 이름이 _test 로 끝나지 않아 시험을 멈춥니다.');
  }
  await runMigrations({ connectionString: url });
});

beforeEach(async () => {
  const db = getTestDb();
  const { rows } = await sql<{ name: string }>`
    select tablename as name from pg_tables
    where schemaname = 'public' and tablename <> 'schema_migrations'
  `.execute(db);
  if (rows.length === 0) return;
  const tables = sql.join(rows.map((row) => sql.table(`public.${row.name}`)));
  await sql`truncate ${tables} restart identity cascade`.execute(db);
});

afterAll(async () => {
  await closeDb();
});

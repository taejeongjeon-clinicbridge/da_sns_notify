import { sql } from 'kysely';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { closeDb } from '../db/client';
import type { NewUser } from '../db/types';
import { DEFAULT_TEST_DATABASE_URL } from './db-guard';
import { getTestDb } from './setup-db';

// 접속해 본 적 없는 주소. 도우미가 이 값으로 접속하면 beforeEach 가 실패한다.
const ELSEWHERE = 'postgres://nobody:nopw@127.0.0.1:1/not_the_test_db';
const guardedName = new URL(process.env.DATABASE_URL_TEST ?? DEFAULT_TEST_DATABASE_URL).pathname.slice(1);
const user: NewUser = { auth_sub: 'sub-guard', email: 'g@clinicbridge.co.kr', name: null, role: 'admin' };

// 두 시험은 순서대로 돈다. 첫 시험이 getDb() 를 닫고 DATABASE_URL 을 바꾼 채 끝나고,
// 둘째 시험 앞의 beforeEach 가 그 상태에서 돈다.
describe('test/setup-db', () => {
  afterAll(() => {
    vi.unstubAllEnvs();
  });

  it('leaves a row, closes getDb() and points DATABASE_URL somewhere else', async () => {
    await getTestDb().insertInto('users').values(user).execute();
    await closeDb();
    vi.stubEnv('DATABASE_URL', ELSEWHERE);
  });

  it('still empties the guarded test database, on its own connection', async () => {
    expect(process.env.DATABASE_URL).toBe(ELSEWHERE);
    const { rows } = await sql<{ name: string; c: unknown }>`
      select current_database() as name, (select count(*) from users) as c
    `.execute(getTestDb());
    expect(rows[0]).toEqual({ name: guardedName, c: 0 });
  });
});

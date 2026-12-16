import { sql } from 'kysely';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { closeDb, getDb, type Db } from '../db/client';
import type { NewUser } from '../db/types';
import { DEFAULT_TEST_DATABASE_URL } from './db-guard';
import { getTestDb } from './setup-db';

// 열리지 않는 포트. 다른 DB 를 비울 일은 없고, 도우미가 이 주소로 접속하면 beforeEach 가 실패한다.
const ELSEWHERE = 'postgres://nobody:nopw@127.0.0.1:1/not_the_test_db';
const guardedName = new URL(process.env.DATABASE_URL_TEST ?? DEFAULT_TEST_DATABASE_URL).pathname.slice(1);
const user: NewUser = { auth_sub: 'sub-guard', email: 'g@clinicbridge.co.kr', name: null, role: 'admin' };

// 두 시험은 순서대로 돈다. 첫 시험이 DATABASE_URL 을 바꾸고 그 주소의 getDb() pool 을 남긴 채 끝나고,
// 둘째 시험 앞의 beforeEach 가 그 상태에서 돈다.
describe('test/setup-db', () => {
  let elsewhereDb: Db | undefined;

  afterAll(async () => {
    vi.unstubAllEnvs();
    // 바뀐 주소의 pool 을 버린다. 다음 getDb() 는 되돌린 DATABASE_URL 로 새로 만든다.
    await closeDb();
  });

  it('leaves a row and a getDb() pool that points somewhere else', async () => {
    await getTestDb().insertInto('users').values(user).execute();
    await closeDb();
    vi.stubEnv('DATABASE_URL', ELSEWHERE);
    elsewhereDb = getDb();
    await expect(sql`select 1`.execute(elsewhereDb)).rejects.toMatchObject({ code: 'ECONNREFUSED' });
  });

  it('still empties the guarded test database, on its own connection', async () => {
    expect(process.env.DATABASE_URL).toBe(ELSEWHERE);
    expect(getDb()).toBe(elsewhereDb);
    const { rows } = await sql<{ name: string; c: unknown }>`
      select current_database() as name, (select count(*) from users) as c
    `.execute(getTestDb());
    expect(rows[0]).toEqual({ name: guardedName, c: 0 });
  });
});

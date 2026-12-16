// users 표를 읽고 쓰는 곳. 행은 Cognito 의 sub(auth_sub) 하나에 하나다.
import type { Db } from '../client';
import type { UserRow } from '../types';

export interface UpsertUserInput {
  authSub: string;
  email: string;
  name: string | null;
  role: 'counselor' | 'admin';
  now: Date;
}

/** auth_sub 로 넣거나 맞춘다. last_seen_at 은 input.now 이고 created_at 은 바꾸지 않는다. */
export async function upsertUserBySub(db: Db, input: UpsertUserInput): Promise<{ id: string }> {
  const mutable = { email: input.email, name: input.name, role: input.role, last_seen_at: input.now };
  return db
    .insertInto('users')
    .values({ auth_sub: input.authSub, ...mutable })
    .onConflict((oc) => oc.column('auth_sub').doUpdateSet(mutable))
    .returning('id')
    .executeTakeFirstOrThrow();
}

export async function findUserById(db: Db, id: string): Promise<UserRow | undefined> {
  return db.selectFrom('users').selectAll().where('id', '=', id).executeTakeFirst();
}

// 손으로 적는 DB 형. db/migrations 의 SQL 과 같아야 한다.
import type { ColumnType, Generated, Insertable, Selectable } from 'kysely';

export interface UsersTable {
  id: Generated<string>;
  auth_sub: string;
  email: string;
  name: string | null;
  role: 'counselor' | 'admin';
  created_at: ColumnType<Date, Date | undefined, never>;
  last_seen_at: ColumnType<Date, Date | undefined, Date>;
}

export interface Database {
  users: UsersTable;
}

export type UserRow = Selectable<UsersTable>;
export type NewUser = Insertable<UsersTable>;

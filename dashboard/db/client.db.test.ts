import { sql } from 'kysely';
import { describe, expect, it } from 'vitest';
import { getTestDb } from '../test/setup-db';
import type { NewUser } from './types';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const user: NewUser = { auth_sub: 'sub-1', email: 'a@clinicbridge.co.kr', name: null, role: 'counselor' };

describe('db client', () => {
  it('reads bigint as number, date as the text YYYY-MM-DD and timestamptz as Date', async () => {
    const { rows } = await sql<{ n: unknown; d: unknown; t: unknown }>`
      select 11000000::bigint as n, date '2026-12-16' as d, timestamptz '2026-12-16T05:00:00Z' as t
    `.execute(getTestDb());
    const { n, d, t } = rows[0]!;
    expect(typeof n).toBe('number');
    expect(n).toBe(11000000);
    expect(d).toBe('2026-12-16');
    expect(t).toBeInstanceOf(Date);
    expect((t as Date).toISOString()).toBe('2026-12-16T05:00:00.000Z');
  });

  it('inserts a user and returns the generated id and times', async () => {
    const row = await getTestDb().insertInto('users').values(user).returningAll().executeTakeFirstOrThrow();
    expect(row).toMatchObject(user);
    expect(row.id).toMatch(UUID_RE);
    expect(row.created_at).toBeInstanceOf(Date);
    expect(row.last_seen_at).toBeInstanceOf(Date);
  });

  it('rejects a role outside counselor and admin (check_violation)', async () => {
    const bad = { ...user, role: 'owner' } as unknown as NewUser;
    await expect(getTestDb().insertInto('users').values(bad).execute()).rejects.toMatchObject({ code: '23514' });
  });

  it('rejects a second user with the same auth_sub (unique_violation)', async () => {
    await getTestDb().insertInto('users').values(user).execute();
    await expect(getTestDb().insertInto('users').values(user).execute()).rejects.toMatchObject({ code: '23505' });
  });

  it('starts every test with empty tables', async () => {
    const { rows } = await sql<{ c: unknown }>`select count(*) as c from users`.execute(getTestDb());
    expect(rows[0]!.c).toBe(0);
  });
});

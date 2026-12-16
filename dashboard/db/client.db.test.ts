import { sql } from 'kysely';
import { describe, expect, it } from 'vitest';
import { getTestDb } from '../test/setup-db';
import { createDb, type Db } from './client';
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

describe('stuck and dropped connections', () => {
  // test/setup-db.ts puts the checked test database address here.
  const open = (limits?: Parameters<typeof createDb>[1]): Db => createDb(process.env.DATABASE_URL!, limits);
  const five = <T>(run: () => Promise<T>): Promise<T>[] => Array.from({ length: 5 }, run);

  /** Uses all five pool connections at once and returns their backend pids. Throws if any of the five fails. */
  async function fivePids(db: Db): Promise<number[]> {
    const runs = await Promise.all(
      five(() => sql<{ pid: number }>`select pg_backend_pid() as pid, pg_sleep(0.03)`.execute(db)),
    );
    const pids = runs.map((run) => run.rows[0]!.pid);
    expect(new Set(pids).size).toBe(5);
    return pids;
  }

  it('fails a query on a locked table with 57014 and never reuses its connection', async () => {
    const db = open({ statementMs: 100, queryMs: 2000 });
    try {
      const before = await fivePids(db);
      await getTestDb()
        .transaction()
        .execute(async (trx) => {
          await sql`lock table users in access exclusive mode`.execute(trx);
          const stuck = await Promise.allSettled(five(() => db.selectFrom('users').select('id').execute()));
          for (const run of stuck) expect(run).toMatchObject({ status: 'rejected', reason: { code: '57014' } });

          const after = await fivePids(db);
          expect(after.filter((pid) => before.includes(pid))).toEqual([]);
        });
    } finally {
      await db.destroy();
    }
  });

  it('fails a query the server never answers in time and never reuses its connection', async () => {
    // The server limit only cleans up the backends this test leaves behind.
    const db = open({ statementMs: 400, queryMs: 100 });
    try {
      const before = await fivePids(db);
      const stuck = await Promise.allSettled(five(() => sql`select pg_sleep(5)`.execute(db)));
      for (const run of stuck) {
        expect(run.status).toBe('rejected');
        expect((run as PromiseRejectedResult).reason).toBeInstanceOf(Error);
        expect((run as PromiseRejectedResult).reason).not.toHaveProperty('code');
      }

      const after = await fivePids(db);
      expect(after.filter((pid) => before.includes(pid))).toEqual([]);
    } finally {
      await db.destroy();
    }
  });

  // Without an error listener on the checked-out client this is an uncaughtException, which fails the run.
  it('survives a connection that drops while it is checked out', async () => {
    const db = open();
    try {
      await db.connection().execute(async (held) => {
        const { rows } = await sql<{ pid: number }>`select pg_backend_pid() as pid`.execute(held);
        await sql`select pg_terminate_backend(${rows[0]!.pid})`.execute(getTestDb());
        await expect(sql`select 1`.execute(held)).rejects.toThrow();
        // Keep holding it until the socket has closed too.
        await new Promise((resolve) => setTimeout(resolve, 50));
      });

      expect((await sql<{ n: number }>`select 1 as n`.execute(db)).rows).toEqual([{ n: 1 }]);
    } finally {
      await db.destroy();
    }
  });
});

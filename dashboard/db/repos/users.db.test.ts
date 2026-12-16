import { describe, expect, it } from 'vitest';
import { getTestDb } from '../../test/setup-db';
import { findUserById, upsertUserBySub, type UpsertUserInput } from './users';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const T0 = new Date('2026-12-16T05:00:00.000Z');
const T1 = new Date('2026-12-16T06:00:00.000Z');

const input: UpsertUserInput = {
  authSub: 'sub-1',
  email: 'a@clinicbridge.co.kr',
  name: null,
  role: 'counselor',
  now: T0,
};

describe('users repository', () => {
  it('inserts a new auth_sub with last_seen_at from the given time', async () => {
    const { id } = await upsertUserBySub(getTestDb(), input);

    expect(id).toMatch(UUID_RE);
    expect(await findUserById(getTestDb(), id)).toMatchObject({
      id,
      auth_sub: 'sub-1',
      email: 'a@clinicbridge.co.kr',
      name: null,
      role: 'counselor',
      last_seen_at: T0,
    });
  });

  it('updates the same row for the same auth_sub and keeps id and created_at', async () => {
    const first = await upsertUserBySub(getTestDb(), input);
    const before = await findUserById(getTestDb(), first.id);

    const second = await upsertUserBySub(getTestDb(), {
      ...input,
      email: 'b@clinicbridge.co.kr',
      name: '김직원',
      role: 'admin',
      now: T1,
    });

    expect(second.id).toBe(first.id);
    expect(await getTestDb().selectFrom('users').selectAll().execute()).toEqual([
      {
        id: first.id,
        auth_sub: 'sub-1',
        email: 'b@clinicbridge.co.kr',
        name: '김직원',
        role: 'admin',
        created_at: before!.created_at,
        last_seen_at: T1,
      },
    ]);
  });

  it('touches only the row of that auth_sub', async () => {
    const other = await upsertUserBySub(getTestDb(), { ...input, authSub: 'sub-2', email: 'c@clinicbridge.co.kr' });
    const first = await upsertUserBySub(getTestDb(), input);
    await upsertUserBySub(getTestDb(), { ...input, role: 'admin', now: T1 });

    expect(other.id).not.toBe(first.id);
    expect(await findUserById(getTestDb(), other.id)).toMatchObject({
      email: 'c@clinicbridge.co.kr',
      role: 'counselor',
      last_seen_at: T0,
    });
  });

  it('finds nothing for an unknown id', async () => {
    expect(await findUserById(getTestDb(), '00000000-0000-4000-8000-000000000000')).toBeUndefined();
  });
});

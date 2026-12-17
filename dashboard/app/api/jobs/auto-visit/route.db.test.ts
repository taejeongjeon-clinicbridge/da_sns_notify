import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  auditOf, findReservation, insertReservation, lockDueVisits, lockReservation, updateReservation,
  type NewReservation,
} from '@/db/repos/reservations';
import { shouldAutoVisit } from '@/domain/reservation-status';
import { STATUSES } from '@/domain/schemas/reservation';
import { runAutoVisit } from '@/server/auto-visit';
import { changeStatusHandler } from '@/server/handlers/reservation-changes';
import { EMPTY_SEGMENT, type Ctx } from '@/server/http';
import { makeCtx, TEST_NOW } from '@/test/ctx';
import { openCuttingDb, openRaceDb, raceBehindLock } from '@/test/db-race';
import { FIELDS, ITEM, newReservation, rid } from '@/test/reservation-sample';
import { POST } from './route';

const DUE_DAY = '2026-12-15';
const TODAY = '2026-12-16';
const FUTURE_DAY = '2026-12-17';
const SECRET = 'local-job-secret';

async function seedConfirmed(ctx: Ctx, number = 1, fields: Partial<NewReservation> = {}) {
  const id = rid(number);
  await insertReservation(ctx.db, newReservation(ctx.identity.userId, {
    id, confirmedAt: '2026-12-15T05:00:00.000Z', visitDate: DUE_DAY, ...fields,
  }));
  await updateReservation(ctx.db, id, { status: 'confirmed', everConfirmed: true }, {
    userId: ctx.identity.userId, at: ctx.now,
  });
  return id;
}

function request(secret: string) {
  return new Request('http://localhost:3000/api/jobs/auto-visit', {
    method: 'POST', headers: { 'x-job-secret': secret }, body: '읽을 필요 없는 본문',
  });
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe('POST /api/jobs/auto-visit', () => {
  it('1. 비밀값이 맞을 때만 방문완료로 바꾸고 시스템 변경 기록을 남긴다', async () => {
    vi.stubEnv('JOB_SECRET', SECRET);
    const logs = vi.spyOn(console, 'log').mockImplementation(() => {});
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    const ctx = await makeCtx({ now: new Date('2026-12-15T05:00:00.000Z') });
    const id = await seedConfirmed(ctx, 1, { items: [ITEM], amount: 300_000 });
    const before = (await findReservation(ctx.db, id))!;

    const denied = await POST(request('wrong-secret'), EMPTY_SEGMENT);
    expect(denied.status).toBe(401);
    expect(await denied.json()).toMatchObject({ error: { code: 'UNAUTHENTICATED' } });
    expect(await findReservation(ctx.db, id)).toEqual(before);
    expect(await auditOf(ctx.db, id)).toEqual([]);

    const accepted = await POST(request(SECRET), EMPTY_SEGMENT);
    expect(accepted.status).toBe(200);
    expect(await accepted.json()).toEqual({ changed: 1 });
    const after = (await findReservation(ctx.db, id))!;
    expect(after.updatedAt).not.toBe(before.updatedAt);
    expect(after).toEqual({
      ...before, status: 'visited', autoVisited: true, everConfirmed: true, everVisited: true,
      updatedAt: after.updatedAt,
    });
    expect(after.amount).toBe(300_000);
    expect(await ctx.db.selectFrom('reservations').select('updated_by').where('id', '=', id)
      .executeTakeFirstOrThrow()).toEqual({ updated_by: null });
    expect(await auditOf(ctx.db, id)).toEqual([{
      at: after.updatedAt, actorName: null, actorKind: 'auto', origin: 'system', action: 'status_changed',
      changes: { status: { old: 'confirmed', new: 'visited' } },
    }]);
    const entries = logs.mock.calls.map(([line]) => JSON.parse(line));
    expect(entries).toContainEqual({ level: 'info', time: expect.any(String), code: 'AUTO_VISIT_DONE', count: 1 });
    expect(entries).toHaveLength(3);
    expect(errors).not.toHaveBeenCalled();
    for (const privateValue of [SECRET, 'wrong-secret', FIELDS.name, FIELDS.phone, FIELDS.birthDate, FIELDS.concerns]) {
      expect(JSON.stringify(entries)).not.toContain(privateValue);
    }
  });

  it('2. 한국 시간으로 방문일 다음 날 자정부터 바꾼다', async () => {
    const ctx = await makeCtx();
    const { db } = ctx;
    await seedConfirmed(ctx, 1, { visitDate: TODAY });
    expect(await runAutoVisit({ db, now: new Date('2026-12-16T14:59:59.999Z') })).toEqual({ changed: 0 });
    expect(await runAutoVisit({ db, now: new Date('2026-12-16T15:00:00.000Z') })).toEqual({ changed: 1 });
  });

  it('3. 잠그는 예약은 상태와 방문일에 따른 자동 방문완료 조건과 같다', async () => {
    const ctx = await makeCtx();
    const states = [];
    for (const status of STATUSES) {
      for (const visitDate of [DUE_DAY, TODAY, FUTURE_DAY, null]) {
        if (status === 'visited' && visitDate === null) continue;
        const id = rid(states.length + 1);
        await insertReservation(ctx.db, newReservation(ctx.identity.userId, {
          id, visitDate, confirmedAt: '2026-12-15T05:00:00.000Z',
        }));
        await updateReservation(ctx.db, id, { status }, { userId: ctx.identity.userId, at: ctx.now });
        states.push({ id, status, visitDate });
      }
    }
    expect(states).toHaveLength(15);
    const expected = states.filter((state) => shouldAutoVisit(state, TODAY)).map(({ id }) => id);
    const locked = await ctx.db.transaction().execute((trx) => lockDueVisits(trx, TODAY, 100));
    expect(locked.map(({ id }) => id)).toEqual(expected);
    expect(locked).toHaveLength(1);
  });

  it('4. 다시 불러도 기록을 더하지 않고 사람이 노쇼로 취소한 예약도 그대로 둔다', async () => {
    const ctx = await makeCtx();
    const id = await seedConfirmed(ctx);
    const job = { db: ctx.db, now: TEST_NOW };
    expect(await runAutoVisit(job)).toEqual({ changed: 1 });
    expect(await runAutoVisit(job)).toEqual({ changed: 0 });
    expect(await auditOf(ctx.db, id)).toHaveLength(1);

    await changeStatusHandler(ctx, { id, to: 'cancelled', cancelReason: 'no_show' });
    expect(await runAutoVisit(job)).toEqual({ changed: 0 });
    expect(await findReservation(ctx.db, id)).toMatchObject({
      status: 'cancelled', cancelReason: 'no_show', autoVisited: false, everVisited: true,
    });
    expect(await auditOf(ctx.db, id)).toHaveLength(2);
  });

  it('5. 두 작업이 같은 행을 기다려도 예약마다 한 번만 바꾼다', async () => {
    const ctx = await makeCtx();
    const ids = await Promise.all([1, 2, 3].map((n) => seedConfirmed(ctx, n)));
    const db = await openRaceDb();
    try {
      const results = await raceBehindLock(
        (trx) => lockReservation(trx, ids[0]!),
        () => [runAutoVisit({ db, now: TEST_NOW }), runAutoVisit({ db, now: TEST_NOW })],
      );
      const counts = results.map((result) => {
        if (result.status === 'rejected') throw result.reason;
        return result.value.changed;
      });
      expect(counts.sort()).toEqual([0, 3]);
      for (const id of ids) expect(await auditOf(ctx.db, id)).toHaveLength(1);
    } finally {
      await db.destroy();
    }
  });

  it('6. 사람이 먼저 저장한 취소와 방문일 변경을 작업에 반영한다', async () => {
    const ctx = await makeCtx();
    const [cancelled, postponed, due] = await Promise.all([
      seedConfirmed(ctx, 1), seedConfirmed(ctx, 2), seedConfirmed(ctx, 3),
    ]);
    const db = await openRaceDb();
    const by = { userId: ctx.identity.userId, at: TEST_NOW };
    try {
      const results = await raceBehindLock(
        async (trx) => {
          await lockReservation(trx, cancelled);
          await lockReservation(trx, postponed);
          await updateReservation(trx, cancelled, { status: 'cancelled', cancelReason: 'no_show' }, by);
          await updateReservation(trx, postponed, {
            visitDate: '2026-12-20', confirmedAt: '2026-12-20T05:00:00.000Z',
          }, by);
        },
        () => [runAutoVisit({ db, now: TEST_NOW })],
        'commit',
      );
      expect(results).toEqual([{ status: 'fulfilled', value: { changed: 1 } }]);
      expect(await findReservation(ctx.db, cancelled)).toMatchObject({ status: 'cancelled' });
      expect(await findReservation(ctx.db, postponed)).toMatchObject({ status: 'confirmed', visitDate: '2026-12-20' });
      expect(await findReservation(ctx.db, due)).toMatchObject({ status: 'visited' });
    } finally {
      await db.destroy();
    }
  });

  it('7. 둘째 묶음이 실패해도 첫 50건은 저장되고 다시 부르면 나머지를 바꾼다', async () => {
    const ctx = await makeCtx();
    for (let n = 1; n <= 51; n += 1) await seedConfirmed(ctx, n);
    const db = await openRaceDb({ statementMs: 200, queryMs: 1000 });
    try {
      await ctx.db.transaction().execute(async (trx) => {
        await lockReservation(trx, rid(51));
        await expect(runAutoVisit({ db, now: TEST_NOW })).rejects.toBeInstanceOf(Error);
        const visited = await ctx.db.selectFrom('reservations').select('id').where('status', '=', 'visited')
          .orderBy('id').execute();
        expect(visited).toEqual(Array.from({ length: 50 }, (_, i) => ({ id: rid(i + 1) })));
        expect(await findReservation(ctx.db, rid(51))).toMatchObject({ status: 'confirmed' });
      });
    } finally {
      await db.destroy();
    }
    expect(await runAutoVisit({ db: ctx.db, now: TEST_NOW })).toEqual({ changed: 1 });
    expect(await auditOf(ctx.db, rid(51))).toHaveLength(1);
  });

  it('8. 기록을 쓰다 연결이 끊기면 예약도 되돌리고 다시 불러 한 번만 바꾼다', async () => {
    const ctx = await makeCtx();
    const id = await seedConfirmed(ctx);
    const before = await findReservation(ctx.db, id);
    const cut = await openCuttingDb('insert into "reservation_audit"');
    try {
      await expect(runAutoVisit({ db: cut.db, now: TEST_NOW })).rejects.toBeInstanceOf(Error);
    } finally {
      await cut.close();
    }

    expect(await findReservation(ctx.db, id)).toEqual(before);
    expect(await auditOf(ctx.db, id)).toEqual([]);
    expect(await runAutoVisit({ db: ctx.db, now: TEST_NOW })).toEqual({ changed: 1 });
    expect(await auditOf(ctx.db, id)).toHaveLength(1);
  });
});

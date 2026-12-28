import { sql, type Updateable } from 'kysely';
import { beforeEach, describe, expect, it } from 'vitest';
import { makeCtx } from '../../test/ctx';
import { openRaceDb, raceBehindLock } from '../../test/db-race';
import { ITEM, newReservation, rid } from '../../test/reservation-sample';
import { getTestDb } from '../../test/setup-db';
import type { ReservationsTable } from '../types';
import { addAudit, auditOf, deleteReservation, findByThread, findReservation, insertReservation, lockReservation, updateReservation } from './reservations';

const AT = new Date('2026-12-17T05:00:00.000Z');
const CONFIRMED_AT = '2026-12-21T16:00:00.000Z';

describe('예약 저장소', () => {
  let me: string;

  beforeEach(async () => {
    me = (await makeCtx({ name: 'Kim' })).identity.userId;
  });

  it('1. 같은 ID는 처음 한 번만 넣고 넣은 값과 시술 열쇠 순서를 읽는다', async () => {
    const db = getTestDb();
    const row = newReservation(me, {
      items: [ITEM], amount: 300_000, confirmedAt: CONFIRMED_AT, visitDate: '2026-12-22',
    });
    expect(await insertReservation(db, row)).toBe(true);
    expect(await insertReservation(db, { ...row, name: 'OTHER NAME' })).toBe(false);
    const saved = await findReservation(db, row.id);
    expect(saved).toEqual({
      nameKo: '', visitKind: '', budget: '', treatmentHistory: '', companion: '',
      ...row, status: 'reviewing', cancelReason: null, autoVisited: false, everConfirmed: false,
      everVisited: false, needsCheck: false, bookingDate: '2026-12-22', createdBy: { id: me, name: 'Kim' },
      updatedAt: row.registeredAt,
    });
    expect(JSON.stringify(saved?.items)).toBe(JSON.stringify(row.items));
    expect(await findReservation(db, rid(999))).toBeUndefined();
  });

  it('2. 표는 아홉 가지 잘못된 값을 막고 웹 예약과 전화번호 숫자를 저장한다', async () => {
    const db = getTestDb();
    await insertReservation(db, newReservation(me));
    const invalid: Updateable<ReservationsTable>[] = [
      { status: 'confirmed' },
      { status: 'visited' },
      { cancel_reason: 'other' },
      { amount: 0 },
      { items: JSON.stringify([ITEM]) },
      { thread_id: null },
      { preferred3_at: AT },
      { name: '   ' },
    ];
    for (const patch of invalid) {
      await expect(db.updateTable('reservations').set(patch).where('id', '=', rid(1)).execute())
        .rejects.toMatchObject({ code: '23514' });
    }
    await expect(sql`update reservations set channel = 'messenger' where id = ${rid(1)}`.execute(db))
      .rejects.toMatchObject({ code: '23514' });
    expect(await insertReservation(db, newReservation(me, {
      id: rid(2), source: 'web', assetId: null, threadId: null,
    }))).toBe(true);
    const row = await db.selectFrom('reservations').select('phone_digits').where('id', '=', rid(2)).executeTakeFirstOrThrow();
    expect(row.phone_digits).toBe('14155550132');
  });

  it('3. 같은 대화의 예약만 최신 등록과 ID 순서로 읽고 취소도 포함한다', async () => {
    const db = getTestDb();
    await insertReservation(db, newReservation(me, { registeredAt: '2026-12-15T05:00:00.000Z', registeredDate: '2026-12-15' }));
    await insertReservation(db, newReservation(me, { id: rid(2) }));
    await insertReservation(db, newReservation(me, { id: rid(3) }));
    await insertReservation(db, newReservation(me, { id: rid(4), assetId: '456' }));
    await insertReservation(db, newReservation(me, { id: rid(5), threadId: 't-2' }));
    const ids = [rid(3), rid(2), rid(1)];
    expect((await findByThread(db, '123', 't-1')).map(({ id }) => id)).toEqual(ids);
    await db.transaction().execute(async (trx) => {
      await lockReservation(trx, rid(2));
      await updateReservation(trx, rid(2), { status: 'cancelled' }, { userId: me, at: AT });
    });
    const cancelled = await findByThread(db, '123', 't-1');
    expect(cancelled.map(({ id }) => id)).toEqual(ids);
    expect(cancelled[1]?.status).toBe('cancelled');
  });

  it('4. 보낸 항목만 고치고 수정 시각과 수정자를 기록한다', async () => {
    const db = getTestDb();
    const editor = (await makeCtx({ sub: 'sub-2', email: 'editor@clinicbridge.co.kr' })).identity.userId;
    await insertReservation(db, newReservation(me, { confirmedAt: CONFIRMED_AT }));
    const patch = { memo: '메모', confirmedAt: null, items: [ITEM], amount: 300_000 };
    const before = await findReservation(db, rid(1));
    await db.transaction().execute(async (trx) => {
      await lockReservation(trx, rid(1));
      await updateReservation(trx, rid(1), patch, { userId: editor, at: AT });
    });
    expect(await findReservation(db, rid(1))).toEqual({
      ...before, ...patch, bookingDate: '2026-12-20', updatedAt: AT.toISOString(),
    });
    const row = await db.selectFrom('reservations').select('updated_by').where('id', '=', rid(1)).executeTakeFirstOrThrow();
    expect(row.updated_by).toBe(editor);
  });

  it('5. 변경 기록은 넣은 순서로 읽고 예약을 지울 때 그 기록만 지운다', async () => {
    const db = getTestDb();
    const user = { actorKind: 'user', origin: 'inbox', action: 'created', changes: {} } as const;
    const auto = { actorKind: 'auto', origin: 'system', action: 'status_changed', changes: { status: { old: 'confirmed', new: 'visited' } } } as const;
    const edit = { ...user, action: 'fields_changed' } as const;
    const earlier = new Date('2026-12-16T05:00:00.000Z');
    await db.transaction().execute(async (trx) => {
      await insertReservation(trx, newReservation(me));
      await addAudit(trx, rid(1), [user, auto], { userId: me, at: AT });
      await addAudit(trx, rid(1), [edit], { userId: me, at: earlier });
      await addAudit(trx, rid(1), [], { userId: me, at: AT });
      await insertReservation(trx, newReservation(me, { id: rid(2) }));
      await addAudit(trx, rid(2), [user], { userId: me, at: AT });
    });
    expect(await auditOf(db, rid(1))).toEqual([
      { ...user, at: AT.toISOString(), actorName: 'Kim' },
      { ...auto, at: AT.toISOString(), actorName: null },
      { ...edit, at: earlier.toISOString(), actorName: 'Kim' },
    ]);
    for (const badActor of [{ actor_kind: 'user', actor_id: null }, { actor_kind: 'auto', actor_id: me }] as const) {
      await expect(db.insertInto('reservation_audit').values({
        ...badActor, reservation_id: rid(1), at: AT, origin: 'system', action: 'created', changes: '{}',
      }).execute()).rejects.toMatchObject({ code: '23514' });
    }
    await db.transaction().execute(async (trx) => {
      await lockReservation(trx, rid(1));
      await deleteReservation(trx, rid(1));
    });
    expect(await findReservation(db, rid(1))).toBeUndefined();
    expect(await auditOf(db, rid(1))).toEqual([]);
    expect(await auditOf(db, rid(2))).toEqual([{ ...user, at: AT.toISOString(), actorName: 'Kim' }]);
  });

  it('6. 같은 행을 잠가 읽고 고친 두 요청의 메모가 모두 남는다', async () => {
    await insertReservation(getTestDb(), newReservation(me));
    const db = await openRaceDb();
    try {
      const runs = await raceBehindLock(
        (trx) => trx.selectFrom('reservations').select('id').where('id', '=', rid(1)).forUpdate().execute(),
        () => ['a', 'b'].map((letter) => db.transaction().execute(async (trx) => {
          const row = await lockReservation(trx, rid(1));
          await updateReservation(trx, rid(1), { memo: row!.memo + letter }, { userId: me, at: AT });
        })),
      );
      expect(runs).toEqual([{ status: 'fulfilled', value: undefined }, { status: 'fulfilled', value: undefined }]);
      expect(['ab', 'ba']).toContain((await findReservation(db, rid(1)))?.memo);
    } finally {
      await db.destroy();
    }
  });

  it.each([
    [7, '서버 시간 제한', { statementMs: 100, queryMs: 2000 }, false],
    [8, '접속 쪽 시간 제한', { statementMs: 400, queryMs: 100 }, false],
    [9, '서버의 접속 종료', undefined, true],
  ] as const)('%i. %s 뒤 변경이 되돌아가고 접속을 다시 쓸 수 있다', async (_n, _label, limits, terminate) => {
    const db = await openRaceDb(limits);
    const other = getTestDb();
    await insertReservation(other, newReservation(me));
    try {
      const interrupted = db.transaction().execute(async (trx) => {
        await lockReservation(trx, rid(1));
        await updateReservation(trx, rid(1), { memo: '되돌릴 내용' }, { userId: me, at: AT });
        if (terminate) {
          const { rows: [row] } = await sql<{ pid: number }>`select pg_backend_pid() as pid`.execute(trx);
          await sql`select pg_terminate_backend(${row!.pid})`.execute(other);
          await new Promise((resolve) => setTimeout(resolve, 50));
          await sql`select 1`.execute(trx);
        } else {
          await sql`select pg_sleep(1)`.execute(trx);
        }
      });
      await expect(interrupted).rejects.toBeInstanceOf(Error);
      await expect(interrupted).rejects.not.toHaveProperty('code');
      await other.transaction().execute(async (trx) => {
        const row = await lockReservation(trx, rid(1));
        expect(row?.memo).toBe('');
        await updateReservation(trx, rid(1), { memo: '다른 접속의 변경' }, { userId: me, at: AT });
      });
      const next = await Promise.all(Array.from({ length: 5 }, () => findReservation(db, rid(1))));
      expect(next.map((row) => row?.memo)).toEqual(Array(5).fill('다른 접속의 변경'));
    } finally {
      await db.destroy();
    }
  });
});

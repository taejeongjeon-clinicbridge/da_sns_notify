import { Kysely } from 'kysely';
import { expect, it } from 'vitest';
import { patchReservationSchema } from '../../domain/schemas/reservation';
import { newReservation, rid } from '../../test/reservation-sample';
import { MemoryDialect } from '../memory-dialect';
import { openMemoryDb } from '../open-memory-db';
import type { Database } from '../types';
import { adminRows, findReservation, insertReservation, updateReservation } from './reservations';
import { upsertUserBySub } from './users';

it('확인 필요는 꺼진 채로 등록되고 켜고 끈 값이 목록과 상세에 저장된다', async () => {
  const db = new Kysely<Database>({ dialect: new MemoryDialect({ pglite: openMemoryDb }) });
  try {
    const now = new Date('2026-12-16T05:00:00Z');
    const { id: userId } = await upsertUserBySub(db, {
      authSub: 'test', email: 'test@example.com', name: null, role: 'counselor', now,
    });
    await insertReservation(db, newReservation(userId));
    const read = async () => [(await findReservation(db, rid(1)))?.needsCheck, (await adminRows(db))[0].needsCheck];
    expect(await read()).toEqual([false, false]);
    for (const needsCheck of [true, false]) {
      const { id, ...patch } = patchReservationSchema.parse({ id: rid(1), needsCheck });
      await updateReservation(db, id, patch, { userId, at: now });
      expect(await read()).toEqual([needsCheck, needsCheck]);
    }
  } finally {
    await db.destroy();
  }
});

import { Kysely, type Insertable } from 'kysely';
import { expect, it } from 'vitest';
import { MemoryDialect } from '../memory-dialect';
import { openMemoryDb } from '../open-memory-db';
import type { Database, ReservationsTable } from '../types';
import { analyticsRows } from './analytics';
import { upsertUserBySub } from './users';

it('두 날짜 열의 양 끝을 포함하며 분석용 열만 한 행씩 읽는다', async () => {
  const db = new Kysely<Database>({ dialect: new MemoryDialect({ pglite: openMemoryDb }) });
  try {
    const now = new Date('2026-12-16T05:00:00Z');
    const { id: userId } = await upsertUserBySub(db, {
      authSub: 'test', email: 'test@example.com', name: null, role: 'counselor', now,
    });
    const rows: Insertable<ReservationsTable>[] = [
      { name: '등록만', registered_date: '2026-12-10', visit_date: null },
      { name: '방문만', registered_date: '2026-12-09', visit_date: '2026-12-16' },
      { name: '양쪽', registered_date: '2026-12-10', visit_date: '2026-12-16' },
      { name: '바깥', registered_date: '2026-12-09', visit_date: '2026-12-17' },
    ].map((row): Insertable<ReservationsTable> => ({
      ...row, source: 'web', channel: 'wec', registered_at: now, created_by: userId,
      items: '[]', amount: null, cancel_reason: null, raw_text: '비공개',
    }));
    const discount = { name: '할인', qty: 1, unitPrice: -2_000, custom: true, eventMonth: null, priceItemId: null };
    const free = { ...discount, name: '무료', unitPrice: 0 };
    const [registered, visited, both] = await db.insertInto('reservations').values([
      rows[0],
      { ...rows[1], status: 'visited', amount: -2_000, items: JSON.stringify([discount]), ever_confirmed: true, ever_visited: true },
      { ...rows[2], amount: 0, items: JSON.stringify([free]) },
      rows[3],
    ]).returning('id').execute();

    const selected = await analyticsRows(db, '2026-12-10', '2026-12-16');
    const byId = new Map(selected.map((row) => [row.id, row]));
    expect(selected).toHaveLength(3);
    expect(byId.get(registered.id)).toEqual({
      id: registered.id, channel: 'wec', status: 'reviewing', registeredDate: '2026-12-10', visitDate: null,
      amount: null, items: [], nationality: '', gender: 'unknown', birthDate: null,
      interpreterRequired: 'unknown', cancelReason: null, everConfirmed: false, everVisited: false,
    });
    expect(byId.get(visited.id)).toMatchObject({
      amount: -2_000, items: [discount], everConfirmed: true, everVisited: true,
    });
    expect(byId.get(both.id)).toMatchObject({ amount: 0, items: [free] });
  } finally {
    await db.destroy();
  }
});

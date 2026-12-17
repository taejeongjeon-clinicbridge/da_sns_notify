import { expect, it } from 'vitest';
import { getTestDb } from '../../test/setup-db';

it('stores common and event prices together and rejects duplicate names within each month', async () => {
  const db = getTestDb();
  const { id: updatedBy } = await db.insertInto('users')
    .values({ auth_sub: 'price-admin', email: 'admin@clinicbridge.co.kr', role: 'admin' })
    .returning('id')
    .executeTakeFirstOrThrow();

  const insertPrice = (eventMonth: string | null) => db.insertInto('price_items')
    .values({ name: '토닝', price: 0, event_month: eventMonth, updated_by: updatedBy })
    .execute();

  await insertPrice(null);
  await insertPrice('2026-12');
  await insertPrice('2027-01');

  const duplicate = { code: '23505', constraint: 'price_items_name_month' };
  await expect(insertPrice(null)).rejects.toMatchObject(duplicate);
  await expect(insertPrice('2026-12')).rejects.toMatchObject(duplicate);
  await expect(insertPrice('2100-01')).rejects.toMatchObject({ code: '23514' });

  expect(await db.selectFrom('price_items').select(['event_month', 'price']).execute()).toEqual(
    expect.arrayContaining([
      { event_month: null, price: 0 },
      { event_month: '2026-12', price: 0 },
      { event_month: '2027-01', price: 0 },
    ]),
  );
});

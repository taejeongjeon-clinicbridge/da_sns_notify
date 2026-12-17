import { sql, type Selectable } from 'kysely';
import type { PriceItem, PriceRow } from '../../domain/schemas/price';
import type { Db } from '../client';
import type { PriceItemsTable } from '../types';

interface PriceEditor {
  userId: string;
  at: Date;
}

function priceValues(item: PriceRow, by: PriceEditor) {
  return {
    name: item.name,
    price: item.price,
    keywords: JSON.stringify(item.keywords),
    event_month: item.eventMonth,
    updated_at: by.at,
    updated_by: by.userId,
  };
}

function toPriceItem(row: Selectable<PriceItemsTable>): PriceItem {
  return {
    id: row.id,
    name: row.name,
    price: row.price,
    keywords: row.keywords,
    eventMonth: row.event_month,
    updatedAt: row.updated_at.toISOString(),
  };
}

export function isDuplicatePriceItem(error: unknown): boolean {
  return error instanceof Error
    && (error as { code?: string }).code === '23505'
    && (error as { constraint?: string }).constraint === 'price_items_name_month';
}

export async function listPriceItems(db: Db): Promise<PriceItem[]> {
  const rows = await db.selectFrom('price_items')
    .selectAll()
    .orderBy('name')
    .orderBy('event_month', (order) => order.nullsFirst())
    .orderBy('id')
    .execute();
  return rows.map(toPriceItem);
}

export async function insertPriceItem(db: Db, item: PriceRow, by: PriceEditor): Promise<PriceItem> {
  const row = await db.insertInto('price_items')
    .values(priceValues(item, by))
    .returningAll()
    .executeTakeFirstOrThrow();
  return toPriceItem(row);
}

export async function insertPriceItems(
  db: Db, items: readonly PriceRow[], by: PriceEditor,
): Promise<Pick<PriceRow, 'name' | 'eventMonth'>[]> {
  if (items.length === 0) return [];
  const rows = await db.insertInto('price_items')
    .values(items.map((item) => priceValues(item, by)))
    .onConflict((conflict) => conflict.expression(sql`name, coalesce(event_month, '')`).doNothing())
    .returning(['name', 'event_month'])
    .execute();
  return rows.map(({ name, event_month }) => ({ name, eventMonth: event_month }));
}

export async function updatePriceItem(
  db: Db, id: string, patch: Partial<PriceRow>, by: PriceEditor,
): Promise<PriceItem | undefined> {
  const row = await db.updateTable('price_items')
    .set({
      name: patch.name,
      price: patch.price,
      keywords: patch.keywords === undefined ? undefined : JSON.stringify(patch.keywords),
      event_month: patch.eventMonth,
      updated_at: by.at,
      updated_by: by.userId,
    })
    .where('id', '=', id)
    .returningAll()
    .executeTakeFirst();
  return row && toPriceItem(row);
}

export async function deletePriceItem(db: Db, id: string): Promise<boolean> {
  const row = await db.deleteFrom('price_items')
    .where('id', '=', id)
    .returning('id')
    .executeTakeFirst();
  return row !== undefined;
}

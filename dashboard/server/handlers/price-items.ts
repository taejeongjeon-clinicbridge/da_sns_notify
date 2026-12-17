import {
  deletePriceItem, insertPriceItem, insertPriceItems, isDuplicatePriceItem, listPriceItems, updatePriceItem,
} from '@/db/repos/price-items';
import { priceKeyOf, priceRowErrorReason } from '@/domain/price-import';
import { matchItems } from '@/domain/price-match';
import { priceRowSchema, type PriceRow } from '@/domain/schemas/price';
import { appError } from '@/server/errors';
import type { Ctx } from '@/server/http';
import { created, noContent } from '@/server/reply';

function handleWriteError(error: unknown): never {
  if (isDuplicatePriceItem(error)) throw appError('DUPLICATE');
  throw error;
}

export async function listPriceItemsHandler({ db }: Ctx) {
  return { items: await listPriceItems(db) };
}

export async function createPriceItemHandler({ db, identity, now }: Ctx, input: PriceRow) {
  const item = await insertPriceItem(db, input, { userId: identity.userId, at: now }).catch(handleWriteError);
  return created({ item });
}

export async function patchPriceItemHandler({ db, identity, now }: Ctx, { id, ...patch }: { id: string } & Partial<PriceRow>) {
  const item = await updatePriceItem(db, id, patch, { userId: identity.userId, at: now }).catch(handleWriteError);
  if (!item) throw appError('NOT_FOUND');
  return { item };
}

export async function deletePriceItemHandler({ db }: Ctx, { id }: { id: string }) {
  if (!(await deletePriceItem(db, id))) throw appError('NOT_FOUND');
  return noContent();
}

export async function bulkPriceItemsHandler({ db, identity, now }: Ctx, { rows }: { rows: unknown[] }) {
  const candidates = new Map<string, { row: PriceRow; index: number }>();
  const skipped: { index: number; reason: 'DUPLICATE' }[] = [];
  const invalid: { index: number; reason: string }[] = [];

  rows.forEach((input, index) => {
    const result = priceRowSchema.safeParse(input);
    if (!result.success) {
      invalid.push({ index, reason: priceRowErrorReason(result.error.issues[0]?.path[0]) });
      return;
    }
    const key = priceKeyOf(result.data);
    if (candidates.has(key)) {
      skipped.push({ index, reason: 'DUPLICATE' });
      return;
    }
    candidates.set(key, { row: result.data, index });
  });

  const inserted = await insertPriceItems(db, [...candidates.values()].map(({ row }) => row), {
    userId: identity.userId,
    at: now,
  });
  for (const item of inserted) candidates.delete(priceKeyOf(item));
  for (const { index } of candidates.values()) skipped.push({ index, reason: 'DUPLICATE' });
  skipped.sort((left, right) => left.index - right.index);

  return { inserted: inserted.length, skipped, invalid };
}

export async function matchPriceItemsHandler(
  { db }: Ctx, { concerns, bookingMonth }: { concerns: string; bookingMonth: string },
) {
  if (!concerns.trim()) return { items: [] };
  return { items: matchItems(concerns, await listPriceItems(db), bookingMonth) };
}

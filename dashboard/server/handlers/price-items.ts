import {
  deletePriceItem, insertPriceItem, isDuplicatePriceItem, listPriceItems, updatePriceItem,
} from '@/db/repos/price-items';
import type { PriceRow } from '@/domain/schemas/price';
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

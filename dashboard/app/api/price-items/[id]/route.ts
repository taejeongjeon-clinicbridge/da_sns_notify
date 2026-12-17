import { priceIdSchema, pricePatchSchema } from '@/domain/schemas/price';
import { deletePriceItemHandler, patchPriceItemHandler } from '@/server/handlers/price-items';
import { route } from '@/server/http';

export const PATCH = route('admin', pricePatchSchema.safeExtend(priceIdSchema.shape), patchPriceItemHandler);
export const DELETE = route('admin', priceIdSchema, deletePriceItemHandler);

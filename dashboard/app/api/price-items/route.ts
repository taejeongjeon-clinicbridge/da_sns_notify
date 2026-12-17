import { priceRowSchema } from '@/domain/schemas/price';
import { createPriceItemHandler, listPriceItemsHandler } from '@/server/handlers/price-items';
import { route } from '@/server/http';

export const GET = route('counselor', null, listPriceItemsHandler);
export const POST = route('admin', priceRowSchema, createPriceItemHandler);

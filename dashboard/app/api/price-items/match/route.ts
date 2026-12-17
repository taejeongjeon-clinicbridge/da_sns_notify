import { priceMatchSchema } from '@/domain/schemas/price';
import { matchPriceItemsHandler } from '@/server/handlers/price-items';
import { route } from '@/server/http';

export const POST = route('counselor', priceMatchSchema, matchPriceItemsHandler);

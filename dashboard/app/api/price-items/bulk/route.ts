import { priceBulkSchema } from '@/domain/schemas/price';
import { bulkPriceItemsHandler } from '@/server/handlers/price-items';
import { route } from '@/server/http';

export const POST = route('admin', priceBulkSchema, bulkPriceItemsHandler);

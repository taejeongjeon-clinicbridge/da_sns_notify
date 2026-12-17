import { parsePriceFileHandler, priceFileSchema, readPriceFileBody } from '@/server/handlers/price-file';
import { route } from '@/server/http';

export const POST = route('admin', priceFileSchema, parsePriceFileHandler, { readBody: readPriceFileBody });

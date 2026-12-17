import { putItemsSchema } from '@/domain/schemas/reservation';
import { putItemsHandler } from '@/server/handlers/reservation-changes';
import { route } from '@/server/http';

export const PUT = route('counselor', putItemsSchema, putItemsHandler);

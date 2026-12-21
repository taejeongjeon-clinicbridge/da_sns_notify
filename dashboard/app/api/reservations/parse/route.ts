import { parseFormSchema } from '@/domain/schemas/reservation';
import { parseHandler } from '@/server/handlers/reservation-parse';
import { route } from '@/server/http';

export const maxDuration = 75;
export const POST = route('counselor', parseFormSchema, parseHandler);

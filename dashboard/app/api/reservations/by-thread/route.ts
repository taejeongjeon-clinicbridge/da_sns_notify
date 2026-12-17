import { byThreadQuerySchema } from '@/domain/schemas/reservation';
import { threadReservationsHandler } from '@/server/handlers/reservations';
import { route } from '@/server/http';

export const GET = route('counselor', byThreadQuerySchema, threadReservationsHandler);

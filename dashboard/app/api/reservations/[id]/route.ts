import { reservationIdSchema } from '@/domain/schemas/reservation';
import { reservationHandler } from '@/server/handlers/reservations';
import { route } from '@/server/http';

export const GET = route('counselor', reservationIdSchema, reservationHandler);

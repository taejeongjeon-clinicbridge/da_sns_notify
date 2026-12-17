import { createReservationSchema } from '@/domain/schemas/reservation';
import { createReservationHandler } from '@/server/handlers/reservations';
import { route } from '@/server/http';

export const POST = route('counselor', createReservationSchema, createReservationHandler);

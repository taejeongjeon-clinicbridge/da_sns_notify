import { patchReservationSchema, reservationIdSchema } from '@/domain/schemas/reservation';
import { deleteReservationHandler, patchReservationHandler } from '@/server/handlers/reservation-changes';
import { reservationHandler } from '@/server/handlers/reservations';
import { route } from '@/server/http';

export const GET = route('counselor', reservationIdSchema, reservationHandler);
export const PATCH = route('counselor', patchReservationSchema, patchReservationHandler);
export const DELETE = route('admin', reservationIdSchema, deleteReservationHandler);

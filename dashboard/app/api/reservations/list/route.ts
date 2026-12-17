import { reservationAdminListSchema } from '@/domain/schemas/reservation-admin';
import { reservationAdminListHandler } from '@/server/handlers/reservation-admin';
import { route } from '@/server/http';

export const POST = route('counselor', reservationAdminListSchema, reservationAdminListHandler);

import { reservationAdminSummarySchema } from '@/domain/schemas/reservation-admin';
import { reservationAdminSummaryHandler } from '@/server/handlers/reservation-admin';
import { route } from '@/server/http';

export const GET = route('counselor', reservationAdminSummarySchema, reservationAdminSummaryHandler);

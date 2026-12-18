import { z } from 'zod';
import { createReservationSchema } from '@/domain/schemas/reservation';
import { createBatchHandler } from '@/server/handlers/reservations';
import { route } from '@/server/http';

const batch = z.strictObject({
  reservations: z.array(createReservationSchema).min(2).max(20),
}).refine(({ reservations }) =>
  new Set(reservations.map(r => r.id.toLowerCase())).size === reservations.length,
  { error: '예약 번호가 중복되었습니다.' });

export const POST = route('counselor', batch, createBatchHandler);

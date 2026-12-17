import { z } from 'zod';
import { changeStatusSchema, reservationIdSchema } from '@/domain/schemas/reservation';
import { changeStatusHandler } from '@/server/handlers/reservation-changes';
import { route } from '@/server/http';

// route()가 본문과 경로의 값을 합친 뒤 검증한다.
const [reviewing, confirmed, visited, cancelled] = changeStatusSchema.options;
const statusInput = z.discriminatedUnion('to', [
  reviewing.extend(reservationIdSchema.shape),
  confirmed.extend(reservationIdSchema.shape),
  visited.extend(reservationIdSchema.shape),
  cancelled.extend(reservationIdSchema.shape),
]);

export const POST = route('counselor', statusInput, changeStatusHandler);

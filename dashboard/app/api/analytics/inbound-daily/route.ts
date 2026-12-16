import { inboundDailyQuerySchema } from '@/domain/schemas/analytics';
import { inboundDailyHandler } from '@/server/handlers/analytics';
import { route } from '@/server/http';

export const GET = route('counselor', inboundDailyQuerySchema, inboundDailyHandler);

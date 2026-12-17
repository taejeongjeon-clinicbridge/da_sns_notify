import { analyticsQuerySchema } from '@/domain/schemas/analytics';
import { analyticsHandler } from '@/server/handlers/analytics';
import { route } from '@/server/http';

export const GET = route('counselor', analyticsQuerySchema, analyticsHandler);

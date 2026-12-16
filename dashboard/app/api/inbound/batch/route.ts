import { inboundBatchSchema } from '@/domain/schemas/inbound';
import { inboundBatchHandler } from '@/server/handlers/inbound';
import { route } from '@/server/http';

export const POST = route('counselor', inboundBatchSchema, inboundBatchHandler);

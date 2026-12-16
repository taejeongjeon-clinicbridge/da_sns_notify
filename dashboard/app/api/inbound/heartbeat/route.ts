import { heartbeatSchema } from '@/domain/schemas/inbound';
import { heartbeatHandler } from '@/server/handlers/inbound';
import { route } from '@/server/http';

export const POST = route('counselor', heartbeatSchema, heartbeatHandler);

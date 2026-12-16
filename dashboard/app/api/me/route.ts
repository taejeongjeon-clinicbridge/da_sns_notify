import { meHandler } from '@/server/handlers/me';
import { route } from '@/server/http';

export const GET = route('counselor', null, meHandler);

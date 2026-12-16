import { extAuth } from '@/server/auth-ext';
import { publicRoute } from '@/server/http';

export const POST = publicRoute(extAuth.refresh);

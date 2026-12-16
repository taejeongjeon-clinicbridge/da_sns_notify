import { extAuth } from '@/server/auth-ext';
import { publicRoute } from '@/server/http';

export const GET = publicRoute(extAuth.start);
export const POST = publicRoute(extAuth.startLocalSubmit);

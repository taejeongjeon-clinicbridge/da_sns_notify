import { webAuth } from '@/server/auth-web';
import { publicRoute } from '@/server/http';

export const GET = publicRoute(webAuth.callback);

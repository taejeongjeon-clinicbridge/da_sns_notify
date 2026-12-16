import { webAuth } from '@/server/auth-web';
import { publicRoute } from '@/server/http';

export const POST = publicRoute(webAuth.devLogin);

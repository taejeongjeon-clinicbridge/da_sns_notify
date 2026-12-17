import { autoVisitRoute } from '@/server/auto-visit';
import { publicRoute } from '@/server/http';

export const POST = publicRoute(autoVisitRoute);

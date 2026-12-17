import { autoVisitRoute } from '@/server/auto-visit';
import { publicRoute } from '@/server/http';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;
export const GET = publicRoute(autoVisitRoute);
export const POST = publicRoute(autoVisitRoute);

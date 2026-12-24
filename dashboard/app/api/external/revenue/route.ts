import { externalRevenueRoute } from '@/server/external-revenue';
import { publicRoute } from '@/server/http';

export const dynamic = 'force-dynamic';
export const GET = publicRoute(externalRevenueRoute);

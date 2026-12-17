import type { Metadata } from 'next';
import { AnalyticsView } from '@/components/analytics/analytics-view';
import { kstDateOf } from '@/domain/kst';

export const metadata: Metadata = { title: '분석' };

export default function AnalyticsPage() {
  return <AnalyticsView today={kstDateOf(new Date())} />;
}

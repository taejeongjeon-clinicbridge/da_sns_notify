import type { Metadata } from 'next';
import { InboundDaily } from '@/components/inbound-daily';

export const metadata: Metadata = { title: '분석' };

export default function AnalyticsPage() {
  return (
    <>
      <h1 className="text-xl font-semibold">분석</h1>
      <h2 id="inbound-daily" className="mt-6 text-lg font-semibold">날짜별 인입</h2>
      <p className="mb-4 mt-1 break-keep text-sm text-muted-foreground">
        한 고객은 하루 1건. 같은 고객이 다음 날 다시 문의하면 그날 또 1건. 이름 미확인은 통합에 넣지 않습니다.
      </p>
      <InboundDaily />
    </>
  );
}

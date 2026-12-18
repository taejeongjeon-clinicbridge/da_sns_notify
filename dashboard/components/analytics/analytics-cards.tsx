import { useId, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import type { AnalyticsBasis, AnalyticsRange, AnalyticsResponse } from '@/domain/metrics';

const COUNT = new Intl.NumberFormat('ko-KR');
const RATIO = new Intl.NumberFormat('ko-KR', { style: 'percent', maximumFractionDigits: 1 });
const CHANGE = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 1, signDisplay: 'exceptZero' });
const EMPTY = '–';

export const formatCount = (value: number) => COUNT.format(value);
export const formatWon = (value: string | null) => value === null ? EMPTY : `${COUNT.format(BigInt(value))}원`;
export const formatRatio = (value: number | null) => value === null ? EMPTY : RATIO.format(value);
export const ANALYTICS_BASIS_LABELS = { registered: '등록일', visit: '방문일' } as const;

const formatCases = (value: number) => `${formatCount(value)}건`;

function Comparison<T>({ label, delta, range, format }: {
  label: string;
  delta: { kind: 'percent' | 'percentagePoint'; value: number; previousValue: T } | null;
  range: AnalyticsRange | null;
  format: (value: T) => string;
}) {
  const id = useId();
  if (!delta || !range) return null;

  const value = `${CHANGE.format(delta.value)}${delta.kind === 'percentagePoint' ? '%p' : '%'}`;
  return (
    <span className="group relative inline-flex self-start">
      <button type="button" aria-label={`${label} 전기 대비 ${value}`} aria-describedby={id}
        className="rounded border bg-background px-1.5 py-0.5 text-xs tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        {value}
      </button>
      <span role="tooltip" id={id}
        className="pointer-events-none invisible absolute left-0 top-full z-10 w-max max-w-[15rem] rounded-md border bg-popover px-2 py-1 text-xs text-popover-foreground shadow-sm group-hover:visible group-focus-within:visible">
        전기 {range.from} ~ {range.to} · {format(delta.previousValue)}
      </span>
    </span>
  );
}

function Card({ label, value, caption, help, comparison }: {
  label: string;
  value: string;
  caption: string;
  help?: ReactNode;
  comparison?: ReactNode;
}) {
  return (
    <article aria-label={label} className="min-w-0 rounded-lg border bg-card p-3">
      <h3 className="text-sm font-medium">{label}</h3>
      <div className="my-1 flex flex-wrap items-center gap-x-2 gap-y-1">
        <p className="break-all text-xl font-semibold tabular-nums">{value}</p>
        {comparison}
      </div>
      <p className="text-xs leading-5 text-muted-foreground">{caption}</p>
      {help}
    </article>
  );
}

export function AnalyticsCards({ data, basis, showChannels }: {
  data: Pick<AnalyticsResponse, 'cards' | 'deltas' | 'notices' | 'previousRange'>;
  basis: AnalyticsBasis;
  showChannels: boolean;
}) {
  const { cards, deltas, notices, previousRange } = data;
  const byVisit = basis === 'visit';
  const [showHelp, setShowHelp] = useState(false);
  const helpId = useId();
  const lines = [
    { label: '이름 미확인 인입', value: formatCases(notices.unnamed), detail: ' (인입 합계에서 제외)', warning: notices.unnamed },
    { label: '매출 미입력 방문', value: formatCases(notices.visitsWithoutAmount), detail: '', warning: notices.visitsWithoutAmount },
    { label: '아직 방문 전인 예약', value: formatCases(notices.pendingVisits), detail: ' (이 기간 등록분)', warning: 0 },
    { label: '감지 4시간 미만인 날', value: `${formatCount(notices.lowDetectionDays)}일`, detail: '', warning: notices.lowDetectionDays },
  ];

  return (
    <>
      <div className="grid gap-3 xl:grid-cols-[4fr_3fr]">
        <section aria-label="문의·전환" className="rounded-xl border bg-muted/50 p-3">
          <div className="mb-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
            <h2 className="text-sm font-semibold text-foreground">문의·전환</h2>
            <p>인입은 문의한 날, 예약은 등록한 날 기준입니다.</p>
          </div>
          <div className="grid gap-2 sm:grid-cols-2 2xl:grid-cols-4">
            <Card label="인입" value={formatCases(cards.inbound)}
              caption={showChannels ? `인스타그램 ${formatCount(cards.instagram)} · 왓츠앱 ${formatCount(cards.whatsapp)}` : '하루에 이름별 1건'}
              comparison={<Comparison label="인입" delta={deltas.inbound} range={previousRange} format={formatCases} />}
              help={
                <>
                  <Button type="button" size="sm" variant="ghost" className="mt-1 h-auto px-1 py-0.5 text-xs"
                    aria-expanded={showHelp} aria-controls={helpId} onClick={() => setShowHelp(!showHelp)}>인입 집계 도움말</Button>
                  <p id={helpId} hidden={!showHelp} className="mt-1 text-xs leading-5 text-muted-foreground">
                    계정·채널·날짜별로 같은 이름을 1건으로 셉니다. 동명이인은 1건으로 합쳐지며,
                    같은 날 이름을 바꾸면 2건으로 셉니다. 이름 미확인 인입은 합계에서 제외합니다.
                  </p>
                </>
              } />
            <Card label="예약 등록" value={formatCases(cards.registered)} caption="취소 포함"
              comparison={<Comparison label="예약 등록" delta={deltas.registered} range={previousRange} format={formatCases} />} />
            <Card label="인입 대비 예약률" value={formatRatio(cards.bookingRate)} caption="예약 등록 ÷ 인입"
              comparison={<Comparison label="인입 대비 예약률" delta={deltas.bookingRate} range={previousRange} format={formatRatio} />} />
            <Card label="인입 대비 매출 발생률" value={formatRatio(cards.revenueOccurrenceRate)}
              caption={`매출 발생 ${formatCases(cards.revenueOccurred)} ÷ 인입 · 확정 또는 방문완료 상태이며 1원 이상인 예약`} />
          </div>
        </section>
        <section aria-label="실적" className="rounded-xl border border-primary/20 bg-primary/5 p-3">
          <div className="mb-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
            <h2 className="text-sm font-semibold text-foreground">실적</h2>
            <span className="rounded-md bg-primary/10 px-1.5 py-0.5 font-semibold text-primary">{ANALYTICS_BASIS_LABELS[basis]} 기준</span>
            {!byVisit && <p>최근 등록 예약은 방문 전일 수 있어 실적 비교는 방문일 기준에서 제공합니다.</p>}
          </div>
          <div className="grid gap-2 sm:grid-cols-3">
            <Card label="예약 확정 + 방문완료" value={formatCases(cards.confirmed + cards.visited)}
              caption={`예약 확정 ${formatCases(cards.confirmed)} · 방문완료 ${formatCases(cards.visited)}`}
              comparison={byVisit && <Comparison label="예약 확정 + 방문완료" delta={deltas.confirmedOrVisited} range={previousRange} format={formatCases} />} />
            <Card label="매출" value={formatWon(cards.revenue)} caption={byVisit ? '이 기간의 방문완료 매출' : '이 기간에 등록한 예약의 방문완료 매출'}
              comparison={byVisit && <Comparison label="매출" delta={deltas.revenue} range={previousRange} format={formatWon} />} />
            <Card label="객단가" value={formatWon(cards.averageTicket)} caption={`매출 ÷ 결제 금액이 1원 이상인 방문완료 ${formatCases(cards.paidVisits)}`}
              comparison={byVisit && <Comparison label="객단가" delta={deltas.averageTicket} range={previousRange} format={formatWon} />} />
          </div>
        </section>
      </div>
      <ul aria-label="안내" className="flex flex-wrap gap-2 text-xs">
        {lines.map(({ label, value, detail, warning }) => (
          <li key={label} className={`rounded-full border px-2 py-1 ${warning ? 'border-amber-200 bg-amber-50 text-amber-900' : 'bg-muted'}`}>
            {label} <strong className="tabular-nums">{value}</strong>{detail}
          </li>
        ))}
      </ul>
    </>
  );
}

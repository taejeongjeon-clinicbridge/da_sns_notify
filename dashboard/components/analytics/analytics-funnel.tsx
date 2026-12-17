import { useId } from 'react';
import { Button } from '@/components/ui/button';
import type { FunnelKey, FunnelMode, FunnelStep } from '@/domain/metrics';
import { formatCount, formatRatio } from './analytics-cards';

const LABELS: Record<FunnelKey, string> = {
  inbound: '인입',
  registered: '예약 등록',
  confirmed: '확정',
  revenueOccurred: '매출 발생',
  visited: '방문완료',
};

const MODES = [
  { value: 'current', label: '지금 상태 기준' },
  { value: 'reached', label: '도달 기준' },
] as const;

export function AnalyticsFunnel({ steps, mode, onModeChange }: {
  steps: FunnelStep[];
  mode: FunnelMode;
  onModeChange: (mode: FunnelMode) => void;
}) {
  const heading = useId();
  const inbound = steps.find(({ key }) => key === 'inbound')?.count ?? 0;
  return (
    <section aria-labelledby={heading} className="rounded-xl border bg-card p-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id={heading} className="text-sm font-semibold">
            단계별 인원 <span className="rounded-md bg-muted px-1.5 py-0.5 text-xs">등록일 기준</span>
          </h2>
          <p className="mt-1 text-xs text-muted-foreground">
            이 기간의 인입과 등록한 예약을 셉니다. 각 비율 옆에 비교할 기준 단계를 표시합니다.
          </p>
        </div>
        <div role="group" aria-label="단계 집계 기준" className="flex gap-1">
          {MODES.map(({ value, label }) => (
            <Button key={value} type="button" size="sm" variant={mode === value ? 'default' : 'outline'}
              aria-pressed={mode === value} onClick={() => onModeChange(value)}>{label}</Button>
          ))}
        </div>
      </div>
      <ol className="my-3 space-y-1.5 text-sm">
        {steps.map(({ key, count, denominator, rate }) => (
          <li key={key} className="grid grid-cols-[6.5rem_minmax(0,1fr)] items-center gap-2">
            <span className="font-medium">{LABELS[key]}</span>
            <div className="relative rounded-md bg-muted">
              <div aria-hidden="true" className="absolute inset-y-0 left-0 rounded-md bg-primary/15"
                style={{ width: `${Math.min(100, count / Math.max(1, inbound) * 100)}%` }} />
              <p className="relative flex flex-wrap items-baseline gap-x-2 px-2 py-1 tabular-nums">
                <strong>{formatCount(count)}건</strong>
                {denominator && <span className="text-xs text-muted-foreground">{LABELS[denominator]} 대비 {formatRatio(rate)}</span>}
              </p>
            </div>
          </li>
        ))}
      </ol>
      <div className="space-y-1 rounded-md bg-muted/60 p-2 text-xs leading-5 text-muted-foreground">
        <p><strong>매출 발생</strong>은 지금 확정이거나 방문완료이며 금액이 1원 이상인 예약을 셉니다.</p>
        {mode === 'current' ? (
          <p><strong>지금 상태 기준</strong>에서 확정 단계는 현재 확정이거나 방문완료인 예약을 셉니다. 취소된 예약은 예약 등록에만 남습니다.</p>
        ) : (
          <p><strong>도달 기준</strong>에서 확정과 방문완료는 한 번이라도 해당 상태에 도달한 예약을 셉니다.
            방문완료 뒤 노쇼로 취소된 예약도 방문완료에 남을 수 있습니다. 매출 발생은 지금 상태로 셉니다.</p>
        )}
      </div>
    </section>
  );
}

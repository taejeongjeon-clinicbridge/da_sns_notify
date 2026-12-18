import { useId } from 'react';
import { Button } from '@/components/ui/button';
import type { FunnelKey, FunnelMode, FunnelStep } from '@/domain/metrics';
import { formatCount, formatRatio } from './analytics-cards';

const LABELS: Record<FunnelKey, string> = {
  inbound: '인입',
  reviewing: '검토중',
  confirmed: '예약 확정',
  cancelled: '취소',
  visited: '방문완료',
};

const MODES = [
  { value: 'current', label: '현재 상태' },
  { value: 'reached', label: '확정·방문 이력' },
] as const;

export function AnalyticsFunnel({ steps, mode, onModeChange }: {
  steps: FunnelStep[];
  mode: FunnelMode;
  onModeChange: (mode: FunnelMode) => void;
}) {
  const heading = useId();
  const largest = Math.max(1, ...steps.map(step => step.count));
  return (
    <section aria-labelledby={heading} className="rounded-xl border bg-card p-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id={heading} className="text-sm font-semibold">
            예약 상태별 건수 <span className="rounded-md bg-muted px-1.5 py-0.5 text-xs">등록일 기준</span>
          </h2>
          <p className="mt-1 text-xs text-muted-foreground">
            이 기간에 등록한 전체 예약 중 각 상태가 차지하는 비율입니다. 인입은 문의일 기준입니다.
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
            <span className="font-medium">{mode === 'reached' && key === 'confirmed' ? '예약 확정 이력'
              : mode === 'reached' && key === 'visited' ? '방문완료 이력' : LABELS[key]}</span>
            <div className="relative rounded-md bg-muted">
              <div aria-hidden="true" className="absolute inset-y-0 left-0 rounded-md bg-primary/15"
                style={{ width: `${count / largest * 100}%` }} />
              <p className="relative flex flex-wrap items-baseline gap-x-2 px-2 py-1 tabular-nums">
                <strong>{formatCount(count)}건</strong>
                {denominator && <span className="text-xs text-muted-foreground">전체 예약 대비 {formatRatio(rate)}</span>}
              </p>
            </div>
          </li>
        ))}
      </ol>
      <div className="space-y-1 rounded-md bg-muted/60 p-2 text-xs leading-5 text-muted-foreground">
        {mode === 'current' ? (
          <p>예약 한 건은 현재 상태에만 표시합니다. 예를 들어 예약 확정 후 취소하면 취소에만 포함됩니다.</p>
        ) : (
          <p>예약 확정과 방문완료는 한 번이라도 해당 단계를 거친 예약을 셉니다. 검토중과 취소는 현재 상태입니다.
            예약 확정 후 취소하면 두 항목에 모두 포함되므로 비율의 합이 100%를 넘을 수 있습니다.</p>
        )}
      </div>
    </section>
  );
}

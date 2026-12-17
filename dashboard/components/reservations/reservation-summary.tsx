import type { ReactNode } from 'react';
import type { AdminFilter, AdminTab, ReservationAdminSummary } from '@/domain/reservation-admin';
import { BASIS_LABELS } from './reservation-filters';

const NUMBER = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 0 });
const PERCENT = new Intl.NumberFormat('ko-KR', { style: 'percent', maximumFractionDigits: 1 });
export const won = (amount: number) => `${NUMBER.format(amount)}원`;

const STATUS_SEGMENTS = [
  ['visited', '방문완료', 'bg-emerald-500'],
  ['confirmed', '확정', 'bg-sky-500'],
  ['reviewing', '검토중', 'bg-amber-400'],
  ['cancelled', '취소', 'bg-slate-400'],
  ['noShow', '노쇼', 'bg-rose-500'],
] as const;

const NOTE = 'rounded-md bg-muted px-2.5 py-1 text-xs text-muted-foreground';
const NOTE_BUTTON = `${NOTE} bg-amber-50 text-amber-950 underline underline-offset-2 dark:bg-amber-950 dark:text-amber-100`;

function Metric({ label, value, detail }: { label: string; value: string; detail: ReactNode }) {
  return (
    <div>
      <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
      <dd className="mt-1 text-2xl font-semibold tabular-nums">{value}</dd>
      <dd className="mt-1 text-xs leading-5 text-muted-foreground">{detail}</dd>
    </div>
  );
}

export function ReservationSummary({ summary, basis, onTab }: {
  summary: ReservationAdminSummary;
  basis: AdminFilter['basis'];
  onTab: (tab: AdminTab) => void;
}) {
  const { revenue, paidCount, avgTicket, reviewing, statusBar, noShowRate, cancelRate } = summary;
  const basisLabel = <span className={NOTE}>{BASIS_LABELS[basis]} 기준</span>;
  return (
    <>
      <div className="grid gap-3 lg:grid-cols-[1fr_1.15fr]">
        <section aria-label="매출" className="rounded-xl border bg-card p-4">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-semibold">매출</h2>
            {basisLabel}
            <p className="text-xs text-muted-foreground">확정과 방문완료 예약의 금액을 더합니다.</p>
          </div>
          <dl className="mt-4 grid gap-3 sm:grid-cols-2">
            <div className="rounded-lg border p-3">
              <Metric label="매출 (확정 + 방문완료)" value={won(revenue.total)}
                detail={`방문완료 ${won(revenue.visited)} · 확정 ${won(revenue.confirmed)}`} />
            </div>
            <div className="rounded-lg border p-3">
              <Metric label="객단가" value={avgTicket === null ? '—' : won(avgTicket)}
                detail={`매출 ÷ 양수 금액이 있는 예약 ${paidCount}건`} />
            </div>
          </dl>
        </section>
        <section aria-label="예약 현황" className="rounded-xl border bg-card p-4">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-semibold">예약 현황</h2>
            {basisLabel}
            <p className="text-xs text-muted-foreground">이 기간 예약 {statusBar.total}건의 지금 상태입니다.</p>
          </div>
          <div className="mt-4 rounded-lg border p-3">
            {statusBar.total > 0 ? (
              <div className="flex h-3 overflow-hidden rounded-full bg-muted" aria-hidden="true">
                {STATUS_SEGMENTS.map(([key, , color]) => (
                  <span key={key} className={color} style={{ flexGrow: statusBar[key], flexBasis: 0 }} />
                ))}
              </div>
            ) : <p className="text-sm text-muted-foreground">이 기간에 예약이 없습니다.</p>}
            <ul className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs">
              {STATUS_SEGMENTS.map(([key, label, color]) => (
                <li key={key} className="inline-flex items-center gap-1.5">
                  <span className={`size-2 rounded-full ${color}`} aria-hidden="true" />
                  {label} <b>{statusBar[key]}건</b>
                </li>
              ))}
            </ul>
            <dl className="mt-3 grid grid-cols-2 gap-3 border-t pt-3">
              <Metric label="노쇼율" value={noShowRate === null ? '—' : PERCENT.format(noShowRate)}
                detail={`노쇼 ${statusBar.noShow}건 ÷ 방문완료와 노쇼 ${statusBar.visited + statusBar.noShow}건`} />
              <Metric label="취소율" value={cancelRate === null ? '—' : PERCENT.format(cancelRate)}
                detail={`취소 ${statusBar.cancelled + statusBar.noShow}건 (노쇼 포함) ÷ 예약 ${statusBar.total}건`} />
            </dl>
          </div>
        </section>
      </div>
      <div className="flex flex-wrap gap-2">
        {summary.lateCount > 0 && (
          <button type="button" className={NOTE_BUTTON} onClick={() => onTab('late')}>
            응대 지연 <b>{summary.lateCount}건</b> (검토중 3일 이상 또는 희망일 지남 · 기간과 상관없음)
          </button>
        )}
        {summary.noAmountCount > 0 ? (
          <button type="button" className={NOTE_BUTTON} onClick={() => onTab('no_amount')}>
            금액 미입력 (확정·방문완료) <b>{summary.noAmountCount}건</b>
          </button>
        ) : <span className={NOTE}>금액 미입력 (확정·방문완료) <b>0건</b></span>}
        <span className={NOTE}>분석 화면의 매출은 방문완료만 셉니다</span>
        <span className={NOTE}>검토중 <b>{reviewing.count}건</b> · 금액 <b>{won(reviewing.amount)}</b></span>
        {summary.reviewingOutsideRange > 0 && (
          <span className={NOTE}>이 기간 밖 검토중 <b>{summary.reviewingOutsideRange}건</b></span>
        )}
        {summary.noBookingDateCount > 0 && (
          <span className={NOTE}>예약일이 없는 예약 <b>{summary.noBookingDateCount}건</b></span>
        )}
      </div>
    </>
  );
}

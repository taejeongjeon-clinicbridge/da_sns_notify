import { useState } from 'react';
import { Button } from '@/components/ui/button';
import type { AnalyticsBasis, AnalyticsTableRow } from '@/domain/metrics';
import type { BucketUnit } from '@/domain/period';
import { ANALYTICS_BASIS_LABELS, formatCount, formatWon } from './analytics-cards';

const PAGE_SIZE = 60;

function formatDuration(minutes: number): string {
  const rounded = Math.round(minutes);
  const hours = Math.floor(rounded / 60);
  const remainder = rounded % 60;
  if (hours === 0) return `${formatCount(remainder)}분`;
  return remainder ? `${formatCount(hours)}시간 ${formatCount(remainder)}분` : `${formatCount(hours)}시간`;
}

export function AnalyticsPeriodTable({ rows, unit, basis }: {
  rows: AnalyticsTableRow[];
  unit: BucketUnit;
  basis: AnalyticsBasis;
}) {
  const [open, setOpen] = useState(false);
  const [page, setPage] = useState(0);
  const pageCount = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const pageRows = rows.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);
  const weekly = unit === 'week';
  const basisLabel = ANALYTICS_BASIS_LABELS[basis];
  const label = weekly ? '주별 표 보기' : '일별 표 보기';
  const headers = [
    weekly ? '주차' : '날짜', '인스타그램', '왓츠앱', '통합', '이름 미확인', '감지 시간',
    '예약 등록', `방문완료 (${basisLabel})`, `매출 (${basisLabel})`,
  ];
  return (
    <details className="rounded-xl border bg-card p-3" onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary className="cursor-pointer rounded text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{label}</summary>
      {open && (
        <div className="mt-2 space-y-2">
          <p className="text-xs text-muted-foreground">예약 등록은 등록일, 방문완료·매출은 {basisLabel} 기준입니다.</p>
          {pageCount > 1 && (
            <nav aria-label="기간 표 표시 구간" className="flex flex-wrap items-center gap-2 text-xs">
              <Button type="button" size="sm" variant="outline" disabled={page === pageCount - 1}
                onClick={() => setPage(page + 1)}>이전 기간</Button>
              <Button type="button" size="sm" variant="outline" disabled={page === 0}
                onClick={() => setPage(page - 1)}>다음 기간</Button>
              <span aria-live="polite">
                {pageRows.at(-1)?.from} ~ {pageRows[0]?.to} · {page + 1} / {pageCount}
              </span>
            </nav>
          )}
          <div className="overflow-x-auto">
            <table aria-label={label} className="w-full whitespace-nowrap text-right text-sm tabular-nums [&_td]:px-3 [&_td]:py-2 [&_th]:px-3 [&_th]:py-2 [&_tr]:border-b">
              <thead className="bg-muted/70">
                <tr>{headers.map((header, index) => <th key={header} scope="col" className={index === 0 ? 'text-left' : undefined}>{header}</th>)}</tr>
              </thead>
              <tbody>
                {pageRows.map((row) => (
                  <tr key={row.key}>
                    <th scope="row" className="text-left font-medium">
                      {row.week ? (
                        <>
                          {`${row.week.year}년 ${row.week.month}월 ${row.week.week}주차`}
                          <span className="block text-xs font-normal text-muted-foreground">
                            {row.from} ~ {row.to}{row.ongoing ? ' · 진행 중' : row.partial ? ' · 일부' : ''}
                          </span>
                        </>
                      ) : row.key}
                    </th>
                    <td>{formatCount(row.instagram)}</td>
                    <td>{formatCount(row.whatsapp)}</td>
                    <td>{formatCount(row.inbound)}</td>
                    <td>{formatCount(row.unnamed)}</td>
                    <td>{weekly
                      ? `하루 평균 ${formatDuration(row.averageDetectedMinutes)} · 4시간 미만 ${formatCount(row.lowDetectionDays)}일`
                      : formatDuration(row.detectedMinutes)}</td>
                    <td>{formatCount(row.registered)}</td>
                    <td>{formatCount(row.visited)}</td>
                    <td>{formatWon(row.revenue)}</td>
                  </tr>
                ))}
                {pageRows.length === 0 && <tr><td colSpan={headers.length} className="text-left">이 기간에 표시할 날짜가 없습니다.</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </details>
  );
}

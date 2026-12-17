import { ListPagination } from '@/components/ui/list-pagination';
import styles from './reservation-list.module.css';
import { Button } from '@/components/ui/button';
import { bookingDateOf, isLate } from '@/domain/booking';
import { kstDateOf } from '@/domain/kst';
import type { AdminTab } from '@/domain/reservation-admin';
import type { Reservation } from '@/domain/schemas/reservation';
import type { ReservationAdminListResponse } from '@/domain/schemas/reservation-admin';
import type { DetailMode } from './reservation-detail';
import type { ReactNode } from 'react';
import { won } from './reservation-summary';

const TABS: readonly [AdminTab, string][] = [
  ['all', '전체'], ['reviewing', '검토중'], ['confirmed', '확정'], ['visited', '방문완료'], ['cancelled', '취소'],
];

export function ReservationStatus({ row }: { row: Reservation }) {
  const label = { reviewing: row.confirmedAt && row.amount !== null ? '일정 확정' : '검토중',
    confirmed: '예약 확정', visited: '방문완료', cancelled: '취소' }[row.status];
  return <span className={styles.status} data-state={row.status}>{label}</span>;
}

export function nextStep(row: Reservation): { mode: DetailMode; label: string } | null {
  if (row.status === 'reviewing') return row.confirmedAt && row.amount !== null
    ? { mode: 'book', label: '예약 확정' } : { mode: 'schedule', label: '확정' };
  if (row.status === 'confirmed') return { mode: 'visit', label: '방문완료' };
  return null;
}

const TIME = new Intl.DateTimeFormat('ko-KR', {
  timeZone: 'Asia/Seoul', hourCycle: 'h23', hour: '2-digit', minute: '2-digit',
});

function bookingLabel(row: Reservation) {
  const preferred = row.preferred[0];
  const date = bookingDateOf({ ...row, preferred1Date: preferred.date });
  if (!date) return '—';
  if (row.status === 'visited' && row.visitDate) {
    const confirmed = row.confirmedAt ? new Date(row.confirmedAt) : null;
    return confirmed && kstDateOf(confirmed) === date ? `${date} ${TIME.format(confirmed)}` : date;
  }
  if (row.confirmedAt) return `${date} ${TIME.format(new Date(row.confirmedAt))}`;
  return `${date}${preferred.at ? ` ${TIME.format(new Date(preferred.at))}` : ''}`;
}

export function ReservationListControls({ tab, tabCounts, search, onSearch, onTab, onCreate, filter }: {
  tab: AdminTab;
  tabCounts?: ReservationAdminListResponse['tabCounts'];
  search: string;
  onSearch: (value: string) => void;
  onTab: (tab: AdminTab) => void;
  onCreate: () => void;
  filter: ReactNode;
}) {
  return <div className="space-y-4">
    <div className="flex items-center justify-between">
      <h1 className="text-[22px] font-semibold tracking-tight">예약 관리</h1>
      <Button type="button" onClick={onCreate} aria-haspopup="dialog">
        <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" className="mr-1"><path d="M8 2v12M2 8h12" stroke="currentColor" strokeWidth="1.5"/></svg>
        예약 등록
      </Button>
    </div>
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div role="group" aria-label="예약 상태" className="flex max-w-full gap-4 overflow-auto">
        {TABS.map(([key, label]) => <button key={key} type="button" aria-pressed={key === tab} onClick={() => onTab(key)}
          className={`flex min-h-9 items-center gap-1.5 whitespace-nowrap border-b-2 text-sm ${key === tab
            ? 'border-primary font-semibold text-primary' : 'border-transparent text-muted-foreground hover:text-foreground'}`}>
          {label} <span className="text-xs tabular-nums">{tabCounts?.[key] ?? '–'}</span></button>)}
      </div>
      <div className="flex min-w-0 items-center gap-2">
        <input type="search" aria-label="이름 또는 전화번호 검색" placeholder="이름 · 전화번호" maxLength={200}
          className="h-9 min-w-0 rounded-md border px-3 text-sm focus-visible:outline-primary"
          value={search} onChange={e => onSearch(e.target.value)} />
        {filter}
      </div>
    </div>
  </div>;
}

export function ReservationList({ result, today, sortLabel, tab, selectedId, pending, onPage, onSelect }: {
  result: ReservationAdminListResponse;
  today: string;
  sortLabel: string;
  tab: AdminTab;
  selectedId: string | null;
  pending: boolean;
  onPage: (page: number) => void;
  onSelect: (id: string, mode?: DetailMode) => void;
}) {
  return (
    <section aria-label="예약 목록" aria-busy={pending} className="min-w-0 overflow-hidden rounded-xl border bg-card">
      <div className={styles.container}>
        <table className={styles.table}>
          <thead><tr><th>고객</th><th>채널</th><th>등록일</th><th>예약 일시</th><th>상태</th><th className="text-right">매출</th><th className="text-center">처리</th></tr></thead>
          <tbody>
            {!result.rows.length && <tr><td colSpan={7} className="h-28 text-center text-muted-foreground">조건에 맞는 예약이 없습니다. 기간이나 상태를 바꿔 보세요.</td></tr>}
            {result.rows.map(row => {
              const selected = selectedId === row.id;
              const next = nextStep(row);
              const locked = row.status === 'reviewing' && row.amount === null;
              const late = isLate({ ...row, preferred1Date: row.preferred[0].date }, today);
              const date = bookingLabel(row);
              return <tr key={row.id} className={styles.row} data-selected={selected}
                onClick={() => onSelect(row.id)}>
                <td>
                  <button type="button" className={styles.name} aria-expanded={selected}
                    title={[row.name, row.nameKo, row.nationality, row.registeredDate].filter(Boolean).join(' · ')}>
                    <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><path d="m6 3 5 5-5 5" fill="none" stroke="currentColor" strokeWidth="1.5"/></svg>
                    <strong>{row.nameKo || row.name}</strong>
                    {row.nameKo && row.name !== row.name && <small>{row.name}</small>}
                  </button>
                </td>
                <td>{row.channel === 'wec' ? '왓츠앱' : '인스타'}</td>
                <td className="text-muted-foreground"><time dateTime={row.registeredDate}>{row.registeredDate}</time></td>
                <td title={row.confirmedAt ? date : '희망 일시 '+date}>
                  <span className={styles.fullDate}>{date}</span><span className={styles.shortDate}>{date.replace(/^\d{4}-/, '')}</span>
                </td>
                <td title={late ? '응대 지연' : undefined}><ReservationStatus row={row} /></td>
                <td className="text-right">
                  {row.status === 'cancelled' ? row.amount == null ? '–' : won(row.amount) :
                    <button type="button" className={row.amount === null ? styles.settle : 'font-medium hover:text-primary hover:underline'}
                      title="정산 계산기" onClick={event => { event.stopPropagation(); onSelect(row.id, 'items'); }}>
                      {row.amount === null ? '정산' : won(row.amount)}
                    </button>}
                </td>
                <td onClick={e => e.stopPropagation()}>
                  <div className="flex items-center justify-end gap-1">
                    {next && <span title={locked ? '정산을 먼저 저장하세요.' : undefined}>
                      <Button size="sm" variant={next.mode === 'book' ? 'default' : locked ? 'secondary' : 'outline'}
                        className="h-8 gap-1 px-2 text-xs" disabled={locked} onClick={() => onSelect(row.id, next.mode)}>
                        {locked && <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" aria-hidden="true">
                          <rect x="3" y="7" width="10" height="8" rx="2"/><path d="M5 7V5a3 3 0 0 1 6 0v2"/></svg>}
                        {next.label}
                      </Button>
                    </span>}
                    <Button type="button" size="icon" variant="ghost" className="h-8 w-7" aria-label={row.name+' 더보기'} onClick={() => onSelect(row.id, 'more')}>
                      <svg width="17" height="16" viewBox="0 0 18 16" fill="currentColor" aria-hidden="true"><circle cx="3" cy="8" r="1.5"/><circle cx="9" cy="8" r="1.5"/><circle cx="15" cy="8" r="1.5"/></svg>
                    </Button>
                  </div>
                </td>
              </tr>;
            })}
          </tbody>
        </table>
      </div>
      {tab === 'late' && <p className="px-3 py-2 text-xs text-muted-foreground">기간과 관계없이 오래 기다린 예약부터 표시합니다.</p>}
      <ListPagination label="예약 목록" page={result.page} pageSize={result.pageSize} rowCount={result.rows.length}
        total={result.total} sortLabel={sortLabel} pending={pending} onPage={onPage} />
    </section>
  );
}

import { ListPagination } from '@/components/ui/list-pagination';
import styles from './reservation-list.module.css';
import { Button } from '@/components/ui/button';
import { bookingDateOf, isLate } from '@/domain/booking';
import { kstDateOf } from '@/domain/kst';
import { SORT_COLUMNS, type AdminSort, type AdminTab } from '@/domain/reservation-admin';
import type { Reservation } from '@/domain/schemas/reservation';
import type { ReservationAdminListResponse } from '@/domain/schemas/reservation-admin';
import type { DetailMode } from './reservation-detail';
import { CopyInline } from './reservation-fields';
import { won } from './reservation-summary';

const TABS: readonly [AdminTab, string][] = [
  ['reviewing', '검토중'], ['confirmed', '예약 확정'], ['visited', '방문완료'], ['cancelled', '취소'],
  ['all', '전체'], ['no_amount', '금액 미입력'], ['late', '응대 지연'],
];

export function ReservationStatus({ row }: { row: Reservation }) {
  const label = { reviewing: row.confirmedAt && row.amount !== null ? '일정 확정' : '검토중',
    confirmed: '예약 확정', visited: '방문완료', cancelled: '취소' }[row.status];
  return <span className={styles.status} data-state={row.status}>{label}</span>;
}

export function CheckBadge() {
  return <span className={styles.check} title="확인이 필요한 예약">확인 필요</span>;
}

export function nextStep(row: Reservation): { mode: DetailMode; label: string } | null {
  if (row.status === 'reviewing') return row.confirmedAt && row.amount !== null
    ? { mode: 'book', label: '예약 확정' } : { mode: 'schedule', label: '일정 확정' };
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

function ChannelLabel({ channel }: { channel: Reservation['channel'] }) {
  const whatsapp = channel === 'wec';
  return (
    <span className="inline-flex items-center gap-1.5 align-middle">
      <svg width="18" height="18" viewBox="0 0 24 24" className={whatsapp ? undefined : styles.instagram} aria-hidden="true">
        {whatsapp ? <>
          <rect width="24" height="24" rx="6" fill="#20bf60" />
          <path d="M4 20l1.2-4A8.2 8.2 0 1 1 8 19Z" fill="none" stroke="white" strokeWidth="1.65" />
          <path fill="white" d="M8 7.6q.6-.5 1.5-.3l1.3 3-1 1.3q1.3 2.2 3.5 3l1.2-1.5 3 1.4q.2 2.4-2.8 2.6C11 16.8 7 12.7 7 9.8q0-1.3 1-2.2Z" />
        </> : <>
          <rect x="4.5" y="4.5" width="15" height="15" rx="4.5" fill="none" stroke="white" strokeWidth="2" />
          <circle cx="12" cy="12" r="3.6" fill="none" stroke="white" strokeWidth="2" />
          <circle cx="16.6" cy="7.5" r="1.1" fill="white" />
        </>}
      </svg>
      {whatsapp ? '왓츠앱' : '인스타그램'}
    </span>
  );
}

export function ReservationListControls({ tab, tabCounts, search, onSearch, onTab, onCreate }: {
  tab: AdminTab;
  tabCounts?: ReservationAdminListResponse['tabCounts'];
  search: string;
  onSearch: (value: string) => void;
  onTab: (tab: AdminTab) => void;
  onCreate: () => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-xl border bg-card p-3">
      <div role="group" aria-label="예약 상태" className="flex flex-wrap gap-1">
        {TABS.map(([key, label]) => (
          <Button key={key} size="sm" type="button" variant={key === tab ? 'default' : 'outline'}
            aria-pressed={key === tab} onClick={() => onTab(key)}>
            {label} <b className="ml-1.5 tabular-nums">{tabCounts?.[key] ?? '—'}</b>
          </Button>
        ))}
      </div>
      <input type="search" aria-label="닉네임, 이름 또는 전화번호 검색"
        placeholder="닉네임, 이름 또는 전화번호 검색 (기간과 상관없이 찾음)" maxLength={200}
        className="h-9 min-w-48 flex-1 rounded-md border bg-background px-3 text-sm"
        value={search} onChange={(event) => onSearch(event.target.value)} />
      <Button size="sm" type="button" aria-haspopup="dialog" onClick={onCreate}>예약 등록 (폼 붙여넣기)</Button>
    </div>
  );
}

const HEADERS: Record<AdminSort['column'], string> = {
  no: 'NO', nickname: '닉네임', name: '고객명', check: '확인필요', channel: '채널',
  registered: '등록일시', booking: '예약일시 / 방문일시', status: '상태', amount: '매출',
};

export function ReservationList({ result, today, sortLabel, sort, onSort, tab, selectedId, pending, onPage, onSelect }: {
  result: ReservationAdminListResponse;
  today: string;
  sortLabel: string;
  sort: AdminSort;
  onSort: (column: AdminSort['column']) => void;
  tab: AdminTab;
  selectedId: string | null;
  pending: boolean;
  onPage: (page: number) => void;
  onSelect: (id: string, mode?: DetailMode) => void;
}) {
  const reverseNumbers = sort.column === 'no' && sort.direction === 'desc';
  const defaultOrder = sort.column === 'no' && !reverseNumbers;
  const offset = (result.page - 1) * result.pageSize;
  const orderLabel = defaultOrder ? sortLabel : `${HEADERS[sort.column]} ${sort.direction === 'asc' ? '오름차순' : '내림차순'}`;
  return (
    <section aria-label="예약 목록" aria-busy={pending} className="min-w-0 overflow-hidden rounded-xl border bg-card">
      <div className={styles.container}>
        <table className={styles.table}>
          <thead><tr>
            {SORT_COLUMNS.map(column => {
              const active = sort.column === column;
              const ascending = active && sort.direction === 'asc';
              return <th key={column} scope="col" aria-sort={active ? ascending ? 'ascending' : 'descending' : undefined}
                className={column === 'amount' ? 'text-right' : column === 'no' ? 'text-center' : undefined}>
                <button type="button" className={styles.sort} onClick={() => onSort(column)}
                  title={HEADERS[column] + (ascending ? ' 내림차순 정렬' : ' 오름차순 정렬')}>
                  {HEADERS[column]}
                  <svg width="10" height="14" viewBox="0 0 10 14" aria-hidden="true" fill="currentColor">
                    {(!active || ascending) && <path d="M1 6 5 1 9 6Z" />}
                    {(!active || !ascending) && <path d="M1 8 5 13 9 8Z" />}
                  </svg>
                </button>
              </th>;
            })}
            <th scope="col" className="text-center">처리</th>
          </tr></thead>
          <tbody>
            {!result.rows.length && <tr><td colSpan={10} className="h-28 text-center text-muted-foreground">조건에 맞는 예약이 없습니다. 기간이나 상태를 바꿔 보세요.</td></tr>}
            {result.rows.map((row, index) => {
              const nickname = row.threadCustomerName?.trim();
              const displayName = row.nameKo || row.name;
              const selected = selectedId === row.id;
              const next = nextStep(row);
              const locked = row.status === 'reviewing' && row.amount === null;
              const late = isLate({ ...row, preferred1Date: row.preferred[0].date }, today);
              const date = bookingLabel(row);
              return <tr key={row.id} className={styles.row} data-selected={selected}
                onClick={() => onSelect(row.id)}>
                <td className="text-center text-muted-foreground">{reverseNumbers ? result.total - offset - index : offset + index + 1}</td>
                <td className="truncate">{nickname
                  ? <CopyInline text={nickname}><bdi className="truncate">{nickname}</bdi></CopyInline>
                  : '—'}</td>
                <td>
                  <div className={styles.name}>
                    <button type="button" className={styles.open} aria-label={`${displayName} 상세`} aria-haspopup="dialog" aria-expanded={selected}
                      title={[row.name, row.nameKo, row.nationality, row.registeredDate].filter(Boolean).join(' · ')}>
                      <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><path d="m6 3 5 5-5 5" fill="none" stroke="currentColor" strokeWidth="1.5"/></svg>
                    </button>
                    <CopyInline text={displayName}>
                      <strong>{displayName}</strong>
                      {row.nameKo && row.name !== row.name && <small>{row.name}</small>}
                    </CopyInline>
                  </div>
                </td>
                <td>{row.needsCheck && <CheckBadge />}</td>
                <td><ChannelLabel channel={row.channel} /></td>
                <td className="text-muted-foreground"><button type="button" className="hover:text-primary hover:underline" title="등록일시 수정"
                  aria-haspopup="dialog" onClick={event => { event.stopPropagation(); onSelect(row.id, 'edit'); }}>
                  <time dateTime={row.registeredAt}>{row.registeredDate} {TIME.format(new Date(row.registeredAt))}</time>
                </button></td>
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
      {tab === 'late' && <p className="px-3 py-2 text-xs text-muted-foreground">
        {defaultOrder ? '기간과 관계없이 오래 기다린 예약부터 표시합니다.' : '기간과 관계없이 응대가 지연된 예약을 표시합니다.'}
      </p>}
      <ListPagination label="예약 목록" page={result.page} pageSize={result.pageSize} rowCount={result.rows.length}
        total={result.total} sortLabel={orderLabel} pending={pending} onPage={onPage} />
    </section>
  );
}

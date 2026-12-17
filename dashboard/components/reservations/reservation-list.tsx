import { Button } from '@/components/ui/button';
import { bookingDateOf, hasNoAmount, isLate } from '@/domain/booking';
import { kstDateOf } from '@/domain/kst';
import type { AdminTab } from '@/domain/reservation-admin';
import type { Reservation } from '@/domain/schemas/reservation';
import type { ReservationAdminListResponse } from '@/domain/schemas/reservation-admin';
import { CHANNEL_LABELS, daysBetween } from './reservation-filters';
import { won } from './reservation-summary';

const TABS: readonly [AdminTab, string][] = [
  ['reviewing', '검토중'], ['confirmed', '확정'], ['visited', '방문완료'], ['cancelled', '취소'],
  ['all', '전체'], ['no_amount', '금액 미입력'], ['late', '응대 지연'],
];

const STATUS = {
  reviewing: ['검토중', 'bg-amber-100 text-amber-950'],
  confirmed: ['확정', 'bg-sky-100 text-sky-950'],
  visited: ['방문완료', 'bg-emerald-100 text-emerald-950'],
  cancelled: ['취소', 'bg-slate-100 text-slate-950'],
} as const;

const REASON = {
  no_show: '노쇼', customer_request: '고객 요청', schedule_unavailable: '일정 불가', other: '기타',
};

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
  return `희망 ${date}${preferred.at ? ` ${TIME.format(new Date(preferred.at))}` : ''}`;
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
      <input type="search" aria-label="이름 또는 전화번호 검색"
        placeholder="이름 또는 전화번호 검색 (기간과 상관없이 찾음)" maxLength={200}
        className="h-9 min-w-48 flex-1 rounded-md border bg-background px-3 text-sm"
        value={search} onChange={(event) => onSearch(event.target.value)} />
      <Button size="sm" type="button" aria-haspopup="dialog" onClick={onCreate}>예약 등록 (폼 붙여넣기)</Button>
    </div>
  );
}

function Pagination({ result, sortLabel, pending, onPage }: {
  result: ReservationAdminListResponse;
  sortLabel: string;
  pending: boolean;
  onPage: (page: number) => void;
}) {
  const { page, rows, pageSize, total } = result;
  const last = Math.max(1, Math.ceil(total / pageSize));
  const buttons = [...new Set([1, page - 1, page, page + 1, last])].filter((number) => number >= 1 && number <= last);
  const offset = (page - 1) * pageSize;

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-t px-3 py-2">
      <p className="text-xs tabular-nums text-muted-foreground">
        <b className="text-foreground">{total ? `${offset + 1}–${offset + rows.length}` : '0'}</b> / 전체 {total}건 · {sortLabel}
      </p>
      <nav aria-label="예약 목록 쪽 이동" className="flex flex-wrap items-center gap-1">
        <Button size="sm" type="button" variant="outline" disabled={pending || page === 1} onClick={() => onPage(page - 1)}>이전</Button>
        {buttons.map((number, index) => (
          <span key={number} className="inline-flex items-center gap-1">
            {index > 0 && number > buttons[index - 1] + 1 && <span aria-hidden="true">…</span>}
            <Button size="sm" type="button" variant={page === number ? 'default' : 'outline'}
              aria-label={`${number}쪽`} aria-current={page === number ? 'page' : undefined}
              disabled={pending} onClick={() => onPage(number)}>{number}</Button>
          </span>
        ))}
        <Button size="sm" type="button" variant="outline" disabled={pending || page === last} onClick={() => onPage(page + 1)}>다음</Button>
      </nav>
    </div>
  );
}

const CELL = 'px-2.5 py-2 align-top';

export function ReservationList({ result, today, sortLabel, tab, selectedId, pending, onPage, onSelect }: {
  result: ReservationAdminListResponse;
  today: string;
  sortLabel: string;
  tab: AdminTab;
  selectedId: string | null;
  pending: boolean;
  onPage: (page: number) => void;
  onSelect: (id: string) => void;
}) {
  return (
    <section aria-label="예약 목록" aria-busy={pending} className="min-w-0 rounded-xl border bg-card">
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left text-sm">
          <thead className="bg-muted/50 text-xs text-muted-foreground">
            <tr>
              <th scope="col" className={CELL}>이름<span className="block font-normal">국적</span></th>
              <th scope="col" className={CELL}>채널</th>
              <th scope="col" className={CELL}>상태</th>
              <th scope="col" className={CELL}>등록일</th>
              <th scope="col" className={CELL}>예약일시</th>
              <th scope="col" className={`${CELL} text-right`}>매출</th>
            </tr>
          </thead>
          <tbody>
            {result.rows.length === 0 && (
              <tr><td colSpan={6} className="p-6 text-center text-sm text-muted-foreground">
                조건에 맞는 예약이 없습니다. 위쪽 기간이나 상태 탭을 바꿔 보세요.
              </td></tr>
            )}
            {result.rows.map((row) => {
              const [status, color] = STATUS[row.status];
              const late = isLate({ ...row, preferred1Date: row.preferred[0].date }, today);
              const age = daysBetween(row.registeredDate, today);
              const selected = selectedId === row.id;
              return (
                <tr key={row.id} onClick={() => onSelect(row.id)}
                  className={`cursor-pointer border-t hover:bg-muted/55 ${selected ? 'bg-accent' : ''}`}>
                  <td className={CELL}>
                    <button type="button" aria-pressed={selected} className="font-semibold underline-offset-2 hover:underline"
                      onClick={(event) => { event.stopPropagation(); onSelect(row.id); }}>{row.name}</button>
                    <p className="text-xs text-muted-foreground">
                      {[row.nationality, row.interpreterRequired === 'yes' ? '통역 필요' : ''].filter(Boolean).join(' · ')}
                    </p>
                  </td>
                  <td className={CELL}><span className="whitespace-nowrap rounded-md bg-muted px-1.5 py-0.5 text-xs">{CHANNEL_LABELS[row.channel]}</span></td>
                  <td className={CELL}>
                    <span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${color}`}>
                      {status}{row.cancelReason && ` · ${REASON[row.cancelReason]}`}
                    </span>
                    {row.status === 'reviewing' && (
                      <span className={`ml-1 whitespace-nowrap rounded px-1 text-xs ${late ? 'bg-amber-100 font-semibold text-amber-950' : 'text-muted-foreground'}`}
                        title={`등록한 지 ${age}일`}>D+{age}</span>
                    )}
                    {hasNoAmount(row) && <span className="block text-xs text-muted-foreground">금액 미입력</span>}
                  </td>
                  <td className={`${CELL} whitespace-nowrap tabular-nums`}>{row.registeredDate}</td>
                  <td className={`${CELL} whitespace-nowrap tabular-nums`}>{bookingLabel(row)}</td>
                  <td className={`${CELL} whitespace-nowrap text-right tabular-nums`}>{row.amount === null ? '—' : won(row.amount)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {tab === 'late' && (
        <p className="px-3 py-2 text-xs text-muted-foreground">응대 지연은 위쪽 기간과 상관없이 모두 보이고, 오래 기다린 예약부터 나옵니다.</p>
      )}
      <Pagination result={result} sortLabel={sortLabel} pending={pending} onPage={onPage} />
    </section>
  );
}

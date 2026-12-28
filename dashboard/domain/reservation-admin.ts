import { bookingDateOf, hasNoAmount, isLate } from './booking';
import { kstDateOf, kstStartOf } from './kst';
import type { Channel, ChannelFilter } from './inbound';
import type { DateRange } from './period';
import { STATUSES, type CancelReason, type Status } from './schemas/reservation';

export interface AdminRow {
  id: string;
  channel: Channel;
  status: Status;
  name: string;
  nameKo?: string;
  threadCustomerName: string | null;
  phoneDigits: string;
  registeredAt: string;
  registeredDate: string;
  confirmedAt: string | null;
  visitDate: string | null;
  preferred1Date: string | null;
  preferred1At?: string | null;
  amount: number | null;
  cancelReason: CancelReason | null;
  needsCheck: boolean;
}

export const ADMIN_TABS = ['all', ...STATUSES, 'no_amount', 'late'] as const;
export type AdminTab = (typeof ADMIN_TABS)[number];

export const SORT_COLUMNS = ['no', 'nickname', 'name', 'check', 'channel', 'registered', 'booking', 'status', 'amount'] as const;
export type AdminSort = { column: typeof SORT_COLUMNS[number]; direction: 'asc' | 'desc' };

export interface AdminFilter extends DateRange {
  basis: 'booking' | 'registered';
  channel: ChannelFilter;
}

export interface AdminListQuery extends AdminFilter {
  tab: AdminTab;
  sort?: AdminSort;
  q?: string;
  page?: number;
  focusId?: string;
}

export interface AdminListPage {
  ids: string[];
  total: number;
  page: number;
  tabCounts: Record<AdminTab, number>;
  focus: { found: boolean; registeredDate: string | null } | null;
}

export interface ReservationAdminSummary {
  maxBookingDate: string | null;
  revenue: { total: number; visited: number; confirmed: number };
  paidCount: number;
  avgTicket: number | null;
  noAmountCount: number;
  reviewing: { count: number; amount: number };
  reviewingOutsideRange: number;
  noBookingDateCount: number;
  lateCount: number;
  statusBar: { visited: number; confirmed: number; reviewing: number; cancelled: number; noShow: number; total: number };
  noShowRate: number | null;
  cancelRate: number | null;
}

export const ALL_DATES = { from: '2000-01-01', to: '2099-12-31' } as const;

function inRange(date: string | null, range: DateRange): boolean {
  // 전체 기간에는 아직 희망일을 받지 못한 예약도 포함한다.
  if (range.from === ALL_DATES.from && range.to === ALL_DATES.to) return true;
  return date !== null && date >= range.from && date <= range.to;
}

export function summarize(rows: AdminRow[], filter: AdminFilter, today: string): ReservationAdminSummary {
  let maxBookingDate: string | null = null;
  let paidCount = 0;
  let noAmountCount = 0;
  let reviewingOutsideRange = 0;
  let noBookingDateCount = 0;
  let lateCount = 0;
  const revenue = { total: 0, visited: 0, confirmed: 0 };
  const reviewing = { count: 0, amount: 0 };
  const statusBar = { visited: 0, confirmed: 0, reviewing: 0, cancelled: 0, noShow: 0, total: 0 };

  for (const row of rows) {
    const date = bookingDateOf(row);
    if (date !== null && (maxBookingDate === null || date > maxBookingDate)) maxBookingDate = date;
    if (filter.channel !== 'all' && row.channel !== filter.channel) continue;

    if (isLate(row, today)) lateCount++;
    if (filter.basis === 'booking' && date === null) noBookingDateCount++;
    if (!inRange(filter.basis === 'booking' ? date : row.registeredDate, filter)) {
      if (row.status === 'reviewing') reviewingOutsideRange++;
      continue;
    }

    statusBar.total++;
    const status = row.status;
    if (status === 'cancelled' && row.cancelReason === 'no_show') statusBar.noShow++;
    else statusBar[status]++;

    const amount = row.amount ?? 0;
    if (status === 'reviewing') {
      reviewing.count++;
      reviewing.amount += amount;
    }
    if (status === 'confirmed' || status === 'visited') {
      revenue[status] += amount;
      if (amount > 0) paidCount++;
      if (hasNoAmount(row)) noAmountCount++;
    }
  }

  revenue.total = revenue.visited + revenue.confirmed;
  const noShowDenominator = statusBar.visited + statusBar.noShow;
  return {
    maxBookingDate, revenue, paidCount, avgTicket: paidCount ? revenue.total / paidCount : null,
    noAmountCount, reviewing, reviewingOutsideRange, noBookingDateCount, lateCount, statusBar,
    noShowRate: noShowDenominator ? statusBar.noShow / noShowDenominator : null,
    cancelRate: statusBar.total ? (statusBar.cancelled + statusBar.noShow) / statusBar.total : null,
  };
}

const korean = new Intl.Collator('ko', { numeric: true, sensitivity: 'base' });

function sortValue(row: AdminRow, column: AdminSort['column']): string | number | null {
  switch (column) {
    case 'no': return null; // 기본 목록의 순번은 아래에서 정방향 또는 역방향으로 사용한다.
    case 'nickname': return row.threadCustomerName?.trim() || null;
    case 'name': return row.nameKo || row.name;
    case 'check': return row.needsCheck ? 0 : 1; // 처음 누를 때 확인이 필요한 예약이 위로 온다.
    case 'channel': return row.channel === 'wec' ? '왓츠앱' : '인스타그램';
    case 'registered': return Date.parse(row.registeredAt);
    case 'booking': {
      const date = bookingDateOf(row);
      if (!date) return null;
      const at = row.confirmedAt ?? (row.status === 'visited' && row.visitDate ? null : row.preferred1At);
      return at && kstDateOf(new Date(at)) === date ? Date.parse(at) : kstStartOf(date).getTime();
    }
    case 'status':
      if (row.status === 'reviewing') return row.confirmedAt && row.amount !== null ? 1 : 0;
      return { confirmed: 2, visited: 3, cancelled: 4 }[row.status];
    case 'amount': return row.amount;
  }
}

function compareValues(a: string | number | null, b: string | number | null, direction: number) {
  if (a === b) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return direction * (typeof a === 'number' && typeof b === 'number' ? a - b : korean.compare(String(a), String(b)));
}

export function listPage(rows: AdminRow[], query: AdminListQuery, today: string, size = 20): AdminListPage {
  const q = (query.q ?? '').trim().toLowerCase();
  // 영문과 숫자가 섞인 닉네임은 숫자만 떼어 전화번호로 검색하지 않는다.
  const digits = /^[+0-9().\s-]+$/.test(q) ? q.replace(/\D/g, '') : '';
  const tabCounts: AdminListPage['tabCounts'] = {
    all: 0, reviewing: 0, confirmed: 0, visited: 0, cancelled: 0, no_amount: 0, late: 0,
  };
  const { column, direction } = query.sort ?? { column: 'no', direction: 'asc' };
  const sign = direction === 'asc' ? 1 : -1;
  const matches: { row: AdminRow; date: string; time: number; value: string | number | null }[] = [];

  for (const row of rows) {
    if (query.channel !== 'all' && row.channel !== query.channel) continue;
    if (q && !row.name.toLowerCase().includes(q)
      && !row.nameKo?.toLowerCase().includes(q)
      && !row.threadCustomerName?.toLowerCase().includes(q)
      && !(digits && row.phoneDigits.includes(digits))) continue;

    const date = query.basis === 'booking' ? bookingDateOf(row) : row.registeredDate;
    const late = isLate(row, today);
    if (late) tabCounts.late++;

    const inBase = Boolean(q) || inRange(date, query);
    const noAmount = inBase && hasNoAmount(row);
    if (inBase) {
      tabCounts.all++;
      tabCounts[row.status]++;
      if (noAmount) tabCounts.no_amount++;
    }

    let matchesTab: boolean;
    switch (query.tab) {
      case 'late': matchesTab = late; break;
      case 'no_amount': matchesTab = noAmount; break;
      case 'all': matchesTab = inBase; break;
      default: matchesTab = inBase && row.status === query.tab;
    }
    if (matchesTab) matches.push({ row, date: date ?? '', time: Date.parse(row.registeredAt), value: sortValue(row, column) });
  }

  matches.sort((a, b) => {
    const order = compareValues(a.value, b.value, sign);
    if (order) return order;
    const original = query.tab === 'late'
      ? a.time - b.time || a.row.id.localeCompare(b.row.id)
      : b.date.localeCompare(a.date) || b.time - a.time || b.row.id.localeCompare(a.row.id);
    return column === 'no' ? sign * original : original;
  });

  const total = matches.length;
  const lastPage = Math.max(1, Math.ceil(total / size));
  let page = Math.min(Math.max(1, query.page ?? 1), lastPage);
  let focus: AdminListPage['focus'] = null;
  if (query.focusId) {
    const index = matches.findIndex(({ row }) => row.id === query.focusId);
    const found = index !== -1;
    page = found ? Math.floor(index / size) + 1 : 1;
    const row = found ? matches[index].row : rows.find((r) => r.id === query.focusId);
    focus = { found, registeredDate: row?.registeredDate ?? null };
  }

  const offset = (page - 1) * size;
  return { ids: matches.slice(offset, offset + size).map(({ row }) => row.id), total, page, tabCounts, focus };
}

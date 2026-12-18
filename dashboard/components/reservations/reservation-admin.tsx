'use client';

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { kstDateOf } from '@/domain/kst';
import { periodEndLimit, resolvePeriod } from '@/domain/period';
import type { DateRange, PeriodOptions } from '@/domain/period';
import { ALL_DATES, type AdminSort, type AdminTab, type ReservationAdminSummary } from '@/domain/reservation-admin';
import type { ReservationAdminListResponse } from '@/domain/schemas/reservation-admin';
import type { Role } from '@/lib/auth/identity';
import { api, ApiError } from '@/lib/client/api';
import { ReservationCreate } from './reservation-create';
import styles from './reservation-list.module.css';
import { ReservationDetail, type DetailMode } from './reservation-detail';
import { BASIS_LABELS, ReservationFilters } from './reservation-filters';
import type { FilterSelection } from './reservation-filters';
import { ReservationList, ReservationListControls } from './reservation-list';
import { ReservationSummary } from './reservation-summary';

type Me = { user: { role: Role }; serverTime: string };
type FocusRequest = { id: string; adjusted: boolean };
type Load<T> =
  | { state: 'pending' }
  | { state: 'done'; data: T }
  | { state: 'error'; error: unknown };

const DEFAULT_FILTER: FilterSelection = { preset: 'all', basis: 'booking', channel: 'all' };

function LoadError({ error, label, retry }: { error: unknown; label: string; retry: () => void }) {
  const status = error instanceof ApiError ? error.status : null;
  const message = status === 401 ? '로그인 화면으로 이동합니다.'
    : status === 403 ? '예약 관리에 접근할 권한이 없습니다.'
    : status === 0 ? '서버에 연결하지 못했습니다. 잠시 뒤 다시 시도하세요.'
    : `${label} 정보를 불러오지 못했습니다.`;

  return (
    <div role="alert" className="flex flex-wrap items-center gap-3 rounded-lg border p-3 text-sm">
      <p>{message}</p>
      {status !== 401 && <Button type="button" variant="outline" size="sm" onClick={retry}>다시 시도</Button>}
    </div>
  );
}

export function ReservationAdmin({ initialFocusId = null }: { initialFocusId?: string | null }) {
  const [me, setMe] = useState<Load<Me>>({ state: 'pending' });
  const [reloadMe, setReloadMe] = useState(0);

  useEffect(() => {
    let current = true;
    api.get<Me>('/api/me').then(
      (data) => { if (current) setMe({ state: 'done', data }); },
      (error: unknown) => { if (current) setMe({ state: 'error', error }); },
    );
    return () => { current = false; };
  }, [reloadMe]);

  return (
    <div className="space-y-3">
      <h1 className="text-xl font-semibold">예약 관리</h1>
      {me.state === 'pending' && <p role="status">사용자 정보를 불러오는 중입니다.</p>}
      {me.state === 'error' && <LoadError error={me.error} label="사용자"
        retry={() => { setMe({ state: 'pending' }); setReloadMe((count) => count + 1); }} />}
      {me.state === 'done' && (
        <ReservationWorkspace initialFocusId={initialFocusId} me={me.data} />
      )}
    </div>
  );
}

function DetailDrawer({ children, onClose, onEscape }: {
  children: ReactNode;
  onClose: () => void;
  onEscape: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const panel = ref.current!;
    const overflow = document.body.style.overflow;
    panel.showModal();
    document.body.style.overflow = 'hidden';
    return () => {
      panel.close();
      document.body.style.overflow = overflow;
    };
  }, []);

  return (
    <dialog ref={ref} className={styles.sidebar} aria-label="예약 상세"
      onCancel={event => {
        if (event.target !== event.currentTarget) return;
        event.preventDefault();
        onEscape();
      }}
      onClick={event => {
        if (event.target === event.currentTarget && event.clientX < event.currentTarget.getBoundingClientRect().left) onClose();
      }}>
      {children}
    </dialog>
  );
}

function ReservationWorkspace({ initialFocusId, me }: { initialFocusId: string | null; me: Me }) {
  const today = kstDateOf(new Date(me.serverTime));
  const canDelete = me.user.role === 'admin';
  const [selection, setSelection] = useState<FilterSelection>(DEFAULT_FILTER);
  const [maxBookingDate, setMaxBookingDate] = useState<string | null>(null);
  const [tab, setTab] = useState<AdminTab>('all');
  const [sort, setSort] = useState<AdminSort>({ column: 'no', direction: 'asc' });
  const [search, setSearch] = useState('');
  const [q, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [focus, setFocus] = useState<FocusRequest | null>(initialFocusId ? { id: initialFocusId, adjusted: false } : null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [mode, setMode] = useState<DetailMode>('overview');
  const [creating, setCreating] = useState(false);
  const [notice, setNotice] = useState('');
  const [summary, setSummary] = useState<Load<ReservationAdminSummary>>({ state: 'pending' });
  const [list, setList] = useState<Load<ReservationAdminListResponse>>({ state: 'pending' });
  const [lastList, setLastList] = useState<ReservationAdminListResponse>();
  const [reloadSummary, setReloadSummary] = useState(0);
  const [reloadList, setReloadList] = useState(0);

  const { basis, channel } = selection;
  const options: PeriodOptions = { ...selection, allowFuture: basis === 'booking', maxBookingDate };
  const { from, to } = selection.preset === 'all' ? ALL_DATES : resolvePeriod(selection.preset, today, options);
  const searchPending = search.trim() !== q;

  useEffect(() => {
    if (!searchPending) return;
    const timer = window.setTimeout(() => {
      setSelectedId(null);
      setQuery(search.trim());
      setPage(1);
      setFocus(null);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [search, searchPending]);

  useEffect(() => {
    let current = true;
    setSummary({ state: 'pending' });
    api.get<ReservationAdminSummary>('/api/reservations/summary', { from, to, basis, channel }).then(
      (data) => {
        if (!current) return;
        setSummary({ state: 'done', data });
        setMaxBookingDate(data.maxBookingDate);
      },
      (error: unknown) => { if (current) setSummary({ state: 'error', error }); },
    );
    return () => { current = false; };
  }, [from, to, basis, channel, reloadSummary]);

  useEffect(() => {
    if (searchPending) return;
    let current = true;
    setList({ state: 'pending' });
    api.send<ReservationAdminListResponse>('POST', '/api/reservations/list', {
      from, to, basis, channel, tab, q: q || undefined, page, focusId: focus?.id, sort,
    }).then(
      (data) => {
        if (!current) return;
        if (focus && data.focus) {
          if (data.focus.found) {
            setMode('overview');
            setSelectedId(focus.id);
            setCreating(false);
          } else if (data.focus.registeredDate && !focus.adjusted) {
            setSelection({
              preset: 'custom', basis: 'registered', channel: 'all',
              custom: { from: data.focus.registeredDate, to: today },
            });
            setSearch('');
            setQuery('');
            setTab('all');
            setPage(1);
            setFocus({ id: focus.id, adjusted: true });
            return;
          } else {
            setNotice('예약을 찾을 수 없습니다. 현재 목록에서 다른 예약을 선택할 수 있습니다.');
          }
        }
        setList({ state: 'done', data });
        setLastList(data);
      },
      (error: unknown) => { if (current) setList({ state: 'error', error }); },
    );
    return () => { current = false; };
  }, [from, to, basis, channel, tab, q, page, focus, reloadList, searchPending, today, sort]);

  function changeFilter(next: FilterSelection) {
    // 등록일 기준으로 바꿀 때 미래 주 선택을 이번 주로 되돌린다.
    const limit = periodEndLimit(today, { ...options, allowFuture: next.basis === 'booking' });
    if (next.week && next.week > limit) next = { ...next, week: undefined };
    setSelectedId(null);
    setSelection(next);
    setPage(1);
    setFocus(null);
  }

  function applyCustom(draft: DateRange) {
    const custom = resolvePeriod('custom', today, { ...options, custom: draft });
    changeFilter({ ...selection, custom });
    return custom;
  }

  function chooseTab(next: AdminTab) {
    setSelectedId(null);
    setTab(next);
    setPage(1);
    setFocus(null);
  }

  function choosePage(next: number) {
    setFocus(null);
    setSelectedId(null);
    setPage(next);
  }

  function chooseSort(column: AdminSort['column']) {
    choosePage(1);
    setSort(current => ({
      column,
      direction: current.column === column && current.direction === 'asc' ? 'desc' : 'asc',
    }));
  }

  function selectRow(id: string, next: DetailMode = 'overview') {
    setMode(next);
    setNotice('');
    if (focus && lastList) setPage(lastList.page);
    setFocus(null);
    setSelectedId(id);
    setCreating(false);
  }

  function reloadReservations() {
    setReloadSummary((count) => count + 1);
    setReloadList((count) => count + 1);
  }

  function openCreate() {
    if (focus && lastList) setPage(lastList.page);
    setFocus(null);
    setNotice('');
    setCreating(true);
  }

  function closeDetail() {
    if (focus && lastList) setPage(lastList.page);
    setFocus(null);
    setSelectedId(null);
  }

  function reservationCreated(id: string, status: number, count = 1) {
    setCreating(false);
    setSelectedId(null);
    setNotice(status !== 201 ? '이미 저장된 예약입니다.' : count > 1 ? `동반 예약 ${count}명을 등록했습니다.` : '새 예약을 등록했습니다.');
    setQuery(search.trim());
    setFocus({ id, adjusted: false });
    reloadReservations();
  }

  function reservationDeleted(id: string) {
    setSelectedId((current) => current === id ? null : current);
    setFocus((current) => current?.id === id ? null : current);
    reloadReservations();
  }

  const rows = lastList?.rows ?? [];
  const index = rows.findIndex(row => row.id === selectedId);
  return (
    <>
      <ReservationFilters selection={selection} range={{ from, to }} today={today} options={options}
        onChange={changeFilter} onApply={applyCustom} />
      {summary.state === 'pending' && <p role="status" className="text-sm text-muted-foreground">예약 요약을 불러오는 중입니다.</p>}
      {summary.state === 'error' && <LoadError error={summary.error} label="예약 요약" retry={() => setReloadSummary((count) => count + 1)} />}
      {summary.state === 'done' && <ReservationSummary summary={summary.data} basis={basis} onTab={chooseTab} />}
      <ReservationListControls tab={tab} tabCounts={lastList?.tabCounts} search={search}
        onSearch={setSearch} onTab={chooseTab} onCreate={openCreate} />
      {notice && <p role="status" className="rounded-md bg-muted p-3 text-sm">{notice}</p>}
      <div className={styles.workspace}>
        <div className="min-w-0 space-y-2">
          {(list.state === 'pending' || searchPending) && <p role="status" className="text-sm text-muted-foreground">예약 목록을 불러오는 중입니다.</p>}
          {list.state === 'error' && !searchPending && <LoadError error={list.error} label="예약 목록" retry={() => setReloadList((count) => count + 1)} />}
          {lastList && (
            <ReservationList result={lastList} today={today} sort={sort} onSort={chooseSort}
              sortLabel={tab === 'late' ? '오래 기다린 순' : `${BASIS_LABELS[basis]}이 늦은 순`}
              tab={tab} selectedId={selectedId} pending={list.state !== 'done' || searchPending} onPage={choosePage} onSelect={selectRow} />
          )}
        </div>
        {selectedId && <DetailDrawer onClose={closeDetail}
          onEscape={() => mode === 'more' ? setMode('overview') : closeDetail()}>
          <ReservationDetail selectedId={selectedId} today={today} canDelete={canDelete}
            mode={mode} onMode={setMode} position={index >= 0 ? `${index + 1} / ${rows.length}` : ''}
            onPrevious={index > 0 ? () => selectRow(rows[index - 1].id) : undefined}
            onNext={index >= 0 && index + 1 < rows.length ? () => selectRow(rows[index + 1].id) : undefined}
            onClose={closeDetail} onSaved={reloadReservations} onDeleted={reservationDeleted} />
        </DetailDrawer>}
      </div>
      {creating && <ReservationCreate today={today} onClose={() => setCreating(false)} onCreated={reservationCreated} />}
    </>
  );
}

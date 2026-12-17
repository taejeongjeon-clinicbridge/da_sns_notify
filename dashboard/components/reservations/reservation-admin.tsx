'use client';

import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { kstDateOf } from '@/domain/kst';
import { periodEndLimit, resolvePeriod } from '@/domain/period';
import type { DateRange, PeriodOptions } from '@/domain/period';
import type { AdminTab, ReservationAdminSummary } from '@/domain/reservation-admin';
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

const DEFAULT_FILTER: FilterSelection = { preset: 'thisMonth', basis: 'booking', channel: 'all' };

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
      {me.state !== 'done' && <h1 className="text-xl font-semibold">예약 관리</h1>}
      {me.state === 'pending' && <p role="status">사용자 정보를 불러오는 중입니다.</p>}
      {me.state === 'error' && <LoadError error={me.error} label="사용자"
        retry={() => { setMe({ state: 'pending' }); setReloadMe((count) => count + 1); }} />}
      {me.state === 'done' && (
        <ReservationWorkspace initialFocusId={initialFocusId} me={me.data} />
      )}
    </div>
  );
}

function ReservationWorkspace({ initialFocusId, me }: { initialFocusId: string | null; me: Me }) {
  const today = kstDateOf(new Date(me.serverTime));
  const canDelete = me.user.role === 'admin';
  const [selection, setSelection] = useState<FilterSelection>(DEFAULT_FILTER);
  const [maxBookingDate, setMaxBookingDate] = useState<string | null>(null);
  const [tab, setTab] = useState<AdminTab>('all');
  const [search, setSearch] = useState('');
  const [q, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [focus, setFocus] = useState<FocusRequest | null>(initialFocusId ? { id: initialFocusId, adjusted: false } : null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [mode, setMode] = useState<DetailMode>('overview');
  const [filters, setFilters] = useState(false);
  const [creating, setCreating] = useState(false);
  const [notice, setNotice] = useState('');
  const [summary, setSummary] = useState<Load<ReservationAdminSummary>>({ state: 'pending' });
  const [list, setList] = useState<Load<ReservationAdminListResponse>>({ state: 'pending' });
  const [lastList, setLastList] = useState<ReservationAdminListResponse>();
  const [reloadSummary, setReloadSummary] = useState(0);
  const [reloadList, setReloadList] = useState(0);

  const { basis, channel } = selection;
  const options: PeriodOptions = { ...selection, allowFuture: basis === 'booking', maxBookingDate };
  const { from, to } = resolvePeriod(selection.preset, today, options);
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
      from, to, basis, channel, tab, q: q || undefined, page, focusId: focus?.id,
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
  }, [from, to, basis, channel, tab, q, page, focus, reloadList, searchPending, today]);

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

  function reservationCreated(id: string, status: number) {
    setCreating(false);
    setSelectedId(null);
    setNotice(status === 201 ? '새 예약을 등록했습니다.' : '이미 저장된 예약입니다.');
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
  const special = tab === 'late' || tab === 'no_amount';
  return (
    <div className={styles.workspace}>
      <div className={styles.main}>
        <div className="space-y-3">
          <ReservationListControls tab={tab} tabCounts={lastList?.tabCounts} search={search}
            onSearch={setSearch} onTab={chooseTab} onCreate={openCreate}
            filter={<Button size="sm" variant={filters ? 'secondary' : 'outline'} aria-expanded={filters}
              onClick={() => setFilters(!filters)}>
              <svg width="16" height="16" className="mr-1" viewBox="0 0 20 20" stroke="currentColor" fill="none" aria-hidden="true">
                <path d="M2 6h3m4 0h9M2 14h9m4 0h3"/><circle cx="7" cy="6" r="2"/><circle cx="13" cy="14" r="2"/>
              </svg>필터
            </Button>} />
          {filters && <div className="space-y-3 rounded-xl border p-4">
            <ReservationFilters selection={selection} range={{ from, to }} today={today} options={options}
              onChange={changeFilter} onApply={applyCustom} />
            {summary.state === 'pending' && <p role="status" className="text-sm text-muted-foreground">예약 요약을 불러오는 중입니다.</p>}
            {summary.state === 'error' && <LoadError error={summary.error} label="예약 요약" retry={() => setReloadSummary(n => n + 1)} />}
            {summary.state === 'done' && <ReservationSummary summary={summary.data} basis={basis} onTab={chooseTab} />}
          </div>}
          {special && <Button size="sm" variant="secondary" onClick={() => chooseTab('all')}>
            {tab === 'late' ? '응대 지연' : '금액 미입력'} 해제
          </Button>}
          {notice && <p role="status" className="rounded-md bg-muted p-3 text-sm">{notice}</p>}
          {list.state === 'pending' && !lastList && <p role="status" className="text-sm">예약을 불러오는 중입니다.</p>}
          {list.state === 'error' && <LoadError error={list.error} label="예약 목록" retry={() => setReloadList(n => n + 1)} />}
          {lastList && <ReservationList result={lastList} today={today}
            sortLabel={tab === 'late' ? '오래 기다린 순' : q ? '전체 기간 검색' : `${BASIS_LABELS[basis]} ${from} ~ ${to} · 한국 시간`}
            tab={tab} selectedId={selectedId} pending={list.state !== 'done' || searchPending} onPage={choosePage} onSelect={selectRow} />}
        </div>
      </div>
      {selectedId && <aside className={styles.sidebar} aria-label="예약 상세" key={selectedId}>
        <ReservationDetail selectedId={selectedId} today={today} canDelete={canDelete}
          mode={mode} onMode={setMode} position={index >= 0 ? `${index + 1} / ${rows.length}` : ''}
          onPrevious={index > 0 ? () => selectRow(rows[index - 1].id) : undefined}
          onNext={index >= 0 && index + 1 < rows.length ? () => selectRow(rows[index + 1].id) : undefined}
          onClose={closeDetail} onSaved={reloadReservations} onDeleted={reservationDeleted} />
      </aside>}
      {creating && <ReservationCreate today={today} onClose={() => setCreating(false)} onCreated={reservationCreated} />}
    </div>
  );
}

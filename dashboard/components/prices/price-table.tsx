'use client';

import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { ListPagination } from '@/components/ui/list-pagination';
import { addDays, kstDateOf } from '@/domain/kst';
import { priceRowErrorReason } from '@/domain/price-import';
import { priceRowSchema, type PriceItem, type PriceRow } from '@/domain/schemas/price';
import type { Role } from '@/lib/auth/identity';
import { api, ApiError } from '@/lib/client/api';
import { PriceImport } from './price-import';

const PRICE_PATH = '/api/price-items';
const PAGE_SIZE = 20;
const CARD = 'rounded-lg border bg-card p-4';
const INPUT = 'h-9 w-full rounded-md border border-input bg-background px-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';
const ERROR = 'break-keep text-sm text-red-700';
const CELL = 'px-2 py-1.5';
const won = new Intl.NumberFormat('ko-KR');

type Draft = { name: string; price: string; keywords: string; eventMonth: string };
const EMPTY: Draft = { name: '', price: '', keywords: '', eventMonth: '' };

function monthLabel(month: string) {
  return `${month.slice(0, 4)}년 ${Number(month.slice(5))}월 이벤트`;
}

function eventMonths(items: PriceItem[]) {
  return [...new Set(items.flatMap(({ eventMonth }) => eventMonth ?? []))].sort();
}

function sortPrices(items: PriceItem[]) {
  return items.sort((a, b) =>
    a.name.localeCompare(b.name, 'ko') || (a.eventMonth ?? '').localeCompare(b.eventMonth ?? '') || a.id.localeCompare(b.id));
}

function errorMessage(error: unknown) {
  if (!(error instanceof ApiError)) return '서버 오류가 발생했습니다.';
  if (error.code === 'DUPLICATE') return '같은 시술명과 적용 월의 가격이 이미 있습니다.';
  return error.message;
}

function draftOf(item: PriceItem): Draft {
  return { name: item.name, price: won.format(item.price), keywords: item.keywords.join(', '), eventMonth: item.eventMonth ?? '' };
}

function priceOf(draft: Draft): PriceRow {
  const text = draft.price.trim();
  const integer = /^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(text);
  const result = priceRowSchema.safeParse({
    name: draft.name,
    price: integer ? Number(text.replaceAll(',', '')) : NaN,
    keywords: draft.keywords.split(','),
    eventMonth: draft.eventMonth || null,
  });
  if (!result.success) throw new ApiError('VALIDATION', 400, priceRowErrorReason(result.error.issues[0]?.path[0]));
  return result.data;
}

function PriceFields({ draft, months, disabled, onChange, inCells = false }: {
  draft: Draft;
  months: string[];
  disabled: boolean;
  onChange: (draft: Draft) => void;
  inCells?: boolean;
}) {
  const direct = draft.eventMonth !== '' && !months.includes(draft.eventMonth);
  const [selectDirect, setSelectDirect] = useState(false);
  const showMonthInput = direct || selectDirect;
  const field = (input: ReactNode) => inCells ? <td className={CELL}>{input}</td> : input;

  return (
    <>
      {field(<input className={INPUT} aria-label="시술명" placeholder="시술명 (예: 피코토닝 1회)"
        value={draft.name} disabled={disabled} onChange={(e) => onChange({ ...draft, name: e.target.value })} />)}
      {field(<input className={`${INPUT} text-right tabular-nums`} aria-label="가격 (원)" placeholder="가격 (원)" inputMode="numeric"
        value={draft.price} disabled={disabled} onChange={(e) => onChange({ ...draft, price: e.target.value })} />)}
      {field(<input className={INPUT} aria-label="찾는 말" value={draft.keywords} disabled={disabled}
        placeholder={draft.eventMonth ? '비우면 같은 이름 공통 행의 찾는 말 사용' : '찾는 말 (예: pico toning, pico)'}
        onChange={(e) => onChange({ ...draft, keywords: e.target.value })} />)}
      {field(<div className="space-y-1">
        <select className={INPUT} aria-label="적용" value={showMonthInput ? 'direct' : draft.eventMonth} disabled={disabled}
          onChange={(e) => {
            const value = e.target.value;
            setSelectDirect(value === 'direct');
            if (value !== 'direct') onChange({ ...draft, eventMonth: value });
            else if (!draft.eventMonth) onChange({ ...draft, eventMonth: months[0] ?? '2000-01' });
          }}>
          <option value="">공통</option>
          {months.map((month) => <option key={month} value={month}>{monthLabel(month)}</option>)}
          <option value="direct">월 직접 선택</option>
        </select>
        {showMonthInput && (
          <input className={INPUT} aria-label="적용 월" type="text" placeholder="YYYY-MM" maxLength={7}
            value={draft.eventMonth} disabled={disabled} onChange={(e) => onChange({ ...draft, eventMonth: e.target.value })} />
        )}
      </div>)}
    </>
  );
}

function AddPrice({ months, onAdded }: { months: string[]; onAdded: (item: PriceItem) => void }) {
  const [draft, setDraft] = useState(EMPTY);
  const [revision, setRevision] = useState(0);
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const locked = useRef(false);

  async function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (locked.current) return;
    locked.current = true;
    setPending(true);
    setError('');
    try {
      const { item } = await api.send<{ item: PriceItem }>('POST', PRICE_PATH, priceOf(draft));
      onAdded(item);
      setDraft(EMPTY);
      setRevision((previous) => previous + 1);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      locked.current = false;
      setPending(false);
    }
  }

  return (
    <form aria-label="시술 추가" onSubmit={add}>
      <h2 className="text-sm font-semibold">시술 추가</h2>
      <div className="mt-2 grid grid-cols-1 items-start gap-2 sm:grid-cols-2 lg:grid-cols-[1.3fr_8rem_1.6fr_11rem_auto]">
        <PriceFields key={revision} draft={draft} months={months} disabled={pending} onChange={setDraft} />
        <Button size="sm" disabled={pending}>추가</Button>
      </div>
      {error && <p role="alert" className={`mt-2 ${ERROR}`}>{error}</p>}
    </form>
  );
}

type PriceEdit = { changes?: Draft; pending?: boolean; error?: string };

function EditablePrice({ item, months, edit, onEdit, onSaved, onDeleted }: {
  item: PriceItem;
  months: string[];
  edit?: PriceEdit;
  onEdit: (patch: PriceEdit | null) => void;
  onSaved: (item: PriceItem) => void;
  onDeleted: (id: string) => void;
}) {
  const { changes, pending = false, error } = edit ?? {};
  const locked = useRef(false);
  const draft = changes ?? draftOf(item);

  async function write(method: 'PATCH' | 'DELETE') {
    if (locked.current) return;
    if (method === 'DELETE' && !window.confirm(`"${item.name}" (${item.eventMonth ? monthLabel(item.eventMonth) : '공통'}) 가격을 삭제할까요?`)) return;
    locked.current = true;
    onEdit({ pending: true, error: '' });
    try {
      const path = `${PRICE_PATH}/${item.id}`;
      if (method === 'PATCH') {
        const row = priceOf(draft);
        const patch: Partial<PriceRow> = {};
        if (row.name !== item.name) patch.name = row.name;
        if (row.price !== item.price) patch.price = row.price;
        if (row.eventMonth !== item.eventMonth) patch.eventMonth = row.eventMonth;
        if (row.keywords.join(', ') !== item.keywords.join(', ')) patch.keywords = row.keywords;
        if (Object.keys(patch).length) {
          const { item: updated } = await api.send<{ item: PriceItem }>('PATCH', path, patch);
          onSaved(updated);
        }
      } else {
        await api.send<null>('DELETE', path);
        onDeleted(item.id);
      }
      onEdit(null);
    } catch (err) {
      onEdit({ pending: false, error: errorMessage(err) });
    } finally {
      locked.current = false;
    }
  }

  return (
    <tr className="border-t align-top">
      <PriceFields inCells draft={draft} months={months} disabled={pending} onChange={changes => onEdit({ changes })} />
      <td className={CELL}>
        <div className="flex gap-1">
          <Button type="button" size="sm" variant="outline" disabled={pending || !changes} onClick={() => void write('PATCH')}>저장</Button>
          <Button type="button" size="sm" variant="outline" disabled={pending}
            aria-label={`${item.name} 삭제`} onClick={() => void write('DELETE')}>삭제</Button>
        </div>
        {error && <p role="alert" className={`mt-1 ${ERROR}`}>{error}</p>}
      </td>
    </tr>
  );
}

function ReadOnlyPrice({ item }: { item: PriceItem }) {
  return (
    <tr className="border-t">
      <td className={CELL}>{item.name}</td>
      <td className={`${CELL} whitespace-nowrap text-right tabular-nums`}>{won.format(item.price)}원</td>
      <td className={CELL}>{item.keywords.join(', ') || (item.eventMonth ? '공통 행의 찾는 말 사용' : '—')}</td>
      <td className={`${CELL} whitespace-nowrap`}>{item.eventMonth ? monthLabel(item.eventMonth) : '공통'}</td>
    </tr>
  );
}

type Loaded = { items: PriceItem[]; role: Role; serverTime: string };

export function PriceTable() {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [loadError, setLoadError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('all');
  const [page, setPage] = useState(1);
  const table = useRef<HTMLDivElement>(null);
  // 화면에서 사라지는 행의 수정 내용과 진행 중인 저장 상태도 유지한다.
  const [edits, setEdits] = useState(() => new Map<string, PriceEdit>());
  function updateEdit(id: string, patch: PriceEdit | null) {
    setEdits(previous => {
      const next = new Map(previous);
      if (patch) next.set(id, { ...previous.get(id), ...patch });
      else next.delete(id);
      return next;
    });
  }

  function changePage(next: number) {
    if (page === next) return;
    setPage(next);
    if (table.current && table.current.getBoundingClientRect().top < 0) {
      table.current.scrollIntoView({ block: 'start' });
    }
  }
  const changesDuringRefresh = useRef<Map<string, PriceItem | null> | null>(null);

  useEffect(() => {
    let active = true;
    void Promise.all([
      api.get<{ items: PriceItem[] }>(PRICE_PATH),
      api.get<{ user: { role: Role }; serverTime: string }>('/api/me'),
    ]).then(([{ items }, { user, serverTime }]) => {
      if (active) setLoaded({ items, role: user.role, serverTime });
    }).catch((error: unknown) => {
      if (active) setLoadError(errorMessage(error));
    });
    return () => { active = false; };
  }, [attempt]);

  function save(item: PriceItem) {
    changesDuringRefresh.current?.set(item.id, item);
    setLoaded((current) => current && {
      ...current, items: sortPrices([...current.items.filter(({ id }) => id !== item.id), item]),
    });
  }

  function remove(id: string) {
    changesDuringRefresh.current?.set(id, null);
    setLoaded((current) => current && { ...current, items: current.items.filter((item) => item.id !== id) });
  }

  async function refreshItems() {
    // 목록을 읽는 동안 응답을 받은 단건 변경은 새 목록에도 보존한다.
    const changes = new Map<string, PriceItem | null>();
    changesDuringRefresh.current = changes;
    try {
      const { items } = await api.get<{ items: PriceItem[] }>(PRICE_PATH);
      const updated = items.filter(({ id }) => !changes.has(id));
      for (const item of changes.values()) if (item) updated.push(item);
      setLoaded((current) => current && { ...current, items: sortPrices(updated) });
    } finally {
      changesDuringRefresh.current = null;
    }
  }

  const items = useMemo(() => loaded?.items ?? [], [loaded]);
  const admin = loaded?.role === 'admin';
  const months = useMemo(() => eventMonths(items), [items]);
  const filterMonths = [...new Set([...months, ...(filter !== 'all' && filter !== 'common' ? [filter] : [])])].sort();
  const today = loaded ? kstDateOf(new Date(loaded.serverTime)) : '';
  const nextMonth = today && addDays(`${today.slice(0, 7)}-01`, 32).slice(0, 7);
  const selectableMonths = today ? [...new Set([today.slice(0, 7), nextMonth, ...months])] : months;
  const search = query.trim().toLowerCase();
  const visible = useMemo(() => items.filter((item) =>
    (filter === 'all' || (item.eventMonth ?? 'common') === filter) &&
    [item.name, ...item.keywords].some((text) => text.toLowerCase().includes(search))), [items, filter, search]);
  const lastPage = Math.max(1, Math.ceil(visible.length / PAGE_SIZE));
  if (page > lastPage) setPage(lastPage);
  const offset = (page - 1) * PAGE_SIZE;
  const pageRows = visible.slice(offset, offset + PAGE_SIZE);

  return (
    <div className="mx-auto max-w-7xl space-y-3">
      <header className={CARD}>
        <h1 className="text-base font-semibold">가격표</h1>
        <p className="mt-1 break-keep text-sm text-muted-foreground">
          예약 관리와 수신함에서 희망 시술의 가격을 찾을 때 이 가격표를 함께 씁니다. 이미 저장된 예약은 저장 당시 금액을 유지합니다.
        </p>
      </header>
      {!loaded ? loadError ? (
        <div className={`${CARD} flex flex-wrap items-center gap-3`}>
          <p role="alert" className={ERROR}>가격표를 불러오지 못했습니다. {loadError}</p>
          <Button type="button" size="sm" variant="outline" onClick={() => { setLoadError(''); setAttempt(attempt + 1); }}>다시 시도</Button>
        </div>
      ) : <p role="status">가격표를 불러오는 중…</p> : (
        <>
          <div className={`${CARD} flex flex-wrap items-center gap-x-5 gap-y-2`}>
            <div className="flex flex-wrap items-center gap-1" role="group" aria-label="적용 필터">
              <span className="mr-1 text-sm text-muted-foreground">적용</span>
              {[['all', '전체'], ['common', '공통'], ...filterMonths.map((month) => [month, monthLabel(month)])].map(([value, label]) => (
                <Button key={value} type="button" size="sm" variant={value === filter ? 'default' : 'outline'}
                  aria-pressed={value === filter} onClick={() => { setFilter(value); setPage(1); }}>{label}</Button>
              ))}
            </div>
            <div className="min-w-44 flex-1">
              <input className={INPUT} type="search" aria-label="시술명 또는 찾는 말 검색" placeholder="시술명 또는 찾는 말 검색"
                value={query} onChange={(e) => { setQuery(e.target.value); setPage(1); }} />
            </div>
            <p className="text-sm text-muted-foreground" aria-live="polite">{items.length}개 중 {visible.length}개</p>
          </div>

          {admin && (
            <section className={CARD}>
              <AddPrice months={selectableMonths} onAdded={save} />
              <PriceImport exampleMonth={nextMonth} onApplied={refreshItems} />
            </section>
          )}

          <div ref={table} className="scroll-mt-3 overflow-hidden rounded-lg border bg-card">
            <div role="region" aria-label="가격표 목록" tabIndex={0} className="overflow-x-auto">
            <table className={`${admin ? 'min-w-[54rem]' : 'min-w-[34rem]'} w-full text-sm`}>
              <thead className="bg-muted text-left">
                <tr>
                  <th scope="col" className={CELL}>시술명</th>
                  <th scope="col" className={`${CELL} w-32 text-right`}>가격 (원)</th>
                  <th scope="col" className={CELL}>찾는 말 (영어·별칭)</th>
                  <th scope="col" className={`${CELL} w-44`}>적용</th>
                  {admin && <th scope="col" className={`${CELL} w-32`}><span className="sr-only">행 관리</span></th>}
                </tr>
              </thead>
              <tbody>
                {pageRows.map((item) => admin
                  ? <EditablePrice key={item.id} item={item} months={selectableMonths} edit={edits.get(item.id)}
                      onEdit={patch => updateEdit(item.id, patch)} onSaved={save} onDeleted={remove} />
                  : <ReadOnlyPrice key={item.id} item={item} />)}
                {!visible.length && (
                  <tr><td colSpan={admin ? 5 : 4} className="p-6 text-center text-muted-foreground">조건에 맞는 시술이 없습니다.</td></tr>
                )}
              </tbody>
            </table>
            </div>
            <ListPagination label="가격표 목록" page={page} pageSize={PAGE_SIZE} rowCount={pageRows.length}
              total={visible.length} onPage={changePage} />
          </div>
          <aside className="rounded-md bg-muted px-3 py-2 text-sm text-muted-foreground">
            <strong>희망 시술을 찾는 방법</strong>
            <p className="mt-1 break-keep">
              예약의 관심 시술에 시술명이나 찾는 말이 들어 있으면 가격을 가져옵니다. 영어 표현도 넣을 수 있습니다(예. acne scar, pico).
              예약일과 같은 달의 이벤트 가격이 있으면 그 가격을 쓰고, 다른 달에는 공통 가격을 씁니다.
            </p>
          </aside>
        </>
      )}
    </div>
  );
}

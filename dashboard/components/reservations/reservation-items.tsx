'use client';

import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { amountOf } from '@/domain/amount';
import { copyPriceItem, matchItems, selectPriceRows } from '@/domain/price-match';
import type { ReservationAdminSummary } from '@/domain/reservation-admin';
import type { PriceItem } from '@/domain/schemas/price';
import { putItemsSchema, type Item } from '@/domain/schemas/reservation';
import { api, ApiError } from '@/lib/client/api';
import { INPUT_CLASS } from './reservation-fields';

const MAX_ITEMS = 50;
const MAX_QTY = 999;
const MAX_PRICE = 1_000_000_000;
const itemsSchema = putItemsSchema.shape.items;
const amountLabel = (amount: number | null) => amount === null ? '금액 미입력' : `${amount.toLocaleString('ko-KR')}원`;

type ItemListProps = {
  items: Item[];
  amount: number | null;
  hint?: string;
};

export function ReservationItemsSummary({ items, amount, hint }: ItemListProps) {
  return (
    <section className="space-y-2 border-t pt-4">
      <h3 className="text-sm font-semibold">시술·매출</h3>
      {items.length > 0 && (
        <ul className="space-y-1 text-sm">
          {items.map((item, index) => (
            <li key={index} className="flex justify-between gap-3">
              <span className="break-words">{item.name} × {item.qty}</span>
              <span className="shrink-0 tabular-nums">{amountLabel(item.unitPrice * item.qty)}</span>
            </li>
          ))}
        </ul>
      )}
      <p className="text-sm font-semibold">{amountLabel(amount)}</p>
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </section>
  );
}

type ItemsProps = {
  value: Item[];
  concerns: string;
  requestedTreatment?: string;
  bookingMonth: string;
  registeredDate: string;
  onChange: (items: Item[]) => void;
  onSave?: () => void;
  savedAmount?: number | null;
  hint?: string;
  disabled?: boolean;
  error?: string;
};

export function ReservationItemsEditor({
  value, concerns, requestedTreatment, bookingMonth, registeredDate, onChange, onSave, savedAmount, hint, disabled, error,
}: ItemsProps) {
  const suggestions = useId();
  const [open, setOpen] = useState(false);
  const [highlight, setHighlight] = useState(-1);
  const [prices, setPrices] = useState<PriceItem[]>();
  const [priceError, setPriceError] = useState(false);
  const [retry, setRetry] = useState(0);
  const [search, setSearch] = useState('');
  const [message, setMessage] = useState('');
  const [matching, setMatching] = useState(false);
  const [averaging, setAveraging] = useState(false);
  const revision = useRef(0);
  const inFlight = useRef(false);
  const active = useRef(false);
  const autoFill = useRef(value.length === 0);
  const initial = useRef({ concerns, bookingMonth, onChange });

  useLayoutEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);

  useLayoutEffect(() => {
    revision.current++;
  }, [bookingMonth, registeredDate, concerns, value, disabled]);

  useEffect(() => {
    let current = true;
    setPriceError(false);
    api.get<{ items: PriceItem[] }>('/api/price-items').then(
      (data) => {
        if (!current) return;
        setPrices(data.items);
        if (autoFill.current) {
          autoFill.current = false;
          const draft = matchItems(initial.current.concerns, data.items, initial.current.bookingMonth);
          if (draft.length) initial.current.onChange(draft);
        }
      },
      () => { if (current) setPriceError(true); },
    );
    return () => { current = false; };
  }, [retry]);

  const applicable = selectPriceRows(prices ?? [], bookingMonth);
  const query = search.trim().toLowerCase();
  const matches = applicable.filter(item => item.name.toLowerCase().includes(query));
  const selected = open && highlight >= 0 ? matches[highlight] : undefined;
  const valid = itemsSchema.safeParse(value).success;
  const amount = savedAmount !== undefined ? savedAmount : valid ? amountOf(value) : null;

  function change(items: Item[]) {
    autoFill.current = false;
    revision.current++;
    setMessage('');
    onChange(items);
  }

  function edit(index: number, patch: Partial<Item>) {
    change(value.map((item, i) => i === index ? { ...item, ...patch } : item));
  }

  function addPrice(row = applicable.find(item => item.name === search.trim())) {
    setOpen(false);
    setHighlight(-1);
    if (!row) {
      setMessage('이번 달에 적용할 가격표에서 시술을 고르세요.');
      return;
    }
    const index = value.findIndex((item) => item.priceItemId === row.id);
    if (index !== -1) {
      const qty = value[index].qty;
      if (!Number.isInteger(qty) || qty < 1 || qty >= MAX_QTY) {
        setMessage('기존 시술의 수량을 확인하세요. 수량은 1~999입니다.');
        return;
      }
      edit(index, { qty: qty + 1 });
    } else {
      if (value.length >= MAX_ITEMS) {
        setMessage('시술은 50줄까지 넣을 수 있습니다.');
        return;
      }
      change([...value, copyPriceItem(row)]);
    }
    setSearch('');
  }

  async function match() {
    if (inFlight.current || !window.confirm('지금 적힌 관심 시술로 찾아 현재 시술 목록 전체를 바꿀까요?')) return;
    inFlight.current = true;
    setMatching(true);
    setMessage('');
    const started = revision.current;
    try {
      const { items } = await api.send<{ items: Item[] }>('POST', '/api/price-items/match', { concerns, bookingMonth });
      if (active.current && started === revision.current) change(items);
    } catch (error) {
      if (active.current && started === revision.current) {
        setMessage(error instanceof ApiError ? error.message : '희망 시술을 다시 찾지 못했습니다.');
      }
    } finally {
      inFlight.current = false;
      if (active.current) setMatching(false);
    }
  }

  async function applyAverageTicket() {
    if (inFlight.current
      || (value.length > 0 && !window.confirm('현재 시술 목록 전체를 객단가로 바꿀까요?'))) return;
    inFlight.current = true;
    autoFill.current = false; // 늦게 온 가격표가 객단가를 덮어쓰지 않게 한다.
    setAveraging(true);
    setMessage('');
    const started = revision.current;
    try {
      // 예약 관리에서 등록일 기준·통합으로 등록월 1일~등록일을 조회한 객단가 카드와 같은 금액이다.
      const { avgTicket } = await api.get<ReservationAdminSummary>('/api/reservations/summary', {
        from: `${registeredDate.slice(0, 7)}-01`, to: registeredDate, basis: 'registered', channel: 'all',
      });
      if (!active.current || started !== revision.current) return;
      if (avgTicket === null) {
        setMessage('등록월 1일부터 등록일까지 매출이 발생한 예약이 없어 객단가를 적용할 수 없습니다.');
        return;
      }
      change([{
        name: '객단가', unitPrice: Math.round(avgTicket), qty: 1, eventMonth: null, custom: true, priceItemId: null,
      }]);
    } catch (error) {
      if (active.current && started === revision.current) {
        setMessage(error instanceof ApiError ? error.message : '객단가를 불러오지 못했습니다.');
      }
    } finally {
      inFlight.current = false;
      if (active.current) setAveraging(false);
    }
  }

  return (
    <fieldset disabled={disabled} className="space-y-3 border-t pt-4" aria-label="시술·매출">
      <h3 className="text-sm font-semibold">시술·매출</h3>
      <p className="text-xs text-muted-foreground">{bookingMonth} 가격표</p>
      {value.length === 0 && <p className="text-sm text-muted-foreground">가격표에서 시술을 선택하거나 직접 항목을 추가하세요.</p>}
      {value.map((item, index) => (
        <div key={index} className="space-y-2 rounded-md border p-2">
          {item.custom
            ? <input aria-label="항목 이름" className={INPUT_CLASS} maxLength={200} placeholder="항목 이름"
                value={item.name} onChange={(event) => edit(index, { name: event.target.value })} />
            : <p className="break-words text-sm font-medium">{item.name}{item.eventMonth && ` · ${item.eventMonth} 이벤트`}</p>}
          <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] items-end gap-2">
            <label className="space-y-1 text-xs">
              <span>단가 (원)</span>
              <input type="number" className={INPUT_CLASS} min={-MAX_PRICE} max={MAX_PRICE}
                value={Number.isNaN(item.unitPrice) ? '' : item.unitPrice}
                onChange={(event) => edit(index, { unitPrice: event.target.valueAsNumber })} />
            </label>
            <label className="space-y-1 text-xs">
              <span>수량</span>
              <input type="number" className={INPUT_CLASS} min={1} max={MAX_QTY}
                value={Number.isNaN(item.qty) ? '' : item.qty}
                onChange={(event) => edit(index, { qty: event.target.valueAsNumber })} />
            </label>
            <Button type="button" variant="outline" size="sm" aria-label={`${index + 1}번째 시술 빼기`}
              onClick={() => change(value.filter((_, i) => i !== index))}>빼기</Button>
          </div>
        </div>
      ))}
      <div className="flex items-center justify-between border-t pt-3 font-semibold">
        <span>매출 합계</span><output className="text-xl tabular-nums text-primary">{valid ? amountLabel(amount) : '–'}</output>
      </div>
      {requestedTreatment ? (
        <div className="space-y-1 rounded-lg bg-blue-50 px-3 py-2.5">
          <p className="text-xs font-semibold text-blue-700">고객 희망 시술</p>
          <p className="max-h-28 overflow-y-auto overscroll-contain whitespace-pre-wrap text-sm font-medium leading-5 [overflow-wrap:anywhere]">
            {requestedTreatment}
          </p>
          {hint && <p className="text-xs text-slate-600">{hint}</p>}
        </div>
      ) : hint && <p className="text-xs text-muted-foreground">{hint}</p>}
      {priceError
        ? <Button type="button" variant="outline" size="sm" onClick={() => setRetry((count) => count + 1)}>
            가격표 다시 받기
          </Button>
        : !prices && <p className="text-xs text-muted-foreground">가격표를 불러오는 중입니다.</p>}
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <input aria-label="가격표에서 시술 찾기" className={INPUT_CLASS} placeholder="가격표에서 시술 찾기"
            role="combobox" aria-autocomplete="list" autoComplete="off" aria-expanded={open}
            aria-controls={open ? suggestions : undefined}
            aria-activedescendant={selected ? suggestions + selected.id : undefined}
            value={search} disabled={!prices}
            onFocus={() => setOpen(true)} onClick={() => setOpen(true)}
            onBlur={() => { setOpen(false); setHighlight(-1); }}
            onChange={event => {
              setSearch(event.target.value);
              setOpen(true);
              setHighlight(-1);
              setMessage('');
            }}
            onKeyDown={event => {
              if (event.nativeEvent.isComposing || event.keyCode === 229) return;
              if (event.key === 'Escape' && open) {
                event.preventDefault();
                event.stopPropagation();
                setOpen(false);
                setHighlight(-1);
              } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                event.preventDefault();
                setOpen(true);
                const index = event.key === 'ArrowDown' ? Math.min(highlight + 1, matches.length - 1)
                  : highlight < 0 ? matches.length - 1 : Math.max(0, highlight - 1);
                setHighlight(index);
                const item = matches[index];
                if (item) document.getElementById(suggestions + item.id)?.scrollIntoView?.({ block: 'nearest' });
              } else if (event.key === 'Enter' && (selected || query)) {
                event.preventDefault();
                addPrice(selected ?? (matches.length === 1 ? matches[0] : undefined));
              }
            }} />
          {open && <ul role="listbox" id={suggestions} aria-label="시술 검색 결과"
            className="mt-1 max-h-48 overflow-y-auto overscroll-contain rounded-md border bg-card py-1 text-sm shadow-sm"
            onMouseDown={event => event.preventDefault()}>
            {matches.map(item => (
              <li key={item.id} id={suggestions + item.id} role="option" aria-selected={selected === item}
                className="flex cursor-pointer items-center justify-between gap-2 px-3 py-2 hover:bg-blue-50 aria-selected:bg-blue-50"
                onClick={() => { if (!disabled) addPrice(item); }}>
                <span className="break-words">{item.name}</span>
                <span className="shrink-0 font-medium tabular-nums">{amountLabel(item.price)}</span>
              </li>
            ))}
            {!matches.length && <li role="option" aria-selected={false} aria-disabled="true" className="px-3 py-2 text-muted-foreground">검색 결과가 없습니다.</li>}
          </ul>}
        </div>
        <Button type="button" variant="outline" size="sm" disabled={!prices} onClick={() => addPrice()}>넣기</Button>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" size="sm" disabled={value.length >= MAX_ITEMS}
          onClick={() => change([...value, { name: '', unitPrice: 0, qty: 1, eventMonth: null, custom: true, priceItemId: null }])}>
          직접 항목
        </Button>
        <Button type="button" variant="outline" size="sm" disabled={matching || averaging} onClick={() => void match()}>
          {matching ? '다시 찾는 중…' : '희망 시술로 다시 찾기'}
        </Button>
        <Button type="button" variant="outline" size="sm" disabled={matching || averaging}
          title={`${registeredDate.slice(0, 7)}-01 ~ ${registeredDate} 등록일 기준 객단가`} onClick={() => void applyAverageTicket()}>
          {averaging ? '객단가 계산 중…' : '객단가 적용'}
        </Button>
        {onSave && <Button type="button" size="sm" disabled={!valid || !value.length || matching || averaging} onClick={onSave}>정산 저장</Button>}
      </div>
      {!valid && <p className="text-xs text-destructive">항목 이름, 단가(-10억~10억 원), 수량(1~999)을 확인하세요.</p>}
      {message && <p role="alert" className="text-xs text-destructive">{message}</p>}
      {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
    </fieldset>
  );
}

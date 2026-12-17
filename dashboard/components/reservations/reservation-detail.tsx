'use client';

import { useEffect, useRef, useState } from 'react';
import type { AuditLine } from '@/db/repos/reservations';
import { LIMITS, STATUSES, type CancelReason, type ChangeStatus, type Item, type PatchReservation,
  type Preferred, type Reservation, type ReservationFields, type Status } from '@/domain/schemas/reservation';
import { api, ApiError } from '@/lib/client/api';
import { Button } from '@/components/ui/button';
import { ANSWER_LABELS, FIELD_LABELS, GENDER_LABELS, INPUT_CLASS, REFERRAL_LABELS,
  ReservationField, ReservationFieldsEditor, fieldError, kstWall } from './reservation-fields';
import { CHANNEL_LABELS } from './reservation-filters';
import { kstWallToInstant } from '@/domain/kst';
import { bookingMonthOf } from '@/domain/price-match';
import { ReservationItemsEditor, ReservationItemsSummary } from './reservation-items';

const STATUS_LABELS = { reviewing: '검토중', confirmed: '확정', visited: '방문완료', cancelled: '취소' } as const;
const STATUS_STYLE: Record<Status, string> = {
  reviewing: 'bg-amber-100 text-amber-900',
  confirmed: 'bg-blue-100 text-blue-900',
  visited: 'bg-emerald-100 text-emerald-900',
  cancelled: 'bg-rose-100 text-rose-900',
};
const CANCEL_LABELS = { no_show: '노쇼', customer_request: '고객 요청', schedule_unavailable: '일정 불가', other: '기타' } as const;
const ACTION_LABELS = {
  created: '예약 등록', fields_changed: '정보 수정', status_changed: '상태 변경',
  confirmed_at_changed: '확정 일시 변경', items_changed: '시술·금액 수정', deleted: '예약 삭제',
};
const ORIGIN_LABELS = { web: '웹', inbox: '수신함', system: '자동' };
const AUDIT_FIELDS: Record<string, string> = {
  ...FIELD_LABELS, channel: '채널', status: '상태', confirmedAt: '확정 일시',
  visitDate: '방문일', cancelReason: '취소 사유', memo: '메모', amount: '금액', itemCount: '시술 줄 수',
};
const SECTION = 'space-y-3 border-t pt-4';
const HEADING = 'text-sm font-semibold';
const won = (amount: number) => `${amount.toLocaleString('ko-KR')}원`;

type DetailData = { reservation: Reservation; audit: AuditLine[] };
type FieldErrors = Record<string, string>;

function auditValue(key: string, value: unknown): string {
  if (value == null || value === '') return '–';
  if (key.startsWith('preferred') && typeof value === 'object') {
    const { at, date, raw } = value as Preferred;
    return (at ? kstWall(at).replace('T', ' ') : date) || raw || '–';
  }
  if (key === 'referral' && typeof value === 'object') {
    const { category, raw } = value as ReservationFields['referral'];
    return [REFERRAL_LABELS[category], raw].filter(Boolean).join(' · ');
  }
  if (typeof value === 'number' && key === 'amount') return won(value);

  const labels: Record<string, Readonly<Record<string, string>>> = {
    status: STATUS_LABELS, cancelReason: CANCEL_LABELS, channel: CHANNEL_LABELS,
    gender: GENDER_LABELS, consultRequired: ANSWER_LABELS, interpreterRequired: ANSWER_LABELS,
  };
  if (typeof value === 'string') {
    return key === 'confirmedAt' ? kstWall(value).replace('T', ' ') : labels[key]?.[value] ?? value;
  }
  return JSON.stringify(value) ?? '–';
}

function ReservationHistory({ audit }: { audit: AuditLine[] }) {
  return audit.length === 0 ? <p className="text-sm text-muted-foreground">변경 기록이 없습니다.</p> : (
    <ol className="space-y-2 text-sm">
      {audit.map((entry, index) => (
        <li key={`${entry.at}-${index}`} className="space-y-1 rounded-md bg-muted/60 p-2">
          <div>
            <strong>{ACTION_LABELS[entry.action]}</strong>{' · '}
            <time dateTime={entry.at} className="tabular-nums">{kstWall(entry.at).replace('T', ' ')} (KST)</time>{' · '}
            {entry.actorKind === 'auto' ? ORIGIN_LABELS.system : `${entry.actorName ?? '이름 미확인'} · ${ORIGIN_LABELS[entry.origin]}`}
          </div>
          {Object.entries(entry.changes).map(([key, change]) => (
            <p key={key} className="whitespace-pre-wrap break-words text-muted-foreground">
              {AUDIT_FIELDS[key] ?? key} {auditValue(key, change.old)} → {auditValue(key, change.new)}
            </p>
          ))}
        </li>
      ))}
    </ol>
  );
}

const REVENUE_HINT: Record<Status, string> = {
  reviewing: '예약 관리의 매출에는 확정된 뒤부터 들어갑니다.',
  confirmed: '이 금액은 예약 관리의 매출에 들어갑니다. 방문완료가 되면 분석 화면의 매출에도 들어갑니다.',
  visited: '이 금액은 분석 화면의 매출에 들어갑니다. 결제가 없었다면 0원을 입력합니다.',
  cancelled: '취소된 예약이라 매출에 넣지 않습니다.',
};

function fieldsOf(reservation: Reservation): ReservationFields {
  const { name, nationality, birthDate, phone, gender, consultRequired, interpreterRequired, concerns, preferred, referral } = reservation;
  return { name, nationality, birthDate, phone, gender, consultRequired, interpreterRequired, concerns, preferred, referral };
}

function changedFields(value: ReservationFields, reservation: Reservation): Omit<PatchReservation, 'id'> {
  const { preferred, referral, ...basic } = value;
  const patch: Omit<PatchReservation, 'id'> = Object.fromEntries(
    Object.entries(basic).filter(([key, next]) => next !== reservation[key as keyof typeof basic]),
  );
  if (preferred.some((entry, index) => {
    const saved = reservation.preferred[index];
    return entry.date !== saved.date || entry.at !== saved.at || entry.raw !== saved.raw;
  })) patch.preferred = preferred;
  if (referral.category !== reservation.referral.category || referral.raw !== reservation.referral.raw) patch.referral = referral;
  return patch;
}

export interface ReservationDetailProps {
  selectedId: string | null;
  today: string;
  canDelete: boolean;
  onClose: () => void;
  onSaved: (id: string) => void;
  onDeleted: (id: string) => void;
}

export function ReservationDetail({ selectedId, ...props }: ReservationDetailProps) {
  if (!selectedId) return <p className="p-4 text-sm text-muted-foreground">목록에서 예약을 누르면 여기에 상세가 열립니다.</p>;
  return <SelectedReservation key={selectedId} id={selectedId} {...props} />;
}

type SelectedProps = Omit<ReservationDetailProps, 'selectedId'> & { id: string };

function SelectedReservation({ id, ...props }: SelectedProps) {
  const [detail, setDetail] = useState<DetailData>();
  const [error, setError] = useState('');
  const path = `/api/reservations/${id}`;

  useEffect(() => {
    let current = true;
    api.get<DetailData>(path).then((data) => {
      if (current) setDetail(data);
    }).catch((error: unknown) => {
      if (!current) return;
      setError(error instanceof ApiError && error.status === 404
        ? '예약을 찾을 수 없습니다.'
        : error instanceof Error ? error.message : '예약을 불러오지 못했습니다.');
    });
    return () => { current = false; };
  }, [path]);

  if (detail) return <ReservationEditor initial={detail} path={path} {...props} />;

  return (
    <div className="space-y-3 p-4">
      <Button type="button" size="sm" variant="outline" onClick={props.onClose}>닫기</Button>
      {error ? <p role="alert" className="text-sm text-destructive">{error}</p>
        : <p role="status" className="text-sm text-muted-foreground">예약을 불러오는 중입니다…</p>}
    </div>
  );
}

type EditorProps = Omit<SelectedProps, 'id'> & { initial: DetailData; path: string };

function ReservationEditor({ initial, path, today, canDelete, onSaved, onDeleted, onClose }: EditorProps) {
  const [reservation, setReservation] = useState(initial.reservation);
  const [audit, setAudit] = useState(initial.audit);
  const [fields, setFields] = useState(() => fieldsOf(initial.reservation));
  const [channel, setChannel] = useState(initial.reservation.channel);
  const [items, setItems] = useState(initial.reservation.items);
  const [editingItems, setEditingItems] = useState(false);
  const [memo, setMemo] = useState(initial.reservation.memo);
  const [confirmed, setConfirmed] = useState(() => kstWall(initial.reservation.confirmedAt));
  const [visit, setVisit] = useState(initial.reservation.visitDate ?? '');
  const [reason, setReason] = useState<CancelReason | ''>(initial.reservation.cancelReason ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [errors, setErrors] = useState<FieldErrors>({});
  const [itemsLocked, setItemsLocked] = useState(false);
  const [notice, setNotice] = useState('');
  const locked = useRef(false);
  const canEditConfirmation = reservation.status === 'reviewing' || reservation.status === 'confirmed';

  function confirmation(): string | null {
    if (confirmed === kstWall(reservation.confirmedAt)) return reservation.confirmedAt;
    if (!confirmed) return null;
    try {
      return kstWallToInstant(confirmed).toISOString();
    } catch {
      throw new ApiError('VALIDATION', 400, '확정 일시를 확인하세요.', { confirmedAt: '올바른 날짜와 시각을 넣으세요.' });
    }
  }

  async function run(operation: () => Promise<void>) {
    if (locked.current) return;
    locked.current = true;
    setBusy(true);
    setError('');
    setErrors({});
    setNotice('');
    try {
      await operation();
    } catch (error) {
      if (error instanceof ApiError && error.code === 'ITEMS_LOCKED_CANCELLED') {
        setItemsLocked(true);
        setEditingItems(false);
        setError('다른 곳에서 예약을 취소해 시술·금액을 저장할 수 없습니다. 상세 화면을 다시 여세요.');
      } else if (error instanceof ApiError) {
        const input = { ...error.fields };
        if (error.code === 'CONFIRM_NEEDS_DATETIME' || error.code === 'CONFIRM_NEEDS_NEW_DATETIME') input.confirmedAt ??= error.message;
        if (error.code === 'VISIT_NEEDS_DATE') input.visitDate ??= error.message;
        setErrors(input);
        setError(error.status === 404 ? '예약을 찾을 수 없습니다.' : error.message);
      } else {
        setError('예약 변경을 마치지 못했습니다.');
      }
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }

  async function refresh(next: Reservation) {
    setReservation(next);
    setItems((draft) => draft === reservation.items ? next.items : draft);
    setItemsLocked(false);
    onSaved(next.id);
    try {
      const data = await api.get<DetailData>(path);
      setAudit(data.audit);
      return true;
    } catch {
      setNotice('저장했습니다. 변경 기록을 다시 불러오려면 상세 화면을 다시 여세요.');
      return false;
    }
  }

  function updateStatusInputs(next: Reservation) {
    setConfirmed(kstWall(next.confirmedAt));
    setVisit(next.visitDate ?? '');
    setReason(next.cancelReason ?? '');
  }

  function saveFields() {
    void run(async () => {
      const patch = changedFields(fields, reservation);
      if (channel !== reservation.channel) patch.channel = channel;
      if (memo !== reservation.memo) patch.memo = memo;
      if (canEditConfirmation && confirmed !== kstWall(reservation.confirmedAt)) patch.confirmedAt = confirmation();
      if (reservation.status === 'visited' && visit !== (reservation.visitDate ?? '')) patch.visitDate = visit || null;
      if (reservation.status === 'cancelled' && reason !== (reservation.cancelReason ?? '')) patch.cancelReason = reason || null;
      if (Object.keys(patch).length === 0) {
        setNotice('바뀐 항목이 없습니다.');
        return;
      }
      const { reservation: next } = await api.send<{ reservation: Reservation }>('PATCH', path, patch);
      setFields(fieldsOf(next));
      setChannel(next.channel);
      setMemo(next.memo);
      updateStatusInputs(next);
      if (await refresh(next)) setNotice('예약 정보를 저장했습니다.');
    });
  }

  function changeStatus(to: Status) {
    void run(async () => {
      let body: ChangeStatus;
      switch (to) {
        case 'confirmed':
          body = confirmed !== kstWall(reservation.confirmedAt) ? { to, confirmedAt: confirmation() } : { to };
          break;
        case 'visited':
          body = visit && visit !== reservation.visitDate ? { to, visitDate: visit } : { to };
          break;
        case 'cancelled':
          body = { to, cancelReason: reason || null };
          break;
        case 'reviewing':
          body = { to };
          break;
      }
      const { reservation: next } = await api.send<{ reservation: Reservation }>('POST', `${path}/status`, body);
      updateStatusInputs(next);
      if (await refresh(next)) {
        setNotice(next.autoVisited ? '지난 날짜로 확정되어 자동으로 방문완료 처리됐습니다.' : '예약 상태를 바꿨습니다.');
      }
    });
  }

  function saveItems() {
    void run(async () => {
      const { reservation: next } = await api.send<{ reservation: Reservation }>('PUT', `${path}/items`, { items });
      setItems(next.items);
      setEditingItems(false);
      if (await refresh(next)) setNotice('시술·금액을 저장했습니다.');
    });
  }

  let priceConfirmedAt = reservation.confirmedAt;
  if (canEditConfirmation) {
    try {
      priceConfirmedAt = confirmation();
    } catch {
      // 편집 중인 시각을 해석할 수 없을 때는 저장된 일시로 가격표를 유지한다.
    }
  }
  const bookingMonth = bookingMonthOf({
    status: reservation.status,
    confirmedAt: priceConfirmedAt,
    visitDate: visit || reservation.visitDate,
    preferred1Date: fields.preferred[0].date,
  }, today);

  function remove() {
    if (!canDelete || locked.current || !window.confirm(`${reservation.name}님의 예약을 삭제할까요?`)) return;
    void run(async () => {
      await api.send<null>('DELETE', path);
      onDeleted(reservation.id);
    });
  }

  return (
    <div className="space-y-4 p-4" aria-busy={busy}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className="break-words font-semibold">{reservation.name}</h2>
          <p className="text-xs text-muted-foreground">
            {CHANNEL_LABELS[reservation.channel]} · 등록 {reservation.registeredDate}
          </p>
        </div>
        <span className={`rounded-full px-2 py-1 text-xs font-medium ${STATUS_STYLE[reservation.status]}`}>
          {reservation.cancelReason === 'no_show' ? '취소 · 노쇼' : STATUS_LABELS[reservation.status]}
          {reservation.autoVisited && ' · 자동'}
        </span>
        <Button type="button" size="sm" variant="outline" onClick={onClose}>닫기</Button>
      </div>

      <fieldset disabled={busy} className={SECTION}>
        <h3 className={HEADING}>상태 바꾸기</h3>
        <div className="flex flex-wrap items-end gap-2">
          {STATUSES.filter((status) => status !== 'cancelled').map((status) => (
            <Button key={status} type="button" variant="outline" size="sm" disabled={reservation.status === status}
              onClick={() => changeStatus(status)}>{STATUS_LABELS[status]}</Button>
          ))}
          <ReservationField label="취소 사유" error={fieldError(errors, 'cancelReason')}>
            {(input) => (
              <select {...input} className={INPUT_CLASS} value={reason}
                onChange={(event) => setReason(event.target.value as CancelReason | '')}>
                <option value="">취소 사유 (선택)</option>
                {Object.entries(CANCEL_LABELS).map(([value, name]) => <option key={value} value={value}>{name}</option>)}
              </select>
            )}
          </ReservationField>
          <Button type="button" variant="outline" size="sm" disabled={reservation.status === 'cancelled'}
            onClick={() => changeStatus('cancelled')}>취소로 바꾸기</Button>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <ReservationField label="확정 일시 (KST)" error={fieldError(errors, 'confirmedAt')}>
            {(input) => <input {...input} type="datetime-local" className={INPUT_CLASS} value={confirmed}
              onChange={(event) => setConfirmed(event.target.value)} />}
          </ReservationField>
          <ReservationField label="방문일" error={fieldError(errors, 'visitDate')}>
            {(input) => <input {...input} type="date" className={INPUT_CLASS} value={visit} max={today}
              onChange={(event) => setVisit(event.target.value)} />}
          </ReservationField>
        </div>
        <p className="text-xs text-muted-foreground">
          검토중·확정 예약의 확정 일시를 저장하면 방문일도 같은 날짜로 바뀝니다.
          확정된 예약은 방문일 다음 날 0시에 자동으로 방문완료 처리됩니다.
        </p>
      </fieldset>

      {editingItems && reservation.status !== 'cancelled' && !itemsLocked ? (
        <div className="space-y-2">
          <ReservationItemsEditor value={items} onChange={setItems} concerns={fields.concerns} bookingMonth={bookingMonth}
            savedAmount={items === reservation.items ? reservation.amount : undefined} onSave={saveItems}
            disabled={busy} error={fieldError(errors, 'items')} hint={REVENUE_HINT[reservation.status]} />
          <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => {
            setItems(reservation.items);
            setEditingItems(false);
            setError('');
            setErrors({});
          }}>시술 편집 취소</Button>
        </div>
      ) : (
        <div className="space-y-2">
          <ReservationItemsSummary items={reservation.items} amount={reservation.amount}
            hint={itemsLocked ? undefined : REVENUE_HINT[reservation.status]} />
          {reservation.status !== 'cancelled' && !itemsLocked && (
            <Button type="button" size="sm" variant="outline" disabled={busy}
              onClick={() => setEditingItems(true)}>시술·금액 수정</Button>
          )}
        </div>
      )}

      <fieldset disabled={busy} className={SECTION}>
        <h3 className={HEADING}>예약 정보</h3>
        <ReservationFieldsEditor value={fields} onChange={setFields} today={today} errors={errors} />
        <ReservationField label="채널" error={fieldError(errors, 'channel')}>
          {(input) => (
            <select {...input} className={INPUT_CLASS} value={channel}
              onChange={(event) => setChannel(event.target.value as Reservation['channel'])}>
              <option value="instagram_direct">{CHANNEL_LABELS.instagram_direct}</option>
              <option value="wec">{CHANNEL_LABELS.wec}</option>
            </select>
          )}
        </ReservationField>
        <ReservationField label="메모" error={fieldError(errors, 'memo')}>
          {(input) => <textarea {...input} className={INPUT_CLASS} value={memo} maxLength={LIMITS.memo} rows={2}
            onChange={(event) => setMemo(event.target.value)} />}
        </ReservationField>
        <Button type="button" size="sm" onClick={saveFields}>예약 정보 저장</Button>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        {notice && <p role="status" className="text-sm text-muted-foreground">{notice}</p>}
      </fieldset>

      <section className={SECTION}>
        <h3 className={HEADING}>폼 원문</h3>
        <p className="whitespace-pre-wrap break-words rounded-md bg-muted/60 p-3 text-sm">
          {reservation.rawText || '저장된 원문이 없습니다.'}
        </p>
      </section>
      <section className={SECTION}>
        <h3 className={HEADING}>변경 기록</h3>
        <ReservationHistory audit={audit} />
      </section>
      {canDelete && (
        <div className={SECTION}>
          <Button type="button" size="sm" variant="destructive" disabled={busy} onClick={remove}>예약 삭제</Button>
        </div>
      )}
    </div>
  );
}

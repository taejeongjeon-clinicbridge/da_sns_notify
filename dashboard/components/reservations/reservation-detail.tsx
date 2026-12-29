'use client';

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { AuditLine } from '@/domain/reservation-status';
import { LIMITS, type CancelReason, type ChangeStatus, type PatchReservation,
  type Preferred, type Reservation, type ReservationFields, type Status } from '@/domain/schemas/reservation';
import { api, ApiError } from '@/lib/client/api';
import { Button } from '@/components/ui/button';
import { ANSWER_LABELS, FIELD_LABELS, GENDER_LABELS, INPUT_CLASS, REFERRAL_LABELS,
  ReservationField, ReservationFieldsEditor, fieldError, kstWall } from './reservation-fields';
import { ClinicMessage, CopyText, preferredText } from './reservation-fields';
import { CheckBadge, nextStep, ReservationStatus } from './reservation-list';
import { CHANNEL_LABELS } from './reservation-filters';
import { kstWallToInstant } from '@/domain/kst';
import { bookingMonthOf } from '@/domain/price-match';
import { ReservationItemsEditor, ReservationItemsSummary } from './reservation-items';

const STATUS_LABELS = { reviewing: '검토중', confirmed: '확정', visited: '방문완료', cancelled: '취소' } as const;
const CANCEL_LABELS = { no_show: '기타', customer_request: '고객 요청', schedule_unavailable: '일정 불가', other: '기타' } as const;
const ACTION_LABELS = {
  created: '예약 등록', fields_changed: '정보 수정', status_changed: '상태 변경',
  confirmed_at_changed: '확정 일시 변경', items_changed: '시술·금액 수정', deleted: '예약 삭제',
};
const ORIGIN_LABELS = { web: '웹', inbox: '수신함', system: '자동' };
const AUDIT_FIELDS: Record<string, string> = {
  ...FIELD_LABELS, channel: '채널', threadCustomerName: '메신저 닉네임', status: '상태', registeredAt: '등록일시', confirmedAt: '확정 일시',
  visitDate: '방문일', cancelReason: '취소 사유', memo: '메모', amount: '금액', itemCount: '시술 줄 수', needsCheck: '확인 필요',
};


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
  if (typeof value === 'boolean') return value ? '켜짐' : '꺼짐';

  const labels: Record<string, Readonly<Record<string, string>>> = {
    status: STATUS_LABELS, cancelReason: CANCEL_LABELS, channel: CHANNEL_LABELS,
    gender: GENDER_LABELS, consultRequired: ANSWER_LABELS, interpreterRequired: ANSWER_LABELS,
  };
  if (typeof value === 'string') {
    return key === 'confirmedAt' || key === 'registeredAt' ? kstWall(value).replace('T', ' ') : labels[key]?.[value] ?? value;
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
  const { name, nameKo, concernsKo, budget, visitKind, companion, treatmentHistory, nationality, birthDate, phone, gender, consultRequired, interpreterRequired, concerns, preferred, referral } = reservation;
  return { name, nameKo, concernsKo, budget, visitKind, companion, treatmentHistory, nationality, birthDate, phone, gender, consultRequired, interpreterRequired, concerns, preferred, referral };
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

export type DetailMode = 'overview' | 'more' | 'edit' | 'guest' | 'items' | 'schedule' | 'book' | 'visit' | 'cancel' | 'delete';

export interface ReservationDetailProps {
  mode?: DetailMode;
  onMode?: (mode: DetailMode) => void;
  position?: string;
  onPrevious?: () => void;
  onNext?: () => void;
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


const dialogTitles = {
  edit: '예약 수정', guest: '동행자', items: '정산 계산기', schedule: '일정 확정',
  book: '예약 확정', visit: '방문완료', cancel: '예약 취소', delete: '예약 삭제',
};

function ActionDialog({ title, busy, close, children, wide, actions, error }: {
  title: string; busy: boolean; close: () => void; children: ReactNode; wide: boolean; actions: ReactNode; error: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const node = ref.current!;
    node.showModal();
    return () => node.close();
  }, []);
  return <dialog ref={ref} aria-labelledby="reservation-action" aria-busy={busy}
    className={`m-auto max-h-[92dvh] w-[96%] overflow-y-auto overscroll-contain rounded-xl bg-card text-card-foreground shadow-xl backdrop:bg-slate-950/35 ${wide ? 'max-w-4xl' : 'max-w-lg'}`}
    onCancel={event => { event.preventDefault(); if (!busy) close(); }}>
    <div className="sticky top-0 z-10 flex items-center justify-between border-b bg-card px-5 py-3">
      <h2 id="reservation-action" className="text-lg font-semibold">{title}</h2>
      <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={close}>닫기</Button>
    </div>
    <fieldset disabled={busy} className="min-w-0 space-y-4 p-5">{children}</fieldset>
    <div className="sticky bottom-0 flex flex-wrap items-center justify-end gap-2 border-t bg-card px-5 py-3">
      {error && <p role="alert" className="w-full text-sm text-destructive">{error}</p>}
      {busy && <span role="status" className="text-sm text-muted-foreground">저장 중…</span>}
      <Button type="button" size="sm" variant="outline" disabled={busy} onClick={close}>돌아가기</Button>
      {actions}
    </div>
  </dialog>;
}

function OriginalForm({ text }: { text: Reservation['rawText'] }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const content = useRef<HTMLDivElement>(null);

  function open() {
    dialog.current?.showModal();
    if (content.current) {
      content.current.scrollTop = 0;
      content.current.focus({ preventScroll: true });
    }
  }

  return (
    <div>
      <button type="button" aria-haspopup="dialog" onClick={open}
        className="inline-flex items-center gap-1.5 rounded-sm font-medium text-primary hover:underline">
        폼 원문
        <svg aria-hidden="true" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5">
          <path d="M9 2h5v5M14 2 7 9M6 3H3a1 1 0 0 0-1 1v9a1 1 0 0 0 1 1h9a1 1 0 0 0 1-1v-3" />
        </svg>
      </button>
      <dialog ref={dialog} aria-labelledby="original-form-title"
        className="m-auto max-h-[85dvh] w-[94%] max-w-2xl flex-col overflow-hidden rounded-xl bg-card text-card-foreground shadow-xl open:flex backdrop:bg-slate-950/35">
        <header className="flex shrink-0 items-center gap-2 border-b px-5 py-3">
          <h2 id="original-form-title" className="mr-auto text-base font-semibold">폼 원문</h2>
          {text && <CopyText text={text} label="원문 복사" />}
          <Button type="button" size="sm" variant="ghost" onClick={() => dialog.current?.close()}>닫기</Button>
        </header>
        <div ref={content} tabIndex={0} role="region" aria-label="예약폼 원문 내용"
          className="min-h-0 overflow-y-auto overscroll-contain whitespace-pre-wrap p-5 text-sm leading-6 [overflow-wrap:anywhere] focus-visible:outline-offset-[-3px]">
          {text || '저장된 원문이 없습니다.'}
        </div>
      </dialog>
    </div>
  );
}

function ReservationEditor({ initial, path, today, canDelete, onSaved, onDeleted, onClose,
  position, onPrevious, onNext, mode: selectedMode, onMode }: EditorProps) {
  const [reservation, setReservation] = useState(initial.reservation);
  const [audit, setAudit] = useState(initial.audit);
  const [localMode, setLocalMode] = useState<DetailMode>('overview');
  const mode = selectedMode ?? localMode;
  const setMode = onMode ?? setLocalMode;
  const [notice, setNotice] = useState('');
  const [itemsLocked, setItemsLocked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [errors, setErrors] = useState<FieldErrors>({});
  const locked = useRef(false);
  const [fields, setFields] = useState(() => fieldsOf(reservation));
  const [nickname, setNickname] = useState(reservation.threadCustomerName ?? '');
  const [registered, setRegistered] = useState(() => kstWall(reservation.registeredAt));
  const [channel, setChannel] = useState(reservation.channel);
  const [memo, setMemo] = useState(reservation.memo);
  const [items, setItems] = useState(reservation.items);
  const [reason, setReason] = useState<CancelReason | ''>('');
  const [visit, setVisit] = useState('');
  const [date, setDate] = useState('');
  const [time, setTime] = useState('');
  const [pick, setPick] = useState(-1);
  const r = reservation;
  const name = r.nameKo && r.nameKo !== r.name ? `${r.nameKo} (${r.name})` : r.name;
  const next = nextStep(r);
  const active = r.status === 'reviewing' || r.status === 'confirmed';
  const scheduled = kstWall(r.confirmedAt).replace('T', ' ');
  const scheduledDate = scheduled.slice(0, 10);
  const visitedAt = scheduledDate && scheduledDate === r.visitDate ? scheduled : r.visitDate;
  const month = bookingMonthOf({ ...r, preferred1Date: r.preferred[0].date }, today);
  const concerns = [r.concernsKo, r.concerns].filter(Boolean).join(' ');

  useLayoutEffect(() => {
    setError('');
    setErrors({});
    setFields(fieldsOf(r));
    setNickname(r.threadCustomerName ?? '');
    setMemo(r.memo);
    setChannel(r.channel);
    setRegistered(kstWall(r.registeredAt));
    setItems(r.items);
    setReason('');
    setVisit(r.visitDate ?? today);
    const first = r.preferred.findIndex(p => p.at || p.date);
    const index = r.confirmedAt ? r.preferred.findIndex(p => p.at === r.confirmedAt) : first;
    const initialAt = r.confirmedAt ?? r.preferred[index]?.at ?? null;
    setPick(index);
    setDate(kstWall(initialAt).slice(0, 10) || r.preferred[index]?.date || '');
    setTime(kstWall(initialAt).slice(11));
  }, [mode, r, today]);

  async function run(operation: () => Promise<void>) {
    if (locked.current) return;
    locked.current = true;
    setBusy(true);
    setError('');
    setErrors({});
    setNotice('');
    try {
      await operation();
    } catch (e) {
      if (e instanceof ApiError && e.code === 'ITEMS_LOCKED_CANCELLED') {
        setItemsLocked(true);
        setMode('overview');
        onSaved(r.id);
      } else if (e instanceof ApiError) {
        setErrors(e.fields);
        setError(e.status === 404 ? '이 예약을 찾을 수 없습니다.' : e.message);
      } else setError('예약을 저장하지 못했습니다. 다시 시도하세요.');
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }

  async function save(method: 'PUT' | 'POST' | 'PATCH', suffix: string, body: unknown, message: string) {
    const { reservation: saved } = await api.send<{ reservation: Reservation }>(method, path + suffix, body);
    setReservation(saved);
    setNotice(saved.autoVisited ? '지난 예약이라 방문완료 처리했습니다.' : message);
    setMode('overview');
    onSaved(saved.id);
    try {
      const updated = await api.get<DetailData>(path);
      setAudit(updated.audit);
    } catch {
      setNotice('저장했습니다. 변경 기록은 상세 화면을 다시 열면 갱신됩니다.');
    }
  }

  function submit() {
    void run(async () => {
      switch (mode) {
        case 'edit':
        case 'guest': {
          const patch = changedFields(fields, r);
          if (mode === 'edit' && nickname.trim() !== (r.threadCustomerName ?? '')) {
            patch.threadCustomerName = nickname.trim() || null;
          }
          if (registered !== kstWall(r.registeredAt)) {
            try { patch.registeredAt = kstWallToInstant(registered).toISOString(); }
            catch { throw new ApiError('VALIDATION', 400, '등록 날짜와 시간을 확인하세요.'); }
          }
          if (channel !== r.channel) patch.channel = channel;
          if (memo !== r.memo) patch.memo = memo;
          if (r.status === 'visited' && visit !== r.visitDate) patch.visitDate = visit || null;
          if (!Object.keys(patch).length) { setMode('overview'); return; }
          await save('PATCH', '', patch, '예약 정보를 저장했습니다.');
          break;
        }
        case 'items':
          await save('PUT', '/items', { items }, '정산을 저장했습니다.');
          break;
        case 'schedule': {
          if (r.amount === null) throw new ApiError('VALIDATION', 400, '정산을 먼저 저장하세요.');
          let confirmedAt: string;
          try { confirmedAt = kstWallToInstant(date + 'T' + time).toISOString(); }
          catch { throw new ApiError('VALIDATION', 400, '예약 날짜와 시간을 확인하세요.'); }
          await save('PATCH', '', { confirmedAt }, r.status === 'confirmed' ? '예약 일시를 변경했습니다.' : '일정을 저장했습니다. 예약을 최종 확정하세요.');
          break;
        }
        case 'book':
        case 'visit':
        case 'cancel': {
          const status: ChangeStatus = mode === 'book' ? { to: 'confirmed', confirmedAt: r.confirmedAt } :
            mode === 'visit' ? { to: 'visited', visitDate: scheduledDate } : { to: 'cancelled', cancelReason: reason || null };
          await save('POST', '/status', status, mode === 'book' ? '예약을 확정했습니다.' : mode === 'visit' ? '방문완료 처리했습니다.' : '예약을 취소했습니다.');
          break;
        }
        case 'delete':
          if (!canDelete) return;
          await api.send<null>('DELETE', path);
          onDeleted(r.id);
          break;
      }
    });
  }

  function toggleCheck() {
    const needsCheck = !r.needsCheck;
    void run(() => save('PATCH', '', { needsCheck }, needsCheck ? '확인 필요로 표시했습니다.' : '확인 필요 표시를 해제했습니다.'));
  }

  const visitField = <ReservationField label="방문일" error={errors.visitDate}>
    {input => <input {...input} type="date" className={INPUT_CLASS} max={visit === r.visitDate && visit > today ? visit : today} value={visit} onChange={e => setVisit(e.target.value)} />}
  </ReservationField>;
  const scheduledLabel = r.status === 'visited' ? '방문 일시' : scheduled ? '예약 일시' : '희망 일시';
  const disabled = busy || (mode === 'schedule' && (!date || !time || r.amount === null)) ||
    (mode === 'book' && (!r.confirmedAt || r.amount === null || r.status !== 'reviewing')) ||
    (mode === 'visit' && (!scheduledDate || r.status !== 'confirmed')) || (mode === 'delete' && !canDelete);
  return (
    <div aria-busy={busy} className="flex min-h-full min-w-0 flex-col break-words text-sm">
      <header className="sticky top-0 z-10 flex items-center gap-1 border-b bg-card px-4 py-3">
        <h2 className="mr-auto text-base font-semibold">예약 상세</h2>
        <span className="mr-2 text-xs tabular-nums text-muted-foreground">{position}</span>
        {([['이전 예약', onPrevious], ['다음 예약', onNext]] as const).map(([title, action], i) =>
          <Button key={title} type="button" title={title} aria-label={title} size="icon" variant="ghost" className="h-8 w-8"
            onClick={action} disabled={!action || busy}><svg width="16" height="16" viewBox="0 0 16 16" className={i ? '' : 'rotate-180'}>
            <path d="m3 6 5 5 5-5" stroke="currentColor" strokeWidth="1.6" fill="none"/></svg></Button>)}
        <Button type="button" aria-label="닫기" variant="ghost" size="icon" className="h-8 w-8" onClick={onClose}>
          <svg width="16" height="16" viewBox="0 0 16 16"><path d="M3 3l10 10M13 3 3 13" stroke="currentColor" strokeWidth="1.5"/></svg>
        </Button>
      </header>
      <div className="space-y-5 px-5 pb-3 pt-5 sm:px-6">
        <section className="space-y-1.5">
          <div className="flex items-center gap-2">
            <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1">
              <h3 className="min-w-0 break-words text-lg font-semibold">{r.nameKo || r.name}</h3>
              {r.needsCheck && <CheckBadge />}
            </div>
            <CopyText text={name} label="이름 복사" />
            <ReservationStatus row={r} />
          </div>
          <p className="text-xs leading-5 text-muted-foreground">
            {[r.nameKo ? r.name : '', r.nationality, r.visitKind, CHANNEL_LABELS[r.channel]].filter(Boolean).join(' · ')}
          </p>
          <button type="button" role="switch" aria-checked={r.needsCheck} disabled={busy} onClick={toggleCheck}
            className="group inline-flex items-center gap-2 rounded-sm py-1 text-[13px] font-medium disabled:opacity-60">
            <span aria-hidden="true" className="h-5 w-9 rounded-full bg-slate-300 p-0.5 transition-colors group-aria-checked:bg-amber-600">
              <span className="block h-4 w-4 rounded-full bg-white shadow-sm transition-transform group-aria-checked:translate-x-4" />
            </span>
            확인 필요
          </button>
          <div className="flex items-center gap-2 text-[13px]">
            <span className="shrink-0 text-xs text-muted-foreground">닉네임</span>
            <bdi className="min-w-0 flex-1 break-all">{r.threadCustomerName?.trim() || <span className="text-muted-foreground">미입력</span>}</bdi>
            {r.threadCustomerName?.trim() && <CopyText text={r.threadCustomerName.trim()} label="닉네임 복사" />}
          </div>
          <details>
            <summary className="cursor-pointer text-xs text-muted-foreground">고객 정보</summary>
            <dl className="mt-2 grid grid-cols-[68px_1fr] gap-2 text-[13px]">
              <dt>생년월일</dt><dd>{r.birthDate || '미입력'} · {GENDER_LABELS[r.gender]}</dd>
              <dt>전화번호</dt><dd>{r.phone || '미입력'}</dd>
              <dt>상담 / 통역</dt><dd>{ANSWER_LABELS[r.consultRequired]} / {ANSWER_LABELS[r.interpreterRequired]}</dd>
              <dt>시술 이력</dt><dd>{r.treatmentHistory || '미입력'}</dd>
              <dt>유입 경로</dt><dd>{REFERRAL_LABELS[r.referral.category]}</dd>
              <dt>등록일시</dt><dd>{kstWall(r.registeredAt).replace('T', ' ')}</dd>
            </dl>
          </details>
        </section>
        <section className="space-y-3 border-t pt-5">
          <dl className="grid grid-cols-2 gap-3 text-center">
            <div className="rounded-lg bg-slate-50 px-2 py-4">
              <dt className="text-xs text-muted-foreground">{scheduledLabel}</dt>
              <dd className="mt-2 font-semibold tabular-nums sm:text-base">
                {r.status === 'visited' ? visitedAt : scheduled || preferredText(r.preferred[0])}
              </dd>
            </div>
            <div className="rounded-lg bg-slate-50 px-2 py-4">
              <dt className="text-xs text-muted-foreground">매출 정산</dt>
              <dd className="mt-2 font-semibold tabular-nums sm:text-base">{r.amount === null ? '미정산' : won(r.amount)}</dd>
            </div>
          </dl>
          {(scheduled || r.preferred.slice(1).some(p => p.raw || p.date)) &&
            <details className="space-y-1 text-xs text-muted-foreground">
              <summary className="cursor-pointer">다른 희망 일시</summary>
              {r.preferred.map((p, i) => (i || scheduled) && (p.raw || p.date) ?
                <p key={i}>{i+1}순위 · {preferredText(p)}</p> : null)}
            </details>}
          <dl className="grid grid-cols-[70px_minmax(0,1fr)] gap-2 pt-2 text-[13px] [&_dt]:text-muted-foreground">
            <dt>시술</dt><dd>{r.concernsKo || r.concerns || '미입력'}</dd>
            <dt>희망 예산</dt><dd>{r.budget || '미입력'}</dd>
            <dt>동행자</dt><dd>{r.companion || '미입력'}</dd>
            {r.cancelReason && <><dt>취소 사유</dt><dd>{CANCEL_LABELS[r.cancelReason]}</dd></>}
            {r.memo && <><dt>메모</dt><dd className="whitespace-pre-wrap">{r.memo}</dd></>}
          </dl>
        </section>
        {r.status !== 'cancelled' && <ClinicMessage fields={r} confirmedAt={r.confirmedAt} compact />}
        <div className="space-y-3 border-t pt-3 text-xs text-muted-foreground">
          {!!r.items.length && <details><summary className="cursor-pointer">정산 내역</summary>
            <ReservationItemsSummary items={r.items} amount={r.amount} hint={REVENUE_HINT[r.status]} /></details>}
          <OriginalForm text={r.rawText} />
          <details><summary className="cursor-pointer">변경 기록</summary><ReservationHistory audit={audit} /></details>
        </div>
      </div>
      <div className="sticky bottom-0 space-y-2 border-t bg-card px-4 py-3">
        {itemsLocked && <p role="alert" className="text-sm text-destructive">
          다른 곳에서 예약을 취소해 정산을 저장할 수 없습니다. 상세 화면을 다시 열어 주세요.
        </p>}
        {error && (mode === 'overview' || mode === 'more') && <p role="alert" className="text-sm text-destructive">{error}</p>}
        {notice && <p role="status" className="text-xs text-muted-foreground">{notice}</p>}
        {!itemsLocked && <fieldset disabled={busy} className="flex gap-1.5">
          <Button variant="outline" size="sm" className="flex-1" onClick={() => setMode('edit')}>수정</Button>
          {r.status !== 'cancelled' && <Button variant={r.amount === null ? 'default' : 'outline'} size="sm" className="flex-1"
            onClick={() => setMode('items')}>정산</Button>}
          {next && <Button variant={r.amount === null ? 'secondary' : 'default'} size="sm" className="flex-1"
            disabled={r.status === 'reviewing' && r.amount === null} onClick={() => setMode(next.mode)}>{next.label}</Button>}
          {(active || canDelete) && <Button size="sm" variant="outline" aria-label="더보기" aria-expanded={mode === 'more'}
            onClick={() => setMode(mode === 'more' ? 'overview' : 'more')}>···</Button>}
        </fieldset>}
        {mode === 'more' && <div className="flex flex-wrap items-center gap-1">
          {active && <>
            <Button variant="ghost" size="sm" className="px-2 text-xs" onClick={() => setMode('guest')}>{r.companion ? '동반 수정' : '동반 추가'}</Button>
            {r.confirmedAt && <Button variant="ghost" size="sm" className="px-2 text-xs" onClick={() => setMode('schedule')}>일정 변경</Button>}
            <Button variant="ghost" size="sm" className="px-2 text-xs" onClick={() => setMode('cancel')}>예약 취소</Button>
          </>}
          {canDelete && <Button size="sm" variant="ghost" className="ml-auto px-2 text-xs text-red-700" onClick={() => setMode('delete')}>삭제</Button>}
        </div>}
        {r.status === 'reviewing' && r.amount === null && <p className="text-xs text-muted-foreground">정산을 저장하면 확정할 수 있습니다.</p>}
        {r.status === 'confirmed' && <p className="text-xs text-muted-foreground">예약일이 지나면 자동으로 방문완료 처리됩니다.</p>}
      </div>
      {mode !== 'overview' && mode !== 'more' && (
        <ActionDialog title={dialogTitles[mode]} busy={busy} wide={mode === 'edit'} error={error}
          close={() => setMode('overview')}
          actions={mode !== 'items' && <Button type="button" size="sm" disabled={disabled}
            variant={mode === 'cancel' || mode === 'delete' ? 'destructive' : 'default'} onClick={submit}>
            {mode === 'edit' || mode === 'guest' ? '수정 저장' : mode === 'schedule' && r.status === 'confirmed' ? '일정 변경' : dialogTitles[mode]}
          </Button>}>
          {mode !== 'edit' && <p className="text-sm font-semibold">{name}
            {mode !== 'visit' && <span className="ml-2 text-xs font-normal text-muted-foreground">{scheduled || preferredText(r.preferred[0])}</span>}
          </p>}
          {mode === 'edit' && <div className="grid items-start gap-6 lg:grid-cols-[1.2fr_1fr]">
            <div className="min-w-0 space-y-3">
              <ReservationField label="메신저 닉네임 (선택)" error={errors.threadCustomerName}>
                {input => <input {...input} className={INPUT_CLASS} maxLength={200}
                  value={nickname} onChange={e => setNickname(e.target.value)} />}
              </ReservationField>
              <ReservationField label="등록일시 (한국 시간)" error={errors.registeredAt}>
                {input => <input {...input} type="datetime-local" className={INPUT_CLASS} required
                  value={registered} onChange={e => setRegistered(e.target.value)} />}
              </ReservationField>
              <ReservationFieldsEditor value={fields} onChange={setFields} today={today} errors={errors}
                channelField={<ReservationField label="채널" error={errors.channel}>
                  {input => <select {...input} className={INPUT_CLASS} value={channel} onChange={e => setChannel(e.target.value as Reservation['channel'])}>
                    <option value="instagram_direct">{CHANNEL_LABELS.instagram_direct}</option>
                    <option value="wec">{CHANNEL_LABELS.wec}</option>
                  </select>}
                </ReservationField>} />
              {r.status === 'visited' && visitField}
              <ReservationField label="메모" error={errors.memo}>
                {input => <textarea {...input} className={INPUT_CLASS} value={memo} maxLength={LIMITS.memo} rows={2}
                  onChange={e => setMemo(e.target.value)} />}
              </ReservationField>
            </div>
            <ClinicMessage fields={fields} confirmedAt={r.confirmedAt} />
          </div>}
          {mode === 'guest' && <ReservationField label="동행자 (이름·생년월일)" error={errors.companion}>
            {input => <textarea {...input} value={fields.companion ?? ''} maxLength={LIMITS.raw} className={INPUT_CLASS}
              onChange={e => setFields({ ...fields, companion: e.target.value })} />}
          </ReservationField>}
          {mode === 'items' && <ReservationItemsEditor value={items} onChange={setItems} concerns={concerns}
            requestedTreatment={r.concerns?.trim() || r.concernsKo?.trim() || '미입력'}
            bookingMonth={month} registeredDate={r.registeredDate} onSave={submit} disabled={busy || r.status === 'cancelled'}
            hint={r.budget ? '희망 예산 ' + r.budget : undefined} error={fieldError(errors, 'items')} />}
          {mode === 'schedule' && <>
            <h3 className="font-semibold">클리닉과 조율한 일시를 선택하세요.</h3>
            {r.preferred.map((p, i) => p.at || p.date ? (
              <label key={i} className="flex cursor-pointer items-center gap-3 rounded-lg border p-3 has-[:checked]:border-primary has-[:checked]:bg-blue-50">
                <input type="radio" name="schedule" checked={pick === i} onChange={() => {
                  setPick(i); setDate(p.date || kstWall(p.at).slice(0, 10)); setTime(kstWall(p.at).slice(11));
                }} />
                {preferredText(p)} <span className="ml-auto text-xs text-muted-foreground">{i + 1}순위</span>
              </label>
            ) : null)}
            <label className="flex cursor-pointer items-center gap-3 rounded-lg border p-3">
              <input type="radio" name="schedule" checked={pick < 0} onChange={() => setPick(-1)} />직접 입력
            </label>
            {(pick < 0 || !r.preferred[pick]?.at) && <div className="grid grid-cols-2 gap-2">
              <input aria-label="예약 날짜" type="date" className={INPUT_CLASS} value={date} onChange={e => { setPick(-1); setDate(e.target.value); }} />
              <input aria-label="예약 시각" type="time" className={INPUT_CLASS} value={time} onChange={e => setTime(e.target.value)} />
            </div>}
            <p className="text-xs text-muted-foreground">한국 시간 기준 · {r.amount === null ? '정산을 먼저 저장하세요.' : '정산 완료 ' + won(r.amount)}</p>
          </>}
          {mode === 'book' && <p>{r.amount !== null && scheduled ? `정산 금액 ${won(r.amount)}으로 위 예약을 확정할까요?` : '금액과 일정을 먼저 저장하세요.'}</p>}
          {mode === 'visit' && <div className="space-y-2">
            <div className="rounded-lg bg-slate-50 px-3 py-2">
              <p className="text-xs text-muted-foreground">방문 일시 (한국 시간)</p>
              <p className="font-semibold tabular-nums">{scheduled || '예약 일시가 없습니다.'}</p>
            </div>
            {scheduled && <p className="text-sm">이 예약 일시로 방문완료 처리할까요?</p>}
          </div>}
          {mode === 'cancel' && <ReservationField label="취소 사유" error={errors.cancelReason}>
            {input => <select {...input} className={INPUT_CLASS} value={reason} onChange={e => setReason(e.target.value as CancelReason | '')}>
              <option value="">선택 사항</option>
              <option value="customer_request">고객 요청</option>
              <option value="schedule_unavailable">일정 조율 불가</option>
              <option value="other">기타</option>
            </select>}
          </ReservationField>}
          {mode === 'delete' && <p>예약과 정산 내역을 삭제할까요? 삭제하면 복구할 수 없습니다.</p>}
        </ActionDialog>
      )}
    </div>
  );
}

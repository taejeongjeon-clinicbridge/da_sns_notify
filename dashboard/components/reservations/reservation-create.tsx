'use client';

import { useLayoutEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { kstWallToInstant } from '@/domain/kst';
import { bookingMonthOf } from '@/domain/price-match';
import { createReservationSchema, LIMITS, type Channel, type Item, type Reservation, type ReservationFields } from '@/domain/schemas/reservation';
import { api, ApiError } from '@/lib/client/api';
import type { ParseResponse } from '@/domain/parse-post';
import { CHANNEL_LABELS } from './reservation-filters';
import { fieldError, INPUT_CLASS, ReservationField, ReservationFieldsEditor } from './reservation-fields';
import { ReservationItemsEditor } from './reservation-items';

const SAMPLE = `[Appointment Request]
- Full name (as shown on passport): Jamie Lee
- Nationality: Singapore
- Gender: Female
- Consultation required: Yes
- Interpreter required: No
- Skin concerns / treatments: Pico toning
- How did you hear about us?: Instagram`;

export function ReservationCreate({ today, onClose, onCreated }: {
  today: string;
  onClose: () => void;
  onCreated: (id: string, status: number) => void;
}) {
  const [raw, setRaw] = useState('');
  const [parsed, setParsed] = useState<ParseResponse>();
  const [fields, setFields] = useState<ReservationFields>();
  const [items, setItems] = useState<Item[]>([]);
  const [channel, setChannel] = useState<Channel | ''>('');
  const [confirmed, setConfirmed] = useState('');
  const [memo, setMemo] = useState('');
  const [busy, setBusy] = useState<'reading' | 'saving'>();
  const [message, setMessage] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const id = useRef<string | null>(null);
  const locked = useRef(false);
  const dialog = useRef<HTMLDialogElement>(null);

  useLayoutEffect(() => {
    const panel = dialog.current!;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    panel.showModal();
    panel.querySelector('textarea')?.focus();
    return () => {
      panel.close();
      document.body.style.overflow = overflow;
    };
  }, []);

  async function run(action: NonNullable<typeof busy>, operation: () => Promise<void>) {
    if (locked.current) return;
    locked.current = true;
    setBusy(action);
    setMessage('');
    setErrors({});
    try {
      await operation();
    } catch (error) {
      if (error instanceof ApiError) {
        setErrors(error.fields);
        setMessage(error.status === 429 ? error.message || '요청이 많습니다. 잠시 뒤 다시 시도하세요.'
          : error.status === 503 && action === 'reading' ? '지금은 폼을 읽을 수 없습니다. 잠시 뒤 다시 시도하세요.'
          : error.message);
      } else {
        setMessage(action === 'reading' ? '예약폼을 읽지 못했습니다.' : '예약을 저장하지 못했습니다.');
      }
    } finally {
      setBusy(undefined);
      locked.current = false;
    }
  }

  function parse() {
    if (!raw.trim()) {
      setMessage('읽을 글을 붙여 넣으세요.');
      return;
    }

    void run('reading', async () => {
      const result = await api.send<ParseResponse>('POST', '/api/reservations/parse', { text: raw, source: 'web' });
      setParsed(result);
      setFields(result.fields);
      setItems(result.itemsDraft);
    });
  }

  function confirmation() {
    if (!confirmed) return null;
    try {
      return kstWallToInstant(confirmed).toISOString();
    } catch {
      return null;
    }
  }

  function save() {
    if (!fields) return;
    void run('saving', async () => {
      if (!channel) {
        setErrors({ channel: '채널을 골라 주세요.' });
        return;
      }
      const confirmedAt = confirmation();
      if (confirmed && !confirmedAt) {
        setErrors({ confirmedAt: '올바른 날짜와 시각을 넣으세요.' });
        return;
      }
      id.current ??= crypto.randomUUID();
      const draft = createReservationSchema.safeParse({
        ...fields, id: id.current, channel, source: 'web', rawText: raw, items, confirmedAt, memo,
      });
      if (!draft.success) {
        setErrors(Object.fromEntries(draft.error.issues.map((issue) => [issue.path.join('.'), issue.message])));
        return;
      }
      const { status, body } = await api.sendWithStatus<{ reservation: Reservation }>('POST', '/api/reservations', draft.data);
      onCreated(body.reservation.id, status);
    });
  }

  const flagCount = Object.keys(parsed?.flags ?? {}).length;
  return (
    <dialog ref={dialog} aria-labelledby="create-title" aria-busy={!!busy}
      className="fixed inset-y-0 left-auto right-0 !m-0 h-dvh max-h-none w-full max-w-xl overflow-y-auto overscroll-contain bg-card text-card-foreground shadow-2xl backdrop:bg-slate-950/40"
      onCancel={(event) => {
        event.preventDefault();
        if (!locked.current) onClose();
      }}>
      <header className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b bg-card px-4 py-3 sm:px-6">
        <h2 id="create-title" className="text-lg font-semibold">예약 등록</h2>
        <Button type="button" size="sm" variant="outline" disabled={!!busy} onClick={onClose}>닫기</Button>
      </header>
      <fieldset disabled={!!busy} className="min-w-0 space-y-3 p-4 sm:p-6">
        {busy === 'reading' && <p role="status" className="text-sm">AI가 폼을 읽는 중입니다…</p>}
        {busy === 'saving' && <p role="status" className="text-sm">예약을 저장하는 중입니다…</p>}
        {parsed && fields ? (
          <>
            <p className={`rounded-md p-2 text-sm ${parsed.formLike ? 'bg-muted' : 'bg-amber-100 text-amber-900'}`}>
              {parsed.formLike
                ? flagCount > 0 ? `확인이 필요한 항목이 ${flagCount}개 있습니다. 고친 뒤 저장하세요.` : '모든 항목을 읽었습니다. 확인하고 저장하세요.'
                : parsed.freeText ? '자유문에서 읽은 내용입니다. 입력을 확인하거나 원문을 고쳐 다시 읽으세요.'
                : '예약폼으로 보이지 않습니다. 원문을 고치거나 다른 글을 붙여 넣고 다시 읽으세요.'}
            </p>
            <ReservationField label="채널" error={errors.channel}>
              {(input) => (
                <select {...input} className={INPUT_CLASS} value={channel}
                  onChange={(event) => setChannel(event.target.value as Channel | '')}>
                  <option value="">채널을 골라 주세요</option>
                  <option value="instagram_direct">{CHANNEL_LABELS.instagram_direct}</option>
                  <option value="wec">{CHANNEL_LABELS.wec}</option>
                </select>
              )}
            </ReservationField>
            <ReservationFieldsEditor value={fields} onChange={setFields} today={today} flags={parsed.flags} errors={errors} />
            <ReservationField label="확정 일시 (비워 둘 수 있음)" error={errors.confirmedAt}>
              {(input) => <input {...input} type="datetime-local" className={INPUT_CLASS} value={confirmed}
                onChange={(event) => setConfirmed(event.target.value)} />}
            </ReservationField>
            <ReservationField label="메모" error={errors.memo}>
              {(input) => <textarea {...input} rows={2} className={INPUT_CLASS} value={memo}
                maxLength={LIMITS.memo} onChange={(event) => setMemo(event.target.value)} />}
            </ReservationField>
            <ReservationItemsEditor value={items} onChange={setItems} concerns={fields.concerns}
              bookingMonth={bookingMonthOf({
                status: 'reviewing', confirmedAt: confirmation(), visitDate: null, preferred1Date: fields.preferred[0].date,
              }, today)}
              disabled={!!busy} error={fieldError(errors, 'items')} hint="희망 시술에서 가격표로 찾은 초안입니다." />
          </>
        ) : (
          <p className="text-sm text-muted-foreground">
            읽기를 누르면 운영 서버에서 예약폼 원문을 Anthropic에 보냅니다. 불필요한 개인정보는 먼저 지워 주세요.
          </p>
        )}
        <ReservationField label={parsed ? '폼 원문 (고쳐 쓸 수 있음)' : '예약폼 원문'} error={errors.text ?? errors.rawText}>
          {(input) => <textarea {...input} rows={parsed ? 5 : 9} className={INPUT_CLASS} value={raw} maxLength={LIMITS.text}
            placeholder={'[Appointment Request]\n- Full name (as shown on passport): …'}
            onChange={(event) => setRaw(event.target.value)} />}
        </ReservationField>
        <div className="flex flex-wrap gap-2">
          <Button type="button" size="sm" variant={parsed ? 'outline' : 'default'} onClick={parse}>{parsed ? '다시 읽기' : '읽기'}</Button>
          {parsed
            ? <Button type="button" size="sm" onClick={save}>저장 (검토중으로 등록)</Button>
            : <Button type="button" size="sm" variant="outline" onClick={() => { setRaw(SAMPLE); setMessage(''); }}>예시 폼 넣기</Button>}
        </div>
        {message && <p role="alert" className="text-sm text-destructive">{message}</p>}
      </fieldset>
    </dialog>
  );
}

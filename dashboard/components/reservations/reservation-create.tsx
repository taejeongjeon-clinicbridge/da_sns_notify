'use client';

import { useLayoutEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { createReservationSchema, LIMITS, type Channel, type Reservation, type ReservationFields } from '@/domain/schemas/reservation';
import { api, ApiError } from '@/lib/client/api';
import type { ParseResponse, RawKey } from '@/domain/parse-post';
import { CHANNEL_LABELS } from './reservation-filters';
import { ClinicMessage, FIELD_LABELS, INPUT_CLASS, ReservationField, ReservationFieldsEditor } from './reservation-fields';

const SAMPLE = `[Appointment Request]
- Full name (as shown on passport): Jamie Lee
- Nationality: Singapore
- Gender: Female
- Consultation required: Yes
- Interpreter required: No
- Skin concerns / treatments: Pico toning
- Visit type: First visit
- Budget: 500,000 KRW
- 1st choice: Dec 24 at 10:30am
- 2nd choice: Dec 26 at 2pm
- Companion: None
- How did you hear about us?: Instagram`;

export function ReservationCreate({ today, onClose, onCreated }: {
  today: string;
  onClose: () => void;
  onCreated: (id: string, status: number) => void;
}) {
  const [raw, setRaw] = useState('');
  const [parsed, setParsed] = useState<ParseResponse>();
  const [fields, setFields] = useState<ReservationFields>();
  const [channel, setChannel] = useState<Channel | ''>('');
  const [nickname, setNickname] = useState('');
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

  useLayoutEffect(() => {
    if (busy) return;
    const invalid = dialog.current?.querySelector<HTMLElement>('[aria-invalid="true"]');
    if (invalid) {
      invalid.scrollIntoView({ block: 'center' });
      invalid.focus({ preventScroll: true });
    } else if (parsed && !message) {
      dialog.current?.scrollTo({ top: 0 });
    }
  }, [busy, errors, parsed, message]);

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
    });
  }

  function save() {
    if (!fields) return;
    void run('saving', async () => {
      if (!channel) {
        setErrors({ channel: '채널을 골라 주세요.' });
        return;
      }
      id.current ??= crypto.randomUUID();
      const draft = createReservationSchema.safeParse({
        ...fields, id: id.current, channel, threadCustomerName: nickname.trim() || undefined, source: 'web', rawText: raw, items: [], confirmedAt: null, memo,
      });
      if (!draft.success) {
        setErrors(Object.fromEntries(draft.error.issues.map((issue) => [issue.path.join('.'), issue.message])));
        return;
      }
      const { status, body } = await api.sendWithStatus<{ reservation: Reservation }>('POST', '/api/reservations', draft.data);
      onCreated(body.reservation.id, status);
    });
  }

  const flags = { ...parsed?.flags };
  if (fields && parsed) {
    for (const key of Object.keys(flags) as RawKey[]) {
      const current = (form: ReservationFields) => {
        if (key === 'preferred1' || key === 'preferred2' || key === 'preferred3') {
          return form.preferred[Number(key.slice(-1)) - 1];
        }
        return form[key];
      };
      if (current(fields) !== current(parsed.fields)) delete flags[key];
    }
  }
  const flaggedLabels = (Object.keys(flags) as RawKey[]).map(key => FIELD_LABELS[key]);
  return (
    <dialog ref={dialog} aria-labelledby="create-title" aria-busy={!!busy}
      className="fixed inset-0 m-auto max-h-[92dvh] w-[96%] max-w-4xl rounded-xl overflow-y-auto overscroll-contain bg-card text-card-foreground shadow-2xl backdrop:bg-slate-950/40"
      onCancel={(event) => {
        event.preventDefault();
        if (!locked.current) onClose();
      }}>
      <header className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b bg-card px-4 py-3 sm:px-6">
        <h2 id="create-title" className="text-lg font-semibold">{parsed ? '예약 파싱 결과' : '예약 등록'}</h2>
        <Button type="button" size="sm" variant="outline" disabled={!!busy} onClick={onClose}>닫기</Button>
      </header>
      <fieldset disabled={!!busy} className="min-w-0 space-y-3 p-4 sm:p-6">
        {busy === 'reading' && <p role="status" className="text-sm">AI가 폼을 읽는 중입니다…</p>}
        {busy === 'saving' && <p role="status" className="text-sm">예약을 저장하는 중입니다…</p>}
        {parsed && fields ? (
          <>
            {(!parsed.formLike || flaggedLabels.length > 0) && (
              <div role="status" className="mb-5 space-y-1 rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-950 dark:bg-amber-950 dark:text-amber-100">
                {!parsed.formLike && <p>{parsed.freeText ? '자유문에서 읽은 내용입니다. 원문과 비교해 주세요.' : '예약폼인지 확인하고 원문을 다시 읽어 주세요.'}</p>}
                {flaggedLabels.length > 0 && <>
                  <p className="font-semibold">확인 필요 {flaggedLabels.length}개</p>
                  <p className="text-xs leading-5">{flaggedLabels.join(' · ')}</p>
                </>}
              </div>
            )}
            <div className="grid items-start gap-5 lg:grid-cols-[1.2fr_1fr]">
            <ReservationFieldsEditor value={fields} onChange={setFields} today={today} flags={flags} errors={errors}
              channelField={<>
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
                <ReservationField label="메신저 닉네임 (선택)" error={errors.threadCustomerName}>
                  {(input) => <input {...input} className={INPUT_CLASS} value={nickname} maxLength={200}
                    onChange={(event) => setNickname(event.target.value)} />}
                </ReservationField>
              </>} />
            <ClinicMessage fields={fields} />
            </div>
            <ReservationField label="메모" error={errors.memo}>
              {(input) => <textarea {...input} rows={2} className={INPUT_CLASS} value={memo}
                maxLength={LIMITS.memo} onChange={(event) => setMemo(event.target.value)} />}
            </ReservationField>
          </>
        ) : (
          <p className="text-sm text-muted-foreground">
            예약 파싱을 누르면 운영 서버에서 예약폼 원문을 Anthropic에 보냅니다. 불필요한 개인정보는 먼저 지워 주세요.
          </p>
        )}
        <details open={!parsed || !!errors.text || !!errors.rawText} className="space-y-2">
          <summary className={parsed ? 'cursor-pointer border-t pt-4 text-sm font-medium' : 'hidden'}>예약폼 원문 확인·수정</summary>
          <ReservationField label={parsed ? '폼 원문 (고쳐 쓸 수 있음)' : '예약폼 원문'} error={errors.text ?? errors.rawText}>
            {(input) => <textarea {...input} rows={parsed ? 5 : 9} className={INPUT_CLASS} value={raw} maxLength={LIMITS.text}
              placeholder={'[Appointment Request]\n- Full name (as shown on passport): …'}
              onChange={(event) => setRaw(event.target.value)} />}
          </ReservationField>
        </details>
        <div className={parsed ? 'sticky bottom-0 z-10 -mx-4 -mb-4 flex flex-wrap justify-between gap-2 border-t bg-card px-4 py-3 sm:-mx-6 sm:-mb-6 sm:px-6' : 'flex flex-wrap gap-2'}>
          {message && <p role="alert" className="w-full text-sm text-destructive">{message}</p>}
          <Button type="button" size="sm" variant={parsed ? 'outline' : 'default'} onClick={parse}>{parsed ? '다시 읽기' : '예약 파싱'}</Button>
          {parsed
            ? <Button type="button" size="sm" onClick={save}>검토중으로 등록</Button>
            : <Button type="button" size="sm" variant="outline" onClick={() => { setRaw(SAMPLE); setMessage(''); }}>예시 폼 넣기</Button>}
        </div>
      </fieldset>
    </dialog>
  );
}

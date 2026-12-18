'use client';

import { useLayoutEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { createReservationSchema, LIMITS, type Channel, type CreateReservation, type Reservation, type ReservationFields } from '@/domain/schemas/reservation';
import { kstWallToInstant } from '@/domain/kst';
import { splitReservationForms } from '@/domain/reservation-forms';
import { api, ApiError } from '@/lib/client/api';
import type { ParseResponse, RawKey } from '@/domain/parse-post';
import { CHANNEL_LABELS } from './reservation-filters';
import { ClinicMessage, FIELD_LABELS, INPUT_CLASS, kstWall, ReservationField, ReservationFieldsEditor } from './reservation-fields';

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

type Draft = {
  id: string;
  raw: string;
  memo: string;
  parsed?: ParseResponse;
  fields?: ReservationFields;
};

export function ReservationCreate({ today, onClose, onCreated }: {
  today: string;
  onClose: () => void;
  onCreated: (id: string, status: number, count?: number) => void;
}) {
  const [drafts, setDrafts] = useState<Draft[]>([{ id: '', raw: '', memo: '' }]);
  const [active, setActive] = useState(0);
  const { raw, parsed, fields, memo } = drafts[active];
  const multi = drafts.length > 1;
  const parts = splitReservationForms(raw);
  const [progress, setProgress] = useState('');
  function update(patch: Partial<Draft>) {
    setDrafts(previous => previous.map((draft, i) => i === active ? { ...draft, ...patch } : draft));
  }
  function select(index: number) {
    setActive(index);
    setErrors({});
    setMessage('');
    dialog.current?.scrollTo({ top: 0 });
  }
  const [channel, setChannel] = useState<Channel | ''>('');
  const [nickname, setNickname] = useState('');
  const [registered, setRegistered] = useState<string>();
  const [busy, setBusy] = useState<'reading' | 'saving'>();
  const [message, setMessage] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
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
        const prefix = Object.keys(error.fields).map(key => /^reservations\.(\d+)\./.exec(key)).find(Boolean);
        if (prefix) {
          select(Number(prefix[1]));
          setErrors(Object.fromEntries(Object.entries(error.fields).filter(([key]) => key.startsWith(prefix[0]))
            .map(([key, value]) => [key.slice(prefix[0].length), value])));
        } else setErrors(error.fields);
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

    if (drafts.length + parts.length - 1 > 20) {
      setMessage('한 번에 20명까지 등록할 수 있습니다.');
      return;
    }
    void run('reading', async () => {
      const next = [...drafts];
      next.splice(active, 1, ...parts.map((text, index) => ({
        raw: text, id: (!index && drafts[active].id) || crypto.randomUUID(), memo: index ? '' : memo,
      })));
      // 한 명의 원문을 다시 읽다가 실패하면 이전에 수정한 내용을 유지한다.
      if (parts.length > 1 || !parsed) setDrafts([...next]);
      for (let i = active; i < next.length; i++) {
        if (next[i].parsed) continue;
        setActive(i);
        setProgress(next.length > 1 ? `${i + 1} / ${next.length}명` : '');
        const result = await api.send<ParseResponse>('POST', '/api/reservations/parse', { text: next[i].raw, source: 'web' });
        setRegistered(previous => previous ?? kstWall(new Date().toISOString()));
        next[i] = { ...next[i], parsed: result, fields: result.fields };
        setDrafts([...next]);
      }
      setActive(active);
    });
  }

  function save() {
    void run('saving', async () => {
      if (!channel) {
        setErrors({ channel: '채널을 골라 주세요.' });
        return;
      }
      let registeredAt: string | undefined;
      if (registered) {
        try {
          registeredAt = kstWallToInstant(registered).toISOString();
        } catch {
          setErrors({ registeredAt: '등록 날짜와 시간을 확인하세요.' });
          return;
        }
      }
      const reservations: CreateReservation[] = [];
      for (const [i, person] of drafts.entries()) {
        if (!person.fields || splitReservationForms(person.raw).length > 1) {
          select(i);
          setMessage('이 예약폼을 먼저 읽어 주세요.');
          return;
        }
        const draft = createReservationSchema.safeParse({
          ...person.fields, id: person.id, channel, registeredAt, threadCustomerName: nickname.trim() || undefined,
          source: 'web', rawText: person.raw, items: [], confirmedAt: null, memo: person.memo,
        });
        if (!draft.success) {
          select(i);
          setErrors(Object.fromEntries(draft.error.issues.map(issue => [issue.path.join('.'), issue.message])));
          setMessage(`${i + 1}번째 고객의 입력 내용을 확인해 주세요.`);
          return;
        }
        reservations.push(draft.data);
      }
      if (multi) {
        const { status, body } = await api.sendWithStatus<{ reservations: Reservation[] }>(
          'POST', '/api/reservations/batch', { reservations });
        onCreated(body.reservations[0].id, status, body.reservations.length);
      } else {
        const { status, body } = await api.sendWithStatus<{ reservation: Reservation }>('POST', '/api/reservations', reservations[0]);
        onCreated(body.reservation.id, status);
      }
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
        {busy === 'reading' && <p role="status" className="text-sm">AI가 폼을 읽는 중입니다… {progress}</p>}
        {busy === 'saving' && <p role="status" className="text-sm">예약을 저장하는 중입니다…</p>}
        {multi && <section className="space-y-2 rounded-lg border bg-slate-50 p-3">
          <p className="text-sm font-semibold">동반 예약 {drafts.length}명</p>
          <p className="text-xs text-muted-foreground">채널, 닉네임, 등록일시는 일행 모두에게 적용됩니다. 이름을 눌러 사람별 내용을 확인하세요.</p>
          <div className="flex flex-wrap gap-2">
            {drafts.map((person, i) => <Button type="button" key={person.id} size="sm"
              variant={active === i ? 'default' : 'outline'} aria-pressed={active === i} onClick={() => select(i)}>
              <span className="max-w-48 truncate">{i + 1}. {person.fields?.name || (person.parsed ? '이름 확인' : '읽기 전')}</span>
            </Button>)}
          </div>
          <button type="button" className="text-xs text-muted-foreground underline" onClick={() => {
            setDrafts(drafts.filter((_, i) => i !== active));
            select(Math.min(active, drafts.length - 2));
          }}>현재 폼 제외</button>
        </section>}
        <div className={parsed ? 'grid gap-3 sm:grid-cols-2' : 'space-y-1'}>
          <ReservationField label="메신저 닉네임 (선택)" error={errors.threadCustomerName}>
            {input => <input {...input} className={INPUT_CLASS} value={nickname} maxLength={200}
              placeholder="인스타그램 또는 왓츠앱에 표시된 이름"
              onChange={event => setNickname(event.target.value)} />}
          </ReservationField>
          {parsed && <ReservationField label="등록일시 (한국 시간)" error={errors.registeredAt}>
            {input => <input {...input} className={INPUT_CLASS} type="datetime-local"
              value={registered ?? ''} onChange={event => setRegistered(event.target.value)} />}
          </ReservationField>}
        </div>
        {parsed && !registered && <p className="text-xs text-muted-foreground">등록일시를 비워 두면 저장한 시각이 적용됩니다.</p>}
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
            <ReservationFieldsEditor value={fields} onChange={fields => update({ fields })} today={today} flags={flags} errors={errors}
              channelField={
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
              } />
            <ClinicMessage fields={fields} />
            </div>
            <ReservationField label="메모" error={errors.memo}>
              {(input) => <textarea {...input} rows={2} className={INPUT_CLASS} value={memo}
                maxLength={LIMITS.memo} onChange={(event) => update({ memo: event.target.value })} />}
            </ReservationField>
          </>
        ) : (
          <p className="text-sm text-muted-foreground">
            예약 파싱을 누르면 운영 서버에서 예약폼 원문을 Anthropic에 보냅니다. 불필요한 개인정보는 먼저 지워 주세요.
          </p>
        )}
        {!parsed && <div className="rounded-lg bg-slate-50 p-3 text-sm">
          <strong>동반 예약</strong>은 여러 명의 폼을 이어 붙여 넣으세요. 구분이 안 되면 폼 사이에 <code>---</code>를 한 줄로 넣으세요.
          {raw.trim() && <p className="mt-1 font-semibold text-primary">현재 입력란에서 {parts.length}명 감지</p>}
        </div>}
        <details open={!parsed || !!errors.text || !!errors.rawText} className="space-y-2">
          <summary className={parsed ? 'cursor-pointer border-t pt-4 text-sm font-medium' : 'hidden'}>예약폼 원문 확인·수정</summary>
          <ReservationField label={parsed ? '폼 원문 (고쳐 쓸 수 있음)' : '예약폼 원문'} error={errors.text ?? errors.rawText}>
            {(input) => <textarea {...input} rows={parsed ? 5 : 9} className={INPUT_CLASS} value={raw} maxLength={LIMITS.text}
              placeholder={'[Appointment Request]\n- Full name (as shown on passport): …'}
              onChange={(event) => update({ raw: event.target.value })} />}
          </ReservationField>
        </details>
        <div className={parsed ? 'sticky bottom-0 z-10 -mx-4 -mb-4 flex flex-wrap justify-between gap-2 border-t bg-card px-4 py-3 sm:-mx-6 sm:-mb-6 sm:px-6' : 'flex flex-wrap gap-2'}>
          {message && <p role="alert" className="w-full text-sm text-destructive">{message}</p>}
          <Button type="button" size="sm" variant={parsed ? 'outline' : 'default'} onClick={parse}>{parsed ? '다시 읽기' : '예약 파싱'}</Button>
          {parsed && drafts.length < 20 && <Button type="button" size="sm" variant="outline" onClick={() => {
            setDrafts([...drafts, { id: crypto.randomUUID(), raw: '', memo: '' }]);
            select(drafts.length);
          }}>+ 동반자 폼 추가</Button>}
          {parsed
            ? <Button type="button" size="sm" onClick={save}>{multi ? `${drafts.length}명 함께 등록` : '검토중으로 등록'}</Button>
            : <Button type="button" size="sm" variant="outline" onClick={() => { update({ raw: SAMPLE }); setMessage(''); }}>예시 폼 넣기</Button>}
        </div>
      </fieldset>
    </dialog>
  );
}

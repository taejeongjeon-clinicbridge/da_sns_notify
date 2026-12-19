'use client';

import { useId, useState, type ReactNode } from 'react';
import { kstDateOf, kstHourOf, kstWallToInstant } from '@/domain/kst';
import { LIMITS, type Preferred, type ReservationFields } from '@/domain/schemas/reservation';

export const FIELD_LABELS = {
  name: '영문 이름',
  visitKind: '초진 / 재진',
  budget: '희망 예산',
  companion: '동행자',
  treatmentHistory: '성형·시술 이력',
  nameKo: '한글 이름',
  concernsKo: '피부 고민·희망 시술 (한글)',
  nationality: '국적',
  birthDate: '생년월일',
  phone: '전화번호',
  gender: '성별',
  consultRequired: '상담 필요',
  interpreterRequired: '통역 필요',
  concerns: '피부 고민·관심 시술',
  referral: '유입 경로',
  preferred1: '희망 일시 (한국 시간)',
  preferred2: '희망 2순위 (KST)',
  preferred3: '희망 3순위 (KST)',
};

export const GENDER_LABELS = { female: '여', male: '남', unknown: '모름' } as const;
export const ANSWER_LABELS = { yes: '예', no: '아니오', unknown: '모름' } as const;
export const REFERRAL_LABELS = {
  instagram: 'Instagram', google: 'Google', friend: '지인',
  tiktok: 'TikTok', youtube: 'YouTube', other: '기타', unknown: '모름',
} as const;

export const INPUT_CLASS = 'w-full min-w-0 rounded-md border border-input bg-background px-2.5 py-2 text-sm focus-visible:outline-primary aria-invalid:border-destructive';

export function kstWall(at: string | null): string {
  if (at === null) return '';
  const instant = new Date(at);
  const hour = String(kstHourOf(instant)).padStart(2, '0');
  const minute = String(instant.getUTCMinutes()).padStart(2, '0');
  return `${kstDateOf(instant)}T${hour}:${minute}`;
}

export function fieldError(errors: Record<string, string>, key: string): string | undefined {
  const messages = Object.entries(errors)
    .filter(([name]) => name === key || name.startsWith(`${key}.`))
    .map(([, message]) => message);
  return [...new Set(messages)].join(' ') || undefined;
}

interface FieldProps {
  label: string;
  error?: string;
  flag?: string;
  children: (input: { id: string; 'aria-invalid'?: true; 'aria-describedby'?: string }) => ReactNode;
}

export function ReservationField({ label, error, flag, children }: FieldProps) {
  const id = useId();
  const description = error || flag ? `${id}-help` : undefined;
  return (
    <div className="min-w-0 space-y-1">
      <label className="block text-xs font-medium text-muted-foreground" htmlFor={id}>
        {label}
        {flag && <span className="ml-2 rounded bg-amber-100 px-1.5 py-0.5 text-amber-900">확인 필요</span>}
      </label>
      {children({ id, 'aria-invalid': error ? true : undefined, 'aria-describedby': description })}
      <FieldHelp id={description} error={error} flag={flag} />
    </div>
  );
}

function FieldHelp({ id, error, flag }: { id?: string; error?: string; flag?: string }) {
  if (!id) return null;
  return (
    <div id={id} className="space-y-1 text-xs">
      {error && <p role="alert" className="text-destructive">{error}</p>}
      {flag && <p className="text-amber-800 dark:text-amber-300">{flag}</p>}
    </div>
  );
}

function PreferredEditor({ value, label, onChange, error, flag }: {
  value: Preferred;
  label: string;
  onChange: (value: Preferred) => void;
  error?: string;
  flag?: string;
}) {
  const description = useId();
  const time = kstWall(value.at).slice(11);
  const change = (date: string, wallTime: string) => {
    const sameTime = date === value.date && wallTime === time;
    const at = sameTime ? value.at : date && wallTime && date.length === 10
      ? kstWallToInstant(`${date}T${wallTime}`).toISOString()
      : null;
    onChange({ ...value, date: date || null, at });
  };

  return (
    <fieldset className="space-y-1">
      <legend className="text-xs font-medium text-muted-foreground">{label}
        {flag && <span className="ml-2 text-amber-700 dark:text-amber-300">확인 필요</span>}
      </legend>
      <div className="grid gap-2 sm:grid-cols-2">
        <input type="date" className={INPUT_CLASS} min="2000-01-01" max="2099-12-31"
          aria-label={`${label} 날짜`} aria-invalid={!!error} aria-describedby={error || flag ? description : undefined}
          value={value.date ?? ''} onChange={(event) => change(event.target.value, time)} />
        <input type="time" className={INPUT_CLASS} disabled={!value.date}
          aria-label={`${label} 시각`} aria-invalid={!!error} aria-describedby={error || flag ? description : undefined}
          value={time} onChange={(event) => change(value.date ?? '', event.target.value)} />
      </div>
      {value.raw && <p className="break-words text-xs text-muted-foreground">원문 {value.raw}</p>}
      <FieldHelp id={error || flag ? description : undefined} error={error} flag={flag} />
    </fieldset>
  );
}

interface ReservationFieldsEditorProps {
  value: ReservationFields;
  onChange: (value: ReservationFields) => void;
  today: string;
  errors?: Record<string, string>;
  channelField?: ReactNode;
  flags?: Partial<Record<string, string>>;
}

export function ReservationFieldsEditor({ value, onChange, today, channelField, errors = {}, flags = {} }: ReservationFieldsEditorProps) {
  const update = <K extends keyof ReservationFields>(key: K, next: ReservationFields[K]) =>
    onChange({ ...value, [key]: next });

  const details = (key: keyof typeof FIELD_LABELS) => ({
    label: FIELD_LABELS[key], error: fieldError(errors, key), flag: flags[key],
  });

  function select<K extends 'gender' | 'consultRequired' | 'interpreterRequired'>(
    key: K, options: Record<ReservationFields[K], string>,
  ) {
    return (
      <ReservationField {...details(key)}>
        {(input) => (
          <select {...input} className={INPUT_CLASS} value={value[key]}
            onChange={(event) => update(key, event.target.value as ReservationFields[K])}>
            {Object.entries(options).map(([id, label]) => <option key={id} value={id}>{String(label)}</option>)}
          </select>
        )}
      </ReservationField>
    );
  }

  function preferredEditor(index: 0 | 1 | 2) {
    const key = (['preferred1', 'preferred2', 'preferred3'] as const)[index];
    return <PreferredEditor value={value.preferred[index]} label={FIELD_LABELS[key]}
      error={fieldError(errors, `preferred.${index}`)} flag={flags[key]} onChange={(next) => {
        const preferred: ReservationFields['preferred'] = [...value.preferred];
        preferred[index] = next;
        update('preferred', preferred);
      }} />;
  }

  function clinicField(key: 'budget' | 'companion' | 'treatmentHistory' | 'visitKind') {
    return <ReservationField {...details(key)}>
      {(input) => <input {...input} className={INPUT_CLASS} value={value[key] ?? ''}
        maxLength={key === 'budget' ? 200 : key === 'visitKind' ? 100 : LIMITS.raw}
        placeholder={key === 'visitKind' ? '초진 또는 재진' : undefined}
        onChange={(event) => update(key, event.target.value)} />}
    </ReservationField>;
  }

  const extraError = [1, 2].some(index => fieldError(errors, `preferred.${index}`));
  const showTranslation = value.concernsKo !== undefined;
  const original = (
    <ReservationField {...details('concerns')}>
      {(input) => <textarea {...input} rows={2} className={INPUT_CLASS} value={value.concerns} maxLength={LIMITS.concerns}
        onChange={(event) => update('concerns', event.target.value)} />}
    </ReservationField>
  );

  return (
    <div className="min-w-0 divide-y">
      <section className="space-y-3 pb-5">
        <h3 className="text-sm font-semibold">고객 정보</h3>
        <div className="grid grid-cols-2 gap-3">
          <ReservationField {...details('name')}>
            {(input) => <input {...input} className={INPUT_CLASS} value={value.name} maxLength={LIMITS.name}
              onChange={(event) => update('name', event.target.value)} />}
          </ReservationField>
          <ReservationField {...details('nameKo')}>
            {(input) => <input {...input} className={INPUT_CLASS} value={value.nameKo ?? ''} maxLength={LIMITS.name}
              onChange={(event) => update('nameKo', event.target.value)} />}
          </ReservationField>
          <ReservationField {...details('nationality')}>
            {(input) => <input {...input} className={INPUT_CLASS} value={value.nationality} maxLength={LIMITS.nationality}
              onChange={(event) => update('nationality', event.target.value)} />}
          </ReservationField>
          {select('gender', GENDER_LABELS)}
          {clinicField('visitKind')}
          <ReservationField {...details('birthDate')}>
            {(input) => <input {...input} type="date" className={INPUT_CLASS} value={value.birthDate ?? ''}
              min="1900-01-01" max={today} onChange={(event) => update('birthDate', event.target.value || null)} />}
          </ReservationField>
          <ReservationField {...details('phone')}>
            {(input) => <input {...input} type="tel" className={INPUT_CLASS} value={value.phone} maxLength={LIMITS.phone}
              onChange={(event) => update('phone', event.target.value)} />}
          </ReservationField>
          {channelField}
        </div>
      </section>
      <section className="space-y-3 py-5">
        {preferredEditor(0)}
        <details className="space-y-3" open={extraError || undefined}>
          <summary className="cursor-pointer text-xs font-medium text-muted-foreground">
            2·3순위 희망 일시{(flags.preferred2 || flags.preferred3) && ' · 확인 필요'}
          </summary>
          {preferredEditor(1)}
          {preferredEditor(2)}
        </details>
        <h3 className="pt-2 text-sm font-semibold">희망 시술과 상담</h3>
        {showTranslation && (
          <ReservationField {...details('concernsKo')}>
            {(input) => <textarea {...input} rows={2} className={INPUT_CLASS} value={value.concernsKo}
              maxLength={LIMITS.concerns} onChange={(event) => update('concernsKo', event.target.value)} />}
          </ReservationField>
        )}
        {value.concernsKo && !flags.concerns && !errors.concerns ? (
          <details className="space-y-2">
            <summary className="cursor-pointer text-xs text-muted-foreground">시술 요청 원문 보기</summary>
            {original}
          </details>
        ) : original}
        <div className="grid grid-cols-2 gap-3">
          {clinicField('budget')}
          {clinicField('companion')}
          <div className="col-span-2">{clinicField('treatmentHistory')}</div>
          {select('consultRequired', ANSWER_LABELS)}
          {select('interpreterRequired', ANSWER_LABELS)}
        </div>
      </section>
      <section className="space-y-3 pt-5">
        <h3 className="text-sm font-semibold">예약 경로</h3>
        <div className="grid grid-cols-2 gap-3">
          <ReservationField {...details('referral')}>
            {(input) => (
              <select {...input} className={INPUT_CLASS} value={value.referral.category}
                onChange={(event) => update('referral', {
                  ...value.referral,
                  category: event.target.value as ReservationFields['referral']['category'],
                })}>
                {Object.entries(REFERRAL_LABELS).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
              </select>
            )}
          </ReservationField>
        </div>
        {value.referral.raw && value.referral.raw.toLowerCase() !== REFERRAL_LABELS[value.referral.category].toLowerCase() &&
          <p className="break-words text-xs text-muted-foreground">유입 경로 원문 {value.referral.raw}</p>}
      </section>
    </div>
  );
}

export function preferredText(preferred: Preferred): string {
  return preferred.at ? kstWall(preferred.at).replace('T', ' ') : preferred.date || preferred.raw || '미정';
}

export function CopyText({ text, label = '복사' }: { text: string; label?: string }) {
  const [result, setResult] = useState('');
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setResult('복사 완료');
    } catch {
      setResult('직접 복사');
    }
    window.setTimeout(() => setResult(''), 2500);
  }
  return <button type="button" className="shrink-0 rounded-md border bg-background px-2 py-1 text-xs font-medium hover:bg-muted"
    title={text} onClick={() => void copy()} aria-live="polite">{result || label}</button>;
}

/** 글자 자체를 누르면 복사한다. 표의 행 클릭(상세 열기)으로 번지지 않게 막는다. */
export function CopyInline({ text, className, children }: { text: string; className?: string; children: ReactNode }) {
  const [result, setResult] = useState('');
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setResult('복사됨');
    } catch {
      setResult('복사 실패');
    }
    window.setTimeout(() => setResult(''), 1500);
  }
  return <button type="button" aria-label={`${text} 복사`} title={`${text} · 눌러서 복사`}
    className={`inline-flex min-w-0 max-w-full items-center gap-1.5 rounded text-left hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${className ?? ''}`}
    onClick={(event) => { event.stopPropagation(); void copy(); }}>
    {children}
    {result && <span aria-live="polite" className="shrink-0 rounded bg-primary/10 px-1 text-[11px] font-medium text-primary">{result}</span>}
  </button>;
}

export function ClinicMessage({ fields: f, confirmedAt, compact = false }: {
  fields: ReservationFields; confirmedAt?: string | null; compact?: boolean;
}) {
  const body = [
    ['성명 (로마자)', f.nameKo ? `${f.nameKo} (${f.name})` : f.name],
    ['초진/재진 여부', f.visitKind],
    ['성별', GENDER_LABELS[f.gender]],
    ['생년월일', f.birthDate],
    [confirmedAt ? '예약 일시' : '예약 희망 일시', confirmedAt ? kstWall(confirmedAt).replace('T', ' ') : preferredText(f.preferred[0])],
    ['시술 내용', f.concernsKo || f.concerns],
    ['희망 예산', f.budget],
    ['성형·시술 이력', f.treatmentHistory],
    ['동행자', f.companion],
  ].map(([key, value], index) => `${index + 1}. ${key}: ${value || '미입력'}`).join('\n');
  const text = (confirmedAt ? '아래 일정으로 예약 부탁드립니다.' : '해당 고객님 예약 가능한지 확인 부탁드립니다.') + '\n\n' + body;
  const [open, setOpen] = useState(!compact);
  return <section className={compact ? 'border-t pt-3' : 'min-w-0 rounded-xl bg-blue-50 p-4 lg:sticky lg:top-16'}>
    <div className="flex items-center justify-between gap-2">
      <button type="button" aria-expanded={open} className="text-sm font-semibold" onClick={() => setOpen(!open)}>
        클리닉 전달 양식 <span className="text-xs font-normal text-muted-foreground">{open ? '접기' : '보기'}</span>
      </button>
      <CopyText text={text} />
    </div>
    {open && <p className="mt-3 select-text whitespace-pre-wrap break-words text-[13px] leading-6">{text}</p>}
  </section>;
}

'use client';

import { useId, type ReactNode } from 'react';
import { kstDateOf, kstHourOf, kstWallToInstant } from '@/domain/kst';
import { LIMITS, type Preferred, type ReservationFields } from '@/domain/schemas/reservation';

export const FIELD_LABELS = {
  name: '여권 영문 이름',
  nationality: '국적',
  birthDate: '생년월일',
  phone: '전화번호',
  gender: '성별',
  consultRequired: '상담 필요',
  interpreterRequired: '통역 필요',
  concerns: '피부 고민·관심 시술',
  referral: '유입 경로',
  preferred1: '희망 1순위 (KST)',
  preferred2: '희망 2순위 (KST)',
  preferred3: '희망 3순위 (KST)',
};

export const GENDER_LABELS = { female: '여', male: '남', unknown: '모름' } as const;
export const ANSWER_LABELS = { yes: '예', no: '아니오', unknown: '모름' } as const;
export const REFERRAL_LABELS = {
  instagram: 'Instagram', google: 'Google', friend: '지인',
  tiktok: 'TikTok', youtube: 'YouTube', other: '기타', unknown: '모름',
} as const;

export const INPUT_CLASS = 'w-full min-w-0 rounded-md border border-input bg-background px-2 py-1.5 text-sm';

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
      <legend className="text-xs font-medium text-muted-foreground">{label}</legend>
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
  flags?: Partial<Record<string, string>>;
}

export function ReservationFieldsEditor({ value, onChange, today, errors = {}, flags = {} }: ReservationFieldsEditorProps) {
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

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-3">
        <ReservationField {...details('name')}>
          {(input) => <input {...input} className={INPUT_CLASS} value={value.name} maxLength={LIMITS.name}
            onChange={(event) => update('name', event.target.value)} />}
        </ReservationField>
        <ReservationField {...details('nationality')}>
          {(input) => <input {...input} className={INPUT_CLASS} value={value.nationality} maxLength={LIMITS.nationality}
            onChange={(event) => update('nationality', event.target.value)} />}
        </ReservationField>
        <ReservationField {...details('birthDate')}>
          {(input) => <input {...input} type="date" className={INPUT_CLASS} value={value.birthDate ?? ''}
            min="1900-01-01" max={today} onChange={(event) => update('birthDate', event.target.value || null)} />}
        </ReservationField>
        <ReservationField {...details('phone')}>
          {(input) => <input {...input} type="tel" className={INPUT_CLASS} value={value.phone} maxLength={LIMITS.phone}
            onChange={(event) => update('phone', event.target.value)} />}
        </ReservationField>
        {select('gender', GENDER_LABELS)}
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
        {select('consultRequired', ANSWER_LABELS)}
        {select('interpreterRequired', ANSWER_LABELS)}
      </div>
      {value.referral.raw && <p className="break-words text-xs text-muted-foreground">유입 경로 원문 {value.referral.raw}</p>}
      <ReservationField {...details('concerns')}>
        {(input) => <textarea {...input} rows={2} className={INPUT_CLASS} value={value.concerns} maxLength={LIMITS.concerns}
          onChange={(event) => update('concerns', event.target.value)} />}
      </ReservationField>
      {([0, 1, 2] as const).map((index) => {
        const key = `preferred${(index + 1) as 1 | 2 | 3}` as const;
        const props = details(key);
        return (
          <PreferredEditor key={key} {...props} value={value.preferred[index]}
            error={fieldError(errors, `preferred.${index}`) ?? props.error ?? errors.preferred}
            onChange={(next) => {
              const preferred: ReservationFields['preferred'] = [...value.preferred];
              preferred[index] = next;
              update('preferred', preferred);
            }} />
        );
      })}
    </div>
  );
}

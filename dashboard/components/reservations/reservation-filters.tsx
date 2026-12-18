import { useState } from 'react';
import type { ChannelFilter } from '@/domain/inbound';
import { kstStartOf } from '@/domain/kst';
import { monthWeeksAround, periodEndLimit } from '@/domain/period';
import type { DateRange, PeriodOptions, PeriodPreset } from '@/domain/period';
import type { AdminFilter } from '@/domain/reservation-admin';
import { Button } from '@/components/ui/button';

export const CHANNEL_LABELS = { all: '통합', instagram_direct: '인스타그램', wec: '왓츠앱' } as const;
export const BASIS_LABELS = { booking: '방문일', registered: '등록일' } as const;

const PERIOD_CHOICES = [
  ['all', '전체 기간'], ['last7', '최근 7일'], ['last30', '최근 30일'], ['thisMonth', '이번 달'],
  ['last60', '최근 60일'], ['week', '주차 선택'], ['custom', '직접 지정'],
] as const;
const BASIS_CHOICES = Object.entries(BASIS_LABELS) as [AdminFilter['basis'], string][];
const CHANNEL_CHOICES = Object.entries(CHANNEL_LABELS) as [ChannelFilter, string][];
const INPUT = 'min-h-9 rounded-md border bg-background px-2 py-1 text-sm';

export interface FilterSelection {
  preset: PeriodPreset | 'all';
  basis: AdminFilter['basis'];
  channel: ChannelFilter;
  week?: string;
  custom?: DateRange;
}

function Choices<T extends string>({ label, value, choices, onChange }: {
  label: string;
  value: T;
  choices: readonly (readonly [T, string])[];
  onChange: (value: T) => void;
}) {
  return (
    <fieldset>
      <legend className="mb-1 text-xs font-semibold text-muted-foreground">{label}</legend>
      <div className="flex flex-wrap gap-px rounded-md border p-0.5">
        {choices.map(([choice, text]) => (
          <Button key={choice} type="button" size="sm" variant={choice === value ? 'default' : 'ghost'}
            className="h-8 px-2.5" aria-pressed={choice === value} onClick={() => onChange(choice)}>
            {text}
          </Button>
        ))}
      </div>
    </fieldset>
  );
}

function CustomDates({ range, endLimit, onApply }: {
  range: DateRange;
  endLimit: string;
  onApply: (range: DateRange) => DateRange;
}) {
  const [draft, setDraft] = useState(range);

  return (
    <form aria-label="직접 지정 기간" noValidate className="flex flex-wrap items-end gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        if (draft.from && draft.to) setDraft(onApply(draft));
      }}>
      <label className="grid gap-1 text-xs text-muted-foreground">
        시작일
        <input className={INPUT} type="date" max={endLimit} value={draft.from}
          onChange={(event) => setDraft({ ...draft, from: event.target.value })} />
      </label>
      <span className="pb-2 text-muted-foreground">~</span>
      <label className="grid gap-1 text-xs text-muted-foreground">
        종료일
        <input className={INPUT} type="date" max={endLimit} value={draft.to}
          onChange={(event) => setDraft({ ...draft, to: event.target.value })} />
      </label>
      <Button size="sm" type="submit" disabled={!draft.from || !draft.to}>적용</Button>
      <span className="pb-2 text-xs text-muted-foreground">{endLimit}까지 선택 가능</span>
    </form>
  );
}

export function daysBetween(from: string, to: string): number {
  return (kstStartOf(to).getTime() - kstStartOf(from).getTime()) / 86_400_000;
}

export function ReservationFilters({ selection, range, today, options, onChange, onApply }: {
  selection: FilterSelection;
  range: DateRange;
  today: string;
  options: PeriodOptions;
  onChange: (selection: FilterSelection) => void;
  onApply: (range: DateRange) => DateRange;
}) {
  return (
    <section aria-label="예약 필터" className="flex flex-wrap items-end gap-x-4 gap-y-3 rounded-xl border bg-card p-4">
      <Choices label="기간" choices={PERIOD_CHOICES} value={selection.preset}
        onChange={(preset) => onChange({ ...selection, preset })} />
      {selection.preset === 'week' && (
        <label className="grid gap-1 text-xs text-muted-foreground">
          주차
          <select className={INPUT} value={range.from}
            onChange={(event) => onChange({ ...selection, week: event.target.value })}>
            {monthWeeksAround(today, 52, options).map(({ start, end, year, month, week }) => (
              <option key={start} value={start}>
                {year}년 {month}월 {week}주 · {start.slice(5)}~{end.slice(5)}
                {start > today ? ' · 앞으로' : end >= today ? ' · 진행 중' : ''}
              </option>
            ))}
          </select>
        </label>
      )}
      {selection.preset === 'custom' && (
        <CustomDates key={`${selection.basis}/${range.from}/${range.to}`} range={range}
          endLimit={periodEndLimit(today, options)} onApply={onApply} />
      )}
      <Choices label="기준" choices={BASIS_CHOICES} value={selection.basis}
        onChange={(basis) => onChange({ ...selection, basis })} />
      <Choices label="채널" choices={CHANNEL_CHOICES} value={selection.channel}
        onChange={(channel) => onChange({ ...selection, channel })} />
      <p className="pb-2 text-xs tabular-nums text-muted-foreground">
        {selection.preset === 'all' ? '날짜 미정과 앞으로 잡힌 예약도 포함합니다.' : (
          <>{range.from} ~ {range.to} · {daysBetween(range.from, range.to) + 1}일{range.to > today && ' (오늘 이후 포함)'}</>
        )}
      </p>
      {selection.basis === 'booking' && (
        <p className="w-full rounded-md bg-muted/60 px-3 py-2 text-xs leading-5 text-muted-foreground">
          <b>방문일</b> 기준으로 조회하면 방문완료 건은 실제 방문일을, 방문 전에는 확정된 일정을 사용합니다. 일정이 미정이면 1순위 희망일을 사용합니다.
          앞으로 잡힌 예약도 볼 수 있습니다.
        </p>
      )}
    </section>
  );
}

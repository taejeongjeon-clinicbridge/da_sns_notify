import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { monthWeekOf, monthWeeksAround, type DateRange } from '@/domain/period';
import type { AnalyticsResponse } from '@/domain/metrics';
import type { AnalyticsQuery } from '@/domain/schemas/analytics';

const PERIODS = [
  ['last7', '최근 7일'], ['last30', '최근 30일'], ['thisMonth', '이번 달'],
  ['last60', '최근 60일'], ['week', '주차 선택'], ['custom', '직접 지정'],
] as const;
const UNITS = [['day', '일별'], ['week', '주별']] as const;
const BASES = [['registered', '등록일'], ['visit', '방문일']] as const;
const CHANNELS = [['all', '통합'], ['instagram_direct', '인스타그램'], ['wec', '왓츠앱']] as const;
const INPUT = 'min-h-9 rounded-md border bg-background px-2 py-1 text-sm';

function Options<T extends string>({ label, value, options, onChange }: {
  label: string;
  value: T;
  options: readonly (readonly [T, string])[];
  onChange: (value: T) => void;
}) {
  return (
    <fieldset className="min-w-0">
      <legend className="mb-1 text-xs font-semibold text-muted-foreground">{label}</legend>
      <div className="flex flex-wrap gap-0.5 rounded-md border p-0.5">
        {options.map(([option, text]) => (
          <Button key={option} type="button" variant={option === value ? 'default' : 'ghost'}
            size="sm" className="h-8 px-2.5" aria-pressed={option === value} onClick={() => onChange(option)}>
            {text}
          </Button>
        ))}
      </div>
    </fieldset>
  );
}

function CustomDates({ range, today, onApply }: {
  range: DateRange;
  today: string;
  onApply: (range: DateRange) => DateRange;
}) {
  const [draft, setDraft] = useState(range);
  return (
    <form aria-label="직접 지정 기간" className="flex flex-wrap items-end gap-2"
      onKeyDown={(event) => {
        if (event.key !== 'Enter' || !(event.target instanceof HTMLInputElement)) return;
        event.preventDefault();
        event.currentTarget.requestSubmit();
      }}
      onSubmit={(event) => {
        event.preventDefault();
        if (draft.from && draft.to) setDraft(onApply(draft));
      }}>
      <label className="grid gap-1 text-xs text-muted-foreground">
        시작일
        <input className={INPUT} type="date" min="2000-01-01" max="2099-12-31" required value={draft.from}
          onChange={(event) => setDraft({ ...draft, from: event.target.value })} />
      </label>
      <span aria-hidden="true" className="pb-2 text-muted-foreground">~</span>
      <label className="grid gap-1 text-xs text-muted-foreground">
        종료일
        <input className={INPUT} type="date" min="2000-01-01" max="2099-12-31" required value={draft.to}
          onChange={(event) => setDraft({ ...draft, to: event.target.value })} />
      </label>
      <Button type="submit" size="sm" disabled={!draft.from || !draft.to}>적용</Button>
      <span className="pb-2 text-xs text-muted-foreground">{today}까지 집계합니다.</span>
    </form>
  );
}

export function AnalyticsFilters({ query, today, result, draftPeriod, draftRange, onPeriod, onApply, onChange }: {
  query: AnalyticsQuery;
  today: string;
  result: Pick<AnalyticsResponse, 'range' | 'previousRange'> | null;
  draftPeriod: AnalyticsQuery['preset'];
  draftRange: DateRange | null;
  onPeriod: (preset: AnalyticsQuery['preset']) => void;
  onApply: (range: DateRange) => DateRange;
  onChange: (patch: Partial<AnalyticsQuery>) => void;
}) {
  return (
    <section aria-label="분석 필터" className="flex flex-wrap items-end gap-x-4 gap-y-3 rounded-xl border bg-card p-4">
      <Options label="기간" options={PERIODS} value={draftPeriod} onChange={onPeriod} />
      {draftPeriod === 'week' && (
        <label className="grid gap-1 text-xs text-muted-foreground">
          주차
          <select aria-label="주차" className={INPUT} value={query.from ?? monthWeekOf(today).start}
            onChange={(event) => onChange({ from: event.target.value })}>
            {monthWeeksAround(today, 52, {}).filter(({ start }) => start >= '2000-01-01').map(({ start, end, year, month, week }) => (
              <option key={start} value={start}>
                {year}년 {month}월 {week}주차 · {start} ~ {end}{end > today ? ' · 진행 중' : ''}
              </option>
            ))}
          </select>
          <span>이전 주는 직접 지정에서 볼 수 있습니다.</span>
        </label>
      )}
      {draftRange && <CustomDates range={draftRange} today={today} onApply={onApply} />}
      <Options label="보기" options={UNITS} value={query.unit} onChange={(unit) => onChange({ unit })} />
      <div className="flex flex-wrap items-end gap-2">
        <Options label="기준" options={BASES} value={query.basis} onChange={(basis) => onChange({ basis })} />
        <p className="pb-2 text-xs text-muted-foreground">예약 확정·방문완료·매출·객단가에 적용</p>
      </div>
      <Options label="채널" options={CHANNELS} value={query.channel} onChange={(channel) => onChange({ channel })} />
      {result && (
        <p aria-live="polite" className="w-full text-xs tabular-nums text-muted-foreground">
          {result.range.from} ~ {result.range.to} · {result.range.dayCount.toLocaleString('ko-KR')}일
          {result.previousRange
            ? ` · 전기 ${result.previousRange.from} ~ ${result.previousRange.to}`
            : ' · 앞선 기간에 자료가 없어 비교할 수 없습니다.'}
        </p>
      )}
      {(query.unit === 'week' || draftPeriod === 'week') && (
        <p className="w-full rounded-md bg-muted/60 px-3 py-2 text-xs leading-5 text-muted-foreground">
          한 주는 월요일부터 일요일까지입니다. 두 달에 걸친 주는 목요일이 속한 달의 주차로 표시합니다.
          기간 경계에 걸린 주는 선택한 기간 안의 날짜만 더합니다.
        </p>
      )}
    </section>
  );
}

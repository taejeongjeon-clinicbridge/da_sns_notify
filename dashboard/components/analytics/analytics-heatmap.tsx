import { useId, useRef, useState, type KeyboardEvent } from 'react';
import type { AnalyticsHeatmap as HeatmapData } from '@/domain/metrics';
import { KST_WEEKDAY_LABELS } from '@/domain/kst';
import { formatCount, formatRatio } from './analytics-cards';

const AVERAGE = new Intl.NumberFormat('ko-KR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

function heatColor(intensity: number) {
  return `color-mix(in srgb, hsl(var(--primary)) ${intensity}%, hsl(var(--muted)))`;
}

export function AnalyticsHeatmap({ data }: { data: HeatmapData }) {
  const titleId = useId();
  const detailId = useId();
  const [active, setActive] = useState(0);
  const [hovered, setHovered] = useState<number | null>(null);
  const cells = useRef<Array<HTMLButtonElement | null>>([]);
  const weekdays = [...data.weekdays].sort((a, b) => (a.weekday + 6) % 7 - (b.weekday + 6) % 7);
  const selected = hovered ?? active;
  const selectedDay = weekdays[Math.floor(selected / 24)];
  const selectedHour = selected % 24;
  const peak = data.peak;

  function move(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const column = index % 24;
    const offsets: Record<string, number> = {
      ArrowLeft: column > 0 ? -1 : 0,
      ArrowRight: column < 23 ? 1 : 0,
      ArrowUp: -24, ArrowDown: 24, Home: -column, End: 23 - column,
    };
    const offset = offsets[event.key];
    if (offset === undefined) return;
    event.preventDefault();
    setHovered(null);
    cells.current[index + offset]?.focus();
  }

  return (
    <section aria-labelledby={titleId} className="min-w-0 rounded-xl border bg-card p-3">
      <h2 id={titleId} className="text-sm font-semibold">요일·시간대별 인입 <span className="rounded bg-muted px-1.5 py-0.5 text-xs">문의 시각 기준</span></h2>
      <p className="mt-1 text-xs text-muted-foreground">문의를 처음 감지한 시각(한국 시간)으로 셉니다. 색은 해당 요일의 하루 평균 건수입니다. 이름 미확인 인입은 제외합니다.</p>
      {data.total === 0 ? (
        <p className="py-5 text-sm text-muted-foreground">이 기간에 이름이 확인된 인입이 없습니다.</p>
      ) : (
        <>
          <div className="mt-3 overflow-x-auto">
            <div role="grid" aria-labelledby={titleId} aria-describedby={detailId} className="min-w-[46rem] space-y-1 text-center text-xs">
              <div role="row" className="grid grid-cols-[2rem_repeat(24,minmax(1.25rem,1fr))_7rem] gap-1">
                <span role="columnheader">요일</span>
                {Array.from({ length: 24 }, (_, hour) => <span role="columnheader" key={hour}>{hour}</span>)}
                <span role="columnheader">합계 · 하루 평균</span>
              </div>
              {weekdays.map((day, row) => (
                <div role="row" key={day.weekday} className="grid grid-cols-[2rem_repeat(24,minmax(1.25rem,1fr))_7rem] items-center gap-1">
                  <span role="rowheader" className="font-medium">{KST_WEEKDAY_LABELS[day.weekday]}</span>
                  {day.averages.map((average, hour) => {
                    const index = row * 24 + hour;
                    const isPeak = peak?.weekday === day.weekday && peak.hour === hour;
                    return (
                      <span role="gridcell" key={hour}>
                        <button type="button" tabIndex={active === index ? 0 : -1}
                          ref={(element) => { cells.current[index] = element; }}
                          aria-label={`${KST_WEEKDAY_LABELS[day.weekday]}요일 ${hour}시, 하루 평균 ${AVERAGE.format(average)}건, 합계 ${formatCount(day.counts[hour])}건`}
                          className={`block h-5 w-full rounded-sm bg-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 ${isPeak ? 'ring-2 ring-inset ring-foreground' : ''}`}
                          style={average > 0 && peak ? { backgroundColor: heatColor(14 + 86 * average / peak.average) } : undefined}
                          onFocus={() => setActive(index)} onClick={() => setActive(index)}
                          onKeyDown={(event) => move(event, index)}
                          onMouseEnter={() => setHovered(index)} onMouseLeave={() => setHovered(null)} />
                      </span>
                    );
                  })}
                  <span role="gridcell" className="tabular-nums">{formatCount(day.total)} · {day.days ? AVERAGE.format(day.average) : '–'}</span>
                </div>
              ))}
            </div>
          </div>
          <p id={detailId} className="mt-2 text-xs text-muted-foreground">
            {selectedDay && (
              <>
                {KST_WEEKDAY_LABELS[selectedDay.weekday]}요일 {selectedHour}시~{selectedHour + 1}시 · {selectedDay.days
                  ? `하루 평균 ${AVERAGE.format(selectedDay.averages[selectedHour])}건 · 기간 중 ${selectedDay.days}일 · 합계 ${formatCount(selectedDay.counts[selectedHour])}건`
                  : `이 기간에 ${KST_WEEKDAY_LABELS[selectedDay.weekday]}요일이 없습니다.`}
              </>
            )}
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
            <span>적음</span>
            {[14, 35, 57, 78, 100].map((intensity) => (
              <span key={intensity} aria-hidden="true" className="size-3 rounded-sm" style={{ backgroundColor: heatColor(intensity) }} />
            ))}
            <span>많음</span>
          </div>
          <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs">
            {peak && <li>가장 몰리는 때 <strong>{KST_WEEKDAY_LABELS[peak.weekday]}요일 {peak.hour}시</strong> · 하루 평균 {AVERAGE.format(peak.average)}건</li>}
            {data.busiestWeekday && <li>하루 평균이 가장 많은 요일 <strong>{KST_WEEKDAY_LABELS[data.busiestWeekday.weekday]}요일 {AVERAGE.format(data.busiestWeekday.average)}건</strong></li>}
            <li>밤 10시~아침 8시 문의 <strong>{formatRatio(data.overnight.rate)}</strong> ({formatCount(data.overnight.count)}건)</li>
          </ul>
        </>
      )}
    </section>
  );
}

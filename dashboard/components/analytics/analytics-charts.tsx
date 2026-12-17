import { useId, useState } from 'react';
import { Bar, BarChart, CartesianGrid, Cell, LabelList, Rectangle, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Button } from '@/components/ui/button';
import type { AnalyticsBucket, AnalyticsResponse } from '@/domain/metrics';
import { kstWeekdayOf } from '@/domain/kst';
import type { AnalyticsQuery } from '@/domain/schemas/analytics';
import { ANALYTICS_BASIS_LABELS, formatCount, formatWon } from './analytics-cards';
import { AnalyticsHeatmap } from './analytics-heatmap';

const PAGE_SIZE = 60;
const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];
const CHANNELS = [
  { channel: 'instagram_direct', key: 'instagram', label: '인스타그램', color: '#257de0' },
  { channel: 'wec', key: 'whatsapp', label: '왓츠앱', color: '#f47230' },
  { channel: null, key: 'unnamed', label: '이름 미확인', color: '#b3bac5' },
] as const;
const REVENUE_COLOR = '#00a888';
const DETECTION_COLOR = '#d59019';
const AXIS_COLOR = 'hsl(var(--muted-foreground))';
const PANEL = 'min-w-0 rounded-xl border bg-card p-3';
const TIP = 'max-w-72 rounded-md border bg-popover px-3 py-2 text-xs leading-5 text-popover-foreground shadow-md';

function shortDate(date: string) {
  return `${Number(date.slice(5, 7))}/${Number(date.slice(8, 10))}`;
}

function bucketLabel(bucket: AnalyticsBucket, year: string) {
  if (!bucket.week) return `${shortDate(bucket.key)} (${WEEKDAYS[kstWeekdayOf(bucket.key)]})`;
  const { year: weekYear, month, week } = bucket.week;
  return `${String(weekYear) !== year ? `${weekYear}년 ` : ''}${month}월 ${week}주`;
}

function bucketRange(bucket: AnalyticsBucket) {
  const status = bucket.ongoing ? ' · 진행 중' : bucket.partial ? ' · 일부' : '';
  return `${bucket.from} ~ ${bucket.to}${status}`;
}

function LegendMark({ color, opacity = 1, strip = false }: { color: string; opacity?: number; strip?: boolean }) {
  return <span aria-hidden="true" className={`inline-block w-3 rounded-sm ${strip ? 'h-1' : 'h-3'}`} style={{ backgroundColor: color, opacity }} />;
}

function formatHours(minutes: number) {
  return `${formatCount(Math.round(minutes / 6) / 10)}시간`;
}

function revenueAxis(values: string[]) {
  let min = 0n;
  let max = 0n;
  for (const value of values) {
    const amount = BigInt(value);
    if (amount < min) min = amount;
    if (amount > max) max = amount;
  }
  if (min === 0n && max === 0n) max = 1n;
  const magnitude = max - min;
  const step = (magnitude + 3n) / 4n || 1n;
  const lower = ((min - step + 1n) / step) * step;
  const upper = ((max + step - 1n) / step) * step;
  const labels = new Map<number, string>();
  for (let amount = lower; amount <= upper; amount += step) {
    labels.set(Number(amount), formatWon(amount.toString()));
  }
  return { lower: Number(lower), upper: Number(upper), labels };
}

export function AnalyticsCharts({ data, query }: {
  data: Pick<AnalyticsResponse, 'series' | 'heatmap' | 'table' | 'range'>;
  query: Pick<AnalyticsQuery, 'unit' | 'channel' | 'basis'>;
}) {
  const [page, setPage] = useState(0);
  const [revenueWidth, setRevenueWidth] = useState(0);
  const inboundId = useId();
  const revenueId = useId();
  const windowId = useId();
  const { series, heatmap, table, range } = data;
  const weekly = query.unit === 'week';
  const unit = weekly ? '주차별' : '날짜별';
  const basis = ANALYTICS_BASIS_LABELS[query.basis];
  const year = range.to.slice(0, 4);
  const end = Math.max(0, series.inbound.length - page * PAGE_SIZE);
  const start = Math.max(0, end - PAGE_SIZE);
  const inbound = series.inbound.slice(start, end);
  const performance = series.performance.slice(start, end);
  const first = inbound[0];
  const last = inbound.at(-1);
  const hasPartial = inbound.some(({ partial, ongoing }) => partial || ongoing);
  const channels = CHANNELS.filter(({ channel }) => channel === null || query.channel === 'all' || query.channel === channel);
  const byKey = new Map(inbound.map((point) => [point.key, point]));
  const coverage = new Map(table.map((row) => [row.key, row]));
  const revenuePoints = performance.map((point) => ({ ...point, coordinate: Number(point.revenue) }));
  const revenueByKey = new Map(performance.map((point) => [point.key, point]));
  const axis = revenueAxis(performance.map(({ revenue }) => revenue));
  const axisWidth = Math.max(58, ...Array.from(axis.labels.values(), (label) => label.length * 8 + 12));
  const canLabel = performance.length > 0 && (revenueWidth - axisWidth - 24) / performance.length >=
    Math.max(...performance.map(({ revenue }) => formatWon(revenue).length * 8 + 8));
  const total = series.performance.reduce((sum, point) => ({
    revenue: sum.revenue + BigInt(point.revenue),
    visited: sum.visited + point.visited,
    missing: sum.missing + point.visitsWithoutAmount,
  }), { revenue: 0n, visited: 0, missing: 0 });

  return (
    <>
      <section aria-labelledby={inboundId} className={PANEL}>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 id={inboundId} className="text-sm font-semibold">{unit} 인입</h2>
            <p className="mt-1 text-xs text-muted-foreground">같은 이름의 문의는 하루에 1건으로 셉니다. 다음 날 다시 문의하면 그날에도 1건으로 셉니다.</p>
          </div>
          {series.inbound.length > PAGE_SIZE && first && last && (
            <div role="group" aria-label="그래프 표시 구간" className="flex flex-wrap items-center gap-2">
              <Button type="button" size="sm" variant="outline" aria-describedby={windowId} disabled={start === 0} onClick={() => setPage(page + 1)}>이전 구간</Button>
              <p id={windowId} aria-live="polite" className="text-xs tabular-nums">{first.from} ~ {last.to}</p>
              <Button type="button" size="sm" variant="outline" aria-describedby={windowId} disabled={page === 0} onClick={() => setPage(page - 1)}>다음 구간</Button>
            </div>
          )}
        </div>
        <ul aria-label="인입 그래프 범례" className="my-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
          {channels.map(({ key, color, label }) => (
            <li key={key} className="flex items-center gap-1"><LegendMark color={color} />{label}{key === 'unnamed' && ' (합계 제외)'}</li>
          ))}
          <li className="flex items-center gap-1"><LegendMark color={DETECTION_COLOR} strip={weekly} opacity={weekly ? 1 : 0.25} />{weekly ? '위쪽 띠: 감지 4시간 미만인 날이 있는 주' : '감지 4시간 미만인 날'}</li>
          {hasPartial && <li className="flex items-center gap-1"><LegendMark color={CHANNELS[0].color} opacity={0.45} />기간 안의 날짜만 더한 주 (일부·진행 중)</li>}
        </ul>
        {inbound.length > 0 && (
          <div className="overflow-x-auto">
            <div style={{ minWidth: Math.max(300, inbound.length * 11) }}>
              <ResponsiveContainer width="100%" height={236}>
                <BarChart data={inbound} title={`${unit} 인입 막대 그래프`} accessibilityLayer
                  margin={{ top: 12, right: 12, bottom: 0, left: 0 }}>
                  <CartesianGrid vertical={false} stroke="hsl(var(--border))" />
                  <XAxis dataKey="key" tickFormatter={(key: string) => bucketLabel(byKey.get(key)!, year)}
                    stroke={AXIS_COLOR} fontSize={11} minTickGap={16} />
                  <YAxis allowDecimals={false} width={48} stroke={AXIS_COLOR} fontSize={11} tickFormatter={formatCount} />
                  <Tooltip cursor={{ fill: 'hsl(var(--muted))', opacity: 0.4 }} content={({ active, label }) => {
                    const point = active ? byKey.get(String(label)) : undefined;
                    if (!point) return null;
                    const row = coverage.get(point.key);
                    return (
                      <div className={TIP}>
                        <p className="font-semibold">{bucketLabel(point, year)} · {bucketRange(point)}</p>
                        {channels.map(({ key, label: name }) => <p key={key}>{name} {formatCount(point[key])}건</p>)}
                        {weekly && <p>감지 4시간 미만인 날 {point.lowDetectionDays}일</p>}
                        {row && <p>{weekly ? '하루 평균 감지' : '감지된 시간'} {formatHours(weekly ? row.averageDetectedMinutes : row.detectedMinutes)}</p>}
                      </div>
                    );
                  }} />
                  {channels.map(({ key, color }, index) => (
                    <Bar key={key} dataKey={key} stackId="inbound" fill={color} maxBarSize={weekly ? 56 : 24}
                      isAnimationActive={false}
                      background={index === 0 ? (props) => {
                        const point = inbound[props.index];
                        if (!point?.lowDetectionDays) return <g />;
                        return <Rectangle x={props.x} y={props.y - (weekly ? 5 : 0)} width={props.width}
                          height={weekly ? 4 : props.height} fill={DETECTION_COLOR}
                          fillOpacity={weekly ? 1 : 0.23} />;
                      } : undefined}>
                      {inbound.map((point) => <Cell key={point.key} fillOpacity={point.partial || point.ongoing ? 0.45 : 1} />)}
                    </Bar>
                  ))}
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        )}
      </section>
      <AnalyticsHeatmap data={heatmap} />
      <section aria-labelledby={revenueId} className={PANEL}>
        <h2 id={revenueId} className="text-sm font-semibold">{unit} 매출 <span className="rounded bg-primary/10 px-1.5 py-0.5 text-xs text-primary">{basis} 기준</span></h2>
        <p className="mt-1 text-xs text-muted-foreground">
          {query.basis === 'registered' ? '예약을 등록한 날에 방문완료 매출을 넣습니다. 최근 등록 예약은 아직 방문 전일 수 있습니다.' : '방문한 날에 방문완료 매출을 넣습니다.'}
        </p>
        <ul aria-label="실적 기간 합계" className="my-2 flex flex-wrap gap-x-4 gap-y-1 rounded-md bg-muted/60 px-2 py-1.5 text-sm tabular-nums">
          <li>기간 합계 <strong>{formatWon(total.revenue.toString())}</strong></li>
          <li>방문완료 <strong>{formatCount(total.visited)}건</strong></li>
          {total.missing > 0 && <li>매출 미입력 <strong>{formatCount(total.missing)}건</strong> (합계 제외)</li>}
        </ul>
        {hasPartial && (
          <ul aria-label="매출 그래프 범례" className="my-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
            <li className="flex items-center gap-1"><LegendMark color={REVENUE_COLOR} />그 주 전체가 기간 안</li>
            <li className="flex items-center gap-1"><LegendMark color={REVENUE_COLOR} opacity={0.45} />기간 안의 날짜만 더한 주 (일부·진행 중)</li>
          </ul>
        )}
        {performance.length > 0 && (
          <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(15rem,auto)]">
            <div className="overflow-x-auto">
              <div style={{ minWidth: Math.max(300, axisWidth + performance.length * 11) }}>
                <ResponsiveContainer width="100%" height={236} onResize={setRevenueWidth}>
                  <BarChart data={revenuePoints} title={`${unit} 매출 막대 그래프, ${basis} 기준`} accessibilityLayer
                    margin={{ top: 20, right: 18, bottom: 12, left: 0 }}>
                    <CartesianGrid vertical={false} stroke="hsl(var(--border))" />
                    <XAxis dataKey="key" tickFormatter={(key: string) => bucketLabel(revenueByKey.get(key)!, year)}
                      stroke={AXIS_COLOR} fontSize={11} minTickGap={16} />
                    <YAxis width={axisWidth} domain={[axis.lower, axis.upper]} ticks={Array.from(axis.labels.keys())}
                      tickFormatter={(value: number) => axis.labels.get(value) ?? ''} stroke={AXIS_COLOR} fontSize={11} />
                    <Tooltip cursor={{ fill: 'hsl(var(--muted))', opacity: 0.4 }} content={({ active, label }) => {
                      const point = active ? revenueByKey.get(String(label)) : undefined;
                      if (!point) return null;
                      return (
                        <div className={TIP}>
                          <p className="font-semibold">{bucketLabel(point, year)} · {bucketRange(point)}</p>
                          <p>매출 {formatWon(point.revenue)}</p>
                          <p>방문완료 {formatCount(point.visited)}건</p>
                          {point.visitsWithoutAmount > 0 && <p>매출 미입력 {formatCount(point.visitsWithoutAmount)}건</p>}
                        </div>
                      );
                    }} />
                    <Bar dataKey="coordinate" fill={REVENUE_COLOR} maxBarSize={weekly ? 56 : 24} isAnimationActive={false}>
                      {performance.map((point) => <Cell key={point.key} fillOpacity={point.partial || point.ongoing ? 0.45 : 1} />)}
                      {canLabel && <LabelList dataKey="revenue" position="top" formatter={(value) => typeof value === 'string' ? formatWon(value) : ''}
                        fill={AXIS_COLOR} fontSize={11} />}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
            <div className="max-h-[236px] overflow-auto rounded-md border" tabIndex={0} role="region" aria-label="금액 목록 스크롤">
              <table aria-label="금액 목록" className="w-full whitespace-nowrap text-xs tabular-nums">
                <thead className="sticky top-0 bg-muted">
                  <tr><th scope="col" className="px-2 py-1.5 text-left">{weekly ? '주차' : '날짜'}</th><th scope="col" className="px-2 text-right">방문완료</th><th scope="col" className="px-2 text-right">매출</th></tr>
                </thead>
                <tbody>
                  {performance.slice().reverse().map((point) => (
                    <tr key={point.key} className="border-t">
                      <th scope="row" className="px-2 py-1.5 text-left font-medium">
                        {bucketLabel(point, year)}
                        {point.week && <span className="block text-muted-foreground">{bucketRange(point)}</span>}
                      </th>
                      <td className="px-2 text-right">{formatCount(point.visited)}</td>
                      <td className="px-2 text-right">
                        {formatWon(point.revenue)}
                        {point.visitsWithoutAmount > 0 && <span className="block text-muted-foreground">미입력 {formatCount(point.visitsWithoutAmount)}건</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </section>
    </>
  );
}

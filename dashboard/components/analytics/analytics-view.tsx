'use client';

import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import type { AnalyticsResponse } from '@/domain/metrics';
import { monthWeekOf, resolvePeriod, type DateRange } from '@/domain/period';
import type { AnalyticsQuery } from '@/domain/schemas/analytics';
import { api, ApiError } from '@/lib/client/api';
import { AnalyticsBreakdowns } from './analytics-breakdowns';
import { AnalyticsCards } from './analytics-cards';
import { AnalyticsCharts } from './analytics-charts';
import { AnalyticsFilters } from './analytics-filters';
import { AnalyticsFunnel } from './analytics-funnel';
import { AnalyticsPeriodTable } from './analytics-period-table';

const DEFAULT_QUERY: AnalyticsQuery = {
  preset: 'last30', unit: 'day', basis: 'registered', channel: 'all', funnelMode: 'current',
};

interface Request {
  query: AnalyticsQuery;
}

type Result = { request: Request } & (
  { data: AnalyticsResponse; error?: never } | { data?: never; error: string }
);

export function AnalyticsView({ today }: { today: string }) {
  const [request, setRequest] = useState<Request>({ query: DEFAULT_QUERY });
  const [result, setResult] = useState<Result>();
  const [draftRange, setDraftRange] = useState<DateRange | null>(null);
  const query = request.query;
  const queryKey = JSON.stringify(query);
  const current = result?.request === request ? result : undefined;
  const data = current?.data;

  useEffect(() => {
    let active = true;
    api.get<AnalyticsResponse>('/api/analytics', { ...request.query }).then(
      (data) => { if (active) setResult({ request, data }); },
      (error: unknown) => {
        if (!active) return;
        const message = error instanceof ApiError
          ? Object.values(error.fields)[0] || error.message
          : '분석 정보를 불러오지 못했습니다.';
        setResult({ request, error: message });
      },
    );
    return () => { active = false; };
  }, [request]);

  function updateQuery(patch: Partial<AnalyticsQuery>) {
    setRequest((previous) => {
      const next = { ...previous.query, ...patch };
      return JSON.stringify(previous.query) === JSON.stringify(next) ? previous : { query: next };
    });
  }

  function choosePeriod(preset: AnalyticsQuery['preset']) {
    if (preset === 'custom') {
      if (draftRange) return;
      const range = data?.range ?? resolvePeriod(query.preset, today, {
        week: query.from,
        custom: query.from && query.to ? { from: query.from, to: query.to } : undefined,
      });
      setDraftRange({ from: range.from, to: range.to });
      return;
    }
    setDraftRange(null);
    if (preset === query.preset) return;
    updateQuery({ preset, from: preset === 'week' ? monthWeekOf(today).start : undefined, to: undefined });
  }

  function applyCustom(range: DateRange) {
    const resolved = resolvePeriod('custom', today, { custom: range });
    updateQuery({ preset: 'custom', ...resolved });
    return resolved;
  }

  return (
    <div className="min-w-0 space-y-3">
      <h1 className="text-xl font-semibold">분석</h1>
      <AnalyticsFilters query={query} today={today} result={data ?? null} draftRange={draftRange}
        draftPeriod={draftRange ? 'custom' : query.preset} onPeriod={choosePeriod} onApply={applyCustom} onChange={updateQuery} />
      {!current && <p role="status" className="text-sm text-muted-foreground">분석 정보를 불러오는 중입니다.</p>}
      {current?.error && (
        <div role="alert" className="flex flex-wrap items-center gap-3 rounded-lg border p-3 text-sm">
          <p>{current.error}</p>
          <Button type="button" variant="outline" size="sm" onClick={() => setRequest(({ query }) => ({ query }))}>다시 시도</Button>
        </div>
      )}
      {data && (
        <div key={queryKey} className="min-w-0 space-y-3">
          <AnalyticsCards data={data} basis={query.basis} showChannels={query.channel === 'all'} />
          <AnalyticsCharts data={data} query={query} />
          <AnalyticsFunnel steps={data.funnel} mode={query.funnelMode} onModeChange={(funnelMode) => updateQuery({ funnelMode })} />
          <AnalyticsBreakdowns breakdowns={data.breakdowns} basis={query.basis} />
          <AnalyticsPeriodTable rows={data.table} unit={query.unit} basis={query.basis} />
        </div>
      )}
    </div>
  );
}

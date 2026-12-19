import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { addDays } from '@/domain/kst';
import type { AnalyticsBucket, AnalyticsResponse } from '@/domain/metrics';
import { monthWeekOf } from '@/domain/period';
import type { AnalyticsQuery } from '@/domain/schemas/analytics';
import { AnalyticsCards } from './analytics-cards';
import { AnalyticsCharts } from './analytics-charts';

vi.mock('recharts', async () => {
  const { createContext, useContext } = await import('react');
  const Points = createContext<{ key: string }[]>([]);
  const Empty = () => null;
  return {
    ResponsiveContainer: ({ children }: { children: ReactNode }) => children,
    BarChart: ({ data, title, children }: { data: { key: string }[]; title: string; children: ReactNode }) => (
      <Points.Provider value={data}>
        <div role="img" aria-label={title} data-range={data.map(({ key }) => key).join(',')}>{children}</div>
      </Points.Provider>
    ),
    Bar: ({ background }: { background?: (props: { index: number; x: number; y: number; width: number; height: number }) => ReactNode }) =>
      <svg>{background?.({ index: 0, x: 1, y: 12, width: 15, height: 120 })}</svg>,
    Rectangle: ({ height, fillOpacity }: { height: number; fillOpacity: number }) =>
      <rect data-testid="detection-marker" height={height} fillOpacity={fillOpacity} />,
    Tooltip: ({ content }: { content: (props: { active: boolean; label?: string }) => ReactNode }) => {
      const [first] = useContext(Points);
      return <div role="tooltip">{content({ active: true, label: first?.key })}</div>;
    },
    CartesianGrid: Empty, Cell: Empty, LabelList: Empty, XAxis: Empty, YAxis: Empty,
  };
});

const QUERY = { unit: 'day', channel: 'all', basis: 'registered' } satisfies Pick<AnalyticsQuery, 'unit' | 'channel' | 'basis'>;
const FIRST = '2026-10-01';
const EMPTY_HEATMAP = { weekdays: [], total: 0, peak: null, busiestWeekday: null, overnight: { count: 0, rate: null } };

function fixture(count: number, amounts: string[] = []): AnalyticsResponse {
  const points = Array.from({ length: count }, (_, index): AnalyticsBucket => {
    const key = addDays(FIRST, index);
    return { key, from: key, to: key, dayCount: 1, week: null, ongoing: false, partial: false };
  });
  const series = {
    inbound: points.map((point) => ({ ...point, instagram: 0, whatsapp: 0, unnamed: 0, lowDetectionDays: 0 })),
    performance: points.map((point, index) => ({ ...point, visited: 1, revenue: amounts[index] ?? '0', visitsWithoutAmount: 0 })),
  };
  const revenue = series.performance.reduce((sum, point) => sum + BigInt(point.revenue), 0n).toString();
  return {
    series, cards: {
      inbound: 0, instagram: 0, whatsapp: 0, registered: 0, bookingRate: null, revenueOccurred: 0,
      revenueOccurrenceRate: null, confirmed: 0, visited: count, revenue, paidVisits: 0, averageTicket: null,
    },
    range: { from: FIRST, to: points.at(-1)?.to ?? FIRST, dayCount: count },
    previousRange: null,
    deltas: { inbound: null, registered: null, bookingRate: null, confirmedOrVisited: null, visited: null, revenue: null, averageTicket: null },
    notices: { unnamed: 0, visitsWithoutAmount: 0, pendingVisits: 0, lowDetectionDays: 0 },
    heatmap: EMPTY_HEATMAP, table: [], funnel: [],
    breakdowns: { nationality: [], procedure: { rows: [], totalRevenue: '0' }, channel: [], demographic: { gender: [], age: [] } },
  };
}

afterEach(cleanup);

it('통합과 단일 채널의 범례를 표시하고 감지 부족을 일별 음영과 주별 띠로 그린다', () => {
  const data = fixture(2);
  data.series.inbound[0].lowDetectionDays = 1;
  const { rerender } = render(<AnalyticsCharts data={data} query={QUERY} />);
  const legend = within(screen.getByRole('list', { name: '인입 그래프 범례' }));
  expect(legend.getByText('인스타그램')).toBeTruthy();
  expect(legend.getByText('왓츠앱')).toBeTruthy();
  expect(legend.getByText('이름 미확인 (합계 제외)')).toBeTruthy();
  expect(screen.getByTestId('detection-marker').getAttribute('height')).toBe('120');

  const week = monthWeekOf(FIRST);
  for (const series of [data.series.inbound, data.series.performance]) {
    Object.assign(series[0], { week, partial: true });
    Object.assign(series[1], { week, partial: true, ongoing: true });
  }
  rerender(<AnalyticsCharts data={data} query={{ ...QUERY, unit: 'week', channel: 'instagram_direct' }} />);
  expect(legend.queryByText('왓츠앱')).toBeNull();
  expect(legend.getByText('위쪽 띠: 감지 4시간 미만인 날이 있는 주')).toBeTruthy();
  expect(screen.getByTestId('detection-marker').getAttribute('height')).toBe('4');
  const amounts = within(screen.getByRole('table', { name: '금액 목록' }));
  expect(amounts.getByText(`${FIRST} ~ ${FIRST} · 일부`)).toBeTruthy();
  expect(amounts.getByText('2026-10-02 ~ 2026-10-02 · 진행 중')).toBeTruthy();
});

it('60개까지 전부 표시하고 61개에서는 두 그래프와 금액 목록을 함께 이동한다', () => {
  const { rerender } = render(<AnalyticsCharts key="60" data={fixture(60)} query={QUERY} />);
  expect(screen.queryByRole('group', { name: '그래프 표시 구간' })).toBeNull();

  rerender(<AnalyticsCharts key="61" data={fixture(61)} query={QUERY} />);
  const list = () => within(screen.getByRole('table', { name: '금액 목록' })).getAllByRole('row');
  const charts = () => screen.getAllByRole('img', { name: /막대 그래프/ }).map((chart) => chart.getAttribute('data-range'));
  expect(list()).toHaveLength(61);
  expect(charts().every((dates) => dates?.startsWith('2026-10-02,'))).toBe(true);
  expect(screen.getByRole('button', { name: '다음 구간' }).hasAttribute('disabled')).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: '이전 구간' }));
  expect(list()).toHaveLength(2);
  expect(charts()).toEqual([FIRST, FIRST]);
  expect(screen.getByRole('button', { name: '이전 구간' }).hasAttribute('disabled')).toBe(true);
  expect(within(screen.getByRole('list', { name: '실적 기간 합계' })).getByText('61건')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: '다음 구간' }));
  expect(list()).toHaveLength(61);
  fireEvent.click(screen.getByRole('button', { name: '이전 구간' }));
  rerender(<AnalyticsCharts key="visit" data={fixture(61)} query={{ ...QUERY, basis: 'visit' }} />);
  expect(list()).toHaveLength(61);
});

it('0원, 음수, 큰 원 단위 금액과 동일한 기간 합계를 카드·목록·도움말에 표시한다', () => {
  const data = fixture(3, ['9007199254740993', '0', '-100000']);
  render(
    <>
      <AnalyticsCards data={data} basis="visit" showChannels />
      <AnalyticsCharts data={data} query={{ ...QUERY, basis: 'visit' }} />
    </>,
  );
  const total = '9,007,199,254,640,993원';
  expect(within(screen.getByRole('article', { name: '매출' })).getByText(total)).toBeTruthy();
  expect(within(screen.getByRole('list', { name: '실적 기간 합계' })).getByText(total)).toBeTruthy();
  const amounts = within(screen.getByRole('table', { name: '금액 목록' }));
  for (const value of ['9,007,199,254,740,993원', '0원', '-100,000원']) {
    expect(amounts.getByText(value)).toBeTruthy();
  }
  expect(within(screen.getByRole('img', { name: '날짜별 매출 막대 그래프, 방문일 기준' }))
    .getByRole('tooltip').textContent).toContain('9,007,199,254,740,993원');
});

it('이름이 확인된 인입이 없으면 피크를 표시하지 않고, 인입이 있으면 시간표에서 방향키로 탐색한다', () => {
  const data = fixture(1);
  const { rerender } = render(<AnalyticsCharts data={data} query={QUERY} />);
  expect(screen.getByText('이 기간에 이름이 확인된 인입이 없습니다.')).toBeTruthy();
  expect(screen.queryByRole('grid')).toBeNull();
  expect(screen.queryByText(/가장 몰리는 때/)).toBeNull();

  data.heatmap = {
    // kstWeekdayOf 와 같이 0 이 월요일이다.
    total: 4, peak: { weekday: 0, hour: 1, average: 2 },
    busiestWeekday: { weekday: 0, average: 2 }, overnight: { count: 4, rate: 1 },
    weekdays: Array.from({ length: 7 }, (_, weekday) => ({
      weekday, days: 2, total: weekday === 0 ? 4 : 0, average: weekday === 0 ? 2 : 0,
      counts: Array.from({ length: 24 }, (_, hour) => weekday === 0 && hour === 1 ? 4 : 0),
      averages: Array.from({ length: 24 }, (_, hour) => weekday === 0 && hour === 1 ? 2 : 0),
    })),
  };
  rerender(<AnalyticsCharts data={data} query={QUERY} />);
  const grid = within(screen.getByRole('grid', { name: /요일·시간대별 인입/ }));
  const start = grid.getByRole('button', { name: /^월요일 0시,/ });
  const peak = grid.getByRole('button', { name: /^월요일 1시,/ });
  start.focus();
  fireEvent.keyDown(start, { key: 'ArrowRight' });
  expect(document.activeElement).toBe(peak);
  expect(peak.tabIndex).toBe(0);
  expect(start.tabIndex).toBe(-1);
  expect(screen.getByText(/월요일 1시~2시/).textContent).toContain('하루 평균 2.0건');
  expect(screen.getByText('100%')).toBeTruthy();
});

it('날짜 라벨의 요일을 한국 날짜 기준으로 쓴다', () => {
  // 2026-10-01 은 목요일이다.
  render(<AnalyticsCharts data={fixture(3)} query={QUERY} />);
  expect(within(screen.getByRole('img', { name: '날짜별 인입 막대 그래프' }))
    .getByRole('tooltip').textContent).toContain('10/1 (목)');
});

import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { AnalyticsResponse } from '@/domain/metrics';
import { api, ApiError } from '@/lib/client/api';
import { AnalyticsView } from './analytics-view';

vi.mock('@/lib/client/api', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/lib/client/api')>(),
  api: { get: vi.fn() },
}));

const TODAY = '2026-12-17';
const INITIAL = { preset: 'last30', unit: 'day', basis: 'registered', channel: 'all', funnelMode: 'current' };
const EMPTY: AnalyticsResponse = {
  range: { from: '2026-11-18', to: TODAY, dayCount: 30 },
  previousRange: null,
  cards: {
    inbound: 0, instagram: 0, whatsapp: 0, registered: 0, bookingRate: null, revenueOccurred: 0,
    revenueOccurrenceRate: null, confirmed: 0, visited: 0, revenue: '0', paidVisits: 0, averageTicket: null,
  },
  deltas: { inbound: null, registered: null, bookingRate: null, confirmedOrVisited: null, visited: null, revenue: null, averageTicket: null },
  notices: { unnamed: 0, visitsWithoutAmount: 0, pendingVisits: 0, lowDetectionDays: 30 },
  series: { inbound: [], performance: [] },
  heatmap: { weekdays: [], total: 0, peak: null, busiestWeekday: null, overnight: { count: 0, rate: null } },
  funnel: [],
  breakdowns: { nationality: [], procedure: { rows: [], totalRevenue: '0' }, channel: [], demographic: { gender: [], age: [] } },
  table: [],
};

const get = vi.mocked(api.get);
const button = (name: string) => screen.getByRole('button', { name });
const card = (name: string) => within(screen.getByRole('article', { name }));

beforeEach(() => {
  get.mockReset();
  get.mockResolvedValue(EMPTY);
});

afterEach(cleanup);

it('최근 30일, 일별, 등록일, 통합을 기본 선택하고 빈 기간은 0건과 빈 비율을 표시한다', async () => {
  render(<AnalyticsView today={TODAY} />);
  await screen.findByRole('region', { name: '문의·전환' });
  expect(get).toHaveBeenCalledTimes(1);
  expect(get).toHaveBeenCalledWith('/api/analytics', INITIAL);
  for (const name of ['최근 30일', '일별', '등록일', '통합']) {
    expect(button(name).getAttribute('aria-pressed')).toBe('true');
  }
  expect(card('인입').getByText('0건')).toBeTruthy();
  expect(card('인입 대비 예약률').getByText('–')).toBeTruthy();
  expect(card('매출').getByText('0원')).toBeTruthy();
  expect(card('객단가').getByText('–')).toBeTruthy();
  expect(screen.getByText(/2026-11-18 ~ 2026-12-17 · 30일/)).toBeTruthy();
  expect(screen.getByText(/앞선 기간에 자료가 없어/)).toBeTruthy();
});

it('직접 지정에서 날짜를 고르는 동안 기존 범위를 유지하고 Enter 또는 적용으로 조회한다', async () => {
  render(<AnalyticsView today={TODAY} />);
  await screen.findByRole('region', { name: '문의·전환' });
  fireEvent.click(button('직접 지정'));
  const start = screen.getByLabelText('시작일');
  const end = screen.getByLabelText('종료일');
  fireEvent.change(start, { target: { value: '2026-12-24' } });
  fireEvent.change(end, { target: { value: '2026-12-03' } });
  expect(get).toHaveBeenCalledTimes(1);
  expect(screen.getByText(/2026-11-18 ~ 2026-12-17 · 30일/)).toBeTruthy();

  start.focus();
  fireEvent.keyDown(start, { key: 'Enter' });
  await waitFor(() => expect(get).toHaveBeenLastCalledWith('/api/analytics', {
    ...INITIAL, preset: 'custom', from: '2026-12-03', to: TODAY,
  }));
  fireEvent.change(end, { target: { value: '2026-12-11' } });
  fireEvent.click(button('적용'));
  await waitFor(() => expect(get).toHaveBeenLastCalledWith('/api/analytics', {
    ...INITIAL, preset: 'custom', from: '2026-12-03', to: '2026-12-11',
  }));
});

it('월별 주차와 연도·범위를 표시하고 선택한 주의 월요일로 조회한다', async () => {
  render(<AnalyticsView today={TODAY} />);
  fireEvent.click(button('주차 선택'));
  await waitFor(() => expect(get).toHaveBeenLastCalledWith('/api/analytics', { ...INITIAL, preset: 'week', from: '2026-12-14' }));
  const select = screen.getByRole('combobox', { name: '주차' });
  expect(within(select).getByRole('option', { name: '2026년 1월 1주차 · 2025-12-29 ~ 2026-01-04' })).toBeTruthy();
  fireEvent.change(select, { target: { value: '2026-11-30' } });
  await waitFor(() => expect(get).toHaveBeenLastCalledWith('/api/analytics', { ...INITIAL, preset: 'week', from: '2026-11-30' }));
});

it('왓츠앱 오류에 재시도를 제공하고 늦게 도착한 통합 응답을 무시한다', async () => {
  let finishOld!: (data: AnalyticsResponse) => void;
  const pendingOld = new Promise<AnalyticsResponse>((resolve) => { finishOld = resolve; });
  get.mockImplementationOnce(() => pendingOld as Promise<never>)
    .mockRejectedValueOnce(new ApiError('NETWORK', 0, '서버에 연결하지 못했습니다.'))
    .mockResolvedValueOnce(EMPTY);

  render(<AnalyticsView today={TODAY} />);
  fireEvent.click(button('왓츠앱'));
  expect((await screen.findByRole('alert')).textContent).toContain('서버에 연결하지 못했습니다.');
  fireEvent.click(button('다시 시도'));
  await screen.findByRole('region', { name: '문의·전환' });
  expect(get).toHaveBeenLastCalledWith('/api/analytics', { ...INITIAL, channel: 'wec' });
  await act(async () => finishOld({ ...EMPTY, cards: { ...EMPTY.cards, inbound: 99 } }));
  expect(card('인입').queryByText('99건')).toBeNull();
  expect(card('인입').getByText('0건')).toBeTruthy();
});

it('실적 기준에 따라 매출과 전기를 표시하고 0원 방문과 미입력 방문을 구분한다', async () => {
  const payload: AnalyticsResponse = {
    ...EMPTY,
    previousRange: { from: '2026-10-19', to: '2026-11-17', dayCount: 30 },
    cards: {
      ...EMPTY.cards, inbound: 5, registered: 4, bookingRate: 0.8, revenueOccurred: 1, revenueOccurrenceRate: 0.2,
      confirmed: 1, visited: 2, revenue: '0',
    },
    notices: { ...EMPTY.notices, visitsWithoutAmount: 1 },
    deltas: { ...EMPTY.deltas, bookingRate: { kind: 'percentagePoint', value: 10, previousValue: 0.7 } },
  };
  get.mockResolvedValueOnce(payload).mockResolvedValueOnce({
    ...payload,
    cards: { ...payload.cards, visited: 3, paidVisits: 1, revenue: '11000000', averageTicket: '11000000' },
    deltas: { ...payload.deltas, revenue: { kind: 'percent', value: 10, previousValue: '10000000' } },
  });

  render(<AnalyticsView today={TODAY} />);
  await screen.findByRole('region', { name: '실적' });
  expect(screen.getByText(/전기 2026-10-19 ~ 2026-11-17/, { selector: 'p' })).toBeTruthy();
  expect(card('예약 확정 + 방문완료').getByText('3건')).toBeTruthy();
  expect(card('매출').getByText('0원')).toBeTruthy();
  expect(card('객단가').getByText('–')).toBeTruthy();
  expect(within(screen.getByRole('list', { name: '안내' })).getByText('1건')).toBeTruthy();
  expect(screen.getByText(/실적 비교는 방문일 기준/)).toBeTruthy();

  const rate = button('인입 대비 예약률 전기 대비 +10%p');
  rate.focus();
  expect(document.activeElement).toBe(rate);
  expect(document.getElementById(rate.getAttribute('aria-describedby') ?? '')?.textContent).toContain('70%');

  const help = button('인입 집계 도움말');
  help.focus();
  expect(document.activeElement).toBe(help);
  fireEvent.click(help, { detail: 0 });
  expect(help.getAttribute('aria-expanded')).toBe('true');
  expect(screen.getByText(/동명이인은 1건/)).toBeTruthy();

  const visit = button('방문일');
  visit.focus();
  expect(document.activeElement).toBe(visit);
  fireEvent.click(visit, { detail: 0 });
  await screen.findByRole('button', { name: '매출 전기 대비 +10%' });
  expect(get).toHaveBeenLastCalledWith('/api/analytics', { ...INITIAL, basis: 'visit' });
  expect(visit.getAttribute('aria-pressed')).toBe('true');
  expect(card('매출').getByText('11,000,000원')).toBeTruthy();
  expect(card('객단가').getByText('11,000,000원')).toBeTruthy();
  expect(card('인입').getByText('5건')).toBeTruthy();
});

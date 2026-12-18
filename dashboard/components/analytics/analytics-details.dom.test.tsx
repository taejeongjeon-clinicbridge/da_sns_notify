import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { addDays } from '@/domain/kst';
import type { AnalyticsResponse, AnalyticsTableRow } from '@/domain/metrics';
import { monthWeekOf } from '@/domain/period';
import { api } from '@/lib/client/api';
import { AnalyticsBreakdowns } from './analytics-breakdowns';
import { AnalyticsPeriodTable } from './analytics-period-table';
import { AnalyticsView } from './analytics-view';

vi.mock('@/lib/client/api', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/lib/client/api')>(),
  api: { get: vi.fn() },
}));

const TODAY = '2026-12-17';
const QUERY = { preset: 'last30', unit: 'day', basis: 'registered', channel: 'all', funnelMode: 'current' };
const ROW: AnalyticsTableRow = {
  from: TODAY, to: TODAY, key: TODAY, dayCount: 1, week: null, partial: false, ongoing: false,
  instagram: 0, whatsapp: 0, unnamed: 1, inbound: 0, lowDetectionDays: 1,
  detectedMinutes: 120, averageDetectedMinutes: 120, registered: 2, visited: 1, revenue: '11000000',
};
const DIMENSION = { registered: 2, share: 1, visited: 1, revenue: '11000000', averageTicket: '11000000' };
const CHANNEL = { inbound: 0, registered: 0, bookingRate: null, visited: 0, revenue: '0', averageTicket: null, revenuePerInbound: null };
const RESPONSE: AnalyticsResponse = {
  range: { from: TODAY, to: TODAY, dayCount: 1 },
  previousRange: null,
  cards: { ...ROW, bookingRate: null, revenueOccurred: 1, revenueOccurrenceRate: null, confirmed: 0, paidVisits: 1, averageTicket: '11000000' },
  deltas: { inbound: null, registered: null, bookingRate: null, confirmedOrVisited: null, visited: null, revenue: null, averageTicket: null },
  notices: { unnamed: 1, visitsWithoutAmount: 0, pendingVisits: 0, lowDetectionDays: 1 },
  table: [ROW],
  series: { inbound: [ROW], performance: [{ ...ROW, visitsWithoutAmount: 0 }] },
  heatmap: { weekdays: [], total: 0, peak: null, busiestWeekday: null, overnight: { count: 0, rate: null } },
  funnel: [
    { key: 'inbound', count: 0, denominator: null, rate: null },
    { key: 'reviewing', count: 1, denominator: 'registered', rate: 0.5 },
    { key: 'confirmed', count: 0, denominator: 'registered', rate: 0 },
    { key: 'visited', count: 1, denominator: 'registered', rate: 0.5 },
    { key: 'cancelled', count: 0, denominator: 'registered', rate: 0 },
  ],
  breakdowns: {
    nationality: [
      ...Array.from({ length: 8 }, (_, index) => ({ ...DIMENSION, label: `국가 ${index + 1}`, interpreterRequired: 0 })),
      { ...DIMENSION, label: '그 외 2개국', interpreterRequired: 1 },
      { ...DIMENSION, label: '모름', interpreterRequired: 0 },
    ],
    procedure: { totalRevenue: '11000000', rows: [
      { label: '시술 A', kind: 'catalog', reservations: 1, quantity: 1, revenue: '12000000', share: 12 / 11, averageUnitPrice: '12000000', eventCount: 1 },
      { label: '현장 할인 (직접 항목)', kind: 'discount', reservations: 1, quantity: null, revenue: '-1000000', share: -1 / 11, averageUnitPrice: null, eventCount: 0 },
    ] },
    channel: [
      { ...CHANNEL, channel: 'instagram_direct' },
      { ...CHANNEL, channel: 'wec' },
      { ...CHANNEL, channel: 'all' },
    ],
    demographic: { gender: [{ ...DIMENSION, label: '여' }], age: [{ ...DIMENSION, label: '30대' }] },
  },
};

afterEach(() => {
  cleanup();
  vi.mocked(api.get).mockReset();
});

it('등록일 고정과 비율의 분모를 표시하고 확정·방문 이력만 바꿔 다시 조회한다', async () => {
  vi.mocked(api.get).mockResolvedValueOnce(RESPONSE).mockResolvedValueOnce({
    ...RESPONSE,
    funnel: RESPONSE.funnel.map((step) => step.key === 'visited' || step.key === 'confirmed' ? { ...step, count: 2, rate: 1 } : step),
  });
  render(<AnalyticsView today={TODAY} />);

  const funnel = within(await screen.findByRole('region', { name: '예약 상태별 건수 등록일 기준' }));
  expect(funnel.getByText('검토중')).toBeTruthy();
  expect(funnel.getByText('취소')).toBeTruthy();
  expect(funnel.queryByText('매출 발생')).toBeNull();
  expect(funnel.getAllByText('전체 예약 대비 50%')).toHaveLength(2);
  fireEvent.click(funnel.getByRole('button', { name: '확정·방문 이력' }));
  expect(await screen.findByText(/예약 확정 후 취소하면 두 항목/)).toBeTruthy();
  expect(vi.mocked(api.get).mock.calls).toEqual([
    ['/api/analytics', QUERY],
    ['/api/analytics', { ...QUERY, funnelMode: 'reached' }],
  ]);
});

it('국적이 기본이고 키보드나 클릭으로 응답의 분류 표 네 가지를 볼 수 있다', () => {
  render(<AnalyticsBreakdowns breakdowns={RESPONSE.breakdowns} basis="visit" />);
  const nationality = screen.getByRole('tab', { name: '국적' });
  expect(nationality.getAttribute('aria-selected')).toBe('true');
  expect(screen.getByRole('rowheader', { name: '국가 8' })).toBeTruthy();
  expect(screen.getByRole('rowheader', { name: '그 외 2개국' })).toBeTruthy();
  expect(screen.getByRole('rowheader', { name: '모름' })).toBeTruthy();
  expect(screen.getByRole('columnheader', { name: '예약 등록 등록일' })).toBeTruthy();

  nationality.focus();
  fireEvent.keyDown(nationality, { key: 'ArrowRight' });
  const procedure = screen.getByRole('tab', { name: '시술' });
  expect(document.activeElement).toBe(procedure);
  expect(screen.getByRole('rowheader', { name: '현장 할인 (직접 항목)' })).toBeTruthy();
  const total = screen.getByRole('row', { name: /합계/ });
  expect(within(total).getByText('11,000,000원')).toBeTruthy();

  fireEvent.keyDown(procedure, { key: 'End' });
  expect(screen.getByText('성별', { selector: 'th' })).toBeTruthy();
  expect(screen.getByText('연령대', { selector: 'th' })).toBeTruthy();

  fireEvent.click(screen.getByRole('tab', { name: '채널' }));
  const table = within(screen.getByRole('table', { name: '채널별' }));
  expect(table.getAllByRole('rowheader').map((header) => header.textContent)).toEqual(['인스타그램', '왓츠앱', '통합']);
  expect(table.getByRole('columnheader', { name: '방문완료 방문일' })).toBeTruthy();
  expect(table.getByRole('columnheader', { name: '인입당 매출 등록일' })).toBeTruthy();
  expect(api.get).not.toHaveBeenCalled();
});

it('아래쪽 표는 처음에는 접고 최근 60행부터 표시한다', async () => {
  const rows = Array.from({ length: 61 }, (_, index) => {
    const date = addDays(TODAY, -index);
    return { ...ROW, key: date, from: date, to: date };
  });
  render(<AnalyticsPeriodTable rows={rows} unit="day" basis="visit" />);
  expect(screen.queryByRole('table')).toBeNull();
  fireEvent.click(screen.getByText('일별 표 보기', { selector: 'summary' }));

  const table = within(await screen.findByRole('table'));
  expect(table.getAllByRole('rowheader')).toHaveLength(60);
  expect(table.getAllByRole('rowheader')[0].textContent).toBe(TODAY);
  expect(table.getAllByRole('rowheader')[59].textContent).toBe(rows[59].key);
  fireEvent.click(screen.getByRole('button', { name: '이전 기간' }));
  expect(table.getAllByRole('rowheader').map((cell) => cell.textContent)).toEqual([rows[60].key]);
  fireEvent.click(screen.getByRole('button', { name: '다음 기간' }));
  expect(table.getAllByRole('rowheader')).toHaveLength(60);
});

it('주별 표의 감지 시간은 선택 일수 기준의 하루 평균과 4시간 미만 일수를 표시한다', async () => {
  const row: AnalyticsTableRow = {
    ...ROW, key: '2026-12-14', from: '2026-12-14', dayCount: 4, week: monthWeekOf(TODAY), partial: true, ongoing: true,
    detectedMinutes: 895, averageDetectedMinutes: 223.75, lowDetectionDays: 2,
  };
  render(<AnalyticsPeriodTable rows={[row]} unit="week" basis="registered" />);
  fireEvent.click(screen.getByText('주별 표 보기', { selector: 'summary' }));
  const table = within(await screen.findByRole('table'));
  expect(table.getByRole('rowheader', { name: /2026년 12월 3주차.*2026-12-14 ~ 2026-12-17.*진행 중/ })).toBeTruthy();
  expect(table.getByText('하루 평균 3시간 44분 · 4시간 미만 2일')).toBeTruthy();
});

it('선택 기간의 아래쪽 표와 매출 카드·그래프에 같은 금액을 표시한다', async () => {
  vi.mocked(api.get).mockResolvedValue(RESPONSE);
  render(<AnalyticsView today={TODAY} />);
  const card = within(await screen.findByRole('article', { name: '매출' }));
  fireEvent.click(screen.getByText('일별 표 보기', { selector: 'summary' }));
  const table = within(await screen.findByRole('table', { name: '일별 표 보기' }));
  expect(table.getByRole('rowheader', { name: RESPONSE.range.to })).toBeTruthy();
  const amount = card.getByText('11,000,000원').textContent ?? '';
  expect(table.getByRole('cell', { name: amount })).toBeTruthy();
  expect(within(screen.getByRole('list', { name: '실적 기간 합계' })).getByText(amount)).toBeTruthy();
  expect(vi.mocked(api.get)).toHaveBeenCalledTimes(1);
});

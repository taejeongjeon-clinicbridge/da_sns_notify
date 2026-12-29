import { useState } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { summarize, type AdminFilter, type AdminRow } from '@/domain/reservation-admin';
import type { PriceItem } from '@/domain/schemas/price';
import type { Item } from '@/domain/schemas/reservation';
import { api, ApiError } from '@/lib/client/api';
import { rid } from '@/test/reservation-sample';
import { ReservationItemsEditor } from './reservation-items';

vi.mock('@/lib/client/api', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/lib/client/api')>(),
  api: { get: vi.fn(), send: vi.fn() },
}));

const regular: PriceItem = {
  id: rid(1), name: '피코토닝', price: 150_000, keywords: ['pico'],
  eventMonth: null, updatedAt: '2026-12-17T00:00:00.000Z',
};
const event: PriceItem = { ...regular, id: rid(2), price: 100_000, eventMonth: '2026-12' };

function Editor({ bookingMonth = '2026-12', initial = [] }: { bookingMonth?: string; initial?: Item[] }) {
  const [value, onChange] = useState(initial);
  const [concerns, setConcerns] = useState('pico');
  return (
    <>
      <input aria-label="관심 시술" value={concerns} onChange={(event) => setConcerns(event.target.value)} />
      <ReservationItemsEditor {...{ value, onChange, concerns, bookingMonth, registeredDate: '2026-12-21' }} />
    </>
  );
}

function click(name: string) {
  fireEvent.click(screen.getByRole('button', { name }));
}

function input(label: string, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(api.get).mockResolvedValue({ items: [regular, event] });
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

it('이벤트 가격과 공통 가격을 중복 제안하지 않고 기존 시술에는 복사한 단가를 유지한다', async () => {
  const { rerender } = render(<Editor />);
  const search = screen.getByLabelText('가격표에서 시술 찾기') as HTMLInputElement;
  await waitFor(() => expect(search.disabled).toBe(false));
  fireEvent.focus(search);
  const options = screen.getAllByRole('option');
  expect(options).toHaveLength(1);
  expect(options[0].textContent).toContain('100,000원');
  expect(screen.getByRole('status').textContent).toBe('100,000원');
  input('가격표에서 시술 찾기', '피코');
  fireEvent.click(screen.getByRole('option'));
  expect(search.value).toBe('');
  expect(screen.queryByRole('listbox')).toBeNull();
  expect(screen.getByRole('status').textContent).toBe('200,000원');
  expect(screen.getAllByLabelText('단가 (원)')).toHaveLength(1);
  rerender(<Editor bookingMonth="2027-01" />);
  expect(screen.getByRole('status').textContent).toBe('200,000원');
  fireEvent.click(search);
  expect(screen.getByRole('option').textContent).toContain('150,000원');
});

it('빈 시술, 0원, 직접 입력한 음수 할인 금액을 구분한다', () => {
  render(<Editor />);
  expect(screen.getByRole('status').textContent).toBe('금액 미입력');
  click('직접 항목');
  input('항목 이름', '할인');
  expect(screen.getByRole('status').textContent).toBe('0원');
  input('단가 (원)', '-20000');
  expect(screen.getByRole('status').textContent).toBe('-20,000원');
  click('1번째 시술 빼기');
  expect(screen.getByRole('status').textContent).toBe('금액 미입력');
});

it('다시 찾기에 실패하거나 늦은 응답 전에 새로 편집하면 현재 시술을 유지한다', async () => {
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
  const send = vi.mocked(api.send);
  send.mockRejectedValueOnce(new ApiError('NETWORK', 0, '다시 찾지 못했습니다.'));
  render(<Editor initial={[{ name: '기존 시술', unitPrice: 1000, qty: 1, eventMonth: null, custom: true, priceItemId: null }]} />);
  click('희망 시술로 다시 찾기');
  expect(confirm).toHaveBeenCalledWith(expect.stringContaining('전체를 바꿀까요'));
  expect((await screen.findByRole('alert')).textContent).toBe('다시 찾지 못했습니다.');
  expect(screen.getByRole('status').textContent).toBe('1,000원');
  let finish!: (result: { items: Item[] }) => void;
  send.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
  click('희망 시술로 다시 찾기');
  expect(send).toHaveBeenLastCalledWith('POST', '/api/price-items/match', { concerns: 'pico', bookingMonth: '2026-12' });
  input('관심 시술', 'acne');
  input('수량', '2');
  await act(async () => finish({ items: [] }));
  expect(screen.getByRole('status').textContent).toBe('2,000원');
});

it('가격표 단가를 바꾼 뒤 같은 시술을 더 넣어도 예약에 복사된 단가를 유지한다', async () => {
  vi.mocked(api.get).mockResolvedValue({ items: [{ ...event, price: 200_000 }] });
  render(<Editor initial={[{
    name: event.name, unitPrice: 100_000, qty: 1, eventMonth: event.eventMonth, custom: false, priceItemId: event.id,
  }]} />);
  const search = screen.getByLabelText('가격표에서 시술 찾기') as HTMLInputElement;
  await waitFor(() => expect(search.disabled).toBe(false));
  input('가격표에서 시술 찾기', event.name);
  click('넣기');
  expect(screen.getByRole('status').textContent).toBe('200,000원');
  expect((screen.getByLabelText('단가 (원)') as HTMLInputElement).value).toBe('100000');
});

it('검색 결과를 누르면 바로 추가하고 같은 시술을 다시 선택하면 수량만 늘린다', async () => {
  render(<Editor />);
  input('관심 시술', '');
  click('직접 항목');
  click('1번째 시술 빼기');
  const search = screen.getByRole('combobox', { name: '가격표에서 시술 찾기' }) as HTMLInputElement;
  await waitFor(() => expect(search.disabled).toBe(false));
  for (const qty of [1, 2]) {
    fireEvent.change(search, { target: { value: '피코' } });
    const option = screen.getByRole('option', { name: /피코토닝/ });
    fireEvent.mouseDown(option);
    fireEvent.click(option);
    expect(search.value).toBe('');
    expect(screen.getAllByLabelText('수량')).toHaveLength(1);
    expect((screen.getByLabelText('수량') as HTMLInputElement).value).toBe(String(qty));
    expect(screen.getByRole('status').textContent).toBe(qty === 1 ? '100,000원' : '200,000원');
  }
});

const manual: Item = { name: '기존 시술', unitPrice: 1000, qty: 1, eventMonth: null, custom: true, priceItemId: null };

function mockSummary(summary: () => Promise<unknown>) {
  vi.mocked(api.get).mockImplementation(((path: string) =>
    path === '/api/reservations/summary' ? summary() : Promise.resolve({ items: [regular, event] })) as typeof api.get);
}

it('등록월 1일부터 등록일까지의 객단가를 반올림해 시술 목록 전체와 바꾼다', async () => {
  const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValue(true);
  mockSummary(async () => ({ avgTicket: 333_333.5 }));
  render(<Editor bookingMonth="2027-01" initial={[manual, manual]} />);
  click('객단가 적용');
  expect(confirm).toHaveBeenCalledTimes(1);
  expect(api.get).not.toHaveBeenCalledWith('/api/reservations/summary', expect.anything());
  click('객단가 적용');
  await waitFor(() => expect(screen.getByRole('status').textContent).toBe('333,334원'));
  expect(api.get).toHaveBeenCalledWith('/api/reservations/summary', {
    from: '2026-12-01', to: '2026-12-21', basis: 'registered', channel: 'all',
  });
  expect((screen.getByLabelText('항목 이름') as HTMLInputElement).value).toBe('객단가');
  expect((screen.getByLabelText('수량') as HTMLInputElement).value).toBe('1');
});

it('객단가가 없거나 조회에 실패하거나 그사이 편집하면 현재 시술을 유지한다', async () => {
  vi.spyOn(window, 'confirm').mockReturnValue(true);
  mockSummary(async () => ({ avgTicket: null }));
  render(<Editor initial={[manual]} />);
  click('객단가 적용');
  expect((await screen.findByRole('alert')).textContent).toContain('매출이 발생한 예약이 없어');
  mockSummary(async () => { throw new ApiError('NETWORK', 0, '연결하지 못했습니다.'); });
  click('객단가 적용');
  await waitFor(() => expect(screen.getByRole('alert').textContent).toBe('연결하지 못했습니다.'));
  expect(screen.getByRole('status').textContent).toBe('1,000원');
  let finish!: (summary: unknown) => void;
  mockSummary(() => new Promise((resolve) => { finish = resolve; }));
  click('객단가 적용');
  input('수량', '2');
  await act(async () => finish({ avgTicket: 5000 }));
  expect(screen.getByRole('status').textContent).toBe('2,000원');
});

it('방문일과 상관없이 등록월 1일부터 등록일까지 등록된 예약으로 객단가를 낸다', async () => {
  const visit = (id: string, registeredDate: string, visitDate: string, amount: number): AdminRow => ({
    id, channel: 'wec', status: 'visited', name: id, threadCustomerName: null, phoneDigits: '',
    registeredAt: `${registeredDate}T03:00:00Z`, registeredDate, confirmedAt: null, visitDate,
    preferred1Date: null, amount, cancelReason: null, needsCheck: false,
  });
  const rows = [
    visit('last-month', '2026-11-28', '2026-12-10', 100_000),
    visit('on-last-day', '2026-12-20', '2026-12-21', 300_000),
    visit('visited-later', '2026-12-20', '2026-12-27', 900_000),
    visit('registered-later', '2026-12-22', '2026-12-22', 50_000),
  ];
  vi.mocked(api.get).mockImplementation((async (path: string, query?: unknown) =>
    path === '/api/reservations/summary' ? summarize(rows, query as AdminFilter, '2026-12-29') : { items: [] }) as typeof api.get);
  render(<Editor />);
  click('객단가 적용');
  await waitFor(() => expect(screen.getByRole('status').textContent).toBe('600,000원'));
});

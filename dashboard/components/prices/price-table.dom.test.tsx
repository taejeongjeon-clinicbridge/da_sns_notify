import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { PriceItem } from '@/domain/schemas/price';
import { api, ApiError } from '@/lib/client/api';
import { PriceTable } from './price-table';

vi.mock('@/lib/client/api', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/lib/client/api')>(),
  api: { get: vi.fn(), send: vi.fn() },
}));

const event: PriceItem = {
  id: 'event', name: '피코토닝', price: 110_000, keywords: ['pico'], eventMonth: '2027-01', updatedAt: '',
};
const common: PriceItem = {
  id: 'common', name: '아쿠아필', price: 0, keywords: ['peel'], eventMonth: null, updatedAt: '',
};

function loadAs(role: 'admin' | 'counselor', items = [common, event]) {
  vi.mocked(api.get).mockImplementation(async (path) => (
    path === '/api/price-items' ? { items } : { user: { role }, serverTime: '2026-12-17T00:00:00Z' }
  ) as never);
}

async function editEvent() {
  await screen.findByRole('button', { name: '피코토닝 삭제' });
  const row = screen.getByRole('button', { name: '피코토닝 삭제' }).closest('tr')!;
  return within(row);
}

beforeEach(() => vi.resetAllMocks());
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

it('상담사는 보기만 할 수 있고 월 필터와 찾는 말 검색을 함께 쓴다', async () => {
  loadAs('counselor');
  render(<PriceTable />);
  expect(await screen.findByText('0원')).toBeTruthy();
  expect(screen.queryByRole('button', { name: '추가' })).toBeNull();
  expect(screen.queryByRole('button', { name: '피코토닝 삭제' })).toBeNull();

  const search = screen.getByRole('searchbox');
  fireEvent.click(screen.getByRole('button', { name: '2027년 1월 이벤트' }));
  fireEvent.change(search, { target: { value: 'PEEL' } });
  expect(screen.getByText('2개 중 0개')).toBeTruthy();
  fireEvent.change(search, { target: { value: 'PICO' } });
  expect(screen.getByText('2개 중 1개')).toBeTruthy();
  expect(screen.getByText('110,000원')).toBeTruthy();
});

it('조회 실패를 안내하고 다시 불러오면 빈 목록을 표시한다', async () => {
  loadAs('counselor', []);
  vi.mocked(api.get).mockRejectedValueOnce(new ApiError('NETWORK', 0, '연결이 끊겼습니다.'));
  render(<PriceTable />);
  expect((await screen.findByRole('alert')).textContent).toContain('연결이 끊겼습니다.');
  fireEvent.click(screen.getByRole('button', { name: '다시 시도' }));
  expect(await screen.findByText('조건에 맞는 시술이 없습니다.')).toBeTruthy();
});

it('관리자는 직접 고른 달에 시술을 추가할 수 있다', async () => {
  loadAs('admin', []);
  const item = { ...event, eventMonth: '2027-06' };
  vi.mocked(api.send).mockResolvedValueOnce({ item });
  render(<PriceTable />);
  const form = within(await screen.findByRole('form', { name: '시술 추가' }));
  fireEvent.change(form.getByLabelText('시술명'), { target: { value: item.name } });
  fireEvent.change(form.getByLabelText('가격 (원)'), { target: { value: '110,000' } });
  fireEvent.change(form.getByLabelText('찾는 말'), { target: { value: 'pico' } });
  fireEvent.change(form.getByLabelText('적용'), { target: { value: 'direct' } });
  fireEvent.change(form.getByLabelText('적용 월'), { target: { value: '2027-06' } });
  fireEvent.click(form.getByRole('button', { name: '추가' }));

  expect(await screen.findByRole('button', { name: '피코토닝 삭제' })).toBeTruthy();
  expect(api.send).toHaveBeenCalledWith('POST', '/api/price-items', {
    name: item.name, price: 110_000, keywords: ['pico'], eventMonth: '2027-06',
  });
});

it('같은 저장을 한 번만 보내고 중복 오류가 나면 입력을 보존한다', async () => {
  loadAs('admin');
  let reject!: (reason: unknown) => void;
  vi.mocked(api.send).mockReturnValueOnce(new Promise((_, fail) => { reject = fail; }));
  render(<PriceTable />);
  const row = await editEvent();
  const price = row.getByRole('textbox', { name: '가격 (원)' }) as HTMLInputElement;
  fireEvent.change(price, { target: { value: '120000' } });
  const save = row.getByRole('button', { name: '저장' });

  act(() => {
    save.click();
    save.click();
  });
  expect(api.send).toHaveBeenCalledTimes(1);
  expect(api.send).toHaveBeenCalledWith('PATCH', '/api/price-items/event', { price: 120_000 });
  reject(new ApiError('DUPLICATE', 409, 'duplicate'));
  expect((await row.findByRole('alert')).textContent).toContain('이미 있습니다');
  expect(price.value).toBe('120000');

  vi.mocked(api.send).mockResolvedValueOnce({ item: { ...event, price: 120_000 } });
  fireEvent.click(save);
  await waitFor(() => expect(price.value).toBe('120,000'));
});

it('삭제 대상을 확인하고 204 응답 뒤에 해당 행만 없앤다', async () => {
  loadAs('admin');
  vi.mocked(api.send).mockResolvedValueOnce(null);
  const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
  render(<PriceTable />);
  const row = await editEvent();
  const remove = row.getByRole('button', { name: '피코토닝 삭제' });
  fireEvent.click(remove);
  expect(api.send).not.toHaveBeenCalled();
  fireEvent.click(remove);
  expect(confirm).toHaveBeenCalledWith(expect.stringContaining('피코토닝'));
  expect(api.send).toHaveBeenCalledWith('DELETE', '/api/price-items/event');
  expect(await screen.findByText('1개 중 1개')).toBeTruthy();
  expect(screen.queryByRole('button', { name: '피코토닝 삭제' })).toBeNull();
  expect(screen.getByRole('button', { name: '아쿠아필 삭제' })).toBeTruthy();
});

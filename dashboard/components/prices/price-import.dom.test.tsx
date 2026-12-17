import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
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

async function openImport() {
  render(<PriceTable />);
  const summary = await screen.findByText('여러 줄 한 번에 넣기 (엑셀에서 복사해 붙여넣기)');
  fireEvent.click(summary);
  return screen.getByLabelText('시술 여러 줄 붙여넣기') as HTMLTextAreaElement;
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(api.get).mockImplementation(async (path) => (
    path === '/api/price-items' ? { items: [event] } : { user: { role: 'admin' }, serverTime: '2026-12-17T00:00:00Z' }
  ) as never);
});
afterEach(cleanup);

it('유효 행만 반영하고 중복과 형식 오류를 원래 줄에 표시한 뒤 가격표를 다시 읽는다', async () => {
  const textarea = await openImport();
  const added = { ...event, id: 'new', name: '아쿠아필', price: 50_000, keywords: ['peel'], eventMonth: null };
  vi.mocked(api.get).mockResolvedValueOnce({ items: [event, added] });
  vi.mocked(api.send).mockResolvedValueOnce({ inserted: 1, skipped: [{ index: 1, reason: 'DUPLICATE' }], invalid: [] });
  fireEvent.change(textarea, { target: { value: '아쿠아필, 50000, peel\n깨진 줄\n\n피코토닝, 110000, pico, 2027-01' } });
  expect(screen.getByText('유효 2줄 · 형식 오류 1줄')).toBeTruthy();
  expect(api.send).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: '가격표에 반영' }));

  expect(api.send).toHaveBeenCalledWith('POST', '/api/price-items/bulk', {
    rows: [
      { name: '아쿠아필', price: 50_000, keywords: ['peel'], eventMonth: null },
      { name: '피코토닝', price: 110_000, keywords: ['pico'], eventMonth: '2027-01' },
    ],
  });
  expect(await screen.findByText('추가 1건 · 중복 1건 · 오류 1건')).toBeTruthy();
  expect(within(screen.getByRole('list', { name: '중복으로 건너뛴 줄' })).getByText(/^4줄/)).toBeTruthy();
  expect(within(screen.getByRole('list', { name: '오류 줄' })).getByText(/^2줄/)).toBeTruthy();
  expect(await screen.findByRole('button', { name: '아쿠아필 삭제' })).toBeTruthy();
});

it('서버 오류 위치를 원래 줄로 표시하고 중복만 있는 재시도도 보여 준다', async () => {
  const textarea = await openImport();
  vi.mocked(api.send)
    .mockResolvedValueOnce({ inserted: 0, skipped: [], invalid: [{ index: 0, reason: '가격을 확인하세요.' }] })
    .mockResolvedValueOnce({ inserted: 0, skipped: [{ index: 0, reason: 'DUPLICATE' }], invalid: [] });

  fireEvent.change(textarea, { target: { value: '\n잘못된 항목\n피코토닝, 110000, pico, 2027-01' } });
  const submit = screen.getByRole('button', { name: '가격표에 반영' });
  fireEvent.click(submit);
  expect(await screen.findByText('3줄 · 가격을 확인하세요.')).toBeTruthy();

  fireEvent.click(submit);
  expect(await screen.findByText('추가 0건 · 중복 1건 · 오류 1건')).toBeTruthy();
});

it('저장 실패 뒤에도 원문과 월·검색 필터를 보존한다', async () => {
  const textarea = await openImport();
  vi.mocked(api.send).mockRejectedValueOnce(new ApiError('NETWORK', 0, '연결이 끊겼습니다.'));
  const month = screen.getByRole('button', { name: '2027년 1월 이벤트' });
  const search = screen.getByRole('searchbox') as HTMLInputElement;
  fireEvent.click(month);
  fireEvent.change(search, { target: { value: 'pico' } });

  const text = '피코토닝, 110000, pico, 2027-01';
  fireEvent.change(textarea, { target: { value: text } });
  fireEvent.click(screen.getByRole('button', { name: '가격표에 반영' }));

  expect((await screen.findByRole('alert')).textContent).toContain('연결이 끊겼습니다.');
  expect(textarea.value).toBe(text);
  expect(month.getAttribute('aria-pressed')).toBe('true');
  expect(search.value).toBe('pico');
});

it('행 한도를 넘으면 일괄 요청을 보낼 수 없다', async () => {
  const textarea = await openImport();
  fireEvent.change(textarea, { target: { value: Array.from({ length: 501 }, () => '시술, 0').join('\n') } });
  expect((screen.getByRole('alert')).textContent).toContain('500줄 이하');
  expect((screen.getByRole('button', { name: '가격표에 반영' }) as HTMLButtonElement).disabled).toBe(true);
  expect(api.send).not.toHaveBeenCalled();
});

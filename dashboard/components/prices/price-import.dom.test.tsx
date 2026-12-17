import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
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

async function openFileImport() {
  render(<PriceTable />);
  fireEvent.click(await screen.findByText('엑셀·CSV 파일 올리기'));
  return screen.getByLabelText('가격표 파일') as HTMLInputElement;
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

const fileRow = { name: '피코토닝', price: 110_000, keywords: ['pico'], eventMonth: '2027-01' };

it('파일 하나를 읽어서 미리 보기와 원래 오류 줄을 보여 주고 반영을 눌렀을 때만 저장한다', async () => {
  const input = await openFileImport();
  const file = new File(['피코토닝,110000,pico,2027-01'], 'prices.csv');
  const preview = { rows: [fileRow], invalid: [{ line: 4, reason: '가격을 확인하세요.' }] };
  vi.mocked(api.send)
    .mockResolvedValueOnce(preview)
    .mockResolvedValueOnce(preview)
    .mockResolvedValueOnce({ inserted: 0, skipped: [{ index: 0, reason: 'DUPLICATE' }], invalid: [] });
  fireEvent.change(input, { target: { files: [file] } });

  expect(await screen.findByText('유효 1줄 · 형식 오류 1줄')).toBeTruthy();
  expect(screen.getByText('4줄 · 가격을 확인하세요.')).toBeTruthy();

  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: '파일 다시 읽기' }));
  });
  expect(api.send).toHaveBeenCalledTimes(2);
  for (const [method, path, body] of vi.mocked(api.send).mock.calls) {
    expect([method, path]).toEqual(['POST', '/api/price-items/parse-file']);
    expect([...(body as FormData).entries()]).toEqual([['file', file]]);
  }
  expect(api.get).toHaveBeenCalledTimes(2);

  fireEvent.click(screen.getByRole('button', { name: '파일 내용 반영' }));
  expect(api.send).toHaveBeenLastCalledWith('POST', '/api/price-items/bulk', { rows: [fileRow] });
  expect(await screen.findByText(/미리보기 1행 · 피코토닝 · 2027-01 · 같은 시술명/)).toBeTruthy();
});

it('유효한 파일 행이 없을 때는 반영할 수 없다', async () => {
  const input = await openFileImport();
  vi.mocked(api.send).mockResolvedValueOnce({ rows: [], invalid: [{ line: 2, reason: '시술명을 확인하세요.' }] });
  fireEvent.change(input, { target: { files: [new File([''], 'prices.csv')] } });

  expect(await screen.findByText('유효 0줄 · 형식 오류 1줄')).toBeTruthy();
  const submit = screen.getByRole<HTMLButtonElement>('button', { name: '파일 내용 반영' });
  expect(submit.disabled).toBe(true);
  fireEvent.click(submit);
  expect(api.send).toHaveBeenCalledTimes(1);
});

it('새 파일을 고르면 이전 파일이 나중에 도착해도 새 미리보기를 유지한다', async () => {
  const input = await openFileImport();
  let finishPrevious!: (preview: { rows: typeof fileRow[]; invalid: [] }) => void;
  const previous = new Promise<{ rows: typeof fileRow[]; invalid: [] }>((resolve) => {
    finishPrevious = resolve;
  });
  vi.mocked(api.send)
    .mockReturnValueOnce(previous)
    .mockResolvedValueOnce({ rows: [{ ...fileRow, name: '아쿠아필' }], invalid: [] });

  fireEvent.change(input, { target: { files: [new File(['old'], 'old.csv')] } });
  fireEvent.change(input, { target: { files: [new File(['new'], 'new.csv')] } });
  const list = await screen.findByRole('list', { name: '유효한 줄' });
  expect(within(list).getByText(/아쿠아필/)).toBeTruthy();
  await act(async () => finishPrevious({ rows: [fileRow], invalid: [] }));

  expect(within(list).getByText(/아쿠아필/)).toBeTruthy();
  expect(within(list).queryByText(/피코토닝/)).toBeNull();
});

it('파일 읽기와 저장이 실패해도 같은 파일을 다시 시도할 수 있다', async () => {
  const input = await openFileImport();
  const file = new File(['피코토닝,110000,pico,2027-01'], 'prices.csv');
  vi.mocked(api.send)
    .mockRejectedValueOnce(new ApiError('NETWORK', 0, '연결이 끊겼습니다.'))
    .mockResolvedValueOnce({ rows: [fileRow], invalid: [] })
    .mockRejectedValueOnce(new ApiError('NETWORK', 0, '반영 중 연결이 끊겼습니다.'));
  fireEvent.change(input, { target: { files: [file] } });
  expect(await screen.findByText('연결이 끊겼습니다.')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: '파일 다시 읽기' }));
  expect(await screen.findByText('유효 1줄 · 형식 오류 0줄')).toBeTruthy();
  const submit = screen.getByRole<HTMLButtonElement>('button', { name: '파일 내용 반영' });
  fireEvent.click(submit);
  expect(await screen.findByText('반영 중 연결이 끊겼습니다.')).toBeTruthy();
  expect(submit.disabled).toBe(false);
});

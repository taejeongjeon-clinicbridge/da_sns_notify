import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { AuditLine } from '@/db/repos/reservations';
import type { Reservation } from '@/domain/schemas/reservation';
import { api, ApiError } from '@/lib/client/api';
import { newReservation, rid } from '@/test/reservation-sample';
import { ReservationDetail } from './reservation-detail';

vi.mock('@/lib/client/api', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/lib/client/api')>(),
  api: { get: vi.fn(), send: vi.fn() },
}));

const today = '2026-12-17';
const base: Reservation = {
  ...newReservation('counselor'),
  createdBy: { id: 'counselor', name: '담당자' },
  status: 'reviewing',
  cancelReason: null,
  autoVisited: false,
  everConfirmed: false,
  everVisited: false,
  bookingDate: '2026-12-20',
  updatedAt: '2026-12-16T05:00:00.000Z',
};
const path = `/api/reservations/${base.id}`;
const body = (reservation: Reservation = base, audit: AuditLine[] = []) => ({ reservation, audit });
const continueWith = (reservation: Reservation = base, audit: AuditLine[] = []) =>
  vi.mocked(api.get).mockResolvedValueOnce(body(reservation, audit));

function props(canDelete = false) {
  return { selectedId: base.id, today, canDelete, onClose: vi.fn(), onSaved: vi.fn(), onDeleted: vi.fn() };
}

async function open(canDelete = false, reservation = base) {
  const handlers = props(canDelete);
  continueWith(reservation);
  render(<ReservationDetail {...handlers} />);
  await screen.findByRole('heading', { name: reservation.name });
  return handlers;
}

function click(name: string) {
  fireEvent.click(screen.getByRole('button', { name, exact: true }));
}

function edit(label: string, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}

beforeEach(() => vi.resetAllMocks());
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

it('상담사에게 삭제 버튼을 표시하지 않고 변경이 없으면 요청하지 않는다', async () => {
  await open();
  expect(screen.queryByRole('button', { name: '예약 삭제' })).toBeNull();
  click('예약 정보 저장');
  expect(screen.getByRole('status').textContent).toBe('바뀐 항목이 없습니다.');
  expect(api.send).not.toHaveBeenCalled();
});

it('선택한 행을 바꾸면 먼저 요청한 상세가 늦게 도착해도 새 행을 유지한다', async () => {
  let resolve!: (value: ReturnType<typeof body>) => void;
  vi.mocked(api.get).mockReturnValueOnce(new Promise((done) => { resolve = done; }));
  const next = { ...base, name: 'JANE DOE', id: rid(2) };
  continueWith(next);
  const handlers = props();
  const { rerender } = render(<ReservationDetail {...handlers} />);
  rerender(<ReservationDetail {...handlers} selectedId={next.id} />);
  await screen.findByRole('heading', { name: next.name });
  await act(async () => { resolve(body()); });
  expect(screen.queryByRole('heading', { name: base.name })).toBeNull();
  expect(screen.getByRole('heading', { name: next.name })).toBeTruthy();
});

it('삭제된 행의 404는 안내하고 닫을 수 있다', async () => {
  vi.mocked(api.get).mockRejectedValueOnce(new ApiError('NOT_FOUND', 404, '없음'));
  const handlers = props();
  render(<ReservationDetail {...handlers} />);
  expect((await screen.findByRole('alert')).textContent).toBe('예약을 찾을 수 없습니다.');
  click('닫기');
  expect(handlers.onClose).toHaveBeenCalledOnce();
});

it('확정 일시를 한국 시각에서 변환하고 시각 없는 희망일과 바꾼 항목만 보낸다', async () => {
  const handlers = await open();
  const confirmedAt = '2026-12-17T15:30:00.000Z';
  const preferred: Reservation['preferred'] = [base.preferred[0], { ...base.preferred[1], date: '2026-12-22' }, base.preferred[2]];
  const next = { ...base, confirmedAt, preferred, visitDate: '2026-12-18' };
  vi.mocked(api.send).mockResolvedValueOnce({ reservation: next });
  continueWith(next);
  edit('확정 일시 (KST)', '2026-12-18T00:30');
  edit('희망 2순위 (KST) 날짜', '2026-12-22');
  click('예약 정보 저장');

  expect(api.send).toHaveBeenCalledExactlyOnceWith('PATCH', path, { confirmedAt, preferred });
  expect(await screen.findByText('예약 정보를 저장했습니다.')).toBeTruthy();
  expect((screen.getByLabelText('방문일') as HTMLInputElement).value).toBe('2026-12-18');
  expect((screen.getByLabelText('희망 2순위 (KST) 시각') as HTMLInputElement).value).toBe('');
  expect(handlers.onSaved).toHaveBeenCalledWith(base.id);
});

it('저장 중 중복을 막고 필드 오류가 돌아오면 해당 입력과 초안을 유지한다', async () => {
  await open();
  let reject!: (error: ApiError) => void;
  vi.mocked(api.send).mockReturnValueOnce(new Promise((_, fail) => { reject = fail; }));
  edit('여권 영문 이름', '수정 이름');
  edit('메모', '상담 초안');
  click('예약 정보 저장');
  click('예약 정보 저장');
  await act(async () => {
    reject(new ApiError('VALIDATION', 400, '입력을 확인하세요.', { name: '여권의 영문 이름을 확인하세요.' }));
  });
  expect(api.send).toHaveBeenCalledOnce();
  expect(screen.getByLabelText('여권 영문 이름').getAttribute('aria-invalid')).toBe('true');
  expect(screen.getByText('여권의 영문 이름을 확인하세요.')).toBeTruthy();
  expect((screen.getByLabelText('여권 영문 이름') as HTMLInputElement).value).toBe('수정 이름');
  expect((screen.getByLabelText('메모') as HTMLTextAreaElement).value).toBe('상담 초안');
});

it('과거 일시로 확정하면 서버가 반환한 방문완료와 과거부터 최근까지의 기록을 표시한다', async () => {
  await open();
  const confirmedAt = '2026-12-14T15:30:00.000Z';
  const next: Reservation = { ...base, status: 'visited', confirmedAt, autoVisited: true, visitDate: '2026-12-15' };
  const audit: AuditLine[] = [
    { at: base.registeredAt, actorName: '등록 담당자', actorKind: 'user', origin: 'inbox', action: 'created', changes: {} },
    { at: base.updatedAt, actorName: '확정 담당자', actorKind: 'user', origin: 'web', action: 'status_changed',
      changes: { status: { old: 'reviewing', new: 'confirmed' } } },
    { at: base.updatedAt, actorName: null, actorKind: 'auto', origin: 'system', action: 'status_changed',
      changes: { status: { old: 'confirmed', new: 'visited' } } },
  ];
  continueWith(next, audit);
  vi.mocked(api.send).mockResolvedValueOnce({ reservation: next });
  edit('확정 일시 (KST)', '2026-12-15T00:30');
  click('확정');

  expect(api.send).toHaveBeenCalledExactlyOnceWith('POST', `${path}/status`, { to: 'confirmed', confirmedAt });
  expect(await screen.findByText('방문완료 · 자동')).toBeTruthy();
  expect(await screen.findByText('상태 확정 → 방문완료')).toBeTruthy();
  const entries = screen.getAllByRole('listitem');
  expect(entries.map((entry) => entry.textContent)).toEqual([
    expect.stringContaining('등록 담당자 · 수신함'),
    expect.stringContaining('확정 담당자 · 웹'),
    expect.stringContaining('자동'),
  ]);
});

it('미래 방문일 오류를 입력 옆에 표시한 뒤 취소 시 사유만 전송한다', async () => {
  await open();
  vi.mocked(api.send).mockRejectedValueOnce(new ApiError('VISIT_NEEDS_DATE', 400, '방문일이 오늘보다 뒤입니다.'));
  edit('방문일', '2026-12-20');
  click('방문완료');
  await waitFor(() => expect(screen.getByLabelText('방문일').getAttribute('aria-invalid')).toBe('true'));
  expect(api.send).toHaveBeenNthCalledWith(1, 'POST', `${path}/status`, { to: 'visited', visitDate: '2026-12-20' });

  const next = { ...base, status: 'cancelled', cancelReason: 'no_show' } as const;
  vi.mocked(api.send).mockResolvedValueOnce({ reservation: next });
  continueWith(next);
  edit('취소 사유', 'no_show');
  click('취소로 바꾸기');
  expect(api.send).toHaveBeenNthCalledWith(2, 'POST', `${path}/status`, { to: 'cancelled', cancelReason: 'no_show' });
  expect(await screen.findByText('취소 · 노쇼')).toBeTruthy();
});

it('관리자 삭제를 확인한 뒤 빈 응답을 받으면 목록 갱신에 삭제한 ID를 넘긴다', async () => {
  const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
  const handlers = await open(true);
  click('예약 삭제');
  expect(api.send).not.toHaveBeenCalled();
  vi.mocked(api.send).mockResolvedValueOnce(null);
  click('예약 삭제');
  expect(confirm).toHaveBeenCalledTimes(2);
  expect(api.send).toHaveBeenCalledExactlyOnceWith('DELETE', path);
  await waitFor(() => expect(handlers.onDeleted).toHaveBeenCalledWith(base.id));
});

it('시술 저장에는 서버가 계산한 합계를 표시하고 저장 뒤 목록과 변경 기록을 갱신한다', async () => {
  const handlers = await open();
  vi.mocked(api.get).mockResolvedValueOnce({ items: [] });
  click('시술·금액 수정');
  click('직접 항목');
  edit('항목 이름', '할인');
  edit('단가 (원)', '-10000');
  const items: Reservation['items'] = [
    { name: '할인', unitPrice: -10000, qty: 1, custom: true, eventMonth: null, priceItemId: null },
  ];
  const next = { ...base, items, amount: -9999 };
  vi.mocked(api.send).mockResolvedValueOnce({ reservation: next });
  continueWith(next);
  click('시술·금액 저장');
  expect(await screen.findByText('-9,999원')).toBeTruthy();
  expect(api.send).toHaveBeenCalledWith('PUT', `${path}/items`, { items });
  expect(handlers.onSaved).toHaveBeenCalledWith(base.id);
  expect(api.get).toHaveBeenLastCalledWith(path);
});

it('취소된 예약에서는 시술을 읽을 수 있고 편집 버튼은 표시하지 않는다', async () => {
  await open(false, { ...base, status: 'cancelled' });
  expect(screen.getByText('취소된 예약이라 매출에 넣지 않습니다.')).toBeTruthy();
  expect(screen.queryByRole('button', { name: '시술·금액 수정' })).toBeNull();
  expect(api.get).toHaveBeenCalledExactlyOnceWith(path);
});

it('편집 중 취소되면 저장을 거절했다는 안내와 저장된 합계를 표시한다', async () => {
  await open();
  vi.mocked(api.get).mockResolvedValueOnce({ items: [] });
  click('시술·금액 수정');
  vi.mocked(api.send).mockRejectedValueOnce(new ApiError('ITEMS_LOCKED_CANCELLED', 422, '요청을 처리할 수 없습니다.'));
  click('시술·금액 저장');
  expect((await screen.findByRole('alert')).textContent).toContain('다른 곳에서 예약을 취소');
  expect(screen.getByText('금액 미입력')).toBeTruthy();
  expect(screen.queryByRole('button', { name: '시술·금액 수정' })).toBeNull();
});

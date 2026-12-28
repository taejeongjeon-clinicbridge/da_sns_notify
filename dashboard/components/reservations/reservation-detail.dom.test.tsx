import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import type { AuditLine } from '@/db/repos/reservations';
import type { Reservation } from '@/domain/schemas/reservation';
import { api, ApiError } from '@/lib/client/api';
import { ITEM, newReservation, rid } from '@/test/reservation-sample';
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
  needsCheck: false,
  bookingDate: '2026-12-20',
  updatedAt: '2026-12-16T05:00:00.000Z',
};
const paid = { ...base, items: [ITEM], amount: 300000 };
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
  fireEvent.click(screen.getByRole('button', { name }));
}

function edit(label: string, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}

const prototype = HTMLDialogElement.prototype;
const { showModal, close } = prototype;
beforeAll(() => {
  prototype.showModal = function () { this.open = true; };
  prototype.close = function () { this.open = false; };
});
afterAll(() => { Object.assign(prototype, { showModal, close }); });

function submit(name: string) {
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name }));
}

beforeEach(() => vi.resetAllMocks());
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

it('상담사에게 삭제 버튼을 표시하지 않고 변경이 없으면 요청하지 않는다', async () => {
  await open();
  click('더보기');
  expect(screen.queryByRole('button', { name: '삭제' })).toBeNull();
  expect((screen.getByRole('button', { name: '일정 확정' }) as HTMLButtonElement).disabled).toBe(true);
  click('수정');
  submit('수정 저장');
  expect(screen.queryByRole('dialog')).toBeNull();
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

it('기존 예약에서 메신저 닉네임만 수정한다', async () => {
  await open(false, { ...base, threadCustomerName: 'previous' });
  const saved = { ...base, threadCustomerName: 'updated' };
  vi.mocked(api.send).mockResolvedValueOnce({ reservation: saved });
  continueWith(saved);
  click('수정');
  edit('메신저 닉네임 (선택)', ' updated ');
  submit('수정 저장');
  expect(api.send).toHaveBeenCalledExactlyOnceWith('PATCH', path, { threadCustomerName: 'updated' });
  expect(await screen.findByText('updated')).toBeTruthy();
});

it('메신저 닉네임을 접지 않고 보여 주고 복사한다', async () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
  await open(false, { ...base, threadCustomerName: 'sarah_ig' });
  const nickname = screen.getByText('sarah_ig');
  expect(nickname.closest('details')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: '닉네임 복사' }));
  expect(writeText).toHaveBeenCalledExactlyOnceWith('sarah_ig');
  expect(await screen.findByText('복사 완료')).toBeTruthy();
});

it('메신저 닉네임이 없으면 미입력으로 보이고 복사 버튼을 두지 않는다', async () => {
  await open(false, { ...base, threadCustomerName: null });
  expect(screen.queryByRole('button', { name: '닉네임 복사' })).toBeNull();
});

it('2순위 희망일만 수정하고 정산 후 별도로 한국 시각을 확정한다', async () => {
  const handlers = await open(false, paid);
  const preferred: Reservation['preferred'] = [base.preferred[0], { ...base.preferred[1], date: '2026-12-22' }, base.preferred[2]];
  const edited = { ...paid, preferred };
  vi.mocked(api.send).mockResolvedValueOnce({ reservation: edited });
  continueWith(edited);
  click('수정');
  fireEvent.click(screen.getByText(/2·3순위 희망 일시/));
  edit('희망 2순위 (KST) 날짜', '2026-12-22');
  submit('수정 저장');
  expect(api.send).toHaveBeenCalledExactlyOnceWith('PATCH', path, { preferred });
  expect(await screen.findByText('예약 정보를 저장했습니다.')).toBeTruthy();
  await waitFor(() => expect((screen.getByRole('button', { name: '일정 확정' }) as HTMLButtonElement).matches(':disabled')).toBe(false));
  const confirmedAt = '2026-12-17T15:30:00.000Z';
  const next = { ...edited, confirmedAt, visitDate: '2026-12-18' };
  vi.mocked(api.send).mockResolvedValueOnce({ reservation: next });
  continueWith(next);
  click('일정 확정');
  fireEvent.click(screen.getByLabelText('직접 입력'));
  edit('예약 날짜', '2026-12-18');
  edit('예약 시각', '00:30');
  submit('일정 확정');
  expect(api.send).toHaveBeenLastCalledWith('PATCH', path, { confirmedAt });
  expect(await screen.findByRole('button', { name: '예약 확정' })).toBeTruthy();
  expect(handlers.onSaved).toHaveBeenCalledWith(base.id);
});

it('저장 중 중복을 막고 필드 오류가 돌아오면 해당 입력과 초안을 유지한다', async () => {
  await open();
  let reject!: (error: ApiError) => void;
  vi.mocked(api.send).mockReturnValueOnce(new Promise((_, fail) => { reject = fail; }));
  click('수정');
  edit('영문 이름', '수정 이름');
  edit('메모', '상담 초안');
  submit('수정 저장');
  submit('수정 저장');
  await act(async () => {
    reject(new ApiError('VALIDATION', 400, '입력을 확인하세요.', { name: '여권의 영문 이름을 확인하세요.' }));
  });
  expect(api.send).toHaveBeenCalledOnce();
  expect(screen.getByLabelText('영문 이름').getAttribute('aria-invalid')).toBe('true');
  expect(screen.getByText('여권의 영문 이름을 확인하세요.')).toBeTruthy();
  expect((screen.getByLabelText('영문 이름') as HTMLInputElement).value).toBe('수정 이름');
  expect((screen.getByLabelText('메모') as HTMLTextAreaElement).value).toBe('상담 초안');
});

it('과거 일시로 확정하면 서버가 반환한 방문완료와 과거부터 최근까지의 기록을 표시한다', async () => {
  const confirmedAt = '2026-12-14T15:30:00.000Z';
  await open(false, { ...paid, confirmedAt });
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
  click('예약 확정');
  submit('예약 확정');

  expect(api.send).toHaveBeenCalledExactlyOnceWith('POST', `${path}/status`, { to: 'confirmed', confirmedAt });
  expect(await screen.findByText('지난 예약이라 방문완료 처리했습니다.')).toBeTruthy();
  fireEvent.click(screen.getByText('변경 기록'));
  expect(await screen.findByText('상태 확정 → 방문완료')).toBeTruthy();
  const entries = screen.getAllByRole('listitem');
  expect(entries.map((entry) => entry.textContent)).toEqual([
    expect.stringContaining('등록 담당자 · 수신함'),
    expect.stringContaining('확정 담당자 · 웹'),
    expect.stringContaining('자동'),
  ]);
});

it('미래 예약도 방문완료 창과 처리 후 상세에 예약 일시를 그대로 표시한다', async () => {
  const row = { ...paid, status: 'confirmed', confirmedAt: '2027-10-27T01:00:00.000Z', visitDate: '2027-10-27' } as const;
  await open(false, row);
  const next = { ...row, status: 'visited' } as const;
  vi.mocked(api.send).mockResolvedValueOnce({ reservation: next });
  continueWith(next);
  click('방문완료');
  expect(within(screen.getByRole('dialog')).getByText('2027-10-27 10:00')).toBeTruthy();
  submit('방문완료');
  expect(api.send).toHaveBeenCalledExactlyOnceWith('POST', path + '/status', { to: 'visited', visitDate: '2027-10-27' });
  expect(await screen.findByText('방문완료 처리했습니다.')).toBeTruthy();
  expect(screen.getByText('2027-10-27 10:00')).toBeTruthy();
});

it('예약 취소에는 선택한 사유만 전송한다', async () => {
  await open(false, { ...paid, status: 'confirmed', confirmedAt: paid.preferred[0].at });
  const next = { ...paid, status: 'cancelled', cancelReason: 'customer_request' } as const;
  vi.mocked(api.send).mockResolvedValueOnce({ reservation: next });
  continueWith(next);
  click('더보기');
  click('예약 취소');
  expect(screen.queryByRole('option', { name: '노쇼' })).toBeNull();
  edit('취소 사유', 'customer_request');
  submit('예약 취소');
  expect(api.send).toHaveBeenCalledExactlyOnceWith('POST', `${path}/status`, { to: 'cancelled', cancelReason: 'customer_request' });
  expect(await screen.findByText('예약을 취소했습니다.')).toBeTruthy();
});

it('관리자 삭제를 확인한 뒤 빈 응답을 받으면 목록 갱신에 삭제한 ID를 넘긴다', async () => {
  const handlers = await open(true);
  click('더보기');
  click('삭제');
  submit('돌아가기');
  expect(api.send).not.toHaveBeenCalled();
  vi.mocked(api.send).mockResolvedValueOnce(null);
  click('더보기');
  click('삭제');
  submit('예약 삭제');
  expect(api.send).toHaveBeenCalledExactlyOnceWith('DELETE', path);
  await waitFor(() => expect(handlers.onDeleted).toHaveBeenCalledWith(base.id));
});

it('시술 저장에는 서버가 계산한 합계를 표시하고 저장 뒤 목록과 변경 기록을 갱신한다', async () => {
  const handlers = await open();
  vi.mocked(api.get).mockResolvedValueOnce({ items: [] });
  click('정산');
  click('직접 항목');
  edit('항목 이름', '할인');
  edit('단가 (원)', '-10000');
  const items: Reservation['items'] = [
    { name: '할인', unitPrice: -10000, qty: 1, custom: true, eventMonth: null, priceItemId: null },
  ];
  const next = { ...base, items, amount: -9999 };
  vi.mocked(api.send).mockResolvedValueOnce({ reservation: next });
  continueWith(next);
  click('정산 저장');
  expect(await screen.findByText('정산을 저장했습니다.')).toBeTruthy();
  expect(screen.getByText('-9,999원', { selector: 'dd' })).toBeTruthy();
  expect(api.send).toHaveBeenCalledWith('PUT', `${path}/items`, { items });
  expect(handlers.onSaved).toHaveBeenCalledWith(base.id);
  expect(api.get).toHaveBeenLastCalledWith(path);
});

it('취소된 예약에서는 시술을 읽을 수 있고 편집 버튼은 표시하지 않는다', async () => {
  await open(false, { ...paid, status: 'cancelled' });
  fireEvent.click(screen.getByText('정산 내역'));
  expect(screen.getByText('취소된 예약이라 매출에 넣지 않습니다.')).toBeTruthy();
  expect(screen.queryByRole('button', { name: '정산' })).toBeNull();
  expect(api.get).toHaveBeenCalledExactlyOnceWith(path);
});

it('편집 중 취소되면 저장을 거절했다는 안내와 저장된 합계를 표시한다', async () => {
  await open(false, paid);
  vi.mocked(api.get).mockResolvedValueOnce({ items: [] });
  click('정산');
  vi.mocked(api.send).mockRejectedValueOnce(new ApiError('ITEMS_LOCKED_CANCELLED', 422, '요청을 처리할 수 없습니다.'));
  click('정산 저장');
  expect((await screen.findByRole('alert')).textContent).toContain('다른 곳에서 예약을 취소');
  expect(screen.getByText('300,000원', { selector: 'dd' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: '정산' })).toBeNull();
});

it('등록일시를 한국 시간으로 수정하면 해당 시각만 전송한다', async () => {
  await open();
  const registeredAt = '2026-12-14T15:05:00.000Z';
  const edited = { ...base, registeredAt, registeredDate: '2026-12-15' };
  vi.mocked(api.send).mockResolvedValueOnce({ reservation: edited });
  continueWith(edited);
  click('수정');
  edit('등록일시 (한국 시간)', '2026-12-15T00:05');
  submit('수정 저장');
  expect(api.send).toHaveBeenCalledExactlyOnceWith('PATCH', path, { registeredAt });
  expect(await screen.findByText('예약 정보를 저장했습니다.')).toBeTruthy();
});

it('확인 필요를 켜고 끄면 저장하고 이름 옆 뱃지와 변경 기록에 반영한다', async () => {
  const handlers = await open();
  const toggle = () => screen.getByRole('switch', { name: '확인 필요' });
  const badge = () => screen.queryByTitle('확인이 필요한 예약');
  expect(toggle().getAttribute('aria-checked')).toBe('false');
  expect(badge()).toBeNull();

  for (const on of [true, false]) {
    const saved = { ...base, needsCheck: on };
    vi.mocked(api.send).mockResolvedValueOnce({ reservation: saved });
    continueWith(saved, [{
      at: base.updatedAt, actorName: '담당자', actorKind: 'user', origin: 'web', action: 'fields_changed',
      changes: { needsCheck: { old: !on, new: on } },
    }]);
    fireEvent.click(toggle());
    await screen.findByText(on ? '확인 필요 꺼짐 → 켜짐' : '확인 필요 켜짐 → 꺼짐');
    expect(api.send).toHaveBeenLastCalledWith('PATCH', path, { needsCheck: on });
    expect(toggle().getAttribute('aria-checked')).toBe(String(on));
    expect(badge() !== null).toBe(on);
  }
  expect(handlers.onSaved).toHaveBeenCalledTimes(2);
});

it('확인 필요 저장에 실패하면 이유를 보여 주고 스위치를 바꾸지 않는다', async () => {
  await open();
  vi.mocked(api.send).mockRejectedValueOnce(new ApiError('INTERNAL', 500, '저장하지 못했습니다.'));
  fireEvent.click(screen.getByRole('switch', { name: '확인 필요' }));
  expect((await screen.findByRole('alert')).textContent).toBe('저장하지 못했습니다.');
  expect(screen.getByRole('switch', { name: '확인 필요' }).getAttribute('aria-checked')).toBe('false');
});

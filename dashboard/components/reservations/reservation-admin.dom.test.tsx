import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import ReservationsPage from '@/app/(app)/reservations/page';
import type { ReservationAdminSummary } from '@/domain/reservation-admin';
import type { Reservation } from '@/domain/schemas/reservation';
import type { ReservationAdminListResponse } from '@/domain/schemas/reservation-admin';
import { api, ApiError, createApi } from '@/lib/client/api';
import { createRefresher } from '@/lib/client/session';
import { FIELDS, rid } from '@/test/reservation-sample';
import { ReservationAdmin } from './reservation-admin';

vi.mock('@/lib/client/api', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/lib/client/api')>(),
  api: { get: vi.fn(), send: vi.fn(), sendWithStatus: vi.fn() },
}));

const ME = { user: { role: 'counselor' }, serverTime: '2026-12-16T15:00:00.000Z' };
const FILTER = { from: '2026-12-01', to: '2026-12-31', basis: 'booking', channel: 'all' };
const EMPTY_SUMMARY: ReservationAdminSummary = {
  maxBookingDate: null,
  revenue: { total: 0, confirmed: 0, visited: 0 },
  paidCount: 0, avgTicket: null, noAmountCount: 0,
  reviewing: { count: 0, amount: 0 }, reviewingOutsideRange: 0, noBookingDateCount: 0, lateCount: 0,
  statusBar: { confirmed: 0, visited: 0, reviewing: 0, cancelled: 0, noShow: 0, total: 0 },
  noShowRate: null, cancelRate: null,
};
const EMPTY_LIST: ReservationAdminListResponse = {
  rows: [], page: 1, pageSize: 20, total: 0, focus: null,
  tabCounts: { all: 0, reviewing: 0, confirmed: 0, visited: 0, cancelled: 0, no_amount: 0, late: 0 },
};
const ROW: Reservation = {
  ...FIELDS, id: rid(1), source: 'web', channel: 'wec', assetId: null, threadId: null, threadCustomerName: null,
  status: 'reviewing', confirmedAt: null, visitDate: null, cancelReason: null, memo: '', items: [], amount: 0,
  rawText: '', autoVisited: false, everConfirmed: false, everVisited: false, needsCheck: false, registeredAt: '2026-12-14T00:00:00.000Z',
  registeredDate: '2026-12-14', bookingDate: FIELDS.preferred[0].date, updatedAt: '2026-12-14T00:00:00.000Z',
  createdBy: { id: rid(2), name: null },
};

const get = vi.mocked(api.get);
const send = vi.mocked(api.send);

// jsdom은 기본 대화상자의 열기와 닫기를 구현하지 않는다.
const dialogPrototype = HTMLDialogElement.prototype;
const { showModal, close, scrollTo } = dialogPrototype;
const { scrollIntoView } = HTMLElement.prototype;
beforeAll(() => {
  dialogPrototype.scrollTo = vi.fn();
  HTMLElement.prototype.scrollIntoView = vi.fn();
  dialogPrototype.showModal = function () { this.open = true; };
  dialogPrototype.close = function () { this.open = false; };
});
afterAll(() => {
  Object.assign(dialogPrototype, { showModal, close, scrollTo });
  HTMLElement.prototype.scrollIntoView = scrollIntoView;
});

beforeEach(() => {
  vi.resetAllMocks();
  get.mockImplementation(async (path) => {
    if (path === '/api/me') return ME as never;
    if (path === `/api/reservations/${ROW.id}`) return { reservation: ROW, audit: [] } as never;
    if (path === '/api/price-items') return { items: [] } as never;
    return EMPTY_SUMMARY as never;
  });
  send.mockResolvedValue(EMPTY_LIST);
});
afterEach(cleanup);

it('기본 목록에 빈 상세 칸을 두지 않고 등록 버튼으로 모달을 열고 닫는다', async () => {
  render(<ReservationAdmin />);
  const trigger = await screen.findByRole('button', { name: '예약 등록 (폼 붙여넣기)' });
  expect(screen.queryByRole('dialog', { name: '예약 상세' })).toBeNull();
  expect(screen.queryByRole('dialog')).toBeNull();
  fireEvent.click(trigger);
  const panel = within(screen.getByRole('dialog', { name: '예약 등록' }));
  expect(document.activeElement).toBe(panel.getByLabelText('예약폼 원문'));
  fireEvent.click(panel.getByRole('button', { name: '닫기' }));
  expect(screen.queryByRole('dialog')).toBeNull();
});

it('예약 관리 첫 화면에 기간 필터와 매출, 예약 현황이 표 위에 표시된다', async () => {
  get.mockResolvedValueOnce(ME).mockResolvedValueOnce({
    ...EMPTY_SUMMARY,
    revenue: { total: 1500000, confirmed: 1000000, visited: 500000 },
    paidCount: 2, avgTicket: 750000,
    statusBar: { ...EMPTY_SUMMARY.statusBar, confirmed: 1, visited: 1, total: 2 },
  });
  render(<ReservationAdmin />);
  const filters = await screen.findByRole('region', { name: '예약 필터' });
  expect(within(filters).getByRole('button', { name: '전체 기간', pressed: true })).toBeTruthy();
  const revenue = await screen.findByRole('region', { name: '매출' });
  expect(within(revenue).getByText('1,500,000원')).toBeTruthy();
  expect(within(revenue).getByText('750,000원')).toBeTruthy();
  const status = screen.getByRole('region', { name: '예약 현황' });
  const table = await screen.findByRole('table');
  for (const section of [filters, revenue, status]) {
    expect(section.compareDocumentPosition(table) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  }
  const controls = within(screen.getByRole('group', { name: '예약 상태' }));
  expect(controls.getByRole('button', { name: '예약 확정 0' })).toBeTruthy();
  expect(controls.getByRole('button', { name: '금액 미입력 0' })).toBeTruthy();
  expect(controls.getByRole('button', { name: '응대 지연 0' })).toBeTruthy();
  expect(within(table).getAllByRole('columnheader').map(cell => cell.textContent))
    .toEqual(['NO', '닉네임', '고객명', '확인필요', '채널', '등록일시', '예약일시 / 방문일시', '상태', '매출', '처리']);
});

it('이번 달 방문일 통합으로 조회하고 등록일로 바꾸면 KST 오늘까지 조회한다', async () => {
  render(<ReservationAdmin />);
  expect(await screen.findByText('이 기간에 예약이 없습니다.')).toBeTruthy();
  expect(within(screen.getByRole('region', { name: '예약 현황' })).getAllByText('—')).toHaveLength(2);
  const all = { ...FILTER, from: '2000-01-01', to: '2099-12-31' };
  expect(get).toHaveBeenCalledWith('/api/reservations/summary', all);
  fireEvent.click(screen.getByRole('button', { name: '예약 확정 0' }));
  await waitFor(() => expect(send).toHaveBeenLastCalledWith('POST', '/api/reservations/list',
    expect.objectContaining({ ...all, tab: 'confirmed' })));
  fireEvent.click(screen.getByRole('button', { name: '전체 0' }));
  fireEvent.click(screen.getByRole('button', { name: '이번 달' }));
  expect(screen.getByText(/오늘 이후 포함/)).toBeTruthy();
  expect(get).toHaveBeenCalledWith('/api/reservations/summary', FILTER);
  expect(send).toHaveBeenCalledWith('POST', '/api/reservations/list', expect.objectContaining({ ...FILTER, tab: 'all', page: 1 }));

  fireEvent.click(screen.getByRole('button', { name: '등록일' }));
  await waitFor(() => expect(get).toHaveBeenLastCalledWith('/api/reservations/summary', {
    ...FILTER, to: '2026-12-17', basis: 'registered',
  }));
  expect(screen.queryByText(/오늘 이후 포함/)).toBeNull();
});

it('직접 지정은 입력하는 동안 조회를 유지하고 폼 제출 때 역순과 종료 한계를 정리한다', async () => {
  get.mockImplementation(async (path) => (path === '/api/me' ? ME : { ...EMPTY_SUMMARY, maxBookingDate: '2027-02-03' }) as never);
  render(<ReservationAdmin />);
  await screen.findByText('이 기간에 예약이 없습니다.');
  fireEvent.click(screen.getByRole('button', { name: '직접 지정' }));
  const form = screen.getByRole('form', { name: '직접 지정 기간' });
  const start = within(form).getByLabelText('시작일');
  const end = within(form).getByLabelText('종료일');
  expect(end.getAttribute('max')).toBe('2027-02-03');

  const count = get.mock.calls.length;
  fireEvent.change(start, { target: { value: '2027-02-09' } });
  fireEvent.change(end, { target: { value: '2026-12-10' } });
  expect(get).toHaveBeenCalledTimes(count);
  fireEvent.submit(form);
  await waitFor(() => expect(get).toHaveBeenLastCalledWith('/api/reservations/summary', {
    ...FILTER, from: '2026-12-10', to: '2027-02-03',
  }));
});

it('요약 오류는 다시 시도할 수 있고 이전 선택의 늦은 응답을 버린다', async () => {
  let finishOld!: (summary: ReservationAdminSummary) => void;
  const old = new Promise<ReservationAdminSummary>((resolve) => { finishOld = resolve; });
  let failOnce = true;
  get.mockImplementation(async (path, query) => {
    if (path === '/api/me') return ME as never;
    if (query?.channel === 'all') return old as never;
    if (failOnce) {
      failOnce = false;
      throw new ApiError('FORBIDDEN', 403, '');
    }
    return EMPTY_SUMMARY as never;
  });
  render(<ReservationAdmin />);
  fireEvent.click(await screen.findByRole('button', { name: '왓츠앱' }));
  expect((await screen.findByRole('alert')).textContent).toContain('접근할 권한이 없습니다');
  fireEvent.click(screen.getByRole('button', { name: '다시 시도' }));
  await screen.findByText('이 기간에 예약이 없습니다.');
  await act(async () => finishOld({ ...EMPTY_SUMMARY, lateCount: 99 }));
  expect(screen.queryByText('99건')).toBeNull();
});

it('20건 다음에는 21번째를 표시하고 상태·검색·채널 변경은 목록을 첫쪽으로 돌린다', async () => {
  const first = Array.from({ length: 20 }, (_, index) => ({ ...ROW, id: rid(index + 5), name: `고객 ${index + 1}` }));
  send.mockImplementation(async (_method, _path, body) => {
    const query = body as { page: number; q?: string; tab: string; channel: string };
    const unfiltered = !query.q && query.tab === 'all' && query.channel === 'all';
    return {
      ...EMPTY_LIST,
      ...(unfiltered ? { total: 21, page: query.page, rows: query.page === 1 ? first : [ROW] } : {}),
      tabCounts: { ...EMPTY_LIST.tabCounts, all: unfiltered ? 21 : 1, reviewing: unfiltered ? 21 : 1 },
    } as never;
  });
  render(<ReservationAdmin />);
  await screen.findByText('전체 21건 · 방문일이 늦은 순', { exact: false });
  fireEvent.click(screen.getByRole('button', { name: '다음' }));
  const row = await screen.findByRole('button', { name: `${ROW.name} 상세` });
  row.focus();
  expect(document.activeElement).toBe(row);
  fireEvent.click(row, { detail: 0 });
  expect(row.getAttribute('aria-expanded')).toBe('true');
  expect(within(screen.getByRole('table')).getByText('0원')).toBeTruthy();

  fireEvent.click(screen.getByRole('button', { name: '검토중 21' }));
  await waitFor(() => expect(send).toHaveBeenLastCalledWith('POST', '/api/reservations/list',
    expect.objectContaining({ page: 1, tab: 'reviewing' })));
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: '  555  ' } });
  await waitFor(() => expect(send).toHaveBeenLastCalledWith('POST', '/api/reservations/list',
    expect.objectContaining({ page: 1, q: '555' })));
  expect(get.mock.calls.filter(([path]) => path === '/api/reservations/summary')).toHaveLength(1);
  fireEvent.click(screen.getByRole('button', { name: '왓츠앱' }));
  await waitFor(() => expect(send).toHaveBeenLastCalledWith('POST', '/api/reservations/list',
    expect.objectContaining({ page: 1, channel: 'wec', q: '555' })));
});

it('목록의 닉네임과 고객명을 누르면 상세를 열지 않고 복사한다', async () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
  send.mockResolvedValue({ ...EMPTY_LIST, total: 1, rows: [{ ...ROW, threadCustomerName: ' sarah_ig ' }],
    tabCounts: { ...EMPTY_LIST.tabCounts, all: 1 } });
  render(<ReservationAdmin />);
  const table = within(await screen.findByRole('table'));
  fireEvent.click(await table.findByRole('button', { name: 'sarah_ig 복사' }));
  expect(writeText).toHaveBeenLastCalledWith('sarah_ig');
  fireEvent.click(table.getByRole('button', { name: `${ROW.name} 복사` }));
  expect(writeText).toHaveBeenLastCalledWith(ROW.name);
  expect((await table.findAllByText('복사됨')).length).toBeGreaterThan(0);
  expect(table.getByRole('button', { name: `${ROW.name} 상세` }).getAttribute('aria-expanded')).toBe('false');
  expect(screen.queryByRole('dialog', { name: '예약 상세' })).toBeNull();
});

it('목록 밖의 예약을 등록일 범위에서 한 번 다시 찾고 해당 행을 선택한다', async () => {
  send.mockResolvedValueOnce({ ...EMPTY_LIST, focus: { found: false, registeredDate: '2026-11-10' } })
    .mockResolvedValueOnce({ ...EMPTY_LIST, page: 2, total: 21, rows: [ROW], focus: { found: true, registeredDate: '2026-11-10' } });
  render(<ReservationAdmin initialFocusId={ROW.id} />);
  const row = await screen.findByRole('button', { name: `${ROW.name} 상세` });
  expect(row.getAttribute('aria-expanded')).toBe('true');
  expect(screen.getByRole('button', { name: '2쪽' }).getAttribute('aria-current')).toBe('page');
  expect(send).toHaveBeenCalledTimes(2);
  expect(send).toHaveBeenLastCalledWith('POST', '/api/reservations/list', expect.objectContaining({
    focusId: ROW.id, from: '2026-11-10', to: '2026-12-17', basis: 'registered', tab: 'all', channel: 'all',
  }));
});

it('없는 예약을 열면 현재 목록을 표시하고 보정을 반복하지 않는다', async () => {
  send.mockResolvedValue({ ...EMPTY_LIST, total: 1, rows: [ROW], focus: { found: false, registeredDate: null } });
  render(<ReservationAdmin initialFocusId={rid(3)} />);
  expect(await screen.findByText(/예약을 찾을 수 없습니다/)).toBeTruthy();
  expect(screen.getByRole('button', { name: `${ROW.name} 상세` }).getAttribute('aria-expanded')).toBe('false');
  expect(send).toHaveBeenCalledTimes(1);
});

it.each([['not-a-uuid'], [[rid(1), rid(2)]]])('잘못된 focus나 중복 focus를 목록에 보내지 않는다 (%j)', async (focus) => {
  render(await ReservationsPage({ searchParams: Promise.resolve({ focus }) }));
  await screen.findByText(/조건에 맞는 예약이 없습니다/);
  expect(send).toHaveBeenCalledTimes(1);
  expect(send).toHaveBeenCalledWith('POST', '/api/reservations/list', expect.objectContaining({ focusId: undefined }));
});

it('요약과 목록이 함께 401이어도 공통 갱신과 원래 요청 재시도를 한 차례만 사용한다', async () => {
  const store = new Map<string, string>();
  const post = vi.fn(async () => true);
  const now = () => 20_000;
  const refresh = createRefresher({
    post, now, storage: () => ({ getItem: (key) => store.get(key) ?? null, setItem: (key, value) => store.set(key, value) }),
  });
  const fetch = vi.fn(async (url: string) => url === '/api/me'
    ? Response.json(ME) : Response.json({ error: { code: 'UNAUTHORIZED' } }, { status: 401 }));
  const goToLogin = vi.fn();
  const realApi = createApi({ fetch, refresh, goToLogin });
  get.mockImplementation(realApi.get);
  send.mockImplementation(realApi.send);

  const first = render(<ReservationAdmin />);
  await waitFor(() => expect(screen.getAllByRole('alert')).toHaveLength(2));
  expect(post).toHaveBeenCalledTimes(1);
  expect(goToLogin).toHaveBeenCalledTimes(2);

  first.unmount();
  render(<ReservationAdmin />);
  await waitFor(() => expect(screen.getAllByRole('alert')).toHaveLength(2));
  expect(post).toHaveBeenCalledTimes(1);
  expect(fetch.mock.calls.filter(([url]) => url.startsWith('/api/reservations/summary'))).toHaveLength(4);
  expect(fetch.mock.calls.filter(([url]) => url === '/api/reservations/list')).toHaveLength(4);
});

it.each([
  { status: 201, notice: '새 예약을 등록했습니다.', adjust: false },
  { status: 200, notice: '이미 저장된 예약입니다.', adjust: true },
])('웹 등록 응답 $status 에서 예약 상세를 열고, 저장 재시도에는 같은 번호를 보낸다', async ({ status, notice, adjust }) => {
  const save = vi.mocked(api.sendWithStatus);
  const initialRaw = '[Appointment Request]\n- Full name: Sarah Johnson';
  const correctedRaw = initialRaw + '\n- Nationality: USA';
  send.mockImplementation(async (_method, path, body) => {
    if (path === '/api/reservations/parse') {
      return { fields: FIELDS, flags: { phone: '전화번호를 확인하세요.' }, formLike: true, freeText: false, itemsDraft: [] } as never;
    }
    const query = body as { focusId?: string; basis: string };
    if (query.focusId !== ROW.id) return EMPTY_LIST as never;
    if (adjust && query.basis === 'booking') {
      return { ...EMPTY_LIST, focus: { found: false, registeredDate: ROW.registeredDate } } as never;
    }
    return {
      ...EMPTY_LIST, rows: [ROW], total: 1, focus: { found: true, registeredDate: ROW.registeredDate },
    } as never;
  });
  const ids = new Set<string>();
  save.mockImplementation(async (_method, _path, body) => {
    const { id } = body as { id: string };
    if (!ids.has(id)) {
      ids.add(id);
      throw new ApiError('NETWORK', 0, '서버에 연결하지 못했습니다.');
    }
    return { status, body: { reservation: ROW } } as never;
  });

  render(<ReservationAdmin />);
  fireEvent.click(await screen.findByRole('button', { name: '예약 등록 (폼 붙여넣기)' }));
  const panel = within(screen.getByRole('dialog', { name: '예약 등록' }));
  fireEvent.change(panel.getByLabelText('예약폼 원문'), { target: { value: initialRaw } });
  fireEvent.click(panel.getByRole('button', { name: '예약 파싱' }));
  expect(await panel.findByText('전화번호를 확인하세요.')).toBeTruthy();
  expect(send).toHaveBeenCalledWith('POST', '/api/reservations/parse', { source: 'web', text: initialRaw });

  expect(panel.getByRole('combobox', { name: '채널' })).toBeTruthy();
  const submit = panel.getByRole('button', { name: '검토중으로 등록' });
  fireEvent.click(submit);
  expect(panel.getByText('채널을 골라 주세요.', { exact: true })).toBeTruthy();
  expect(save).not.toHaveBeenCalled();
  await waitFor(() => expect(submit.hasAttribute('disabled')).toBe(false));
  fireEvent.change(panel.getByLabelText('채널'), { target: { value: 'wec' } });
  fireEvent.change(panel.getByLabelText('폼 원문 (고쳐 쓸 수 있음)'), { target: { value: correctedRaw } });
  fireEvent.change(panel.getByLabelText('영문 이름'), { target: { value: 'SARAH A JOHNSON' } });
  fireEvent.click(submit);
  expect((await panel.findByRole('alert')).textContent).toBe('서버에 연결하지 못했습니다.');
  expect((panel.getByLabelText('폼 원문 (고쳐 쓸 수 있음)') as HTMLTextAreaElement).value).toBe(correctedRaw);
  expect((panel.getByLabelText('영문 이름') as HTMLInputElement).value).toBe('SARAH A JOHNSON');

  fireEvent.click(submit);
  expect(await screen.findByText(notice)).toBeTruthy();
  const detail = within(await screen.findByRole('dialog', { name: '예약 상세' }));
  expect(await detail.findByRole('heading', { name: ROW.name })).toBeTruthy();
  expect(ids.size).toBe(1);
  expect(save).toHaveBeenCalledTimes(2);
  expect(save).toHaveBeenLastCalledWith('POST', '/api/reservations', expect.objectContaining({
    source: 'web', rawText: correctedRaw, channel: 'wec', name: 'SARAH A JOHNSON', items: [],
  }));
  expect(send).toHaveBeenLastCalledWith('POST', '/api/reservations/list', expect.objectContaining({
    focusId: ROW.id, basis: adjust ? 'registered' : 'booking',
  }));
});

it.each([
  [400, 'VALIDATION', '읽을 글을 확인하세요.', '읽을 글을 확인하세요.'],
  [429, 'RATE_LIMITED', '잠시 뒤 다시 읽으세요.', '잠시 뒤 다시 읽으세요.'],
  [503, 'AI_UNAVAILABLE', '사용할 수 없습니다.', '지금은 폼을 읽을 수 없습니다. 잠시 뒤 다시 시도하세요.'],
])('폼 읽기 응답 %s 에서는 원문을 유지한다', async (status, code, message, shown) => {
  send.mockImplementation(async (_method, path) => {
    if (path === '/api/reservations/parse') throw new ApiError(code, status, message);
    return EMPTY_LIST as never;
  });
  render(<ReservationAdmin />);
  fireEvent.click(await screen.findByRole('button', { name: '예약 등록 (폼 붙여넣기)' }));
  const raw = screen.getByLabelText('예약폼 원문') as HTMLTextAreaElement;
  fireEvent.change(raw, { target: { value: '예약 문의입니다.' } });
  fireEvent.click(screen.getByRole('button', { name: '예약 파싱' }));
  expect((await screen.findByRole('alert')).textContent).toBe(shown);
  expect(raw.value).toBe('예약 문의입니다.');
  expect(screen.queryByRole('button', { name: '검토중으로 등록' })).toBeNull();
});

it('두 명의 폼을 한 번에 읽고 수정한 공통 닉네임과 등록일시로 함께 등록한다', async () => {
  const { ReservationCreate } = await import('./reservation-create');
  const done = vi.fn();
  const names = ['Jamie', 'Sam'];
  const [first, second] = names.map(name => ({ fields: { ...FIELDS, name }, rawText: 'Name: ' + name, flags: {}, formLike: true }));
  send.mockResolvedValueOnce({ ...first, additional: [second] });
  const save = vi.mocked(api.sendWithStatus);
  save.mockResolvedValueOnce({ status: 201, body: { reservations: [ROW, { ...ROW, id: rid(3) }] } });
  render(<ReservationCreate today="2026-12-18" onCreated={done} onClose={vi.fn()} />);
  const change = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
  change('메신저 닉네임 (선택)', 'original');
  change('예약폼 원문', 'Name: Jamie\nName: Sam');
  fireEvent.click(screen.getByText('예약 파싱'));
  await screen.findByText('2. Sam');
  expect(send).toHaveBeenCalledExactlyOnceWith('POST', '/api/reservations/parse', { text: 'Name: Jamie\nName: Sam', source: 'web' });
  expect((screen.getByLabelText('메신저 닉네임 (선택)') as HTMLInputElement).value).toBe('original');
  change('메신저 닉네임 (선택)', 'corrected');
  change('등록일시 (한국 시간)', '2026-12-14T00:15');
  change('채널', 'wec');
  fireEvent.click(screen.getByText('2. Sam'));
  fireEvent.click(screen.getByText('2명 함께 등록'));
  await waitFor(() => expect(done).toHaveBeenCalledWith(ROW.id, 201, 2));
  expect(save).toHaveBeenCalledExactlyOnceWith('POST', '/api/reservations/batch', {
    reservations: names.map(name => expect.objectContaining({
      name, rawText: 'Name: ' + name, threadCustomerName: 'corrected', channel: 'wec',
      registeredAt: '2026-12-13T15:15:00.000Z',
    })),
  });
});

it('방문완료 목록에 예약일과 같은 방문일이면 한국 시간까지 표시한다', async () => {
  const row: Reservation = {
    ...ROW, status: 'visited', confirmedAt: '2027-10-27T01:00:00.000Z', visitDate: '2027-10-27', bookingDate: '2027-10-27',
  };
  send.mockResolvedValue({ ...EMPTY_LIST, rows: [row], total: 1 });
  render(<ReservationAdmin />);
  const table = within(await screen.findByRole('table'));
  expect(await table.findByText('2027-10-27 10:00')).toBeTruthy();
  expect(table.getByText('방문완료')).toBeTruthy();
});

it('매출 제목을 누르면 정렬 방향을 바꾸고 첫 페이지부터 조회한다', async () => {
  send.mockResolvedValue({ ...EMPTY_LIST, rows: [ROW], total: 21, page: 1 });
  render(<ReservationAdmin />);
  const table = within(await screen.findByRole('table'));
  fireEvent.click(screen.getByRole('button', { name: '다음' }));
  await waitFor(() => expect(send).toHaveBeenLastCalledWith('POST', '/api/reservations/list',
    expect.objectContaining({ page: 2 })));
  for (const direction of ['asc', 'desc']) {
    fireEvent.click(table.getByRole('button', { name: '매출' }));
    await waitFor(() => expect(send).toHaveBeenLastCalledWith('POST', '/api/reservations/list',
      expect.objectContaining({ page: 1, sort: { column: 'amount', direction } })));
    expect(table.getByRole('columnheader', { name: '매출' }).getAttribute('aria-sort')).toBe(direction + 'ending');
  }
});

it('확인 필요로 표시한 예약에만 목록에 뱃지를 표시한다', async () => {
  send.mockResolvedValue({ ...EMPTY_LIST, rows: [{ ...ROW, needsCheck: true }, { ...ROW, id: rid(3) }], total: 2 });
  render(<ReservationAdmin />);
  await screen.findAllByText('확인 필요');
  const [, flagged, plain] = within(screen.getByRole('table')).getAllByRole('row');
  expect(within(flagged).getAllByRole('cell')[3].textContent).toBe('확인 필요');
  expect(within(plain).getAllByRole('cell')[3].textContent).toBe('');
});

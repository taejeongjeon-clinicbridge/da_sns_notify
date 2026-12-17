import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getDb, type Db } from '@/db/client';
import { identityFrom, type Identity } from '@/lib/auth/identity';
import { log } from '@/lib/log';
import { appError } from '@/server/errors';
import { EMPTY_SEGMENT } from '@/server/http';
import { rid } from '@/test/reservation-sample';
import { POST } from './list/route';
import { GET } from './summary/route';

vi.mock('@/db/client', () => ({ getDb: vi.fn(), prepareDevReservations: vi.fn() }));
vi.mock('@/lib/auth/identity', () => ({ identityFrom: vi.fn() }));
vi.mock('@/lib/config', () => ({ loadAppConfig: () => ({ appOrigin: 'https://dashboard.example' }) }));
vi.mock('@/lib/log', () => ({
  log: { info: vi.fn(), error: vi.fn(), debugError: vi.fn() },
}));

const ORIGIN = 'https://dashboard.example';
const API = `${ORIGIN}/api/reservations`;
const FILTER = { from: '2026-12-01', to: '2026-12-31', basis: 'registered', channel: 'all' };
const DEFAULT_LIST = { ...FILTER, tab: 'all' };
const COUNSELOR: Identity = {
  userId: rid(50), sub: 'test-counselor', email: 'counselor@example.com', name: null,
  role: 'counselor', via: 'cookie',
};

const stored = {
  id: rid(1),
  name: 'Sarah Kim',
  phone: '+1 415 555 0132',
  phone_digits: '14155550132',
  source: 'web',
  channel: 'instagram_direct',
  status: 'confirmed',
  asset_id: null,
  thread_id: null,
  thread_customer_name: null,
  nationality: '',
  birth_date: null,
  gender: 'unknown',
  consult_required: 'unknown',
  interpreter_required: 'unknown',
  concerns: '',
  registered_at: new Date('2026-12-10T04:00:00.000Z'),
  registered_date: '2026-12-10',
  confirmed_at: new Date('2026-12-20T02:00:00.000Z'),
  visit_date: '2026-12-20',
  cancel_reason: null,
  preferred1_date: null,
  preferred1_at: null,
  preferred1_raw: '',
  preferred2_date: null,
  preferred2_at: null,
  preferred2_raw: '',
  preferred3_date: null,
  preferred3_at: null,
  preferred3_raw: '',
  referral_category: 'unknown',
  referral_raw: '',
  memo: '',
  raw_text: '',
  auto_visited: false,
  ever_confirmed: true,
  ever_visited: false,
  items: [],
  amount: 100_000,
  created_by: COUNSELOR.userId,
  creator_name: null,
  updated_at: new Date('2026-12-10T04:00:00.000Z'),
};
const newer = {
  ...stored, id: rid(2), name: 'Sarah Lee', phone: '', phone_digits: '',
  registered_at: new Date('2026-12-11T04:00:00.000Z'), registered_date: '2026-12-11',
};

function list(body: object = DEFAULT_LIST, origin = ORIGIN): Promise<Response> {
  return POST(new Request(`${API}/list`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: origin },
    body: JSON.stringify(body),
  }), EMPTY_SEGMENT);
}

function summary(params = FILTER): Promise<Response> {
  return GET(new Request(`${API}/summary?${new URLSearchParams(params)}`), EMPTY_SEGMENT);
}

// 저장소의 실제 변환을 쓰되, SQL 대신 저장된 두 행을 돌려준다.
function stubReads(rows: (typeof stored)[] = [stored, newer]) {
  const select = vi.fn(() => ({ execute: async () => rows }));
  const where = vi.fn((_column: string, _operator: string, ids: readonly string[]) => ({
    execute: async () => rows.filter((row) => ids.includes(row.id)),
  }));
  const trx = {
    selectFrom: vi.fn((table: string) => table === 'reservations' ? { select } : {
      innerJoin: () => ({ selectAll: () => ({ select: () => ({ where }) }) }),
    }),
  } as unknown as Db;
  const setIsolationLevel = vi.fn(() => ({
    execute: async (read: (db: Db) => Promise<unknown>) => read(trx),
  }));
  vi.mocked(getDb).mockReturnValue({
    selectFrom: trx.selectFrom,
    transaction: () => ({ setIsolationLevel }),
  } as unknown as Db);
  return { select, where, setIsolationLevel };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(identityFrom).mockResolvedValue(COUNSELOR);
  stubReads();
});

describe('예약 관리 요청', () => {
  it.each(['UNAUTHENTICATED', 'FORBIDDEN'] as const)('%s이면 저장소를 읽지 않는다', async (code) => {
    vi.mocked(identityFrom).mockRejectedValue(appError(code));
    const status = code === 'UNAUTHENTICATED' ? 401 : 403;
    expect((await list()).status).toBe(status);
    expect((await summary()).status).toBe(status);
    expect(getDb).not.toHaveBeenCalled();
  });

  it('쿠키로 보낸 목록 요청의 출처가 다르면 403을 돌려준다', async () => {
    expect((await list(DEFAULT_LIST, 'https://other.example')).status).toBe(403);
    expect(getDb).not.toHaveBeenCalled();
  });

  it.each([
    ['from', '2026-02-30'],
    ['to', '2026-11-30'],
    ['basis', 'created'],
    ['channel', 'other'],
    ['tab', 'unknown'],
    ['page', 0],
    ['page', 1.5],
    ['page', '2'],
    ['focusId', 'wrong-id'],
    ['q', '가'.repeat(201)],
  ] as const)('목록의 잘못된 %s 값에 400을 돌려준다', async (field, value) => {
    const response = await list({ ...DEFAULT_LIST, [field]: value });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: { code: 'VALIDATION', fields: { [field]: expect.any(String) } } });
    expect(getDb).not.toHaveBeenCalled();
  });

  it('POST 본문의 이름을 검색하고 두 번째 조회 결과를 요청 ID 순서로 돌려준다', async () => {
    const { where, setIsolationLevel } = stubReads();
    const response = await list({ ...DEFAULT_LIST, to: '2026-12-02', q: '  sArAh  ' });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      rows: [{ id: newer.id }, { id: stored.id }],
      total: 2, page: 1, pageSize: 20, tabCounts: { all: 2, confirmed: 2 }, focus: null,
    });
    expect(setIsolationLevel).toHaveBeenCalledWith('repeatable read');
    expect(where).toHaveBeenCalledWith('r.id', 'in', [newer.id, stored.id]);
    expect(JSON.stringify(vi.mocked(log.info).mock.calls)).not.toContain('sArAh');
  });

  it('POST 본문의 전화번호 일부로 찾고 검색어를 로그에 흘리지 않는다', async () => {
    const response = await list({ ...DEFAULT_LIST, q: '555-0132' });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ rows: [{ id: stored.id }], total: 1 });
    expect(JSON.stringify(vi.mocked(log.info).mock.calls)).not.toContain('555-0132');
  });

  it('빈 목록은 1쪽으로 맞추고 두 번째 조회를 생략한다', async () => {
    const { where } = stubReads([]);
    const response = await list({ ...DEFAULT_LIST, page: 10 });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      rows: [], total: 0, page: 1, pageSize: 20,
      tabCounts: { all: 0, reviewing: 0, confirmed: 0, visited: 0, cancelled: 0, no_amount: 0, late: 0 },
      focus: null,
    });
    expect(where).not.toHaveBeenCalled();
  });

  it('요약은 날짜·기준·채널만 받고 목록 조건을 거절한다', async () => {
    const { where } = stubReads();
    const response = await summary();
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      maxBookingDate: '2026-12-20',
      revenue: { total: 200_000, confirmed: 200_000, visited: 0 },
      paidCount: 2, statusBar: { total: 2 },
    });
    expect(where).not.toHaveBeenCalled();
    const withListFields = { ...FILTER, q: 'Sarah', tab: 'late', page: '1', focusId: stored.id };
    expect((await summary(withListFields)).status).toBe(400);
    expect((await summary({ ...FILTER, to: '2026-11-30' })).status).toBe(400);
  });
});

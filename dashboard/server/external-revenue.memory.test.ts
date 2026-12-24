import { Kysely } from 'kysely';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryDialect } from '@/db/memory-dialect';
import { openMemoryDb } from '@/db/open-memory-db';
import { upsertUserBySub } from '@/db/repos/users';
import type { Database } from '@/db/types';
import { kstWallToInstant } from '@/domain/kst';
import { summarize, type AdminFilter, type AdminRow } from '@/domain/reservation-admin';
import { analyticsQuerySchema } from '@/domain/schemas/analytics';
import { ConfigError, loadRevenueApiKey } from '@/lib/config';
import { createExternalRevenueRoute } from './external-revenue';
import { analyticsHandler } from './handlers/analytics';
import { EMPTY_SEGMENT, publicRoute } from './http';

const KEY = 'r'.repeat(40);
const now = new Date('2026-12-16T05:00:00Z');
let db: Kysely<Database>;
let userId: string;

beforeEach(async () => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
  db = new Kysely<Database>({ dialect: new MemoryDialect({ pglite: openMemoryDb }) });
  ({ id: userId } = await upsertUserBySub(db, {
    authSub: 'test', email: 'test@example.com', name: null, role: 'counselor', now,
  }));
});
afterEach(async () => {
  vi.restoreAllMocks();
  await db.destroy();
});

function get(query = '', authorization: string | null = `Bearer ${KEY}`, apiKey = () => KEY, getDb = () => db) {
  const handle = publicRoute(createExternalRevenueRoute({ apiKey, getDb, now: () => now }));
  return handle(new Request(`http://localhost:3000/api/external/revenue${query}`, {
    headers: authorization === null ? {} : { authorization },
  }), EMPTY_SEGMENT);
}

async function add(
  registered: string, visit: string, amount: number | null,
  channel: 'wec' | 'instagram_direct' = 'wec', status: 'visited' | 'confirmed' = 'visited',
) {
  const items = amount === null ? []
    : [{ name: '피코토닝', qty: 1, unitPrice: amount, custom: false, eventMonth: null, priceItemId: null }];
  await db.insertInto('reservations').values({
    source: 'web', channel, name: '응답에 없는 고객 이름', created_by: userId, status,
    cancel_reason: null, registered_date: registered, registered_at: kstWallToInstant(`${registered}T10:00`),
    visit_date: visit, confirmed_at: kstWallToInstant(`${visit}T10:00`), amount, items: JSON.stringify(items), ever_confirmed: true, ever_visited: status === 'visited',
  }).execute();
}

describe('외부 매출 API', () => {
  it('키는 32자부터 받는다', () => {
    expect(loadRevenueApiKey({ REVENUE_API_KEY: 'r'.repeat(32) })).toBe('r'.repeat(32));
    for (const REVENUE_API_KEY of [undefined, '', 'r'.repeat(31)]) {
      expect(() => loadRevenueApiKey({ REVENUE_API_KEY })).toThrow(ConfigError);
    }
  });

  it('키가 없거나 틀리거나 설정되지 않으면 DB에 닿기 전에 거절한다', async () => {
    const getDb = vi.fn(() => { throw new Error('DB 호출 금지'); });
    const responses = [
      await get('', null, undefined, getDb),
      await get('', 'Bearer wrong', undefined, getDb),
      await get('', KEY, undefined, getDb),
      await get(`?key=${KEY}`, null, undefined, getDb),
      await get('', 'Bearer ', () => loadRevenueApiKey({}), getDb),
    ];
    for (const res of responses) {
      expect(res.status).toBe(401);
      expect(await res.json()).toMatchObject({ error: { code: 'UNAUTHENTICATED' } });
    }
    expect(getDb).not.toHaveBeenCalled();
  });

  it('등록일 기준 방문완료와 확정 금액의 합이 예약 관리 화면의 매출과 같다', async () => {
    await add('2026-12-02', '2026-12-03', 150_000);
    await add('2026-12-02', '2027-01-05', 900_000, 'wec', 'confirmed');
    await add('2026-12-03', '2026-12-20', 200_000, 'instagram_direct', 'confirmed');
    await add('2026-12-03', '2026-12-20', null, 'wec', 'confirmed');
    await add('2026-11-20', '2026-12-05', 700_000, 'wec', 'confirmed');
    const range = { from: '2026-12-01', to: '2026-12-16' };
    const total = async (query = '') => (await (await get(`?${new URLSearchParams(range)}&basis=registered${query}`)).json()).total;
    const rows = await db.selectFrom('reservations').selectAll().execute();
    const screen = summarize(rows.map((row) => ({
      channel: row.channel, status: row.status, registeredDate: row.registered_date, amount: row.amount,
      visitDate: row.visit_date, confirmedAt: row.confirmed_at, cancelReason: row.cancel_reason, items: [],
    }) as unknown as AdminRow), { ...range, basis: 'registered', channel: 'all' } as AdminFilter, '2026-12-16');

    const all = await total();
    expect(all).toMatchObject({ revenue: 150_000, visited: 1, confirmedRevenue: 1_100_000, confirmed: 3 });
    expect(all.revenue + all.confirmedRevenue).toBe(screen.revenue.total);
    expect(await total('&channel=instagram_direct')).toMatchObject({ revenue: 0, confirmedRevenue: 200_000, confirmed: 1 });
  });

  it('방문완료 매출만 날짜별로 더하고 고객 이름은 내보내지 않는다', async () => {
    await add('2026-11-20', '2026-12-01', 300_000);
    await add('2026-12-02', '2026-12-03', 150_000, 'instagram_direct');
    await add('2026-12-02', '2026-12-03', null);
    await add('2026-12-02', '2026-12-04', 900_000, 'wec', 'confirmed');
    await add('2026-11-20', '2026-11-30', 700_000);

    const res = await get();
    const raw = await res.text();
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(raw).not.toContain('응답에 없는');
    const body = JSON.parse(raw);
    expect(body).toMatchObject({
      from: '2026-12-01', to: '2026-12-16', basis: 'visit', channel: 'all', currency: 'KRW',
      total: { revenue: 450_000, visited: 3, confirmedRevenue: 900_000, confirmed: 1, averageTicket: 225_000, visitsWithoutAmount: 1 },
    });
    expect(body.daily).toHaveLength(16);
    expect(body.daily[2]).toEqual({ date: '2026-12-03', revenue: 150_000, visited: 2, visitsWithoutAmount: 1 });
    expect((await (await get('?channel=instagram_direct')).json()).total.revenue).toBe(150_000);
  });

  it.each(['visit', 'registered'] as const)('%s 기준 합계가 분석 화면과 같다', async (basis) => {
    await add('2026-11-20', '2026-12-01', 300_000);
    await add('2026-12-02', '2026-12-03', 150_000);
    const range = { from: '2026-12-01', to: '2026-12-10', basis };
    const identity = { userId, role: 'counselor', sub: 'test', email: 'test@example.com', name: null, via: 'bearer' } as const;
    const screen = await analyticsHandler({ db, now, identity }, analyticsQuerySchema.parse({ preset: 'custom', ...range }));
    const body = await (await get(`?${new URLSearchParams(range)}`)).json();
    expect(String(body.total.revenue)).toBe(screen.cards.revenue);
    expect(body.total.revenue).toBeGreaterThan(0);
  });

  it.each([
    '?from=2026-12-01', '?to=2026-12-01', '?from=2026-12-02&to=2026-12-01',
    '?from=2025-01-01&to=2026-12-01', '?from=2026-02-30&to=2026-03-01', '?basis=other', '?unknown=1',
  ])('잘못된 조건 %s 은 400이다', async (query) => {
    const res = await get(query);
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ error: { code: 'VALIDATION' } });
  });
});

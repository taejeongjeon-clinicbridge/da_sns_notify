import { Kysely } from 'kysely';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryDialect } from '@/db/memory-dialect';
import { openMemoryDb } from '@/db/open-memory-db';
import * as inbound from '@/db/repos/inbound';
import * as repository from '@/db/repos/analytics';
import { upsertUserBySub } from '@/db/repos/users';
import type { Database } from '@/db/types';
import { addDays, kstWallToInstant } from '@/domain/kst';
import type { AnalyticsResponse } from '@/domain/metrics';
import { previousPeriod } from '@/domain/period';
import { analyticsQuerySchema } from '@/domain/schemas/analytics';
import { createLogger } from '@/lib/log';
import { appError } from '@/server/errors';
import { analyticsHandler } from '@/server/handlers/analytics';
import { createRouteKit, EMPTY_SEGMENT } from '@/server/http';

const now = new Date('2026-12-16T05:00:00Z');
const logger = createLogger(() => {}, () => now, { NODE_ENV: 'production' });
let db: Kysely<Database>;
let userId: string;

beforeEach(async () => {
  db = new Kysely<Database>({ dialect: new MemoryDialect({ pglite: openMemoryDb }) });
  ({ id: userId } = await upsertUserBySub(db, {
    authSub: 'test', email: 'test@example.com', name: null, role: 'counselor', now,
  }));
});

afterEach(async () => {
  vi.restoreAllMocks();
  await db.destroy();
});

function get(query: string, role: 'counselor' | 'admin' | null = 'counselor') {
  const { route } = createRouteKit({
    identityFrom: async () => {
      if (!role) throw appError('UNAUTHENTICATED');
      return { userId, role, sub: 'test', email: 'test@example.com', name: null, via: 'bearer' };
    },
    getDb: () => db,
    now: () => now,
    logger,
  });
  const handle = route('counselor', analyticsQuerySchema, analyticsHandler);
  return handle(new Request(`http://localhost:3000/api/analytics${query}`), EMPTY_SEGMENT);
}

function custom(from: string, to: string) {
  return `?preset=custom&from=${from}&to=${to}&basis=visit`;
}

async function addReservation(registered: string, visit: string, amount = 300_000) {
  const items = [{ name: '피코토닝', qty: 1, unitPrice: amount, custom: false, eventMonth: null, priceItemId: null }];
  await db.insertInto('reservations').values({
    source: 'web', channel: 'wec', name: '응답에 없는 고객 이름', created_by: userId, status: 'visited',
    cancel_reason: null, registered_date: registered, registered_at: kstWallToInstant(`${registered}T10:00`),
    visit_date: visit, amount, items: JSON.stringify(items), ever_confirmed: true, ever_visited: true,
  }).execute();
}

async function heartbeat(dateAndTime: string) {
  await inbound.saveBeat(db, {
    assetId: 'test', reportedBy: userId, igOpen: true, waOpen: true,
    receivedAt: kstWallToInstant(dateAndTime),
  });
}

describe('GET /api/analytics 메모리 단위 시험', () => {
  it('상담사와 관리자에게 열리고 입력 오류와 미인증에도 no-store를 적용한다', async () => {
    const invalid = get('?preset=custom&from=2026-02-30');
    for (const [response, status] of [
      [await get(''), 200],
      [await get('', 'admin'), 200],
      [await get('', null), 401],
      [await invalid, 400],
    ] as const) {
      expect(response.status).toBe(status);
      expect(response.headers.get('cache-control')).toBe('no-store');
      if (status === 400) {
        expect(await response.json()).toMatchObject({
          error: { code: 'VALIDATION', fields: { from: expect.any(String) } },
        });
      }
    }
  });

  it('이전 기간의 여유 신호와 다른 채널은 제외하고, 실제 전기 방문완료를 비교한다', async () => {
    const range = custom('2026-12-15', '2026-12-16');
    await heartbeat('2026-12-12T23:58');
    await heartbeat('2026-12-15T00:02');
    await inbound.saveUnnamed(db, {
      clientId: '11111111-1111-4111-8111-111111111111', kstDate: '2026-12-14',
      assetId: 'test', channel: 'instagram_direct', count: 1,
      at: kstWallToInstant('2026-12-14T10:00'), reportedBy: userId,
    });
    const empty = (await (await get(`${range}&channel=wec`)).json()) as AnalyticsResponse;
    expect(empty.previousRange).toBeNull();
    expect(empty.cards).toMatchObject({ inbound: 0, visited: 0, revenue: '0' });
    await addReservation('2026-12-12', '2026-12-14', 0);
    const prior = (await (await get(`${range}&channel=wec`)).json()) as AnalyticsResponse;
    expect(prior.previousRange).toEqual({ from: '2026-12-13', to: '2026-12-14', dayCount: 2 });
    expect(prior.deltas.visited).toMatchObject({ value: -100, previousValue: 1 });
    expect(prior.deltas.revenue).toBeNull();
  });

  it.each([
    ['2000-01-01', '2001-01-03', false],
    ['2026-01-01', '2026-08-31', true],
  ] as const)('기간 %s~%s 전체에 대해 분할 경계의 예약과 자정 신호를 한 번씩 더한다', async (from, to, withPrevious) => {
    const readFrom = withPrevious ? previousPeriod('custom', { from, to }).from : from;
    const boundary = addDays(readFrom, 366);
    const before = addDays(boundary, -1);
    await addReservation(before, boundary);
    await heartbeat(`${before}T23:55`);
    await heartbeat(`${boundary}T00:00`);
    await heartbeat(`${boundary}T00:05`);
    await db.insertInto('inbound_named').values({
      kst_date: boundary, asset_id: 'test', channel: 'wec', sender_name: '응답에 없는 문의 이름',
      first_detected_at: kstWallToInstant(`${boundary}T00:00`), reported_by: userId,
    }).execute();
    const response = await get(custom(from, to));
    const raw = await response.text();
    expect(response.status).toBe(200);
    expect(raw).not.toContain('응답에 없는');
    const result = JSON.parse(raw) as AnalyticsResponse;
    expect(result.cards).toMatchObject({ inbound: 1, registered: 1, visited: 1, revenue: '300000' });
    expect(result.series.inbound.reduce((sum, bucket) => sum + bucket.whatsapp, 0)).toBe(result.cards.inbound);
    expect(result.series.performance.reduce((sum, bucket) => sum + bucket.visited, 0)).toBe(result.cards.visited);
    expect(result.series.performance.reduce((sum, bucket) => sum + BigInt(bucket.revenue), 0n).toString())
      .toBe(result.cards.revenue);
    expect(result.table.reduce((sum, bucket) => sum + BigInt(bucket.revenue), 0n).toString()).toBe(result.cards.revenue);
    expect(result.table.find((bucket) => bucket.key === boundary)).toMatchObject({
      visited: 1, inbound: 1, detectedMinutes: 5,
    });
    expect(result.table.find((bucket) => bucket.key === before)).toMatchObject({ registered: 1, detectedMinutes: 5 });
    expect(result.table.find((bucket) => bucket.key === to)).toMatchObject({ inbound: 0, visited: 0, revenue: '0' });
  });

  it('질의를 순차 실행하며 실패 후 재시도는 전체 범위를 다시 읽는다', async () => {
    const original = repository.analyticsRows;
    const { namedCells, unnamedDays, beats } = inbound;
    const observed: string[] = [];
    let active = 0;
    let peak = 0;
    let fail = true;
    function observe<Args extends unknown[], Result>(fn: (...args: Args) => Promise<Result>) {
      return async (...args: Args) => {
        peak = Math.max(peak, ++active);
        try {
          await new Promise<void>((resolve) => setImmediate(resolve));
          return await fn(...args);
        } finally {
          active--;
        }
      };
    }
    vi.spyOn(repository, 'analyticsRows').mockImplementation(observe(async (connection, from, to) => {
      observed.push(from);
      if (fail && from === '2001-01-01') throw new Error('테스트 오류');
      return original(connection, from, to);
    }));
    vi.spyOn(inbound, 'namedCells').mockImplementation(observe(namedCells));
    vi.spyOn(inbound, 'unnamedDays').mockImplementation(observe(unnamedDays));
    vi.spyOn(inbound, 'beats').mockImplementation(observe(beats));
    const query = custom('2000-01-01', '2001-01-03');
    expect((await get(query)).status).toBe(500);
    fail = false;
    expect((await get(query)).status).toBe(200);
    expect(observed).toEqual(['2000-01-01', '2001-01-01', '2000-01-01', '2001-01-01']);
    expect(peak).toBe(1);
  });
});

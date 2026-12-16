import { randomUUID } from 'node:crypto';
import { sql } from 'kysely';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { beats, namedCells, saveBeat, saveNamed, saveUnnamed, unnamedDays } from '@/db/repos/inbound';
import type { Channel, InboundDay } from '@/domain/inbound';
import { kstDateOf, kstHourOf } from '@/domain/kst';
import { inboundDailyHandler } from '@/server/handlers/analytics';
import { EMPTY_SEGMENT, type Ctx, type RouteFn } from '@/server/http';
import { makeCtx } from '@/test/ctx';
import { setupLocalAuthEnv } from '@/test/local-auth';
import { getTestDb } from '@/test/setup-db';

const env = setupLocalAuthEnv();
let GET: RouteFn;
beforeAll(async () => {
  ({ GET } = await import('./route'));
});

/** 12월의 KST 시각. '15T00:01' 은 2026-12-15 00:01 이다. */
const kst = (dayAndTime: string): Date => new Date(`2026-12-${dayAndTime}:00+09:00`);

const NAMED: [string, Channel, string][] = [
  ['14T23:59', 'wec', 'a'],
  ['15T00:01', 'wec', 'a'],
  ['15T00:40', 'wec', 'b'],
  ['15T13:00', 'instagram_direct', 'a'],
  ['16T09:00', 'wec', 'a'],
];
const UNNAMED: [string, Channel, number][] = [
  ['15T10:00', 'wec', 3],
  ['15T11:00', 'wec', 4],
  ['16T11:00', 'instagram_direct', 2],
];
const BEATS = ['14T23:50', '15T00:02', '15T00:10', '16T12:00'];

let ctx: Ctx;
beforeEach(async () => {
  // 요청마다 console 로 나가는 로그를 막는다.
  for (const method of ['log', 'warn', 'error'] as const) vi.spyOn(console, method).mockImplementation(() => {});

  ctx = await makeCtx();
  const common = { assetId: '1', reportedBy: ctx.identity.userId };
  for (const [time, channel, name] of NAMED) {
    const at = kst(time);
    await saveNamed(ctx.db, { ...common, kstDate: kstDateOf(at), channel, name, at });
  }
  for (const [time, channel, count] of UNNAMED) {
    const at = kst(time);
    await saveUnnamed(ctx.db, { ...common, clientId: randomUUID(), kstDate: kstDateOf(at), channel, count, at });
  }
  for (const time of BEATS) {
    await saveBeat(ctx.db, { ...common, receivedAt: kst(time), igOpen: true, waOpen: true });
  }
});
afterEach(() => {
  vi.restoreAllMocks();
});

const day = (date: string, o: Partial<InboundDay> = {}): InboundDay => ({
  date,
  instagram: 0,
  whatsapp: 0,
  unnamedInstagram: 0,
  unnamedWhatsapp: 0,
  detectedMinutes: 0,
  ...o,
});

const call = (query: string, headers: Record<string, string> = {}): Promise<Response> =>
  GET(new Request(`http://localhost:3000/api/analytics/inbound-daily${query}`, { headers }), EMPTY_SEGMENT);
const auth = () => ({ authorization: `Bearer ${env.tokensFor({ audience: 'local-ext' }).idToken}` });

describe('GET /api/analytics/inbound-daily', () => {
  it('2. 시와 건수를 숫자로 읽고, 양 끝 날짜만 넣고, 시는 DB 의 시간대와 상관없이 KST 다', async () => {
    const db = getTestDb();
    expect(await namedCells(db, '2026-12-15', '2026-12-16')).toEqual([
      { date: '2026-12-15', hour: 0, channel: 'wec', count: 2 },
      { date: '2026-12-15', hour: 13, channel: 'instagram_direct', count: 1 },
      { date: '2026-12-16', hour: 9, channel: 'wec', count: 1 },
    ]);
    expect(await unnamedDays(db, '2026-12-15', '2026-12-16')).toEqual([
      { date: '2026-12-15', channel: 'wec', count: 7 },
      { date: '2026-12-16', channel: 'instagram_direct', count: 2 },
    ]);
    expect(await beats(db, { from: kst('15T00:02'), to: kst('15T00:10') })).toEqual([kst('15T00:02'), kst('15T00:10')]);

    const all = await namedCells(db, '2026-12-14', '2026-12-16');
    expect(new Set(all.map((cell) => cell.hour))).toEqual(new Set(NAMED.map(([time]) => kstHourOf(kst(time)))));

    expect(await namedCells(db, '2026-12-14', '2026-12-14')).toEqual([
      { date: '2026-12-14', hour: 23, channel: 'wec', count: 1 },
    ]);
    expect(await unnamedDays(db, '2026-12-15', '2026-12-15')).toEqual([
      { date: '2026-12-15', channel: 'wec', count: 7 },
    ]);

    // 개발 PC 의 Postgres 는 Asia/Seoul 이라, 시간대를 바꾸지 않으면 변환을 빠뜨려도 통과한다.
    await db.connection().execute(async (c) => {
      await sql`set time zone 'UTC'`.execute(c);
      try {
        expect((await namedCells(c, '2026-12-15', '2026-12-16')).map((cell) => cell.hour)).toEqual([0, 13, 9]);
      } finally {
        await sql`reset time zone`.execute(c);
      }
    });
  });

  it('3. 날짜마다 채널별 인입·이름 미확인·감지 시간을 주고, 채널을 골라도 감지 시간은 그대로다', async () => {
    expect(await inboundDailyHandler(ctx, { from: '2026-12-14', to: '2026-12-17', channel: 'all' })).toEqual({
      days: [
        day('2026-12-14', { whatsapp: 1, detectedMinutes: 10 }),
        day('2026-12-15', { instagram: 1, whatsapp: 2, unnamedWhatsapp: 7, detectedMinutes: 10 }),
        day('2026-12-16', { whatsapp: 1, unnamedInstagram: 2 }),
        day('2026-12-17'),
      ],
    });

    expect(
      await inboundDailyHandler(ctx, { from: '2026-12-15', to: '2026-12-15', channel: 'instagram_direct' }),
    ).toEqual({ days: [day('2026-12-15', { instagram: 1, detectedMinutes: 10 })] });
  });

  it('4. 바른 기간은 200, 틀린 쿼리는 400, 토큰이 없으면 401 이다', async () => {
    const ok = await call('?from=2026-12-15&to=2026-12-16', auth());
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({
      days: [
        day('2026-12-15', { instagram: 1, whatsapp: 2, unnamedWhatsapp: 7, detectedMinutes: 10 }),
        day('2026-12-16', { whatsapp: 1, unnamedInstagram: 2 }),
      ],
    });

    const DATE = '날짜는 YYYY-MM-DD 로 적습니다.';
    const bad: [string, Record<string, unknown>][] = [
      ['', { from: DATE, to: DATE }],
      ['?from=bad&to=2026-12-16', { from: DATE }],
      ['?from=2026-02-30&to=2026-03-01', { from: DATE }],
      ['?from=2026-12-16&to=2026-12-15', { to: '끝 날짜가 시작 날짜보다 앞입니다.' }],
      ['?from=9999-06-01&to=9999-06-02', { from: DATE, to: DATE }],
      ['?from=1999-12-31&to=2000-01-01', { from: DATE }],
      ['?from=2099-12-31&to=2100-01-01', { to: DATE }],
      ['?from=2026-01-01&to=2027-01-02', { to: '기간은 366일까지 고를 수 있습니다.' }],
      ['?from=2026-12-15&to=2026-12-16&channel=messenger', { channel: expect.any(String) }],
      ['?from=2026-12-15&to=2026-12-16&x=1', { _: expect.any(String) }],
    ];
    for (const [query, fields] of bad) {
      const res = await call(query, auth());
      expect(res.status, query).toBe(400);
      expect(((await res.json()) as { error: unknown }).error, query).toMatchObject({ code: 'VALIDATION', fields });
    }
    // 양 끝을 넣어 366일까지는 받는다.
    const longest = await call('?from=2026-01-01&to=2027-01-01', auth());
    expect(longest.status).toBe(200);
    expect(((await longest.json()) as { days: unknown[] }).days).toHaveLength(366);

    expect((await call('?from=2026-12-15&to=2026-12-16')).status).toBe(401);
  });
});

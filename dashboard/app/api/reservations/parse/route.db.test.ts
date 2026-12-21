import { sql } from 'kysely';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { insertPriceItem } from '@/db/repos/price-items';
import { parseFormSchema } from '@/domain/schemas/reservation';
import { fakeFormParser } from '@/lib/ai/fake';
import type { FormParser } from '@/lib/ai/form-parser';
import { createParseHandler } from '@/server/handlers/reservation-parse';
import { createRouteKit, EMPTY_SEGMENT, type Ctx, type RouteFn } from '@/server/http';
import { makeCtx } from '@/test/ctx';
import { openRaceDb, raceBehindLock } from '@/test/db-race';
import { FORMS } from '@/test/fixtures/forms';
import { setupLocalAuthEnv } from '@/test/local-auth';
import { getTestDb } from '@/test/setup-db';

const env = setupLocalAuthEnv();
const { text, raw } = FORMS[0]!;
const input = { text, source: 'inbox_bubble' } as const;
const privateText = /SARAH|JOHNSON|USA|95\/03|1995|555|acne/i;

let POST: RouteFn;
let ctx: Ctx;
beforeAll(async () => {
  vi.stubEnv('AI_PROVIDER', 'fake');
  ({ POST } = await import('./route'));
});

function captureConsole() {
  return {
    log: vi.spyOn(console, 'log').mockImplementation(() => {}),
    warn: vi.spyOn(console, 'warn').mockImplementation(() => {}),
    error: vi.spyOn(console, 'error').mockImplementation(() => {}),
  };
}

let captured: ReturnType<typeof captureConsole>;
beforeEach(async () => {
  captured = captureConsole();
  ctx = await makeCtx();
});

afterEach(() => {
  vi.restoreAllMocks();
});

function request(body = input.text, headers?: Record<string, string>): Request {
  return new Request('http://localhost:3000/api/reservations/parse', {
    method: 'POST',
    headers,
    body: JSON.stringify({ ...input, text: body }),
  });
}

function calls() {
  return getTestDb().selectFrom('ai_parse_calls').select(['user_id', 'source', 'ok', 'char_count']).execute();
}

async function seedCalls(count: number, secondsAgo: number, userId = ctx.identity.userId): Promise<void> {
  const at = new Date(ctx.now.getTime() - secondsAgo * 1000);
  await ctx.db.insertInto('ai_parse_calls').values(Array.from({ length: count }, () => ({
    user_id: userId, at, source: 'web', ok: false, char_count: 1,
  }))).execute();
}

describe('POST /api/reservations/parse', () => {
  it('1. 가짜 파서로 읽되 원문은 로그에 남기지 않고 공백은 세지 않는다', async () => {
    const headers = { authorization: `Bearer ${env.tokensFor({ audience: 'local-ext' }).idToken}` };
    const response = await POST(request(text, headers), EMPTY_SEGMENT);
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(Object.keys(body).sort()).toEqual(['fields', 'flags', 'formLike', 'freeText', 'itemsDraft']);
    expect(body.fields.birthDate).toBe('1995-03-14');
    expect(body.itemsDraft).toEqual([]);
    const recorded = await calls();
    expect(recorded).toEqual([{
      user_id: expect.any(String), source: 'inbox_bubble', ok: true, char_count: text.length,
    }]);

    expect((await POST(request(' \n ', headers), EMPTY_SEGMENT)).status).toBe(400);
    expect(await calls()).toEqual(recorded);
    for (const method of ['log', 'warn', 'error'] as const) {
      expect(JSON.stringify(captured[method].mock.calls)).not.toMatch(privateText);
    }
  });

  it('원문 한 건에서 일행의 공통 일정과 개인별 시술을 구분한다', async () => {
    const preferred1 = '10am Monday 18th January';
    const group = ['Name: Jamie', 'Name: Sam', 'DOB: 23/042003', 'Pico for Sam', 'YouTube', preferred1].join('\n');
    const shared = { layout: 'form', preferred1, referral: 'YouTube' };
    const parse = vi.fn(async () => ({ people: [
      { ...shared, name: 'Jamie', sourceLines: [1, 5, 6] },
      { ...shared, name: 'Sam', birthDate: '23/042003', concerns: 'Pico', sourceLines: [2, 3, 4, 5, 6] },
    ] }));
    const result = await createParseHandler(() => ({ parse }))(ctx, { ...input, text: group });
    expect(parse).toHaveBeenCalledExactlyOnceWith(group, expect.anything());
    expect(result.rawText).toBe(['Name: Jamie', 'YouTube', preferred1].join('\n'));
    expect(result.fields.concerns).toBe('');
    const second = result.additional![0];
    expect(second.fields).toMatchObject({ name: 'Sam', concerns: 'Pico', birthDate: '2003-04-23' });
    expect(second.flags.birthDate).toContain('구분자');
    expect(second.fields.preferred[0]).toEqual(result.fields.preferred[0]);
    expect(second.fields.referral.category).toBe('youtube');
    expect(await calls()).toHaveLength(1);
  });

  it('2. AI가 읽는 동안 트랜잭션을 열어 두지 않고 실패 상태의 호출을 먼저 저장한다', async () => {
    const parse = vi.fn(async () => {
      const { rows } = await sql<{ n: number }>`
        select count(*)::int as n from pg_stat_activity
        where datname = current_database() and state = 'idle in transaction'
      `.execute(ctx.db);
      expect(rows[0]!.n).toBe(0);
      expect(await calls()).toEqual([{
        user_id: ctx.identity.userId, source: input.source, ok: false, char_count: text.length,
      }]);
      return raw;
    });
    await expect(createParseHandler(() => ({ parse }))(ctx, input)).resolves.toMatchObject({ itemsDraft: [] });
    expect(parse).toHaveBeenCalledOnce();
  });

  it.each([
    { preferred1: 'Feb 5, 2027', expectedDate: '2027-02-05', expectedMonth: '2027-02' },
    { preferred1: null, expectedDate: null, expectedMonth: '2027-01' },
  ])('희망 날짜가 $preferred1인 시술에 적용할 가격표를 고른다', async ({
    preferred1, expectedDate, expectedMonth,
  }) => {
    const now = new Date('2026-12-31T15:00:00.000Z');
    const by = { userId: ctx.identity.userId, at: now };
    await insertPriceItem(ctx.db, {
      name: '피코 토닝', price: 100_000, keywords: ['pico toning'], eventMonth: null,
    }, by);
    const events = await Promise.all([
      { eventMonth: '2027-01', price: 80_000 },
      { eventMonth: '2027-02', price: 70_000 },
    ].map((event) => insertPriceItem(ctx.db, { name: '피코 토닝', keywords: [], ...event }, by)));
    const event = events.find(({ eventMonth }) => eventMonth === expectedMonth)!;

    const parse = vi.fn(async () => ({ ...raw, concerns: 'pico toning', preferred1 }));
    const formText = 'Interested in pico toning' + (preferred1 ? ` on ${preferred1}` : '');
    const result = await createParseHandler(() => ({ parse }))({ ...ctx, now }, { ...input, text: formText });

    expect(result.fields.preferred[0]).toMatchObject({ date: expectedDate, at: null });
    expect(result.itemsDraft).toEqual([{
      name: event.name, unitPrice: event.price, qty: 1, eventMonth: event.eventMonth, custom: false, priceItemId: event.id,
    }]);
    expect(parse).toHaveBeenCalledExactlyOnceWith(formText, expect.anything());
  });

  it.each([
    { title: '3. 60초 한도', seeded: 19, secondsAgo: 10, retry: 50 },
    { title: '4. 24시간 한도', seeded: 299, secondsAgo: 3600, retry: 82_800 },
  ])('$title에 닿으면 대기 시간을 주고 파서를 다시 부르지 않는다', async ({ seeded, secondsAgo, retry }) => {
    await seedCalls(seeded, secondsAgo);
    const parse = vi.fn(async () => raw);
    const handler = createParseHandler(() => ({ parse }));
    await expect(handler(ctx, input)).resolves.toMatchObject({ itemsDraft: [] });
    await expect(handler(ctx, input)).rejects.toMatchObject({ status: 429, code: 'RATE_LIMITED', retryAfterSec: retry });
    expect(parse).toHaveBeenCalledOnce();
    expect(await calls()).toHaveLength(seeded + 1);
  });

  it('5. 정확히 60초 전의 호출과 다른 사용자의 호출은 60초 한도에서 제외한다', async () => {
    const other = await makeCtx({ sub: 'parse-other', email: 'other@clinicbridge.co.kr' });
    await seedCalls(20, 60);
    await seedCalls(20, 10, other.identity.userId);
    await expect(createParseHandler(() => fakeFormParser)(ctx, input)).resolves.toMatchObject({ itemsDraft: [] });
    expect(await calls()).toHaveLength(41);
  });

  it('6. 같은 사용자의 요청 네 개가 겹치면 마지막 자리는 한 요청만 받는다', async () => {
    await seedCalls(19, 10);
    const db = await openRaceDb();
    try {
      const handler = createParseHandler(() => fakeFormParser);
      const results = await raceBehindLock(
        (trx) => trx.selectFrom('users').select('id').where('id', '=', ctx.identity.userId).forNoKeyUpdate().execute(),
        () => Array.from({ length: 4 }, () => handler({ ...ctx, db }, input)),
      );
      expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
      const denied = results.filter((result) => result.status === 'rejected');
      expect(denied).toHaveLength(3);
      for (const result of denied) expect(result.reason).toMatchObject({ code: 'RATE_LIMITED' });
      expect(await calls()).toHaveLength(20);
    } finally {
      await db.destroy();
    }
  });

  const failures: { title: string; code: string; getParser: () => FormParser; count: number }[] = [
    {
      title: '7. 파서 선택 실패', code: 'AI_NOT_CONFIGURED', count: 0,
      getParser: () => { throw new Error(text); },
    },
    {
      title: '8. 파서 오류', code: 'AI_FAILED', count: 1,
      getParser: () => ({ parse: async () => { throw new Error(text); } }),
    },
    {
      title: '9. 응답 시간 초과', code: 'AI_TIMEOUT', count: 1,
      getParser: () => ({ parse: () => new Promise(() => {}) }),
    },
    {
      title: '10. 잘못된 응답', code: 'AI_BAD_OUTPUT', count: 1,
      getParser: () => ({ parse: async () => text }),
    },
  ];

  it.each(failures)('$title 시 503과 정해진 오류 코드만 기록한다', async ({ code, getParser, count }) => {
    // 경로의 요청 요약과 핸들러 자체의 오류 로그를 따로 모은다.
    const routeError = vi.fn();
    const debugError = vi.fn();
    const { route } = createRouteKit({
      getDb: () => ctx.db,
      now: () => ctx.now,
      identityFrom: async () => ctx.identity,
      logger: { info: vi.fn(), warn: vi.fn(), error: routeError, debugError },
    });
    const response = await route('counselor', parseFormSchema, createParseHandler(getParser, 30))(request(), EMPTY_SEGMENT);
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({
      error: { code: 'AI_UNAVAILABLE', message: 'AI 읽기를 지금 사용할 수 없습니다.' },
    });
    expect(routeError).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ code: 'AI_UNAVAILABLE' }));
    expect(debugError).not.toHaveBeenCalled();
    const errors = captured.error.mock.calls;
    expect(errors).toEqual([[expect.any(String)]]);
    expect(JSON.parse(String(errors[0]![0]))).toEqual({ level: 'error', time: expect.any(String), code });
    const recorded = await calls();
    expect(recorded).toHaveLength(count);
    expect(recorded.every(({ ok }) => !ok)).toBe(true);
  });

  it('11. 성공 표시를 저장하지 못해도 읽은 값은 돌려주고 경고 코드를 남긴다', async () => {
    const db = ctx.db.withPlugin({
      transformQuery: ({ node }) => {
        if (node.kind === 'UpdateQueryNode') throw new Error(text);
        return node;
      },
      transformResult: async ({ result }) => result,
    });
    await expect(createParseHandler(() => fakeFormParser)({ ...ctx, db }, input)).resolves.toMatchObject({
      fields: { birthDate: '1995-03-14' },
      itemsDraft: [],
    });
    const warnings = captured.warn.mock.calls;
    expect(warnings).toEqual([[expect.any(String)]]);
    expect(JSON.parse(String(warnings[0]![0]))).toEqual({
      level: 'warn', time: expect.any(String), code: 'AI_CALL_NOT_MARKED',
    });
    expect(await calls()).toEqual([{
      user_id: ctx.identity.userId, source: input.source, ok: false, char_count: text.length,
    }]);
  });
});

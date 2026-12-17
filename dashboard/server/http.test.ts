import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import type { Db } from '@/db/client';
import type { Identity } from '@/lib/auth/identity';
import { createLogger } from '@/lib/log';
import { AppError, appError, rateLimited } from './errors';
import {
  assertSameOrigin,
  createRouteKit,
  EMPTY_SEGMENT,
  parseInput,
  readJsonObject,
  readMultipartForm,
  type Ctx,
  type RouteDeps,
} from './http';
import { created, noContent } from './reply';

const APP_ORIGIN = 'http://localhost:3000';
const API_URL = `${APP_ORIGIN}/api/x`;
const NOW = new Date('2026-12-16T05:00:00.000Z');
const DB = {} as Db;
const LOG_LINE_KEYS = ['level', 'time', 'route', 'method', 'status', 'ms', 'userId', 'code'];

const counselor: Identity = {
  userId: '11111111-1111-4111-8111-111111111111',
  sub: 'sub-a',
  email: 'a@clinicbridge.co.kr',
  name: '김직원',
  role: 'counselor',
  via: 'bearer',
};
const admin: Identity = { ...counselor, role: 'admin' };
const byCookie: Identity = { ...counselor, via: 'cookie' };

/** 가짜 deps 를 넣은 kit 과, logger 가 낸 줄. NODE_ENV 는 운영으로 두어 debugError 의 stack 이 섞이지 않게 한다. */
function setup(who: Identity | Error = counselor, over: Partial<RouteDeps> = {}, nodeEnv = 'production') {
  const sunk: { level: string; line: string }[] = [];
  const kit = createRouteKit({
    identityFrom: async () => {
      if (who instanceof Error) throw who;
      return who;
    },
    getDb: () => DB,
    now: () => NOW,
    appOrigin: () => APP_ORIGIN,
    logger: createLogger((level, line) => sunk.push({ level, line }), () => NOW, { NODE_ENV: nodeEnv }),
    ...over,
  });
  return { ...kit, sunk };
}

function request(method = 'GET', init: { url?: string; body?: string; origin?: string } = {}): Request {
  return new Request(init.url ?? API_URL, {
    method,
    body: init.body,
    headers: init.origin === undefined ? {} : { origin: init.origin },
  });
}
const post = (body: unknown): Request => request('POST', { body: JSON.stringify(body) });

/** 8번: 모든 응답에 no-store 가 있고 CORS 헤더가 없다. */
function expectCommonHeaders(res: Response): void {
  expect(res.headers.get('cache-control')).toBe('no-store');
  expect([...res.headers.keys()].filter((key) => key.startsWith('access-control-'))).toEqual([]);
}

async function expectError(res: Response, status: number, code: string): Promise<Record<string, unknown>> {
  expect(res.status).toBe(status);
  expectCommonHeaders(res);
  const body = (await res.json()) as { error: Record<string, unknown> };
  expect(Object.keys(body)).toEqual(['error']);
  expect(body.error.code).toBe(code);
  return body.error;
}

/** 로그가 정확히 한 줄인지 보고 그 줄을 읽는다. */
function onlyLine(sunk: { level: string; line: string }[]): Record<string, unknown> {
  expect(sunk).toHaveLength(1);
  const entry = JSON.parse(sunk[0]!.line) as Record<string, unknown>;
  expect(LOG_LINE_KEYS).toEqual(expect.arrayContaining(Object.keys(entry)));
  expect(entry.level).toBe(sunk[0]!.level);
  return entry;
}

describe('route: 신원과 권한', () => {
  it('1. 상담사 + GET → 200, 핸들러의 값, no-store', async () => {
    const { route } = setup();
    const seen: unknown[] = [];
    const GET = route('counselor', null, (ctx: Ctx, input: unknown) => {
      seen.push(ctx, input);
      return { hello: '안녕' };
    });

    const res = await GET(request(), EMPTY_SEGMENT);

    expect(res.status).toBe(200);
    expectCommonHeaders(res);
    expect(res.headers.get('content-type')).toContain('application/json');
    expect(await res.json()).toEqual({ hello: '안녕' });
    expect(seen).toEqual([{ identity: counselor, db: DB, now: NOW }, undefined]);
    expect((seen[0] as Ctx).db).toBe(DB);
  });

  it('1. 약속(Promise)을 돌려주는 핸들러도 기다린다', async () => {
    const { route } = setup();
    const res = await route('counselor', null, async () => ({ ok: 1 }))(request(), EMPTY_SEGMENT);

    expect(await res.json()).toEqual({ ok: 1 });
  });

  it('2. 신원이 없으면 401 이고 핸들러를 부르지 않는다', async () => {
    const { route } = setup(appError('UNAUTHENTICATED'));
    const handler = vi.fn(() => ({}));

    const res = await route('counselor', null, handler)(request(), EMPTY_SEGMENT);

    expect(await expectError(res, 401, 'UNAUTHENTICATED')).toEqual({
      code: 'UNAUTHENTICATED',
      message: '로그인이 필요합니다.',
    });
    expect(handler).not.toHaveBeenCalled();
  });

  it('2. 만료된 토큰은 401 TOKEN_EXPIRED', async () => {
    const { route } = setup(appError('TOKEN_EXPIRED'));
    const res = await route('counselor', null, () => ({}))(request(), EMPTY_SEGMENT);

    await expectError(res, 401, 'TOKEN_EXPIRED');
  });

  it('3. 관리자 경로: 상담사 → 403(핸들러를 부르지 않는다), 관리자 → 200', async () => {
    const handler = vi.fn(() => ({ ok: true }));

    const denied = await setup(counselor).route('admin', null, handler)(request(), EMPTY_SEGMENT);
    await expectError(denied, 403, 'FORBIDDEN');
    expect(handler).not.toHaveBeenCalled();

    const allowed = await setup(admin).route('admin', null, handler)(request(), EMPTY_SEGMENT);
    expect(allowed.status).toBe(200);
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('3. 권한이 모자라면 본문이 틀렸어도 VALIDATION 이 아니라 FORBIDDEN 이다', async () => {
    const { route } = setup(counselor);
    const res = await route('admin', z.strictObject({}), () => ({}))(request('POST', { body: '{' }), EMPTY_SEGMENT);

    await expectError(res, 403, 'FORBIDDEN');
  });
});

describe('route: Origin', () => {
  const cases: [string, Identity, string, string | undefined, number][] = [
    ['쿠키 POST, Origin 없음', byCookie, 'POST', undefined, 403],
    ['쿠키 POST, 다른 Origin', byCookie, 'POST', 'http://evil.example', 403],
    ['쿠키 POST, Origin: null', byCookie, 'POST', 'null', 403],
    ['쿠키 POST, 같은 Origin', byCookie, 'POST', APP_ORIGIN, 200],
    ['쿠키 DELETE, Origin 없음', byCookie, 'DELETE', undefined, 403],
    ['쿠키 HEAD, Origin 없음', byCookie, 'HEAD', undefined, 403],
    ['쿠키 GET, Origin 없음', byCookie, 'GET', undefined, 200],
    ['bearer POST, Origin 없음', counselor, 'POST', undefined, 200],
    ['bearer POST, 다른 Origin', counselor, 'POST', 'http://evil.example', 200],
  ];

  it.each(cases)('4. %s', async (_name, who, method, origin, status) => {
    const { route } = setup(who);
    const handler = vi.fn(() => ({ ok: true }));

    const res = await route('counselor', null, handler)(request(method, { origin }), EMPTY_SEGMENT);

    if (status === 403) await expectError(res, 403, 'FORBIDDEN');
    expect(res.status).toBe(status);
    expect(handler).toHaveBeenCalledTimes(status === 200 ? 1 : 0);
  });

  it('4. Origin 을 입력보다 먼저 본다: 본문이 깨졌어도 400 이 아니라 403 이고 본문을 읽지 않는다', async () => {
    const { route } = setup(byCookie);
    const POST = route('counselor', z.strictObject({}), () => ({}));

    for (const origin of [undefined, 'http://evil.example']) {
      const req = request('POST', { body: '{', origin });
      await expectError(await POST(req, EMPTY_SEGMENT), 403, 'FORBIDDEN');
      expect(req.bodyUsed).toBe(false);
    }
  });

  it('11. assertSameOrigin: 같으면 통과, 다르거나 없으면 FORBIDDEN', () => {
    expect(() => assertSameOrigin(request('POST', { origin: APP_ORIGIN }), APP_ORIGIN)).not.toThrow();

    for (const origin of [undefined, 'http://evil.example', 'https://localhost:3000', `${APP_ORIGIN}.evil.example`]) {
      let thrown: unknown;
      try {
        assertSameOrigin(request('POST', { origin }), APP_ORIGIN);
      } catch (err) {
        thrown = err;
      }
      expect(thrown, String(origin)).toBeInstanceOf(AppError);
      expect((thrown as AppError).code).toBe('FORBIDDEN');
    }
  });
});

describe('route: 입력', () => {
  const Count = z.strictObject({ count: z.number().int() });

  it.each([
    ['JSON 이 아님', '{"count":'],
    ['빈 본문', ''],
    ['배열', '[1]'],
    ['null', 'null'],
    ['글자', '"x"'],
  ])('5. 본문이 객체가 아니면 400: %s', async (_name, body) => {
    const { route } = setup();
    const handler = vi.fn(() => ({}));
    // 무엇이든 받는 schema 로도 막혀야 한다.
    const res = await route('counselor', z.unknown(), handler)(request('POST', { body }), EMPTY_SEGMENT);

    await expectError(res, 400, 'VALIDATION');
    expect(handler).not.toHaveBeenCalled();
  });

  it('5. schema 에 맞지 않으면 400 이고 fields 에 항목별 이유가 있다', async () => {
    const { route } = setup();
    const POST = route('counselor', Count, (_ctx, input) => input);

    const wrongType = await expectError(await POST(post({ count: 'x' }), EMPTY_SEGMENT), 400, 'VALIDATION');
    expect(wrongType.message).toBe('입력값을 확인해 주세요.');
    expect(wrongType.fields).toEqual({ count: expect.any(String) });

    const extraKey = await expectError(await POST(post({ count: 1, extra: 1 }), EMPTY_SEGMENT), 400, 'VALIDATION');
    expect(extraKey.fields).toEqual({ _: expect.any(String) });

    const ok = await POST(post({ count: 1 }), EMPTY_SEGMENT);
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({ count: 1 });
  });

  it('5. fields 의 키는 path 를 점으로 이은 것이고, 같은 키는 첫 글만 남는다', async () => {
    const schema = z.object({
      items: z.array(z.object({ price: z.number() })),
      name: z.string().min(3, '첫째').regex(/^[a-z]+$/, '둘째'),
    });
    const { route } = setup();
    const POST = route('counselor', schema, () => ({}));

    const error = await expectError(
      await POST(post({ items: [{ price: 1 }, { price: 'x' }], name: '1' }), EMPTY_SEGMENT),
      400,
      'VALIDATION',
    );

    expect(error.fields).toEqual({ 'items.1.price': expect.any(String), name: '첫째' });
  });

  it('6. GET 은 쿼리를, 그리고 경로의 값을 덮어 합쳐 읽는다', async () => {
    const { route } = setup();
    const echo = route('counselor', z.record(z.string(), z.string()), (_ctx, input) => input);

    const query = await echo(request('GET', { url: `${APP_ORIGIN}/x?from=2026-12-01` }), EMPTY_SEGMENT);
    expect(await query.json()).toEqual({ from: '2026-12-01' });

    const segment = { params: Promise.resolve({ id: 'abc' }) };
    const both = await echo(request('GET', { url: `${APP_ORIGIN}/x?id=zzz&from=1` }), segment);
    expect(await both.json()).toEqual({ id: 'abc', from: '1' });
  });

  it('6. DELETE 는 쿼리를, PATCH 는 본문을 읽고 둘 다 경로의 값이 이긴다', async () => {
    const { route } = setup();
    const echo = route('counselor', z.record(z.string(), z.string()), (_ctx, input) => input);
    const segment = { params: Promise.resolve({ id: 'abc' }) };

    const del = await echo(request('DELETE', { url: `${API_URL}?id=zzz&v=2` }), segment);
    expect(await del.json()).toEqual({ id: 'abc', v: '2' });

    const patch = request('PATCH', { url: `${API_URL}?v=2`, body: JSON.stringify({ id: 'zzz', memo: 'm' }) });
    expect(await (await echo(patch, segment)).json()).toEqual({ id: 'abc', memo: 'm' });
  });

  it('schema 가 null 이면 본문을 읽지 않는다', async () => {
    const { route } = setup();
    const req = request('POST', { body: 'JSON 아님' });

    const res = await route('counselor', null, () => ({ ok: true }))(req, EMPTY_SEGMENT);

    expect(res.status).toBe(200);
    expect(req.bodyUsed).toBe(false);
  });
});

// publicRoute 의 핸들러가 본문을 읽을 때 route() 와 같은 규칙을 쓴다.
describe('readJsonObject, parseInput', () => {
  it('JSON 객체를 그대로 돌려준다', async () => {
    expect(await readJsonObject(post({ a: 1, b: { c: [2] } }))).toEqual({ a: 1, b: { c: [2] } });
  });

  it.each(['{"count":', '', '[1]', 'null', '"x"', '1'])('객체가 아닌 본문 %j → VALIDATION', async (body) => {
    const read = readJsonObject(request('POST', { body }));

    await expect(read).rejects.toBeInstanceOf(AppError);
    await expect(read).rejects.toMatchObject({ code: 'VALIDATION', fields: undefined });
  });

  it('맞으면 schema 가 바꾼 값을 돌려준다', () => {
    const schema = z.strictObject({ role: z.enum(['counselor', 'admin']).default('counselor') });
    expect(parseInput(schema, {})).toEqual({ role: 'counselor' });
  });

  it('틀리면 VALIDATION 이고 fields 에 항목마다 첫 글만 있다. 모르는 키는 `_`', () => {
    const schema = z.strictObject({ name: z.string().min(3, '첫째').regex(/^[a-z]+$/, '둘째'), n: z.number('숫자') });

    let thrown: unknown;
    try {
      parseInput(schema, { name: '1', n: 'x', extra: 1 });
    } catch (err) {
      thrown = err;
    }

    expect(thrown).toBeInstanceOf(AppError);
    expect(thrown).toMatchObject({ code: 'VALIDATION', fields: { name: '첫째', n: '숫자', _: expect.any(String) } });
  });
});

describe('parseInput: 스키마에 글을 적지 않은 자리', () => {
  it('fields 의 글이 한국어다', () => {
    const schema = z.strictObject({ date: z.iso.date(), name: z.string(), count: z.number().min(1) });

    let thrown: unknown;
    try {
      parseInput(schema, { date: '12/17', count: 0, phone: '010' });
    } catch (err) {
      thrown = err;
    }

    const { fields } = thrown as AppError;
    expect(Object.keys(fields!).sort()).toEqual(['_', 'count', 'date', 'name']);
    for (const message of Object.values(fields!)) expect(message).toMatch(/[가-힣]/);
  });
});

describe('route: 200 이 아닌 성공', () => {
  it('noContent() → 204, 빈 본문, no-store', async () => {
    const { route, sunk } = setup();
    const res = await route('counselor', null, async () => noContent())(request('DELETE'), EMPTY_SEGMENT);

    expect(res.status).toBe(204);
    expectCommonHeaders(res);
    expect(res.body).toBeNull();
    expect(onlyLine(sunk)).toMatchObject({ level: 'info', method: 'DELETE', status: 204 });
  });

  it('같은 본문을 created(body) 로 돌려주면 201, 그대로 돌려주면 200', async () => {
    const { route } = setup();
    const body = { reservation: { id: 'r1' } };
    const POST = route('counselor', z.object({ isNew: z.boolean() }), (_ctx, { isNew }) => (isNew ? created(body) : body));

    const first = await POST(post({ isNew: true }), EMPTY_SEGMENT);
    const again = await POST(post({ isNew: false }), EMPTY_SEGMENT);

    expect([first.status, again.status]).toEqual([201, 200]);
    for (const res of [first, again]) {
      expectCommonHeaders(res);
      expect(await res.json()).toEqual(body);
    }
  });

  it('return 을 빠뜨린 핸들러는 typecheck 에서 걸리고, 그래도 돌면 성공으로 보이지 않는다', async () => {
    const { route } = setup();
    // @ts-expect-error 비동기 핸들러가 아무것도 돌려주지 않는다
    const forgotAsync = route('counselor', null, async () => {});
    // @ts-expect-error 동기 핸들러가 아무것도 돌려주지 않는다
    const forgotSync = route('counselor', null, () => {});

    await expectError(await forgotAsync(request(), EMPTY_SEGMENT), 500, 'INTERNAL');
    await expectError(await forgotSync(request(), EMPTY_SEGMENT), 500, 'INTERNAL');
  });

  // 그대로 두면 상태와 본문이 버려지고 200 `{}` 가 나간다.
  it('Response 를 돌려준 핸들러는 typecheck 에서 걸리고, 그래도 돌면 500 이다. 까닭은 개발 로그에만 나온다', async () => {
    for (const nodeEnv of ['production', 'development']) {
      const { route, sunk } = setup(counselor, {}, nodeEnv);
      // @ts-expect-error 200 이 아닌 성공은 created·noContent 로 돌려준다
      const POST = route('counselor', null, () => Response.json({ a: 1 }, { status: 201 }));

      const res = await POST(request('POST', { origin: APP_ORIGIN }), EMPTY_SEGMENT);

      expect(await expectError(res, 500, 'INTERNAL')).toEqual({ code: 'INTERNAL', message: '서버 오류가 발생했습니다.' });
      const debug = sunk.slice(0, -1).map(({ line }) => line);
      expect(debug).toEqual(nodeEnv === 'production' ? [] : [expect.stringMatching(/created.*noContent/)]);
      const entry = onlyLine(sunk.slice(-1));
      expect(entry).toMatchObject({ level: 'error', method: 'POST', status: 500, code: 'INTERNAL' });
      expect(sunk.at(-1)!.line).not.toContain('created');
    }
  });
});

describe('route: 오류', () => {
  it('rateLimited(초) → 429 와 올림한 retry-after', async () => {
    const { route, publicRoute } = setup();
    const limited = () => {
      throw rateLimited(12.2);
    };

    for (const res of [
      await route('counselor', null, limited)(request(), EMPTY_SEGMENT),
      await publicRoute(async () => limited())(request(), EMPTY_SEGMENT),
    ]) {
      expect(res.headers.get('retry-after')).toBe('13');
      await expectError(res, 429, 'RATE_LIMITED');
    }
  });

  it('다른 오류에는 retry-after 가 없다', async () => {
    const { route } = setup();
    const res = await route('admin', null, () => ({}))(request(), EMPTY_SEGMENT);

    expect(res.status).toBe(403);
    expect(res.headers.has('retry-after')).toBe(false);
  });

  it('7. 핸들러의 AppError 는 그 code 로', async () => {
    const { route } = setup();
    const res = await route('counselor', null, () => {
      throw appError('NOT_FOUND');
    })(request(), EMPTY_SEGMENT);

    await expectError(res, 404, 'NOT_FOUND');
  });

  it('7. 그 밖의 오류는 500 INTERNAL 이고 글이 새지 않는다', async () => {
    const { route, sunk } = setup();
    const res = await route('counselor', null, () => {
      throw new Error('boom secret');
    })(request(), EMPTY_SEGMENT);

    const text = await res.clone().text();
    await expectError(res, 500, 'INTERNAL');
    expect(text).not.toContain('boom secret');
    expect(onlyLine(sunk)).toMatchObject({ level: 'error', status: 500, code: 'INTERNAL', userId: counselor.userId });
    expect(sunk[0]!.line).not.toContain('boom');
  });

  it('7. JSON 으로 바꿀 수 없는 값을 돌려준 핸들러도 500 으로 끝난다', async () => {
    const { route } = setup();
    const res = await route('counselor', null, () => ({ amount: BigInt(1) }))(request(), EMPTY_SEGMENT);

    await expectError(res, 500, 'INTERNAL');
  });

  describe('users 쓰기가 실패하면(Postgres 오류 글에 이메일·이름이 든다)', () => {
    const pgError = () =>
      Object.assign(new Error('duplicate key value violates unique constraint: emily@clinicbridge.co.kr'), {
        code: '23505',
        status: 409,
        detail: 'Failing row contains (local-1, emily@clinicbridge.co.kr, Emily Carter, counselor).',
      });

    it('운영: 응답은 INTERNAL, 로그는 code 만 든 한 줄이다', async () => {
      const { route, sunk } = setup(pgError());
      const handler = vi.fn(() => ({}));
      const res = await route('counselor', null, handler)(request(), EMPTY_SEGMENT);

      const text = await res.clone().text();
      expect(await expectError(res, 500, 'INTERNAL')).toEqual({
        code: 'INTERNAL',
        message: '서버 오류가 발생했습니다.',
      });
      expect(text).not.toMatch(/emily|duplicate|23505/i);
      expect(handler).not.toHaveBeenCalled();

      const entry = onlyLine(sunk);
      expect(entry).toMatchObject({ level: 'error', route: '/api/x', method: 'GET', status: 500, code: 'INTERNAL' });
      expect(entry).not.toHaveProperty('userId');
      expect(sunk[0]!.line).not.toMatch(/emily|duplicate|23505/i);
    });

    it('운영이 아님: debugError 의 stack 이 따로 나올 뿐 로그 줄과 응답에는 없다', async () => {
      const { route, sunk } = setup(pgError(), {}, 'development');
      const res = await route('counselor', null, () => ({}))(request(), EMPTY_SEGMENT);

      expect(await res.text()).not.toMatch(/emily|duplicate|23505/i);
      expect(sunk).toHaveLength(2);
      expect(sunk[0]!.line).toContain('duplicate key value');
      expect(onlyLine(sunk.slice(1))).toMatchObject({ level: 'error', code: 'INTERNAL' });
      expect(sunk[1]!.line).not.toMatch(/emily|duplicate|23505/i);
    });
  });

  it('AppError 는 debugError 로 보내지 않는다', async () => {
    const { route, sunk } = setup(appError('UNAUTHENTICATED'), {}, 'development');
    await route('counselor', null, () => ({}))(request(), EMPTY_SEGMENT);

    onlyLine(sunk);
  });
});

describe('route: 로그', () => {
  it('9. 성공: 한 줄, pathname, userId, 정수 ms. code 는 없다', async () => {
    const { route, sunk } = setup();
    const url = `${APP_ORIGIN}/api/things/7?from=2026-12-01`;
    await route('counselor', null, () => ({}))(request('GET', { url }), EMPTY_SEGMENT);

    const entry = onlyLine(sunk);
    expect(entry).toEqual({
      level: 'info',
      time: NOW.toISOString(),
      route: '/api/things/7',
      method: 'GET',
      status: 200,
      ms: expect.any(Number),
      userId: counselor.userId,
    });
    expect(Number.isInteger(entry.ms)).toBe(true);
    expect(entry.ms).toBeGreaterThanOrEqual(0);
  });

  it('9. ms 는 핸들러가 걸린 시간을 담는다', async () => {
    const { route, sunk } = setup();
    await route('counselor', null, () => new Promise<object>((resolve) => setTimeout(() => resolve({}), 30)))(
      request(),
      EMPTY_SEGMENT,
    );

    expect(onlyLine(sunk).ms).toBeGreaterThanOrEqual(25);
  });

  it('9. 본문의 값은 성공해도 실패해도 로그에 없다', async () => {
    const { route, sunk } = setup();
    await route('counselor', z.object({ name: z.string() }), () => ({}))(post({ name: 'Emily Carter' }), EMPTY_SEGMENT);
    await route('counselor', z.object({ name: z.literal('x') }), () => ({}))(
      post({ name: 'Emily Carter' }),
      EMPTY_SEGMENT,
    );

    expect(sunk).toHaveLength(2);
    expect(onlyLine(sunk.slice(0, 1))).toMatchObject({ level: 'info', method: 'POST', status: 200 });
    expect(onlyLine(sunk.slice(1))).toMatchObject({ level: 'info', method: 'POST', status: 400, code: 'VALIDATION' });
    expect(sunk.map(({ line }) => line).join('\n')).not.toContain('Emily');
  });

  it('9. 신원이 정해진 뒤의 거절에는 userId 가 있고, 정해지기 전에는 없다', async () => {
    const denied = setup(counselor);
    await denied.route('admin', null, () => ({}))(request(), EMPTY_SEGMENT);
    expect(onlyLine(denied.sunk)).toMatchObject({ level: 'info', code: 'FORBIDDEN', userId: counselor.userId });

    const unknown = setup(appError('UNAUTHENTICATED'));
    await unknown.route('counselor', null, () => ({}))(request(), EMPTY_SEGMENT);
    const entry = onlyLine(unknown.sunk);
    expect(entry).toMatchObject({ level: 'info', status: 401, code: 'UNAUTHENTICATED' });
    expect(entry).not.toHaveProperty('userId');
  });
});

describe('publicRoute', () => {
  it('10. 신원을 보지 않고, 던져진 AppError 를 바꾸고, 한 줄을 남긴다', async () => {
    const identityFrom = vi.fn(async () => counselor);
    const { publicRoute, sunk } = setup(counselor, { identityFrom });

    const res = await publicRoute(async () => {
      throw appError('REFRESH_INVALID');
    })(request('POST'), EMPTY_SEGMENT);

    await expectError(res, 401, 'REFRESH_INVALID');
    expect(identityFrom).not.toHaveBeenCalled();
    const entry = onlyLine(sunk);
    expect(entry).toMatchObject({ level: 'info', route: '/api/x', method: 'POST', status: 401, code: 'REFRESH_INVALID' });
    expect(Number.isInteger(entry.ms)).toBe(true);
    expect(entry).not.toHaveProperty('userId');
  });

  it('10. 모르는 오류는 500 INTERNAL, level error, 글은 새지 않는다', async () => {
    const { publicRoute, sunk } = setup();
    const res = await publicRoute(async () => {
      throw new Error('boom secret');
    })(request(), EMPTY_SEGMENT);

    expect(await res.clone().text()).not.toContain('boom');
    await expectError(res, 500, 'INTERNAL');
    expect(onlyLine(sunk)).toMatchObject({ level: 'error', status: 500, code: 'INTERNAL' });
  });

  it('10. fn 의 302 는 상태·Location·쿠키가 그대로이고 no-store 가 붙는다', async () => {
    const { publicRoute, sunk } = setup();
    const headers = new Headers({ location: 'https://idp.example/authorize' });
    headers.append('set-cookie', 'a=1; Path=/');
    headers.append('set-cookie', 'b=2; Path=/api/auth');
    const original = new Response(null, { status: 302, headers });

    const res = await publicRoute(async () => original)(request(), EMPTY_SEGMENT);

    expect(res).toBe(original);
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('https://idp.example/authorize');
    expect(res.headers.getSetCookie()).toEqual(['a=1; Path=/', 'b=2; Path=/api/auth']);
    expectCommonHeaders(res);
    const entry = onlyLine(sunk);
    expect(entry).toMatchObject({ level: 'info', status: 302 });
    expect(entry).not.toHaveProperty('code');
  });

  it('10. 헤더를 고칠 수 없는 응답(Response.redirect)에도 no-store 가 붙는다', async () => {
    const { publicRoute } = setup();
    const res = await publicRoute(async () => Response.redirect('https://idp.example/authorize', 302))(
      request(),
      EMPTY_SEGMENT,
    );

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('https://idp.example/authorize');
    expectCommonHeaders(res);
  });

  it('fn 이 정한 Cache-Control 은 바꾸지 않고, req 와 seg 를 그대로 넘긴다', async () => {
    const { publicRoute } = setup();
    const fn = vi.fn(async () => new Response('x', { headers: { 'cache-control': 'private, max-age=5' } }));
    const req = request();

    const res = await publicRoute(fn)(req, EMPTY_SEGMENT);

    expect(res.headers.get('cache-control')).toBe('private, max-age=5');
    expect(fn).toHaveBeenCalledWith(req, EMPTY_SEGMENT);
  });

  it('fn 이 500 응답을 돌려주면 level 은 error 다', async () => {
    const { publicRoute, sunk } = setup();
    await publicRoute(async () => new Response(null, { status: 503 }))(request(), EMPTY_SEGMENT);

    expect(onlyLine(sunk)).toMatchObject({ level: 'error', status: 503 });
  });
});

describe('route: multipart 본문', () => {
  const schema = z.strictObject({ file: z.file() });

  async function fileInput(req: Request) {
    const form = await readMultipartForm(req, 1024, '파일 요청이 너무 큽니다.');
    return { file: form.get('file') };
  }

  const postFile = () => {
    const body = new FormData();
    body.set('file', new File(['레이저,0'], 'sample.csv'));
    return new Request(API_URL, { method: 'POST', body });
  };

  it.each([
    [appError('UNAUTHENTICATED'), 401, 'UNAUTHENTICATED'],
    [counselor, 403, 'FORBIDDEN'],
    [{ ...admin, via: 'cookie' } as Identity, 403, 'FORBIDDEN'],
  ] as const)('로그인, Origin, 권한 검사에서 거절되면 파일을 읽지 않는다', async (who, status, code) => {
    const readBody = vi.fn(fileInput);
    const handler = vi.fn(() => ({}));
    const endpoint = setup(who).route('admin', schema, handler, { readBody });
    const req = postFile();

    await expectError(await endpoint(req, EMPTY_SEGMENT), status, code);
    expect(req.bodyUsed).toBe(false);
    expect(readBody).not.toHaveBeenCalled();
    expect(handler).not.toHaveBeenCalled();
  });

  it('Content-Length가 큰 요청은 본문을 읽기 전에 거절한다', async () => {
    const req = postFile();
    req.headers.set('content-length', '1025');
    const endpoint = setup(admin).route('admin', schema, () => ({}), { readBody: fileInput });

    const error = await expectError(await endpoint(req, EMPTY_SEGMENT), 400, 'VALIDATION');
    expect(error.message).toBe('파일 요청이 너무 큽니다.');
    expect(req.bodyUsed).toBe(false);
  });

  it('Content-Length 없이 도착한 요청도 읽은 바이트 수가 한도를 넘으면 중단한다', async () => {
    const cancel = vi.fn();
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array(700));
        controller.enqueue(new Uint8Array(325));
      },
      cancel,
    });
    const init = {
      method: 'POST',
      headers: { 'content-type': 'multipart/form-data; boundary=test' },
      body,
      duplex: 'half',
    } as const;
    const req = new Request(API_URL, init);
    const handler = vi.fn(() => ({}));
    const endpoint = setup(admin).route('admin', schema, handler, { readBody: fileInput });

    expect(req.headers.has('content-length')).toBe(false);
    const error = await expectError(await endpoint(req, EMPTY_SEGMENT), 400, 'VALIDATION');
    expect(error.message).toBe('파일 요청이 너무 큽니다.');
    expect(cancel).toHaveBeenCalledOnce();
    expect(handler).not.toHaveBeenCalled();
  });
});

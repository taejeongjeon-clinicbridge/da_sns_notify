import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDb } from '@/db/client';
import { inboundBatchHandler } from '@/server/handlers/inbound';
import { EMPTY_SEGMENT, type RouteFn } from '@/server/http';
import { makeCtx, TEST_NOW } from '@/test/ctx';
import { setupLocalAuthEnv } from '@/test/local-auth';
import { getTestDb } from '@/test/setup-db';

const env = setupLocalAuthEnv();
let POST: RouteFn;
beforeAll(async () => {
  ({ POST } = await import('./route'));
});

// 로그는 console 로 나간다. 여기는 운영이 아니라 debugError 의 stack 도 함께 온다.
const lines: string[] = [];
beforeEach(() => {
  lines.length = 0;
  for (const method of ['log', 'warn', 'error'] as const) {
    vi.spyOn(console, method).mockImplementation((line: string) => void lines.push(line));
  }
});
afterEach(() => {
  vi.restoreAllMocks();
});

const id = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const base = { assetId: '123', channel: 'wec', detectedAt: '2026-12-16T05:00:00.000Z' };
const named = (n: number, o: Record<string, unknown> = {}) => ({
  ...base,
  id: id(n),
  kind: 'named',
  name: 'Emily Carter',
  ...o,
});
const unnamed = (n: number, o: Record<string, unknown> = {}) => ({ ...base, id: id(n), kind: 'unnamed', count: 2, ...o });

const namedRows = () => getTestDb().selectFrom('inbound_named').selectAll().orderBy('id').execute();
const unnamedRows = () => getTestDb().selectFrom('inbound_unnamed').selectAll().orderBy('id').execute();

/** 시각이 TEST_NOW 인 핸들러를 직접 부른다. */
async function send(items: unknown[]) {
  const { results } = await inboundBatchHandler(await makeCtx({ now: TEST_NOW }), { items });
  return results;
}

const call = (body: unknown, headers: Record<string, string> = {}): Promise<Response> =>
  POST(
    new Request('http://localhost:3000/api/inbound/batch', {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify(body),
    }),
    EMPTY_SEGMENT,
  );
const extensionAuth = () => ({ authorization: `Bearer ${env.tokensFor({ audience: 'local-ext' }).idToken}` });

describe('POST /api/inbound/batch', () => {
  it('18. 같은 이름은 채널마다 하루 한 건이고 더 이른 시각이 남는다. 같은 id 의 이름 미확인은 한 번만 저장한다', async () => {
    const results = await send([
      named(1),
      named(2, { detectedAt: '2026-12-16T04:00:00.000Z' }),
      named(3, { channel: 'instagram_direct' }),
      unnamed(4),
      unnamed(4),
    ]);

    expect(results).toEqual([
      { id: id(1), status: 'accepted' },
      { id: id(2), status: 'duplicate' },
      { id: id(3), status: 'accepted' },
      { id: id(4), status: 'accepted' },
      { id: id(4), status: 'duplicate' },
    ]);
    expect(await namedRows()).toMatchObject([
      { channel: 'wec', sender_name: 'Emily Carter', first_detected_at: new Date('2026-12-16T04:00:00.000Z') },
      { channel: 'instagram_direct', sender_name: 'Emily Carter', first_detected_at: TEST_NOW },
    ]);
    expect(await unnamedRows()).toMatchObject([{ client_id: id(4), channel: 'wec', count: 2, detected_at: TEST_NOW }]);
  });

  it('19. KST 자정을 사이에 둔 같은 이름은 날짜가 달라 둘 다 저장된다', async () => {
    const results = await send([
      named(1, { detectedAt: '2026-12-15T14:59:00.000Z' }),
      named(2, { detectedAt: '2026-12-15T15:01:00.000Z' }),
    ]);

    expect(results).toEqual([
      { id: id(1), status: 'accepted' },
      { id: id(2), status: 'accepted' },
    ]);
    expect((await namedRows()).map((row) => row.kst_date)).toEqual(['2026-12-15', '2026-12-16']);
  });

  it('20. 미래의 시각은 서버 시각으로 당겨 저장하고, 80시간이 넘은 것은 TOO_OLD 다', async () => {
    const future = { detectedAt: '2026-12-20T05:00:00.000Z' };

    const results = await send([
      named(1, future),
      unnamed(2, future),
      named(3, { name: 'Old Guest', detectedAt: '2026-12-12T20:59:59.000Z' }),
    ]);

    expect(results).toEqual([
      { id: id(1), status: 'accepted' },
      { id: id(2), status: 'accepted' },
      { id: id(3), status: 'rejected', reason: 'TOO_OLD' },
    ]);
    expect(await namedRows()).toMatchObject([{ kst_date: '2026-12-16', first_detected_at: TEST_NOW }]);
    expect(await unnamedRows()).toMatchObject([{ kst_date: '2026-12-16', detected_at: TEST_NOW }]);
  });

  it('21. 모르는 키와 DB 가 거절하는 이름은 그 항목만 INVALID 이고 바른 항목은 저장된다', async () => {
    const results = await send([named(1, { preview: 'x' }), named(2, { name: 'a\u0000b' }), named(3)]);

    expect(results).toEqual([
      { id: id(1), status: 'rejected', reason: 'INVALID' },
      { id: id(2), status: 'rejected', reason: 'INVALID' },
      { id: id(3), status: 'accepted' },
    ]);
    expect(await namedRows()).toMatchObject([{ sender_name: 'Emily Carter' }]);
  });

  // localhost 의 거절은 AggregateError 로 온다(주소가 둘이다).
  it('22. 실제로 닿지 않는 DB 에서는 한 번만 시도하고 모든 항목이 retry 다', async () => {
    const ctx = await makeCtx({ now: TEST_NOW });
    for (const host of ['127.0.0.1', 'localhost']) {
      lines.length = 0;
      const unreachable = createDb(`postgres://postgres:postgres@${host}:1/x_test`);
      try {
        const { results } = await inboundBatchHandler({ ...ctx, db: unreachable }, { items: [named(1), unnamed(2)] });

        expect(results).toEqual([
          { id: id(1), status: 'retry' },
          { id: id(2), status: 'retry' },
        ]);
        // JSON 이 아닌 줄은 debugError 의 stack 이다. 시도 한 번에 하나다.
        expect(lines.filter((line) => !line.startsWith('{'))).toHaveLength(1);
        expect(lines.filter((line) => line.startsWith('{')).map((line) => JSON.parse(line) as unknown)).toEqual([
          { level: 'error', time: expect.any(String), code: 'INBOUND_DB_DOWN', count: 2 },
        ]);
      } finally {
        await unreachable.destroy();
      }
    }
  });

  it('23. 익스텐션 토큰으로 보내면 200 이고, 보낸 사람이 남고, 로그에 이름이 없다', async () => {
    const detectedAt = new Date().toISOString();

    const res = await call({ items: [named(1, { detectedAt }), unnamed(2, { detectedAt })] }, extensionAuth());

    expect(res.status).toBe(200);
    const body = (await res.json()) as { serverTime: string };
    expect(Object.keys(body).sort()).toEqual(['results', 'serverTime']);
    expect(new Date(body.serverTime).toISOString()).toBe(body.serverTime);
    expect(body).toMatchObject({
      results: [
        { id: id(1), status: 'accepted' },
        { id: id(2), status: 'accepted' },
      ],
    });

    const user = await getTestDb().selectFrom('users').selectAll().executeTakeFirstOrThrow();
    expect(await namedRows()).toMatchObject([{ sender_name: 'Emily Carter', reported_by: user.id }]);
    expect(await unnamedRows()).toMatchObject([{ client_id: id(2), reported_by: user.id }]);

    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0]!)).toMatchObject({ route: '/api/inbound/batch', method: 'POST', status: 200 });
    expect(lines[0]).not.toContain('Emily');
  });

  it('24. 겉모양이 틀리면 400 VALIDATION, 토큰이 없으면 401 이고 아무것도 저장하지 않는다', async () => {
    const detectedAt = new Date().toISOString();
    const item = named(1, { detectedAt });
    const tooMany = Array.from({ length: 101 }, (_, i) => named(i, { name: `Guest ${i}`, detectedAt }));

    for (const body of [{}, { items: [] }, { items: tooMany }, { items: [item], x: 1 }]) {
      const res = await call(body, extensionAuth());
      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({ error: { code: 'VALIDATION' } });
    }
    expect((await call({ items: [item] })).status).toBe(401);

    expect(await namedRows()).toEqual([]);
    expect(await unnamedRows()).toEqual([]);
  });
});

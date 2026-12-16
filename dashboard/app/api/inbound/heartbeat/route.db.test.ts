import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { heartbeatHandler } from '@/server/handlers/inbound';
import { EMPTY_SEGMENT, type RouteFn } from '@/server/http';
import { makeCtx, TEST_NOW } from '@/test/ctx';
import { setupLocalAuthEnv } from '@/test/local-auth';
import { getTestDb } from '@/test/setup-db';

const env = setupLocalAuthEnv();
let POST: RouteFn;
beforeAll(async () => {
  ({ POST } = await import('./route'));
});

// 요청마다 console 로 나가는 로그를 막는다.
beforeEach(() => {
  for (const method of ['log', 'warn', 'error'] as const) vi.spyOn(console, method).mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
});

const beatRows = () => getTestDb().selectFrom('detection_heartbeats').selectAll().orderBy('id').execute();

const call = (body: unknown, headers: Record<string, string> = {}): Promise<Response> =>
  POST(
    new Request('http://localhost:3000/api/inbound/heartbeat', {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify(body),
    }),
    EMPTY_SEGMENT,
  );
const extensionAuth = () => ({ authorization: `Bearer ${env.tokensFor({ audience: 'local-ext' }).idToken}` });

describe('POST /api/inbound/heartbeat', () => {
  it('7. 신호마다 한 행이고, 시각은 서버가 받은 시각이고, 열린 채널과 보낸 사람이 남는다', async () => {
    const ctx = await makeCtx({ now: TEST_NOW });

    expect(await heartbeatHandler(ctx, { assetId: '1', channelsOpen: ['wec'] })).toEqual({
      ok: true,
      serverTime: '2026-12-16T05:00:00.000Z',
    });
    await heartbeatHandler(ctx, { assetId: '1', channelsOpen: [] });

    const beat = { id: expect.anything(), asset_id: '1', received_at: TEST_NOW, reported_by: ctx.identity.userId };
    expect(await beatRows()).toEqual([
      { ...beat, ig_open: false, wa_open: true },
      { ...beat, ig_open: false, wa_open: false },
    ]);
  });

  it('8. 익스텐션 토큰으로 보내면 200, 모양이 틀리면 400, 토큰이 없으면 401 이고 바른 신호만 저장한다', async () => {
    const beat = { assetId: '1', channelsOpen: ['instagram_direct', 'wec'] };

    const res = await call(beat, extensionAuth());
    expect(res.status).toBe(200);
    const body = (await res.json()) as { serverTime: string };
    expect(body).toEqual({ ok: true, serverTime: expect.any(String) });
    expect(new Date(body.serverTime).toISOString()).toBe(body.serverTime);

    for (const bad of [{ ...beat, channelsOpen: ['all'] }, { assetId: '1' }, { ...beat, assetId: '' }]) {
      const rejected = await call(bad, extensionAuth());
      expect(rejected.status).toBe(400);
      expect(await rejected.json()).toMatchObject({ error: { code: 'VALIDATION' } });
    }
    expect((await call(beat)).status).toBe(401);

    expect(await beatRows()).toMatchObject([{ ig_open: true, wa_open: true }]);
  });
});

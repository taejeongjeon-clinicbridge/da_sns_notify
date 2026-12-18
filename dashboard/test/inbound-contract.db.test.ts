// 실제 익스텐션 코드가 만든 요청을 실제 경로 함수에 넣는 대조 시험(구조 문서 5-2, 7-6).
// 두 쪽의 시험은 서로를 가짜로 둔다. 열쇠 하나나 시각 모양 하나가 어긋나면 따로는 통과하면서 모든 인입이 INVALID 로 버려진다.
// 실제 HTTP 와 CORS, 실제 Chrome 은 보지 않는다.
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { EMPTY_SEGMENT, type RouteFn } from '@/server/http';
import { TEST_NOW } from './ctx';
import { setupLocalAuthEnv } from './local-auth';
import { getTestDb } from './setup-db';

type Message = Record<string, unknown>;
type FakeRoute = (url: string, init: RequestInit) => Promise<{ status: number; json: unknown; headers: Record<string, string> }>;
type RouteAnswer = Awaited<ReturnType<FakeRoute>>;
interface SwEnv {
  ctx: { crypto: { randomUUID: () => string } };
  /** Slack·DeepL 로 가지 않은 요청 */
  calls: { url: string; body: unknown }[];
  store(): { inboundQueue: unknown[]; inboundState: Record<string, unknown> & { clockSkewMs: number; lastBeatOkAt: number } };
  tabSender(tabId: number): unknown;
  send(msg: Message, sender: unknown): Promise<unknown>;
  fireAlarm(): Promise<void>;
  settle(): Promise<void>;
  setLocal(patch: Record<string, unknown>): Promise<void>;
}
interface SwEnvModule {
  makeEnv(initial: Record<string, unknown>, opts: { routes: Record<string, FakeRoute> }): SwEnv;
  baseSettings(): Record<string, unknown>;
  heartbeat(o: Message): Message;
  badgeReport(assetId: string, wec: number, initial: boolean): Message;
}

// 익스텐션은 CommonJS 다. 필요한 것만 타입을 적어 쓴다.
const { makeEnv, baseSettings, heartbeat, badgeReport } = createRequire(import.meta.url)(
  '../../extension/test/swenv.js',
) as SwEnvModule;

// extension/lib/serverconfig.js 의 지금 값
const SERVER = 'https://inbound.invalid';
const BATCH = `${SERVER}/api/inbound/batch`;
const HEARTBEAT = `${SERVER}/api/inbound/heartbeat`;
const INITIAL_CLOCK_SKEW_MS = 30_000;

const auth = setupLocalAuthEnv();
let postBatch: RouteFn;
let postHeartbeat: RouteFn;
let getDaily: RouteFn;
beforeAll(async () => {
  ({ POST: postBatch } = await import('@/app/api/inbound/batch/route'));
  ({ POST: postHeartbeat } = await import('@/app/api/inbound/heartbeat/route'));
  ({ GET: getDaily } = await import('@/app/api/analytics/inbound-daily/route'));
});

// 요청마다 console 로 나가는 로그를 막는다.
beforeEach(() => {
  // 날짜와 처리 시각을 한국 시간 오후로 고정한다. 저장소와 요청 타이머는 실제 시간으로 둔다.
  vi.setSystemTime(TEST_NOW);
  for (const method of ['log', 'warn', 'error'] as const) vi.spyOn(console, method).mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const inFlight = new Set<Promise<unknown>>();

/** 가짜 fetch 의 경로 하나 = 실제 경로 함수 하나 */
const through =
  (path: string, route: () => RouteFn, record?: (reply: RouteAnswer) => void): FakeRoute =>
  async (url, init) => {
    expect(url).toBe(path);
    expect(init.method).toBe('POST');
    const answer = (async () => {
      const res = await route()(new Request(url, init), EMPTY_SEGMENT);
      const reply = { status: res.status, json: await res.json(), headers: Object.fromEntries(res.headers) };
      record?.(reply);
      return reply;
    })();
    inFlight.add(answer);
    try {
      return await answer;
    } finally {
      inFlight.delete(answer);
    }
  };

/** settle 은 저장소만 기다린다. 실제 경로는 DB 를 읽느라 그보다 늦게 답하므로, 나간 요청의 답이 저장소에 적힐 때까지 기다린다. */
async function untilQuiet(env: SwEnv): Promise<void> {
  do {
    await Promise.allSettled(inFlight);
    await env.settle();
  } while (inFlight.size > 0);
}

const extensionTokens = () => auth.tokensFor({ audience: 'local-ext' });

/** 로그인했고 Slack 알림을 보내는 브라우저 하나 */
async function openBrowser(recordBatch?: (reply: RouteAnswer) => void): Promise<SwEnv> {
  const { idToken, refreshToken } = extensionTokens();
  const login = {
    state: 'in',
    idToken,
    refreshToken,
    expiresAt: Date.now() + 3_600_000,
    email: 'dev@clinicbridge.co.kr',
    name: null,
    role: 'counselor',
    updatedAt: Date.now(),
  };
  const env = makeEnv(
    { settings: baseSettings(), auth: login, inboundState: { clockSkewMs: INITIAL_CLOCK_SKEW_MS } },
    { routes: { [BATCH]: through(BATCH, () => postBatch, recordBatch), [HEARTBEAT]: through(HEARTBEAT, () => postHeartbeat) } },
  );
  env.ctx.crypto.randomUUID = randomUUID; // 가짜는 uuid 가 아닌 값을 주고 서버는 uuid 만 받는다
  await env.settle();
  return env;
}

/** 수신함 탭이 메시지를 보낸다. */
async function tell(env: SwEnv, msg: Message): Promise<void> {
  expect(await env.send(msg, env.tabSender(5))).toEqual({ ok: true });
  await untilQuiet(env);
}

async function tick(env: SwEnv): Promise<void> {
  await env.fireAlarm();
  await untilQuiet(env);
}

const candidate = (o: Message = {}): Message => ({
  type: 'LIST_CANDIDATE',
  asset_id: 'A1',
  channel: 'wec',
  sender: 'Emily Carter',
  preview: 'hello',
  time: '1:59 PM',
  at: Date.now(),
  ...o,
});

const namedRows = () => getTestDb().selectFrom('inbound_named').select(['kst_date', 'sender_name']).execute();

describe('익스텐션과 인입 경로의 규약', () => {
  it('1. 이름 둘, 자리 비운 사이의 4건, 감지 신호가 저장되고 일별 집계로 읽힌다', async () => {
    const env = await openBrowser();

    await tell(env, heartbeat({ ok: true }));
    await tell(env, badgeReport('A1', 0, true));
    await tell(env, candidate());
    await tell(env, candidate({ channel: 'instagram_direct', sender: 'Kim' }));
    await tell(env, badgeReport('A1', 4, true));
    const afterBatch = env.store().inboundState;
    expect(afterBatch.clockSkewMs).toBe(0);
    expect(env.calls.some(({ url }) => url === HEARTBEAT)).toBe(false);

    await env.setLocal({ inboundState: { ...afterBatch, clockSkewMs: INITIAL_CLOCK_SKEW_MS } });
    await tick(env);

    const { inboundQueue, inboundState } = env.store();
    expect(inboundQueue).toEqual([]);
    expect(inboundState).toMatchObject({ sentNamed: 2, sentUnnamed: 1, attempts: 0, rejected: 0 });
    // 처음부터 전송에 성공한 경우에는 실패 코드가 생성되지 않는다.
    expect(inboundState.lastFailCode ?? null).toBeNull();
    expect(inboundState.clockSkewMs).toBe(0);
    expect(inboundState.lastBeatOkAt).toBeGreaterThan(0);

    const date = (await namedRows())[0]?.kst_date;
    const res = await getDaily(
      new Request(`${SERVER}/api/analytics/inbound-daily?from=${date}&to=${date}`, {
        headers: { authorization: `Bearer ${extensionTokens().idToken}` },
      }),
      EMPTY_SEGMENT,
    );
    expect(await res.json()).toEqual({
      days: [{ date, instagram: 1, whatsapp: 1, unnamedInstagram: 0, unnamedWhatsapp: 4, detectedMinutes: 0 }],
    });
    expect(
      await getTestDb().selectFrom('detection_heartbeats').select(['asset_id', 'ig_open', 'wa_open']).execute(),
    ).toEqual([{ asset_id: 'A1', ig_open: false, wa_open: true }]);
  });

  it('2. 브라우저 둘이 같은 이름을 보내면 한 줄만 저장되고 둘 다 대기열이 빈다', async () => {
    const browsers = [await openBrowser(), await openBrowser()];

    await Promise.all(browsers.map((env) => tell(env, candidate())));

    const states = browsers.map((env) => env.store());
    expect(states.map(({ inboundQueue }) => inboundQueue)).toEqual([[], []]);
    expect(states.map(({ inboundState }) => inboundState.rejected)).toEqual([0, 0]);
    // 먼저 닿은 쪽만 accepted 이고 다른 쪽은 duplicate 다.
    expect(states.map(({ inboundState }) => inboundState.sentNamed).sort()).toEqual([0, 1]);
    expect(await namedRows()).toEqual([{ kst_date: expect.any(String), sender_name: 'Emily Carter' }]);
  });

  it('3. 201글자 이름은 INVALID 로 지워져 다시 나가지 않고, 같은 묶음의 이름 미확인은 저장된다', async () => {
    const replies: RouteAnswer[] = [];
    const env = await openBrowser((reply) => replies.push(reply));
    await tell(env, heartbeat({ ok: true }));
    await tell(env, badgeReport('A1', 0, true));

    // 함께 보낸 둘은 한 묶음으로 나간다. 결과가 서로 달라야 서버가 results 의 순서를 어긴 것이 보인다.
    await Promise.all([tell(env, candidate({ sender: 'a'.repeat(201) })), tell(env, badgeReport('A1', 4, true))]);
    await tick(env);

    expect(env.calls.filter(({ url }) => url === BATCH)).toMatchObject([
      { body: { items: [{ kind: 'named' }, { kind: 'unnamed' }] } },
    ]);
    expect(replies).toMatchObject([
      { status: 200, json: { results: [{ status: 'rejected', reason: 'INVALID' }, { status: 'accepted' }] } },
    ]);
    const { inboundQueue, inboundState } = env.store();
    expect(inboundQueue).toEqual([]);
    expect(inboundState).toMatchObject({ sentNamed: 0, sentUnnamed: 1, attempts: 0, rejected: 1 });
    expect(await namedRows()).toEqual([]);
  });
});

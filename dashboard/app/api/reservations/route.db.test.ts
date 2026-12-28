import { beforeAll, describe, expect, it } from 'vitest';
import { auditOf, findReservation, insertReservation, updateReservation } from '@/db/repos/reservations';
import { kstDateOf } from '@/domain/kst';
import { createReservationSchema } from '@/domain/schemas/reservation';
import { createLogger } from '@/lib/log';
import { createReservationHandler } from '@/server/handlers/reservations';
import { createRouteKit, EMPTY_SEGMENT, type RouteFn } from '@/server/http';
import { Reply } from '@/server/reply';
import { makeCtx } from '@/test/ctx';
import { failingInsert, openCuttingDb, openRaceDb, raceBehindLock } from '@/test/db-race';
import { setupLocalAuthEnv } from '@/test/local-auth';
import { FIELDS, ITEM, newReservation, rid } from '@/test/reservation-sample';
import { getTestDb } from '@/test/setup-db';

const env = setupLocalAuthEnv();
let POST: RouteFn;
let byThread: RouteFn;
let detail: RouteFn;
beforeAll(async () => {
  ({ POST } = await import('./route'));
  ({ GET: byThread } = await import('./by-thread/route'));
  ({ GET: detail } = await import('./[id]/route'));
});

const URL_ROOT = 'http://localhost:3000/api/reservations';
const ACTOR = 'Emily Carter';
const BODY = {
  ...FIELDS,
  id: rid(1),
  source: 'inbox_bubble',
  channel: 'instagram_direct',
  assetId: '123',
  threadId: 't-1',
  rawText: '[Appointment Request]\n- Full name: SARAH JOHNSON',
  items: [ITEM],
} as const;
const INPUT = createReservationSchema.parse({ ...BODY, items: [ITEM] });

const extensionAuth = () => ({
  authorization: `Bearer ${env.tokensFor({ audience: 'local-ext', name: ACTOR }).idToken}`,
});

const postRequest = (body: unknown) => new Request(URL_ROOT, {
  method: 'POST',
  headers: { 'content-type': 'application/json', ...extensionAuth() },
  body: JSON.stringify(body),
});
const getRequest = (path: string) => new Request(URL_ROOT + path, { headers: extensionAuth() });
const send = (body: unknown) => POST(postRequest(body), EMPTY_SEGMENT);
const rows = () => getTestDb().selectFrom('reservations').select('id').execute();
const audit = () => auditOf(getTestDb(), BODY.id);

describe('POST /api/reservations', () => {
  it('1. 예약과 만든 기록을 저장하고 모든 항목을 돌려준다', async () => {
    const res = await send({ ...BODY, confirmedAt: '2026-12-22T15:30:00Z' });
    expect(res.status).toBe(201);

    const { reservation } = await res.json();
    const { user_id: creatorId } = await getTestDb().selectFrom('reservation_audit')
      .innerJoin('users', 'users.id', 'reservation_audit.actor_id')
      .select('users.id as user_id').executeTakeFirstOrThrow();
    expect(reservation).toEqual({
      nameKo: '', visitKind: '', budget: '', treatmentHistory: '', companion: '',
      ...BODY,
      threadCustomerName: null,
      status: 'reviewing',
      confirmedAt: '2026-12-22T15:30:00.000Z',
      visitDate: '2026-12-23',
      bookingDate: '2026-12-23',
      cancelReason: null,
      memo: '',
      amount: 300_000,
      autoVisited: false,
      everConfirmed: false,
      everVisited: false,
      needsCheck: false,
      registeredAt: expect.any(String),
      registeredDate: kstDateOf(new Date(reservation.registeredAt)),
      createdBy: { id: creatorId, name: ACTOR },
      updatedAt: reservation.registeredAt,
    });
    expect(await audit()).toEqual([{
      at: reservation.registeredAt,
      actorName: ACTOR,
      actorKind: 'user',
      origin: 'inbox',
      action: 'created',
      changes: {},
    }]);
  });

  it('2. 웹 등록은 대화 없이 저장하고 한국 자정을 기준으로 등록일을 정한다', async () => {
    const now = new Date('2026-12-15T15:00:00Z');
    const ctx = await makeCtx({ via: 'cookie', now });
    const result = await createReservationHandler(ctx, {
      ...INPUT, source: 'web', assetId: null, threadId: null, items: [],
    });

    expect(result).toMatchObject({
      status: 201,
      body: { reservation: {
        source: 'web', assetId: null, threadId: null, threadCustomerName: null,
        memo: '', amount: null, registeredAt: now.toISOString(), registeredDate: '2026-12-16',
      } },
    });
    expect(await audit()).toMatchObject([{ origin: 'web' }]);
  });

  it('3. 같은 번호로 다른 이름을 보내도 첫 예약을 돌려준다', async () => {
    const first = await send(BODY);
    expect(first.status).toBe(201);
    const second = await send({ ...BODY, name: 'OTHER NAME' });
    expect(second.status).toBe(200);
    expect(await second.json()).toEqual(await first.json());
    expect(await rows()).toEqual([{ id: BODY.id }]);
    expect(await audit()).toHaveLength(1);
  });

  it('4. 잠금 뒤에서 기다린 네 요청이 모두 성공하고 한 번만 저장한다', async () => {
    const ctx = await makeCtx();
    const db = await openRaceDb();
    try {
      const runs = await raceBehindLock(
        (trx) => insertReservation(trx, newReservation(ctx.identity.userId)),
        () => Array.from({ length: 4 }, () => createReservationHandler({ ...ctx, db }, INPUT)),
      );
      const results = runs.map((run) => {
        if (run.status === 'rejected') throw run.reason;
        return run.value;
      });
      const created = results.filter((result) => result instanceof Reply);
      expect(created).toHaveLength(1);
      expect(created[0]).toMatchObject({ status: 201 });
      for (const result of results) {
        expect(result instanceof Reply ? result.body : result).toEqual({ reservation: await findReservation(db, BODY.id) });
      }
      expect(await rows()).toEqual([{ id: BODY.id }]);
      expect(await audit()).toHaveLength(1);
    } finally {
      await db.destroy();
    }
  });

  it('5. 저장 뒤 답을 잃어도 재요청에 기존 예약을 돌려준다', async () => {
    const ctx = await makeCtx();
    const cut = await openCuttingDb('commit');
    try {
      await expect(createReservationHandler({ ...ctx, db: cut.db }, INPUT)).rejects.toBeInstanceOf(Error);
    } finally {
      await cut.close();
    }

    expect(await rows()).toEqual([{ id: BODY.id }]);
    const retried = await createReservationHandler(ctx, INPUT);
    expect(retried).not.toBeInstanceOf(Reply);
    expect(retried).toEqual({ reservation: await findReservation(ctx.db, BODY.id) });
    expect(await audit()).toHaveLength(1);
  });

  it('6. 기록을 쓰는 도중 연결이 끊기면 예약도 되돌리고 다시 만들 수 있다', async () => {
    const ctx = await makeCtx();
    const cut = await openCuttingDb('insert into "reservation_audit"');
    try {
      await expect(createReservationHandler({ ...ctx, db: cut.db }, INPUT)).rejects.toBeInstanceOf(Error);
    } finally {
      await cut.close();
    }

    expect(await rows()).toEqual([]);
    expect(await audit()).toEqual([]);
    expect(await createReservationHandler(ctx, INPUT)).toMatchObject({ status: 201 });
    expect(await rows()).toEqual([{ id: BODY.id }]);
    expect(await audit()).toHaveLength(1);
  });

  it.each([
    [7, '채널 없음', { channel: undefined }, 422, 'CHANNEL_REQUIRED', 'channel'],
    [8, '채널 null', { channel: null }, 422, 'CHANNEL_REQUIRED', 'channel'],
    [9, '대화 번호 없음', { threadId: undefined }, 400, 'VALIDATION', 'threadId'],
    [10, '수신함 로그인으로 웹 등록', { source: 'web', assetId: undefined, threadId: undefined }, 400, 'VALIDATION', 'source'],
    [11, '미래의 생년월일', { birthDate: '2099-01-01' }, 400, 'VALIDATION', 'birthDate'],
    [12, '공백으로만 된 이름', { name: '   ' }, 400, 'VALIDATION', 'name'],
    [13, '보낼 수 없는 상태 항목', { status: 'confirmed' }, 400, 'VALIDATION', '_'],
  ] as const)('%i. %s 요청을 거절한다', async (_number, _label, patch, status, code, field) => {
    const res = await send({ ...BODY, ...patch });
    expect(res.status).toBe(status);
    const { error } = await res.json();
    expect(error.code).toBe(code);
    expect(Object.keys(error.fields)).toEqual([field]);
    expect(await rows()).toEqual([]);
  });

  it('14. 운영 로그와 저장 실패 응답에 고객 정보가 남지 않는다', async () => {
    const ctx = await makeCtx();
    const lines: string[] = [];
    const logger = createLogger((_level, line) => lines.push(line), undefined, { NODE_ENV: 'production' });
    const brokenDb = failingInsert(ctx.db, 'reservations', JSON.stringify(BODY));
    const makeRoute = (db = ctx.db) => createRouteKit({
      identityFrom: async () => ctx.identity,
      getDb: () => db,
      now: () => ctx.now,
      logger,
    }).route('counselor', createReservationSchema, createReservationHandler);

    const success = await makeRoute()(postRequest(BODY), EMPTY_SEGMENT);
    expect(success.status).toBe(201);
    const failure = await makeRoute(brokenDb)(postRequest({ ...BODY, id: rid(2) }), EMPTY_SEGMENT);
    expect(failure.status).toBe(500);
    expect(await failure.json()).toEqual({ error: { code: 'INTERNAL', message: '서버 오류가 발생했습니다.' } });
    expect(lines).toHaveLength(2);
    expect(lines.join('\n')).not.toMatch(/SARAH|USA|1995|555|acne|t-1/i);
  });
});

describe('GET /api/reservations', () => {
  it('15. 같은 대화의 예약을 등록 최신순으로 돌려주고 상태를 그대로 둔다', async () => {
    const ctx = await makeCtx();
    await createReservationHandler(ctx, {
      ...INPUT, id: rid(2), confirmedAt: '2026-12-14T02:00:00.000Z',
    });
    await createReservationHandler({ ...ctx, now: new Date('2026-12-16T06:00:00Z') }, INPUT);
    await createReservationHandler(ctx, { ...INPUT, id: rid(3), threadId: 't-2' });
    await updateReservation(ctx.db, rid(2), { status: 'confirmed', everConfirmed: true }, {
      userId: ctx.identity.userId, at: ctx.now,
    });

    const res = await byThread(getRequest('/by-thread?assetId=123&threadId=t-1'), EMPTY_SEGMENT);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(Object.keys(body)).toEqual(['reservations']);
    expect(body.reservations).toMatchObject([
      { id: rid(1), status: 'reviewing' },
      { id: rid(2), status: 'confirmed', visitDate: '2026-12-14' },
    ]);
    expect(await findReservation(ctx.db, rid(2))).toMatchObject({ status: 'confirmed' });
    expect(await auditOf(ctx.db, rid(2))).toHaveLength(1);

    const missingThread = await byThread(getRequest('/by-thread?assetId=123'), EMPTY_SEGMENT);
    expect(missingThread.status).toBe(400);
  });

  it('16. 상세에서 만든 사람과 기록을 돌려주고 없는 번호와 잘못된 번호를 구분한다', async () => {
    const created = await send(BODY);
    expect(created.status).toBe(201);
    const { reservation } = await created.json();
    const get = (id: string) => detail(getRequest(`/${id}`), { params: Promise.resolve({ id }) });

    const res = await get(BODY.id);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ reservation, audit: await audit() });
    expect(reservation.createdBy.name).toBe(ACTOR);
    expect((await get(rid(999))).status).toBe(404);
    expect((await get('by-name')).status).toBe(400);
  });
});

describe('동반 예약 일괄 등록', () => {
  const second = { ...BODY, id: rid(2), name: 'JAMIE LEE', rawText: 'Name: JAMIE LEE' };
  async function batch(reservations: unknown[]) {
    const { POST: create } = await import('./batch/route');
    return create(postRequest({ reservations }), EMPTY_SEGMENT);
  }

  it('사람별 원문과 일행을 저장하고 재전송해도 중복 생성하지 않는다', async () => {
    const response = await batch([BODY, second]);
    expect(response.status).toBe(201);
    expect(await response.json()).toMatchObject({ reservations: [
      { id: BODY.id, rawText: BODY.rawText, companion: second.name },
      { id: second.id, rawText: second.rawText, companion: BODY.name },
    ] });
    expect((await batch([BODY, second])).status).toBe(200);
    expect(await rows()).toHaveLength(2);
    expect(await audit()).toHaveLength(1);
  });

  it('두 번째 고객의 날짜 오류가 있으면 첫 고객과 이력도 남기지 않는다', async () => {
    const response = await batch([BODY, { ...second, birthDate: '2099-01-01' }]);
    expect(response.status).toBe(400);
    expect(await rows()).toEqual([]);
    expect(await audit()).toEqual([]);
  });
});

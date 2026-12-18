import { beforeAll, expect, it } from 'vitest';
import {
  addAudit, adminRows, auditOf, findReservation, insertReservation, lockReservation, updateReservation,
  type NewReservation,
} from '@/db/repos/reservations';
import { listPage } from '@/domain/reservation-admin';
import { dateOfInstant } from '@/domain/reservation-status';
import { patchReservationSchema, type Reservation } from '@/domain/schemas/reservation';
import { ID_COOKIE } from '@/lib/auth/cookies';
import {
  changeStatusHandler, deleteReservationHandler, patchReservationHandler, putItemsHandler,
} from '@/server/handlers/reservation-changes';
import { createRouteKit, type RouteFn } from '@/server/http';
import { makeCtx } from '@/test/ctx';
import { openCuttingDb, openRaceDb, raceBehindLock } from '@/test/db-race';
import { setupLocalAuthEnv } from '@/test/local-auth';
import { FIELDS, ITEM, newReservation, rid } from '@/test/reservation-sample';
import { getTestDb } from '@/test/setup-db';

const env = setupLocalAuthEnv();
let GET: RouteFn;
let PATCH: RouteFn;
let DELETE: RouteFn;
let POST: RouteFn;
let PUT: RouteFn;
beforeAll(async () => {
  ({ GET, PATCH, DELETE } = await import('./route'));
  ({ POST } = await import('./status/route'));
  ({ PUT } = await import('./items/route'));
});

const id = rid(1);
const FUTURE = '2099-12-20T05:00:00.000Z';
const PAST = '2026-12-15T05:00:00.000Z';
const read = () => findReservation(getTestDb(), id);
const audit = () => auditOf(getTestDb(), id);

async function seed(
  values: Partial<NewReservation> = {},
  patch?: Partial<Reservation>,
) {
  const ctx = await makeCtx({ name: 'Kim' });
  const reservation = newReservation(ctx.identity.userId, values);
  await insertReservation(ctx.db, reservation);
  if (patch) await updateReservation(ctx.db, reservation.id, patch, { userId: ctx.identity.userId, at: ctx.now });
  return ctx;
}

const localOrigin = 'http://localhost:3000';

function request(
  route: RouteFn,
  method: string,
  path = '',
  body?: unknown,
  { cookie = false, admin = false, reservationId = id } = {},
) {
  const token = env.tokensFor({ audience: cookie ? 'local-web' : 'local-ext', name: 'Kim', groups: admin ? ['admin'] : [] });
  const headers = new Headers({ 'content-type': 'application/json', origin: localOrigin });
  if (cookie) headers.set('cookie', `${ID_COOKIE}=${token.idToken}`);
  else headers.set('authorization', `Bearer ${token.idToken}`);
  return route(new Request(`${localOrigin}/api/reservations/${reservationId}${path}`, {
    method, headers, body: body === undefined ? undefined : JSON.stringify(body),
  }), { params: Promise.resolve({ id: reservationId }) });
}

it('웹에서 숫자 닉네임을 저장하면 목록 검색에 반영되고 지우면 검색에서 빠진다', async () => {
  await seed({ phone: '' });
  const query = { from: '2026-01-01', to: '2026-01-31', basis: 'booking', channel: 'all', tab: 'all', q: '5550199876' } as const;
  for (const threadCustomerName of [query.q, null]) {
    const response = await request(PATCH, 'PATCH', '', { threadCustomerName }, { cookie: true });
    expect(response.status).toBe(200);
    expect((await read())?.threadCustomerName).toBe(threadCustomerName);
    const rows = await adminRows(getTestDb());
    expect(listPage(rows, query, '2026-12-18').ids).toEqual(threadCustomerName ? [id] : []);
  }
});

it('1. 확정을 다시 보내도 기록은 한 줄이고 재확정하면 노쇼 사유가 지워진다', async () => {
  await seed();
  for (let retry = 0; retry < 2; retry += 1) {
    const response = await request(POST, 'POST', '/status', { to: 'confirmed', confirmedAt: FUTURE });
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toMatchObject({ reservation: { status: 'confirmed', visitDate: '2099-12-20', everConfirmed: true } });
    expect(body).toEqual({ reservation: await read() });
  }
  expect(await audit()).toMatchObject([{
    action: 'status_changed',
    changes: {
      status: { old: 'reviewing', new: 'confirmed' },
      confirmedAt: { old: null, new: FUTURE },
      visitDate: { old: null, new: '2099-12-20' },
    },
  }]);
  expect((await request(POST, 'POST', '/status', { to: 'cancelled', cancelReason: 'no_show' })).status).toBe(200);
  expect(await read()).toMatchObject({ cancelReason: 'no_show' });
  const restored = await request(POST, 'POST', '/status', { to: 'confirmed' });
  expect(restored.status).toBe(200);
  expect(await restored.json()).toMatchObject({ reservation: { status: 'confirmed', cancelReason: null } });
});

it('2. 한국 자정 뒤 지난 예약을 자동 방문완료하고 오늘 생년월일을 받는다', async () => {
  const ctx = await seed();
  const { reservation } = await changeStatusHandler(ctx, { id, to: 'confirmed', confirmedAt: PAST });
  expect(reservation).toMatchObject({
    status: 'visited', visitDate: '2026-12-15', autoVisited: true, everConfirmed: true, everVisited: true,
  });
  expect((await audit()).map((line) => [line.actorKind, line.actorName, line.origin, line.changes.status])).toEqual([
    ['user', 'Kim', 'inbox', { old: 'reviewing', new: 'confirmed' }],
    ['auto', null, 'system', { old: 'confirmed', new: 'visited' }],
  ]);

  const midnight = { ...ctx, now: new Date('2026-12-15T15:30:00Z') };
  const statusId = rid(2);
  const patchId = rid(3);
  await seed({ id: statusId });
  await seed({ id: patchId, confirmedAt: FUTURE, visitDate: dateOfInstant(FUTURE) }, {
    status: 'confirmed', everConfirmed: true,
  });
  expect(await changeStatusHandler(midnight, { id: statusId, to: 'confirmed', confirmedAt: PAST }))
    .toMatchObject({ reservation: { status: 'visited', autoVisited: true } });
  expect(await patchReservationHandler(midnight, { id: patchId, confirmedAt: PAST }))
    .toMatchObject({ reservation: { status: 'visited', autoVisited: true } });
  expect(await patchReservationHandler(midnight, { id, birthDate: '2026-12-16' }))
    .toMatchObject({ reservation: { birthDate: '2026-12-16' } });
});

it.each([
  [3, '확정 일시 없음', { to: 'confirmed' }, false, false, 'CONFIRM_NEEDS_DATETIME', '확정 일시를 넣으세요.'],
  [4, '지난 일시로 재확정', { to: 'confirmed' }, true, false, 'CONFIRM_NEEDS_NEW_DATETIME', '방문일이 지난 예약입니다. 새 확정 일시를 넣으세요.'],
  [5, '웹에서 미확정 예약 방문완료', { to: 'visited' }, false, true, 'VALIDATION', '예약을 확정한 뒤 방문완료로 변경하세요.'],
  [6, '미래에 방문완료', { to: 'visited', visitDate: '2099-12-20' }, false, false, 'VISIT_NEEDS_DATE', '방문일이 오늘보다 뒤입니다.'],
] as const)('%i. %s 요청을 거절하고 저장값을 유지한다', async (_number, _label, body, cancelled, cookie, code, message) => {
  if (cancelled) await seed({ confirmedAt: PAST, visitDate: dateOfInstant(PAST) }, { status: 'cancelled' });
  else await seed();
  const before = await read();
  const response = await request(POST, 'POST', '/status', body, { cookie });
  expect(response.status).toBe(code === 'VALIDATION' ? 400 : 422);
  expect(await response.json()).toEqual({ error: { code, message } });
  expect(await read()).toEqual(before);
  expect(await audit()).toEqual([]);
});

it('7. 허용되지 않은 상태 입력과 없는 예약을 구분한다', async () => {
  await seed();
  expect((await request(POST, 'POST', '/status', { to: 'cancelled', confirmedAt: FUTURE })).status).toBe(400);
  expect((await request(POST, 'POST', '/status', { to: 'no_show' })).status).toBe(400);
  expect((await request(POST, 'POST', '/status', { to: 'confirmed', confirmedAt: FUTURE }, { reservationId: rid(999) })).status).toBe(404);
  expect(await audit()).toEqual([]);
});

it('8. 모든 항목을 보내도 달라진 세 항목만 저장하고 재요청으로 시각을 바꾸지 않는다', async () => {
  const ctx = await seed();
  const preferred = [...FIELDS.preferred];
  preferred[1] = { date: null, at: '2026-12-21T15:00:00Z', raw: FIELDS.preferred[1].raw };
  const before = await read();
  const first = new Date('2026-12-16T06:00:00Z');
  const later = new Date('2026-12-16T07:00:00Z');
  for (const now of [first, later]) {
    const route = createRouteKit({ identityFrom: async () => ctx.identity, getDb: () => ctx.db, now: () => now })
      .route('counselor', patchReservationSchema, patchReservationHandler);
    const response = await request(route, 'PATCH', '', { ...FIELDS, preferred, phone: '1', memo: '메모' });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ reservation: await read() });
  }
  expect(await read()).toEqual({
    ...before, phone: '1', memo: '메모', updatedAt: first.toISOString(),
    preferred: [preferred[0], { ...preferred[1], date: '2026-12-22', at: '2026-12-21T15:00:00.000Z' }, preferred[2]],
  });
  const lines = await audit();
  expect(lines).toHaveLength(1);
  expect(lines[0]).toMatchObject({ at: first.toISOString(), action: 'fields_changed' });
  expect(Object.keys(lines[0]!.changes).sort()).toEqual(['memo', 'phone', 'preferred2']);
});

it('9. 확정 일시를 바꾸면 방문일을 다시 정하고 지난 날이면 자동 방문완료한다', async () => {
  await seed({ confirmedAt: FUTURE, visitDate: dateOfInstant(FUTURE) }, { status: 'confirmed', everConfirmed: true });
  const future = await request(PATCH, 'PATCH', '', { confirmedAt: '2099-12-24T15:00:00Z' });
  expect(future.status).toBe(200);
  expect(await future.json()).toMatchObject({ reservation: { status: 'confirmed', visitDate: '2099-12-25' } });
  const past = await request(PATCH, 'PATCH', '', { confirmedAt: '2020-01-01T00:00:00Z' });
  expect(past.status).toBe(200);
  expect(await past.json()).toMatchObject({ reservation: { status: 'visited', autoVisited: true } });
  expect((await audit()).map(({ action }) => action)).toEqual([
    'confirmed_at_changed', 'confirmed_at_changed', 'status_changed',
  ]);
});

it('10. 잘못된 일시와 항목은 바꾸거나 기록하지 않는다', async () => {
  const ctx = await seed({ confirmedAt: FUTURE, visitDate: dateOfInstant(FUTURE) }, { status: 'confirmed', everConfirmed: true });
  const before = await read();
  const confirmation = await request(PATCH, 'PATCH', '', { confirmedAt: null });
  expect(confirmation.status).toBe(422);
  expect(await confirmation.json()).toMatchObject({ error: { code: 'CONFIRM_NEEDS_DATETIME' } });

  const reason = await request(PATCH, 'PATCH', '', { cancelReason: 'no_show' });
  expect(reason.status).toBe(400);
  expect(await reason.json()).toMatchObject({
    error: { code: 'VALIDATION', fields: { cancelReason: '취소한 예약에만 사유를 넣습니다.' } },
  });
  expect((await request(PATCH, 'PATCH', '', { birthDate: '2099-01-01' })).status).toBe(400);
  expect((await request(PATCH, 'PATCH', '', { status: 'visited' })).status).toBe(400);
  expect(await read()).toEqual(before);
  await updateReservation(ctx.db, id, { status: 'visited', visitDate: '2026-12-15', everVisited: true }, {
    userId: ctx.identity.userId, at: ctx.now,
  });
  for (const [visitDate, message] of [
    [null, '방문일을 넣으세요.'], ['2099-12-20', '방문일이 오늘보다 뒤입니다.'],
  ] as const) {
    const visit = await request(PATCH, 'PATCH', '', { visitDate });
    expect(visit.status).toBe(422);
    expect(await visit.json()).toEqual({ error: { code: 'VISIT_NEEDS_DATE', message } });
  }
  expect(await read()).toMatchObject({ visitDate: '2026-12-15' });
  expect(await audit()).toEqual([]);
});

it('11. 동시에 고쳐도 두 사람의 항목이 남고 메모 기록이 이어진다', async () => {
  const ctx = await seed();
  const db = await openRaceDb();
  try {
    const runs = await raceBehindLock(
      (trx) => lockReservation(trx, id),
      () => [
        patchReservationHandler({ ...ctx, db }, { id, memo: 'a', nationality: 'UK' }),
        patchReservationHandler({ ...ctx, db }, { id, memo: 'b', phone: '1' }),
      ],
    );
    expect(runs.map(({ status }) => status)).toEqual(['fulfilled', 'fulfilled']);
    const stored = await read();
    expect(stored).toMatchObject({ nationality: 'UK', phone: '1' });
    const lines = await audit();
    expect(lines).toHaveLength(2);
    const first = lines[0]!.changes.memo;
    const second = lines[1]!.changes.memo;
    expect(first.old).toBe('');
    expect([first.new, second.new].sort()).toEqual(['a', 'b']);
    expect(second.old).toBe(first.new);
    expect(second.new).toBe(stored?.memo);
  } finally {
    await db.destroy();
  }
});

it.each([
  [12, '고치기', (ctx: Awaited<ReturnType<typeof makeCtx>>) => patchReservationHandler(ctx, { id, memo: '두 번째' })],
  [13, '지우기', (ctx: Awaited<ReturnType<typeof makeCtx>>) => deleteReservationHandler(ctx, { id })],
] as const)('%i. %s 중 연결이 끊기면 예약과 이전 기록을 되돌린다', async (_number, _label, act) => {
  const ctx = await seed();
  await patchReservationHandler(ctx, { id, memo: '첫 번째' });
  const before = await read();
  const previous = await audit();
  expect(previous).toHaveLength(1);
  const cut = await openCuttingDb('insert into "reservation_audit"');
  try {
    await expect(act({ ...ctx, db: cut.db })).rejects.toBeInstanceOf(Error);
  } finally {
    await cut.close();
  }
  expect(await read()).toEqual(before);
  expect(await audit()).toEqual(previous);
});

it('14. 할인을 반영하고 시술 재요청은 한 번만 기록하며 웹 변경의 출처를 남긴다', async () => {
  await seed({ items: [ITEM], amount: 300_000 });
  const web = await makeCtx({ via: 'cookie', name: 'Kim', role: 'admin' });
  const items = [ITEM, { ...ITEM, name: '할인', unitPrice: -30_000, qty: 1 }];
  for (let retry = 0; retry < 2; retry += 1) {
    const response = await request(PUT, 'PUT', '/items', { items }, { cookie: true });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ reservation: { amount: 270_000, items } });
  }
  expect(await audit()).toMatchObject([{
    action: 'items_changed', origin: 'web',
    changes: { amount: { old: 300_000, new: 270_000 }, itemCount: { old: 1, new: 2 } },
  }]);
  expect((await audit())[0]!.changes).toEqual({
    amount: { old: 300_000, new: 270_000 }, itemCount: { old: 1, new: 2 },
  });
  await expect(putItemsHandler(web, { id, items: [] })).rejects.toMatchObject({ code: 'VALIDATION' });
  expect(await read()).toMatchObject({ amount: 270_000, items });
  await patchReservationHandler(web, { id, confirmedAt: FUTURE });
  await patchReservationHandler(web, { id, memo: '웹 메모' });
  await changeStatusHandler(web, { id, to: 'confirmed', confirmedAt: FUTURE });
  expect((await audit()).map(({ origin }) => origin)).toEqual(['web', 'web', 'web', 'web']);
  await deleteReservationHandler(web, { id });
  expect(await audit()).toMatchObject([{ action: 'deleted', origin: 'web', changes: {} }]);
});

it('15. 취소된 예약의 시술과 수량이 잘못된 시술은 저장하지 않는다', async () => {
  await seed({ items: [ITEM], amount: 300_000 }, { status: 'cancelled' });
  const before = await read();
  const response = await request(PUT, 'PUT', '/items', { items: [] });
  expect(response.status).toBe(422);
  expect(await response.json()).toEqual({
    error: { code: 'ITEMS_LOCKED_CANCELLED', message: '취소된 예약의 시술·금액은 고칠 수 없습니다.' },
  });
  expect((await request(PUT, 'PUT', '/items', { items: [{ ...ITEM, qty: 0 }] })).status).toBe(400);
  expect(await read()).toEqual(before);
  expect(await audit()).toEqual([]);
});

it('16. 상담사가 삭제하면 403을 돌려주고 예약을 남긴다', async () => {
  await seed();
  expect((await request(DELETE, 'DELETE')).status).toBe(403);
  expect(await read()).toBeDefined();
  expect(await audit()).toEqual([]);
});

it('17. 관리자 삭제는 빈 응답과 삭제 기록만 남기고 먼저 시작한 변경을 기다린다', async () => {
  const ctx = await seed();
  await patchReservationHandler(ctx, { id, phone: '1' });
  expect(await audit()).toMatchObject([{ changes: { phone: { new: '1' } } }]);
  const deleted = await request(DELETE, 'DELETE', '', undefined, { admin: true });
  expect(deleted.status).toBe(204);
  expect(await deleted.text()).toBe('');
  expect(await read()).toBeUndefined();
  expect(await audit()).toMatchObject([{ action: 'deleted', changes: {} }]);
  expect((await request(GET, 'GET')).status).toBe(404);
  expect((await request(DELETE, 'DELETE', '', undefined, { admin: true })).status).toBe(404);

  const racedId = rid(2);
  await seed({ id: racedId });
  const db = await openRaceDb();
  const by = { userId: ctx.identity.userId, at: ctx.now };
  try {
    const runs = await raceBehindLock(
      async (trx) => {
        await lockReservation(trx, racedId);
        await updateReservation(trx, racedId, { phone: '2' }, by);
        await addAudit(trx, racedId, [{
          actorKind: 'user', origin: 'inbox', action: 'fields_changed',
          changes: { phone: { old: FIELDS.phone, new: '2' } },
        }], by);
      },
      () => [deleteReservationHandler({ ...ctx, db }, { id: racedId })],
      'commit',
    );
    expect(runs).toMatchObject([{ status: 'fulfilled', value: { status: 204 } }]);
    expect(await findReservation(db, racedId)).toBeUndefined();
    expect(await auditOf(db, racedId)).toMatchObject([{ action: 'deleted', changes: {} }]);
  } finally {
    await db.destroy();
  }
});

it('등록일시를 수정하면 한국 날짜와 변경 이력을 함께 저장한다', async () => {
  await seed();
  const registeredAt = '2026-12-14T15:05:00.000Z';
  const response = await request(PATCH, 'PATCH', '', { registeredAt }, { cookie: true });
  expect(response.status).toBe(200);
  expect(await read()).toMatchObject({ registeredAt, registeredDate: '2026-12-15' });
  expect(await audit()).toMatchObject([{ action: 'fields_changed', changes: { registeredAt: { new: registeredAt } } }]);
});

it('웹 방문완료 후 다시 조회해도 한국 시간으로 확정한 예약일시와 매출이 유지된다', async () => {
  const confirmedAt = '2027-10-27T01:00:00.000Z';
  const visitDate = '2027-10-27';
  await seed({ confirmedAt, visitDate, items: [{ ...ITEM, unitPrice: 275000, qty: 1 }], amount: 275000 }, { status: 'confirmed', everConfirmed: true });
  const res = await request(POST, 'POST', '/status', { to: 'visited', visitDate }, { cookie: true });
  expect(res.status).toBe(200);
  const saved = await read();
  expect(saved).toMatchObject({
    status: 'visited', confirmedAt, visitDate, bookingDate: visitDate, amount: 275000, autoVisited: false,
  });
  expect(await res.json()).toEqual({ reservation: saved });
  expect(await audit()).toMatchObject([{ action: 'status_changed', changes: { status: { old: 'confirmed', new: 'visited' } } }]);
});

import { addAudit, auditOf, findByThread, findReservation, insertReservation, type AuditLine } from '@/db/repos/reservations';
import { amountOf } from '@/domain/amount';
import { kstDateOf } from '@/domain/kst';
import { dateOfInstant } from '@/domain/reservation-status';
import { LIMITS } from '@/domain/schemas/reservation';
import type { CreateReservation, Origin, Reservation } from '@/domain/schemas/reservation';
import { appError } from '@/server/errors';
import type { Ctx } from '@/server/http';
import { created, type Reply } from '@/server/reply';

export const originOf = (ctx: Ctx): Origin => ctx.identity.via === 'bearer' ? 'inbox' : 'web';

export function assertBirthDate(birthDate: string | null | undefined, ctx: Ctx): void {
  if (birthDate != null && birthDate > kstDateOf(ctx.now)) {
    throw appError('VALIDATION', undefined, { birthDate: '생년월일이 오늘보다 뒤입니다.' });
  }
}

export async function createReservationHandler(
  ctx: Ctx,
  input: CreateReservation,
): Promise<Reply<{ reservation: Reservation }> | { reservation: Reservation }> {
  return ctx.db.transaction().execute(async trx => {
    const { isNew, reservation } = await insertOne(ctx, trx, input);
    return isNew ? created({ reservation }) : { reservation };
  });
}

export async function createBatchHandler(ctx: Ctx, input: { reservations: CreateReservation[] }) {
  const rows = input.reservations;
  const first = rows[0];
  return ctx.db.transaction().execute(async trx => {
    const reservations: Reservation[] = [];
    let inserted = 0;
    for (const [index, row] of rows.entries()) {
      if (row.channel !== first.channel || row.assetId !== first.assetId || row.threadId !== first.threadId) {
        throw appError('VALIDATION', '동반 예약의 채널과 대화를 확인해 주세요.');
      }
      if (row.birthDate && row.birthDate > kstDateOf(ctx.now)) {
        throw appError('VALIDATION', (index + 1) + '번째 생년월일을 확인해 주세요.',
          { [`reservations.${index}.birthDate`]: '생년월일이 오늘보다 뒤입니다.' });
      }
      const names = rows.filter((_, i) => i !== index).map(r => r.name).join(', ');
      const companion = row.companion && !/^(none|no|없음|n\/a|-)$/i.test(row.companion)
        ? row.companion : names.length <= LIMITS.raw ? names : '동반 ' + (rows.length - 1) + '명';
      const { reservation, isNew } = await insertOne(ctx, trx, { ...row, companion });
      if (isNew) inserted++;
      if (!isNew && (reservation.createdBy.id !== ctx.identity.userId ||
          reservation.threadId !== (row.threadId ?? null) || reservation.assetId !== (row.assetId ?? null))) {
        throw appError('VALIDATION', '기존 예약과 등록 정보가 다릅니다. 목록을 확인해 주세요.');
      }
      reservations.push(reservation);
    }
    if (inserted && inserted !== rows.length) {
      throw appError('VALIDATION', '이미 등록된 일행이 있습니다. 예약 목록을 확인해 주세요.');
    }
    return inserted ? created({ reservations }) : { reservations };
  });
}

async function insertOne(ctx: Ctx, trx: Ctx['db'], input: CreateReservation) {
  const { channel } = input;
  if (channel == null) {
    const message = '채널을 골라 주세요.';
    throw appError('CHANNEL_REQUIRED', message, { channel: message });
  }

  const origin = originOf(ctx);
  if ((input.source === 'web') !== (origin === 'web')) {
    throw appError('VALIDATION', undefined, { source: '등록 경로가 로그인한 곳과 다릅니다.' });
  }
  assertBirthDate(input.birthDate, ctx);

  const confirmedAt = input.confirmedAt ?? null;
  const registeredAt = input.registeredAt ?? ctx.now.toISOString();
  const registeredDate = kstDateOf(new Date(registeredAt));
  const userId = ctx.identity.userId;

  const isNew = await insertReservation(trx, {
    ...input,
    channel,
    assetId: input.assetId ?? null,
    threadId: input.threadId ?? null,
    threadCustomerName: input.threadCustomerName || null,
    memo: input.memo ?? '',
    amount: amountOf(input.items),
    confirmedAt,
    visitDate: dateOfInstant(confirmedAt),
    registeredAt,
    registeredDate,
    createdBy: userId,
  }, ctx.now);
  if (isNew) {
    const entry = { actorKind: 'user', origin, action: 'created', changes: {} } as const;
    await addAudit(trx, input.id, [entry], { userId, at: ctx.now });
  }

  const reservation = await findReservation(trx, input.id);
  // 같은 번호의 예약이 삭제됐다면 다시 요청할 때 새로 만들 수 있다.
  if (!reservation) throw appError('INTERNAL');
  return { isNew, reservation };
}

export async function threadReservationsHandler(
  ctx: Ctx,
  input: { assetId: string; threadId: string },
): Promise<{ reservations: Reservation[] }> {
  return { reservations: await findByThread(ctx.db, input.assetId, input.threadId) };
}

export async function reservationHandler(
  ctx: Ctx,
  input: { id: string },
): Promise<{ reservation: Reservation; audit: AuditLine[] }> {
  const reservation = await findReservation(ctx.db, input.id);
  if (!reservation) throw appError('NOT_FOUND');
  return { reservation, audit: await auditOf(ctx.db, input.id) };
}

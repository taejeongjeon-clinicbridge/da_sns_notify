import {
  addAudit, deleteReservation, findReservation, lockReservation, updateReservation,
} from '@/db/repos/reservations';
import { amountOf } from '@/domain/amount';
import { kstDateOf } from '@/domain/kst';
import { applyPatch, type PatchError } from '@/domain/reservation-patch';
import { applyStatusChange, type AuditEntry, type StatusError } from '@/domain/reservation-status';
import type { ChangeStatus, Item, PatchReservation, Reservation } from '@/domain/schemas/reservation';
import { appError, type AppError } from '@/server/errors';
import type { Ctx } from '@/server/http';
import { noContent, type Reply } from '@/server/reply';
import { assertBirthDate, originOf } from './reservations';

type RuleError = StatusError | PatchError | 'ITEMS_LOCKED_CANCELLED';
type Decision = { patch: Partial<Reservation>; audit: AuditEntry[] } | { error: RuleError };

const RULE_ERRORS: Record<RuleError, () => AppError> = {
  CONFIRM_NEEDS_DATETIME: () => appError('CONFIRM_NEEDS_DATETIME', '확정 일시를 넣으세요.'),
  CONFIRM_NEEDS_NEW_DATETIME: () => appError('CONFIRM_NEEDS_NEW_DATETIME', '방문일이 지난 예약입니다. 새 확정 일시를 넣으세요.'),
  VISIT_NEEDS_DATE: () => appError('VISIT_NEEDS_DATE', '방문일을 넣으세요.'),
  VISIT_IN_FUTURE: () => appError('VISIT_NEEDS_DATE', '방문일이 오늘보다 뒤입니다.'),
  REASON_NEEDS_CANCELLED: () => appError('VALIDATION', undefined, { cancelReason: '취소한 예약에만 사유를 넣습니다.' }),
  ITEMS_LOCKED_CANCELLED: () => appError('ITEMS_LOCKED_CANCELLED', '취소된 예약의 시술·금액은 고칠 수 없습니다.'),
};

/** 바뀐 것이 없으면 행과 기록을 그대로 둔다. */
async function change(
  ctx: Ctx,
  id: string,
  decide: (reservation: Reservation) => Decision,
): Promise<{ reservation: Reservation }> {
  const by = { userId: ctx.identity.userId, at: ctx.now };
  return ctx.db.transaction().execute(async (trx) => {
    const before = await lockReservation(trx, id);
    if (!before) throw appError('NOT_FOUND');

    const decided = decide(before);
    if ('error' in decided) throw RULE_ERRORS[decided.error]();
    if (decided.audit.length === 0) return { reservation: before };

    await updateReservation(trx, id, decided.patch, by);
    await addAudit(trx, id, decided.audit, by);
    const reservation = await findReservation(trx, id);
    if (!reservation) throw appError('INTERNAL');
    return { reservation };
  });
}

export function changeStatusHandler(
  ctx: Ctx,
  { id, ...input }: ChangeStatus & { id: string },
): Promise<{ reservation: Reservation }> {
  const request = { ...input, origin: originOf(ctx) };
  const today = kstDateOf(ctx.now);
  return change(ctx, id, (reservation) => {
    if (request.origin === 'web' && request.to === 'confirmed') {
      if (reservation.amount === null) throw appError('VALIDATION', '정산을 먼저 저장하세요.');
      if (!reservation.confirmedAt || (request.confirmedAt && request.confirmedAt !== reservation.confirmedAt)) {
        throw appError('CONFIRM_NEEDS_DATETIME', '먼저 일정을 확정하세요.');
      }
    }
    if (request.origin === 'web' && request.to === 'visited' && reservation.status !== 'confirmed') {
      throw appError('VALIDATION', '예약을 확정한 뒤 방문완료로 변경하세요.');
    }
    return applyStatusChange(reservation, request, today);
  });
}

export async function patchReservationHandler(
  ctx: Ctx,
  { id, ...input }: PatchReservation,
): Promise<{ reservation: Reservation }> {
  assertBirthDate(input.birthDate, ctx);
  const origin = originOf(ctx);
  const today = kstDateOf(ctx.now);
  return change(ctx, id, (reservation) => {
    if (origin === 'web' && input.confirmedAt && reservation.amount === null) {
      throw appError('VALIDATION', '정산을 먼저 저장하세요.');
    }
    return applyPatch(reservation, input, origin, today);
  });
}

export function putItemsHandler(
  ctx: Ctx,
  { id, items }: { id: string; items: Item[] },
): Promise<{ reservation: Reservation }> {
  const origin = originOf(ctx);
  return change(ctx, id, (reservation) => {
    if (reservation.status === 'cancelled') return { error: 'ITEMS_LOCKED_CANCELLED' };
    if (origin === 'web' && !items.length) throw appError('VALIDATION', '정산할 항목을 추가하세요.');
    if (JSON.stringify(reservation.items) === JSON.stringify(items)) return { patch: {}, audit: [] };

    const amount = amountOf(items);
    return {
      patch: { items, amount },
      audit: [{
        actorKind: 'user',
        origin,
        action: 'items_changed',
        changes: {
          amount: { old: reservation.amount, new: amount },
          itemCount: { old: reservation.items.length, new: items.length },
        },
      }],
    };
  });
}

export async function deleteReservationHandler(ctx: Ctx, { id }: { id: string }): Promise<Reply<null>> {
  const by = { userId: ctx.identity.userId, at: ctx.now };
  const origin = originOf(ctx);
  await ctx.db.transaction().execute(async (trx) => {
    if (!await lockReservation(trx, id)) throw appError('NOT_FOUND');

    await deleteReservation(trx, id);
    await addAudit(trx, id, [{ actorKind: 'user', origin, action: 'deleted', changes: {} }], by);
  });
  return noContent();
}

import { adminRows, findByIds } from '@/db/repos/reservations';
import { kstDateOf } from '@/domain/kst';
import { listPage, summarize } from '@/domain/reservation-admin';
import type { AdminFilter, AdminListQuery, ReservationAdminSummary } from '@/domain/reservation-admin';
import type { ReservationAdminListResponse } from '@/domain/schemas/reservation-admin';
import type { Ctx } from '@/server/http';

const PAGE_SIZE = 20;

export async function reservationAdminListHandler(ctx: Ctx, query: AdminListQuery): Promise<ReservationAdminListResponse> {
  const today = kstDateOf(ctx.now);
  // 두 조회가 같은 시점의 예약을 읽는다. 메모리에서는 기존 드라이버가 거래 중 연결을 단독으로 쓴다.
  return ctx.db.transaction().setIsolationLevel('repeatable read').execute(async (trx) => {
    const { ids, ...page } = listPage(await adminRows(trx), query, today, PAGE_SIZE);
    const rows = await findByIds(trx, ids);
    return { rows, ...page, pageSize: PAGE_SIZE };
  });
}

export async function reservationAdminSummaryHandler(ctx: Ctx, filter: AdminFilter): Promise<ReservationAdminSummary> {
  return summarize(await adminRows(ctx.db), filter, kstDateOf(ctx.now));
}

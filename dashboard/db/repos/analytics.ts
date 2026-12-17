import type { AnalyticsRow } from '../../domain/metrics';
import type { Db } from '../client';

export async function analyticsRows(db: Db, from: string, to: string): Promise<AnalyticsRow[]> {
  return db.selectFrom('reservations')
    .select([
      'id', 'channel', 'status', 'registered_date as registeredDate', 'visit_date as visitDate',
      'amount', 'items', 'nationality', 'gender', 'birth_date as birthDate',
      'interpreter_required as interpreterRequired', 'cancel_reason as cancelReason',
      'ever_confirmed as everConfirmed', 'ever_visited as everVisited',
    ])
    .where((eb) => eb.or([
      eb.between('registered_date', from, to),
      eb.between('visit_date', from, to),
    ]))
    .execute();
}

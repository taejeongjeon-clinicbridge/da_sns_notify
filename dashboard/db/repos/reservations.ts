import type { Insertable, Selectable, Updateable } from 'kysely';
import { kstDateOf } from '../../domain/kst';
import { bookingDateOf } from '../../domain/booking';
import type { AdminRow } from '../../domain/reservation-admin';
import type { AuditEntry, AuditLine, StatusState } from '../../domain/reservation-status';
import type { Reservation } from '../../domain/schemas/reservation';
import type { Db } from '../client';
import type { ReservationsTable } from '../types';

export type NewReservation = Omit<Reservation,
  'status' | 'cancelReason' | 'autoVisited' | 'everConfirmed' | 'everVisited' | 'needsCheck' | 'bookingDate' | 'createdBy' | 'updatedAt'
> & { createdBy: string };

type ReservationRow = Selectable<ReservationsTable> & { creator_name: string | null };
type ReservationColumns = Updateable<ReservationsTable>;
type RequiredInsertColumns = Pick<Insertable<ReservationsTable>, 'channel' | 'name' | 'items'>;

export interface ChangedBy {
  userId: string | null;
  at: Date;
}

export type { AuditLine } from '../../domain/reservation-status';

function toDate(value: string | null | undefined): Date | null | undefined {
  return value == null ? value : new Date(value);
}

// undefined인 열은 Kysely가 UPDATE에서 빼고, null인 열은 비운다.
function toColumns(r: NewReservation): ReservationColumns & RequiredInsertColumns;
function toColumns(r: Partial<Reservation>): ReservationColumns;
function toColumns(r: Partial<Omit<Reservation, 'createdBy'>>): ReservationColumns {
  const [first, second, third] = r.preferred ?? [];
  return {
    channel: r.channel,
    asset_id: r.assetId,
    thread_id: r.threadId,
    thread_customer_name: r.threadCustomerName,
    name: r.name,
    name_ko: r.nameKo,
    visit_kind: r.visitKind,
    budget: r.budget,
    treatment_history: r.treatmentHistory,
    companion: r.companion,
    concerns_ko: r.concernsKo,
    nationality: r.nationality,
    birth_date: r.birthDate,
    phone: r.phone,
    gender: r.gender,
    consult_required: r.consultRequired,
    interpreter_required: r.interpreterRequired,
    concerns: r.concerns,
    preferred1_date: first?.date,
    preferred1_at: toDate(first?.at),
    preferred1_raw: first?.raw,
    preferred2_date: second?.date,
    preferred2_at: toDate(second?.at),
    preferred2_raw: second?.raw,
    preferred3_date: third?.date,
    preferred3_at: toDate(third?.at),
    preferred3_raw: third?.raw,
    referral_category: r.referral?.category,
    referral_raw: r.referral?.raw,
    status: r.status,
    confirmed_at: toDate(r.confirmedAt),
    visit_date: r.visitDate,
    cancel_reason: r.cancelReason,
    memo: r.memo,
    items: r.items === undefined ? undefined : JSON.stringify(r.items),
    amount: r.amount,
    raw_text: r.rawText,
    auto_visited: r.autoVisited,
    ever_confirmed: r.everConfirmed,
    ever_visited: r.everVisited,
    needs_check: r.needsCheck,
  };
}

function toReservation(row: ReservationRow): Reservation {
  const confirmedAt = row.confirmed_at?.toISOString() ?? null;
  return {
    id: row.id,
    source: row.source,
    channel: row.channel,
    assetId: row.asset_id,
    threadId: row.thread_id,
    threadCustomerName: row.thread_customer_name,
    name: row.name,
    nameKo: row.name_ko,
    visitKind: row.visit_kind,
    budget: row.budget,
    treatmentHistory: row.treatment_history,
    companion: row.companion,
    ...(row.concerns_ko && { concernsKo: row.concerns_ko }),
    nationality: row.nationality,
    birthDate: row.birth_date,
    phone: row.phone,
    gender: row.gender,
    consultRequired: row.consult_required,
    interpreterRequired: row.interpreter_required,
    concerns: row.concerns,
    preferred: [
      { date: row.preferred1_date, at: row.preferred1_at?.toISOString() ?? null, raw: row.preferred1_raw },
      { date: row.preferred2_date, at: row.preferred2_at?.toISOString() ?? null, raw: row.preferred2_raw },
      { date: row.preferred3_date, at: row.preferred3_at?.toISOString() ?? null, raw: row.preferred3_raw },
    ],
    referral: { category: row.referral_category, raw: row.referral_raw },
    status: row.status,
    confirmedAt,
    visitDate: row.visit_date,
    cancelReason: row.cancel_reason,
    memo: row.memo,
    // jsonb가 바꾼 열쇠 순서를 API 스키마 순서로 돌린다.
    items: row.items.map(({ name, unitPrice, qty, eventMonth, custom, priceItemId }) => ({
      name, unitPrice, qty, eventMonth, custom, priceItemId,
    })),
    amount: row.amount,
    rawText: row.raw_text,
    autoVisited: row.auto_visited,
    everConfirmed: row.ever_confirmed,
    everVisited: row.ever_visited,
    needsCheck: row.needs_check,
    registeredAt: row.registered_at.toISOString(),
    registeredDate: row.registered_date,
    bookingDate: bookingDateOf({
      status: row.status, visitDate: row.visit_date, confirmedAt, preferred1Date: row.preferred1_date,
    }),
    createdBy: { id: row.created_by, name: row.creator_name },
    updatedAt: row.updated_at.toISOString(),
  };
}

function reservationQuery(db: Db) {
  return db.selectFrom('reservations as r')
    .innerJoin('users as u', 'u.id', 'r.created_by')
    .selectAll('r')
    .select('u.name as creator_name');
}

export async function adminRows(db: Db): Promise<AdminRow[]> {
  const rows = await db.selectFrom('reservations')
    .select([
      'id', 'channel', 'status', 'name', 'name_ko', 'thread_customer_name', 'phone_digits', 'registered_at', 'registered_date',
      'confirmed_at', 'visit_date', 'preferred1_date', 'preferred1_at', 'amount', 'cancel_reason', 'needs_check',
    ])
    .execute();

  return rows.map((row) => ({
    id: row.id,
    channel: row.channel,
    status: row.status,
    name: row.name,
    nameKo: row.name_ko,
    threadCustomerName: row.thread_customer_name,
    phoneDigits: row.phone_digits,
    registeredAt: row.registered_at.toISOString(),
    registeredDate: row.registered_date,
    confirmedAt: row.confirmed_at?.toISOString() ?? null,
    visitDate: row.visit_date,
    preferred1Date: row.preferred1_date,
    preferred1At: row.preferred1_at?.toISOString() ?? null,
    amount: row.amount,
    cancelReason: row.cancel_reason,
    needsCheck: row.needs_check,
  }));
}

export async function findByIds(db: Db, ids: readonly string[]): Promise<Reservation[]> {
  if (ids.length === 0) return [];
  const rows = await reservationQuery(db).where('r.id', 'in', ids).execute();
  const byId = new Map(rows.map((row) => [row.id, row]));
  const reservations: Reservation[] = [];
  for (const id of ids) {
    const row = byId.get(id.toLowerCase());
    if (row) reservations.push(toReservation(row));
  }
  return reservations;
}

export async function insertReservation(db: Db, r: NewReservation, savedAt?: Date): Promise<boolean> {
  const at = new Date(r.registeredAt);
  const row = await db.insertInto('reservations')
    .values({
      ...toColumns(r),
      id: r.id,
      source: r.source,
      registered_at: at,
      registered_date: r.registeredDate,
      created_by: r.createdBy,
      updated_at: savedAt ?? at,
    })
    .onConflict((oc) => oc.column('id').doNothing())
    .returning('id')
    .executeTakeFirst();
  return row !== undefined;
}

export async function findReservation(db: Db, id: string): Promise<Reservation | undefined> {
  const row = await reservationQuery(db).where('r.id', '=', id).executeTakeFirst();
  return row && toReservation(row);
}

export async function lockReservation(trx: Db, id: string): Promise<Reservation | undefined> {
  const row = await reservationQuery(trx).where('r.id', '=', id).forUpdate('r').executeTakeFirst();
  return row && toReservation(row);
}

export async function lockDueVisits(trx: Db, today: string, limit: number): Promise<(StatusState & { id: string })[]> {
  const due = await trx
    .selectFrom('reservations')
    .select(['id', 'status', 'confirmed_at', 'visit_date', 'cancel_reason', 'auto_visited', 'ever_confirmed', 'ever_visited'])
    .where('status', '=', 'confirmed')
    .where('visit_date', '<', today)
    .orderBy('id')
    .limit(limit)
    .forUpdate()
    .execute();
  return due.map((row) => ({
    id: row.id,
    status: row.status,
    confirmedAt: row.confirmed_at?.toISOString() ?? null,
    visitDate: row.visit_date,
    cancelReason: row.cancel_reason,
    autoVisited: row.auto_visited,
    everConfirmed: row.ever_confirmed,
    everVisited: row.ever_visited,
  }));
}

export async function findByThread(db: Db, assetId: string, threadId: string): Promise<Reservation[]> {
  const rows = await reservationQuery(db)
    .where('r.asset_id', '=', assetId)
    .where('r.thread_id', '=', threadId)
    .orderBy('r.registered_at', 'desc')
    .orderBy('r.id', 'desc')
    .execute();
  return rows.map(toReservation);
}

export async function updateReservation(trx: Db, id: string, patch: Partial<Reservation>, by: ChangedBy): Promise<void> {
  const registeredAt = patch.registeredAt === undefined ? undefined : new Date(patch.registeredAt);
  await trx.updateTable('reservations')
    .set({
      ...toColumns(patch),
      registered_at: registeredAt,
      registered_date: registeredAt && kstDateOf(registeredAt),
      updated_at: by.at,
      updated_by: by.userId,
    })
    .where('id', '=', id)
    .execute();
}

export async function deleteReservation(trx: Db, id: string): Promise<void> {
  await trx.deleteFrom('reservation_audit').where('reservation_id', '=', id).execute();
  await trx.deleteFrom('reservations').where('id', '=', id).execute();
}

export async function addAudit(trx: Db, id: string, entries: AuditEntry[], by: ChangedBy): Promise<void> {
  if (entries.length === 0) return;
  await trx.insertInto('reservation_audit')
    .values(entries.map((entry) => ({
      reservation_id: id,
      at: by.at,
      actor_id: entry.actorKind === 'auto' ? null : by.userId,
      actor_kind: entry.actorKind,
      origin: entry.origin,
      action: entry.action,
      changes: JSON.stringify(entry.changes),
    })))
    .execute();
}

export async function auditOf(db: Db, id: string): Promise<AuditLine[]> {
  const rows = await db.selectFrom('reservation_audit as a')
    .leftJoin('users as u', 'u.id', 'a.actor_id')
    .select(['a.at', 'u.name as actor_name', 'a.actor_kind', 'a.origin', 'a.action', 'a.changes'])
    .where('a.reservation_id', '=', id)
    .orderBy('a.id')
    .execute();
  return rows.map((row) => ({
    at: row.at.toISOString(),
    actorName: row.actor_name,
    actorKind: row.actor_kind,
    origin: row.origin,
    action: row.action,
    changes: row.changes,
  }));
}

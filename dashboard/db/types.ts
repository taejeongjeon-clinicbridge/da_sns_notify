// 손으로 적는 DB 형. db/migrations 의 SQL 과 같아야 한다.
import type { ColumnType, Generated, Insertable, Selectable } from 'kysely';
import type { AuditEntry, Changes } from '../domain/reservation-status';
import type { Item, Reservation } from '../domain/schemas/reservation';

export interface UsersTable {
  id: Generated<string>;
  auth_sub: string;
  email: string;
  name: string | null;
  role: 'counselor' | 'admin';
  created_at: ColumnType<Date, Date | undefined, never>;
  last_seen_at: ColumnType<Date, Date | undefined, Date>;
}

/** kst_date 는 'YYYY-MM-DD'(KST 달력 날짜)다. 앱이 kstDateOf 로 계산해 넣는다. */
export interface InboundNamedTable {
  id: Generated<number>;
  kst_date: string;
  asset_id: string;
  channel: 'instagram_direct' | 'wec';
  sender_name: string;
  first_detected_at: Date;
  reported_by: string;
  created_at: ColumnType<Date, Date | undefined, never>;
}

export interface InboundUnnamedTable {
  id: Generated<number>;
  client_id: string;
  kst_date: string;
  asset_id: string;
  channel: 'instagram_direct' | 'wec';
  count: number;
  detected_at: Date;
  reported_by: string;
  created_at: ColumnType<Date, Date | undefined, never>;
}

export interface DetectionHeartbeatsTable {
  id: Generated<number>;
  asset_id: string;
  received_at: Date;
  ig_open: boolean;
  wa_open: boolean;
  reported_by: string;
}

export interface ReservationsTable {
  id: ColumnType<string, string | undefined, never>;
  source: ColumnType<Reservation['source'], Reservation['source'], never>;
  channel: Reservation['channel'];
  asset_id: string | null;
  thread_id: string | null;
  thread_customer_name: string | null;
  name: string;
  name_ko: Generated<string>;
  visit_kind: Generated<string>;
  budget: Generated<string>;
  treatment_history: Generated<string>;
  companion: Generated<string>;
  concerns_ko: Generated<string>;
  nationality: Generated<string>;
  birth_date: string | null;
  phone: Generated<string>;
  phone_digits: ColumnType<string, never, never>;
  gender: Generated<Reservation['gender']>;
  consult_required: Generated<Reservation['consultRequired']>;
  interpreter_required: Generated<Reservation['interpreterRequired']>;
  concerns: Generated<string>;
  preferred1_date: string | null;
  preferred1_at: Date | null;
  preferred1_raw: Generated<string>;
  preferred2_date: string | null;
  preferred2_at: Date | null;
  preferred2_raw: Generated<string>;
  preferred3_date: string | null;
  preferred3_at: Date | null;
  preferred3_raw: Generated<string>;
  referral_category: Generated<Reservation['referral']['category']>;
  referral_raw: Generated<string>;
  status: Generated<Reservation['status']>;
  confirmed_at: Date | null;
  visit_date: string | null;
  cancel_reason: Reservation['cancelReason'];
  memo: Generated<string>;
  items: ColumnType<Item[], string, string>;
  amount: number | null;
  raw_text: Generated<string>;
  auto_visited: Generated<boolean>;
  ever_confirmed: Generated<boolean>;
  ever_visited: Generated<boolean>;
  needs_check: Generated<boolean>;
  registered_at: Date;
  registered_date: string;
  created_by: ColumnType<string, string, never>;
  updated_at: Generated<Date>;
  updated_by: string | null;
}

export interface ReservationAuditTable {
  id: ColumnType<number, never, never>;
  reservation_id: string;
  at: Date;
  actor_id: string | null;
  actor_kind: AuditEntry['actorKind'];
  origin: AuditEntry['origin'];
  action: AuditEntry['action'];
  changes: ColumnType<Changes, string, never>;
}

export interface AiParseCallsTable {
  id: ColumnType<number, never, never>;
  user_id: string;
  at: Date;
  source: string;
  ok: boolean;
  char_count: number;
}

export interface PriceItemsTable {
  id: ColumnType<string, string | undefined, never>;
  name: string;
  price: number;
  keywords: ColumnType<string[], string | undefined, string>;
  event_month: string | null;
  updated_at: Generated<Date>;
  updated_by: string;
}

export interface Database {
  extension_sessions: { token_hash: string; created_at: Generated<Date> };
  users: UsersTable;
  inbound_named: InboundNamedTable;
  inbound_unnamed: InboundUnnamedTable;
  detection_heartbeats: DetectionHeartbeatsTable;
  reservations: ReservationsTable;
  reservation_audit: ReservationAuditTable;
  ai_parse_calls: AiParseCallsTable;
  price_items: PriceItemsTable;
}

export type UserRow = Selectable<UsersTable>;
export type NewUser = Insertable<UsersTable>;

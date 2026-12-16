// 손으로 적는 DB 형. db/migrations 의 SQL 과 같아야 한다.
import type { ColumnType, Generated, Insertable, Selectable } from 'kysely';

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

export interface Database {
  users: UsersTable;
  inbound_named: InboundNamedTable;
  inbound_unnamed: InboundUnnamedTable;
  detection_heartbeats: DetectionHeartbeatsTable;
}

export type UserRow = Selectable<UsersTable>;
export type NewUser = Insertable<UsersTable>;

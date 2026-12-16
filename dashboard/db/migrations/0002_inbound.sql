-- 0002_inbound.sql (3단계)
create table inbound_named (
  id bigint generated always as identity primary key,
  kst_date date not null,
  asset_id text not null,
  channel text not null check (channel in ('instagram_direct','wec')),
  sender_name text not null check (char_length(sender_name) between 1 and 200),
  first_detected_at timestamptz not null,
  reported_by uuid not null references users(id),
  created_at timestamptz not null default now(),
  unique (kst_date, asset_id, channel, sender_name)
);
create table inbound_unnamed (
  id bigint generated always as identity primary key,
  client_id uuid not null unique,
  kst_date date not null,
  asset_id text not null,
  channel text not null check (channel in ('instagram_direct','wec')),
  count integer not null check (count between 1 and 500),
  detected_at timestamptz not null,
  reported_by uuid not null references users(id),
  created_at timestamptz not null default now()
);
create index on inbound_unnamed (asset_id, kst_date);
create table detection_heartbeats (
  id bigint generated always as identity primary key,
  asset_id text not null,
  received_at timestamptz not null,
  ig_open boolean not null,
  wa_open boolean not null,
  reported_by uuid not null references users(id)
);
create index on detection_heartbeats (asset_id, received_at);

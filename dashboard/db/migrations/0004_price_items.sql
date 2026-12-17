-- 0004_price_items.sql (5단계)
create table price_items (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 200),
  price bigint not null check (price between 0 and 1000000000),
  keywords jsonb not null default '[]',
  event_month text check (event_month ~ '^20[0-9]{2}-(0[1-9]|1[0-2])$'),   -- null = 공통
  updated_at timestamptz not null default now(),
  updated_by uuid not null references users(id)
);
create unique index price_items_name_month on price_items (name, coalesce(event_month, ''));

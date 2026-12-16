-- 0001_users.sql (1단계)
create table users (
  id uuid primary key default gen_random_uuid(),
  auth_sub text not null unique,
  email text not null,
  name text,
  role text not null check (role in ('counselor','admin')),
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);

-- 0003_reservations.sql (4단계)
create table reservations (
  id uuid primary key default gen_random_uuid(),
  source text not null check (source in ('inbox_bubble','inbox_paste','web')),   -- 등록 경로
  channel text not null check (channel in ('instagram_direct','wec')),
  asset_id text,
  thread_id text,                -- thread_id = selected_item_id. 웹 등록은 둘 다 null
  thread_customer_name text,                    -- 읽을 수 있을 때만(0단계 확인)
  name text not null check (char_length(btrim(name)) between 1 and 200),         -- 여권 영문 이름, 고객이 쓴 그대로
  nationality text not null default '',
  birth_date date,
  phone text not null default '',
  phone_digits text generated always as (regexp_replace(phone, '\D', '', 'g')) stored,
  gender text not null default 'unknown' check (gender in ('female','male','unknown')),
  consult_required text not null default 'unknown' check (consult_required in ('yes','no','unknown')),
  interpreter_required text not null default 'unknown' check (interpreter_required in ('yes','no','unknown')),
  concerns text not null default '',            -- 원문 그대로
  preferred1_date date,
  preferred1_at timestamptz,
  preferred1_raw text not null default '',   -- 아래 "희망 일시" 규칙
  preferred2_date date,
  preferred2_at timestamptz,
  preferred2_raw text not null default '',
  preferred3_date date,
  preferred3_at timestamptz,
  preferred3_raw text not null default '',
  referral_category text not null default 'unknown'
    check (referral_category in ('instagram','google','friend','tiktok','youtube','other','unknown')),
  referral_raw text not null default '',
  status text not null default 'reviewing' check (status in ('reviewing','confirmed','visited','cancelled')),
  confirmed_at timestamptz,
  visit_date date,
  cancel_reason text check (cancel_reason in ('no_show','customer_request','schedule_unavailable','other')),
  memo text not null default '',
  items jsonb not null default '[]',            -- 가격표 값을 복사해 둔 것. [{name, unitPrice, qty, eventMonth, custom, priceItemId}]
  amount bigint,                                -- items 합계. items 가 비면 null(= 금액 미입력). 0 과 다르다
  raw_text text not null default '',            -- 마지막으로 읽힌 원문
  auto_visited boolean not null default false,
  ever_confirmed boolean not null default false,
  ever_visited boolean not null default false,   -- 도달 기준(기획서 §8-1)
  registered_at timestamptz not null,
  registered_date date not null,   -- 둘 다 핸들러의 ctx.now 하나에서 만든다(DB 시계 안 씀)
  created_by uuid not null references users(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id),
  check ((jsonb_array_length(items) = 0) = (amount is null)),
  check (status <> 'confirmed' or confirmed_at is not null),
  check (status <> 'visited' or visit_date is not null),
  check (status = 'cancelled' or cancel_reason is null),
  check (source = 'web' or (asset_id is not null and thread_id is not null)),
  check (preferred1_at is null or preferred1_date is not null),
  check (preferred2_at is null or preferred2_date is not null),
  check (preferred3_at is null or preferred3_date is not null)
);
create index on reservations (asset_id, thread_id) where thread_id is not null;
create index on reservations (registered_date);
create index on reservations (visit_date);
create index on reservations (status);
create table reservation_audit (               -- 예약 변경 기록
  id bigint generated always as identity primary key,
  reservation_id uuid not null,                 -- FK 없음(삭제 뒤에도 삭제 기록이 남는다)
  at timestamptz not null,                      -- ctx.now
  actor_id uuid references users(id),           -- 자동이면 null
  actor_kind text not null check (actor_kind in ('user','auto')),
  origin text not null check (origin in ('web','inbox','system')),
  action text not null check (action in
    ('created','fields_changed','status_changed','confirmed_at_changed','items_changed','deleted')),
  changes jsonb not null default '{}',           -- {"<field>": {"old": …, "new": …}}. items_changed 는 amount, itemCount 만
  check ((actor_kind = 'auto') = (actor_id is null))   -- 자동으로 바뀐 줄에는 사람이 없고, 사람이 바꾼 줄에는 반드시 있다
);
create index on reservation_audit (reservation_id, at);
create table ai_parse_calls (                  -- 호출 제한용. 글은 저장하지 않는다
  id bigint generated always as identity primary key,
  user_id uuid not null references users(id),
  at timestamptz not null,                      -- ctx.now
  source text not null,
  ok boolean not null,
  char_count integer not null
);
create index on ai_parse_calls (user_id, at);

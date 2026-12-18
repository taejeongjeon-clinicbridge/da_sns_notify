-- 기기별로 자동 접속을 해제할 수 있도록 갱신 키의 검증값만 보관한다.
create table extension_sessions (
  token_hash text primary key,
  created_at timestamptz not null default now()
);
alter table extension_sessions enable row level security;

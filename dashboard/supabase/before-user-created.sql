-- 운영 Supabase의 SQL Editor에서 적용한 뒤 Auth Hooks에서 선택한다.
-- 회사 도메인을 변경하면 ALLOWED_EMAIL_DOMAIN과 이 값도 함께 바꾼다.
begin;
create schema if not exists sns_notify_auth;
revoke all on schema sns_notify_auth from public, anon, authenticated;
create or replace function sns_notify_auth.before_user_created(event jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  address text := lower(coalesce(event->'user'->>'email', ''));
  allowed_domain constant text := 'clinicbridge.co.kr';
begin
  if address !~ '^[^@[:space:]]+@[^@[:space:]]+$'
     or split_part(address, '@', 2) <> allowed_domain then
    return jsonb_build_object('error', jsonb_build_object(
      'http_code', 403, 'message', '회사 계정으로 로그인하세요.'
    ));
  end if;
  return '{}'::jsonb;
end;
$$;
revoke execute on function sns_notify_auth.before_user_created(jsonb) from public, anon, authenticated;
grant usage on schema sns_notify_auth to supabase_auth_admin;
grant execute on function sns_notify_auth.before_user_created(jsonb) to supabase_auth_admin;
commit;

-- Boardroom 025 (12/15/26): removing someone ends their sign-ins at once.
-- br_user_security is keyed by email (a person is added to a board by email), so removing someone can forget their
-- remembered devices without looking up their login. br_end_sessions ends every website sign-in for an email (its
-- refresh tokens and sessions), callable only by the server.

drop table if exists br_user_security;
create table br_user_security (
  email text primary key,
  devices_epoch int not null default 0,
  code_opt_in boolean not null default false,
  updated_at timestamptz not null default now()
);
alter table br_user_security enable row level security;

create or replace function public.br_end_sessions(p_email text) returns int
language plpgsql security definer set search_path = public, auth as $$
declare uid uuid; n int := 0;
begin
  select id into uid from auth.users where lower(email) = lower(trim(p_email)) limit 1;
  if uid is null then return 0; end if;
  delete from auth.refresh_tokens where user_id::text = uid::text;
  delete from auth.sessions where user_id = uid;
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.br_end_sessions(text) from public, anon, authenticated;
grant execute on function public.br_end_sessions(text) to service_role;

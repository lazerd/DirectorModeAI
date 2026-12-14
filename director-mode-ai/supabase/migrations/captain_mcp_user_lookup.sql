-- CaptainMode AI connector: the ClubMode sign-in proves an email; this maps it
-- to the auth user whose teams the connector may show. Service role only.
create or replace function public.auth_user_id_for_email(p_email text)
returns uuid
language sql
security definer
set search_path = auth, public
as $$
  select id from auth.users where lower(email) = lower(trim(p_email)) order by created_at limit 1
$$;
revoke all on function public.auth_user_id_for_email(text) from public, anon, authenticated;
grant execute on function public.auth_user_id_for_email(text) to service_role;

-- Boardroom 027 (12/18/26): a hard monthly limit on what one club can spend on Boardroom's AI.
-- Each AI call reserves its worst-case cost BEFORE it is sent; the call is refused if the reservation would pass the
-- limit. Afterwards the reservation is replaced by the real cost. A call that dies midway keeps its reservation.
-- The row lock in the upsert means two calls at once can't both slip under the limit. Months are Pacific time.
create table if not exists br_ai_months (
  org_id uuid not null references br_orgs(id) on delete cascade,
  month date not null,
  spent_micro bigint not null default 0 check (spent_micro >= 0),
  updated_at timestamptz not null default now(),
  primary key (org_id, month)
);
alter table br_ai_months enable row level security;
-- No policies: only the server (service role) reads or writes this table.

-- Returns the month charged, or null when the limit would be passed.
create or replace function br_ai_reserve(p_org uuid, p_amount bigint, p_cap bigint) returns date
language plpgsql security definer set search_path = public as $$
declare m date := date_trunc('month', now() at time zone 'America/Los_Angeles')::date; got date;
begin
  if p_amount is null or p_amount < 0 or p_cap is null or p_amount > p_cap then return null; end if;
  insert into br_ai_months as x (org_id, month, spent_micro) values (p_org, m, p_amount)
  on conflict (org_id, month) do update set spent_micro = x.spent_micro + excluded.spent_micro, updated_at = now()
    where x.spent_micro + excluded.spent_micro <= p_cap
  returning x.month into got;
  return got;
end $$;

create or replace function br_ai_settle(p_org uuid, p_month date, p_reserved bigint, p_actual bigint) returns void
language sql security definer set search_path = public as $$
  update br_ai_months set spent_micro = greatest(0, spent_micro - p_reserved + greatest(0, p_actual)), updated_at = now()
  where org_id = p_org and month = p_month;
$$;
revoke all on function br_ai_reserve(uuid, bigint, bigint) from public, anon, authenticated;
revoke all on function br_ai_settle(uuid, date, bigint, bigint) from public, anon, authenticated;
grant execute on function br_ai_reserve(uuid, bigint, bigint) to service_role;
grant execute on function br_ai_settle(uuid, date, bigint, bigint) to service_role;

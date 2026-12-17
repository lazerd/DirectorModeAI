-- 12/17/26: NorCal "Player Availability" sync. The captain's Chrome add-on posts the page it sees
-- (logged in as the captain) and ClubMode reads it. Raw HTML is kept so the reader can be fixed
-- and re-run without the captain doing anything.
create table if not exists captain_norcal_snapshots (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references captain_teams(id) on delete cascade,
  url text,
  html text not null,
  received_at timestamptz not null default now(),
  parsed jsonb,
  applied int not null default 0,
  error text
);
create index if not exists captain_norcal_snapshots_team on captain_norcal_snapshots (team_id, received_at desc);
alter table captain_norcal_snapshots enable row level security;

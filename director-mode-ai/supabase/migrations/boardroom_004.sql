-- Strategic plan objectives (carry across board turnover) + personal calendar feed tokens.
create table if not exists br_objectives (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references br_orgs(id) on delete cascade,
  title text not null,
  area text,                                  -- Membership | Finance | Facilities | Golf | Racquets | F&B | Governance | Staff | Other
  measure text,                               -- how the board will know it's done
  owner_id uuid null references br_people(id) on delete set null,
  committee text,
  status text not null default 'on_track',    -- on_track | at_risk | off_track | done
  pct int not null default 0 check (pct between 0 and 100),
  target_date date,
  update_note text,
  updated_at timestamptz default now(),
  created_at timestamptz default now()
);
create index if not exists br_objectives_org on br_objectives(org_id);
alter table br_objectives enable row level security;

alter table br_people add column if not exists cal_token text unique;

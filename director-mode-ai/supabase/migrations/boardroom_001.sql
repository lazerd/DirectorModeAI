-- ClubMode Boardroom: board governance + financial intelligence.
-- Every table is RLS-on with NO policies: only the service role (server routes that check
-- board membership in src/lib/boardroom/access.ts) reads or writes. Same pattern as sms_consents.

create table if not exists br_orgs (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  slug text unique not null,
  club_id uuid null,
  legal_name text,
  entity_form text default 'ca_mutual_benefit',      -- ca_mutual_benefit | ca_public_benefit | hoa_davis_stirling | other
  state text default 'CA',
  tax_status text default '501c7',
  ein text,
  fiscal_year_start_month int default 1,
  is_demo boolean default false,
  settings jsonb not null default '{}'::jsonb,
  created_at timestamptz default now()
);

create table if not exists br_people (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references br_orgs(id) on delete cascade,
  email text not null,
  name text not null,
  is_demo_persona boolean default false,
  created_at timestamptz default now(),
  unique (org_id, email)
);

-- role: president | vice_president | secretary | treasurer | director | gm | committee_member | admin | guest
create table if not exists br_roles (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references br_orgs(id) on delete cascade,
  person_id uuid not null references br_people(id) on delete cascade,
  role text not null,
  committee text,
  voting boolean not null default false,
  term_start date not null default current_date,
  term_end date null,
  created_at timestamptz default now()
);
create index if not exists br_roles_person on br_roles(person_id);

-- Governing documents, versioned. kind: bylaws | articles | policy | rules | ccr | other
create table if not exists br_documents (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references br_orgs(id) on delete cascade,
  kind text not null,
  title text not null,
  precedence int not null default 50,     -- lower wins: statute 0, articles 10, bylaws 20, policy 40, rules 50
  created_at timestamptz default now()
);

create table if not exists br_doc_versions (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references br_orgs(id) on delete cascade,
  document_id uuid not null references br_documents(id) on delete cascade,
  version_label text not null,
  adopted_date date,
  effective_from date,
  effective_to date,
  status text not null default 'verified',  -- draft | verified
  source_text text not null,
  uploaded_by uuid null references br_people(id),
  created_at timestamptz default now()
);

create table if not exists br_sections (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references br_orgs(id) on delete cascade,
  document_id uuid not null references br_documents(id) on delete cascade,
  version_id uuid not null references br_doc_versions(id) on delete cascade,
  ref text not null,
  heading text not null,
  body text not null,
  ord int not null,
  tsv tsvector generated always as (to_tsvector('english', coalesce(heading,'') || ' ' || coalesce(body,''))) stored
);
create index if not exists br_sections_tsv on br_sections using gin(tsv);
create index if not exists br_sections_ver on br_sections(version_id);

-- Executable governance rules extracted from the bylaws (AI proposes, secretary verifies).
create table if not exists br_rules (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references br_orgs(id) on delete cascade,
  key text not null,                         -- board_quorum, board_action, dues_increase, assessment, ...
  label text not null,
  route text not null,                       -- delegated | board_meeting | written_consent | members | multiple_steps
  params jsonb not null default '{}'::jsonb, -- {quorum:{kind,value}, threshold:{kind,value}, ...}
  section_ref text,
  quote text,
  status text not null default 'verified',   -- extracted | verified
  verified_by uuid null references br_people(id),
  created_at timestamptz default now(),
  unique (org_id, key)
);

-- kind: regular | special | annual | executive
create table if not exists br_meetings (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references br_orgs(id) on delete cascade,
  kind text not null default 'regular',
  title text not null,
  starts_at timestamptz not null,
  location text,
  status text not null default 'scheduled',  -- scheduled | held | cancelled
  notice_sent_at timestamptz,
  created_at timestamptz default now()
);

create table if not exists br_attendance (
  meeting_id uuid not null references br_meetings(id) on delete cascade,
  person_id uuid not null references br_people(id) on delete cascade,
  present boolean not null default true,
  primary key (meeting_id, person_id)
);

-- kind: information | discussion | decision | consent
create table if not exists br_agenda_items (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references br_orgs(id) on delete cascade,
  meeting_id uuid not null references br_meetings(id) on delete cascade,
  ord int not null default 0,
  title text not null,
  kind text not null default 'discussion',
  body text,
  presenter text,
  restricted boolean not null default false, -- executive session: never leaves the portal
  created_at timestamptz default now()
);

-- status: draft | open | carried | failed | withdrawn | disputed
-- method: roll_call | counted | voice | unanimous_consent | written_consent | secret_ballot
create table if not exists br_motions (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references br_orgs(id) on delete cascade,
  meeting_id uuid null references br_meetings(id) on delete set null,
  title text not null,
  body text not null,
  version int not null default 1,
  category text not null default 'general',
  amount_cents bigint null,
  method text not null default 'roll_call',
  status text not null default 'draft',
  preflight jsonb,
  restricted boolean not null default false,
  moved_by uuid null references br_people(id),
  seconded_by uuid null references br_people(id),
  created_by uuid null references br_people(id),
  opens_at timestamptz,
  closes_at timestamptz,
  decided_at timestamptz,
  result jsonb,
  created_at timestamptz default now()
);

create table if not exists br_motion_versions (
  id uuid primary key default gen_random_uuid(),
  motion_id uuid not null references br_motions(id) on delete cascade,
  version int not null,
  title text not null,
  body text not null,
  amount_cents bigint null,
  created_by uuid null references br_people(id),
  created_at timestamptz default now(),
  unique (motion_id, version)
);

-- Named votes and written consents. A row per person per motion version.
create table if not exists br_votes (
  id uuid primary key default gen_random_uuid(),
  motion_id uuid not null references br_motions(id) on delete cascade,
  motion_version int not null,
  person_id uuid not null references br_people(id) on delete cascade,
  choice text not null,                      -- yes | no | abstain | recuse
  cast_at timestamptz default now(),
  unique (motion_id, motion_version, person_id)
);

-- Secret ballots: who voted is kept apart from what was chosen. No join key exists.
create table if not exists br_ballot_turnout (
  motion_id uuid not null references br_motions(id) on delete cascade,
  motion_version int not null,
  person_id uuid not null references br_people(id) on delete cascade,
  primary key (motion_id, motion_version, person_id)
);
create table if not exists br_ballots (
  id uuid primary key default gen_random_uuid(),
  motion_id uuid not null references br_motions(id) on delete cascade,
  motion_version int not null,
  choice text not null
);

create table if not exists br_recusals (
  motion_id uuid not null references br_motions(id) on delete cascade,
  person_id uuid not null references br_people(id) on delete cascade,
  reason text,
  created_at timestamptz default now(),
  primary key (motion_id, person_id)
);

create table if not exists br_nudges (
  id uuid primary key default gen_random_uuid(),
  motion_id uuid references br_motions(id) on delete cascade,
  poll_id uuid null,
  person_id uuid not null references br_people(id) on delete cascade,
  channel text not null default 'email',
  sent boolean not null default false,
  created_at timestamptz default now()
);

-- Temperature checks: non-binding, anonymous when anonymous=true (participation kept apart from answers).
create table if not exists br_polls (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references br_orgs(id) on delete cascade,
  question text not null,
  options jsonb not null default '["Support","Neutral","Oppose"]'::jsonb,
  anonymous boolean not null default true,
  status text not null default 'open',
  closes_at timestamptz,
  created_by uuid null references br_people(id),
  created_at timestamptz default now()
);
create table if not exists br_poll_turnout (
  poll_id uuid not null references br_polls(id) on delete cascade,
  person_id uuid not null references br_people(id) on delete cascade,
  primary key (poll_id, person_id)
);
create table if not exists br_poll_answers (
  id uuid primary key default gen_random_uuid(),
  poll_id uuid not null references br_polls(id) on delete cascade,
  option text not null,
  person_id uuid null references br_people(id) on delete cascade  -- only when the poll is NOT anonymous
);

-- status: draft | approved. Approved minutes are corrected only by a new version.
create table if not exists br_minutes (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references br_orgs(id) on delete cascade,
  meeting_id uuid null references br_meetings(id) on delete set null,
  meeting_date date not null,
  title text not null,
  body text not null,
  status text not null default 'draft',
  version int not null default 1,
  approved_at timestamptz,
  created_at timestamptz default now(),
  tsv tsvector generated always as (to_tsvector('english', coalesce(title,'') || ' ' || coalesce(body,''))) stored
);
create index if not exists br_minutes_tsv on br_minutes using gin(tsv);

-- Institutional memory. status: adopted | defeated | expired | amended | rescinded | superseded | disputed | withdrawn | pending_review
create table if not exists br_decisions (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references br_orgs(id) on delete cascade,
  title text not null,
  resolution text not null,
  rationale text,
  decided_on date not null,
  status text not null default 'adopted',
  review_status text not null default 'approved',  -- pending | approved (AI-extracted ones start pending)
  motion_id uuid null references br_motions(id) on delete set null,
  minutes_id uuid null references br_minutes(id) on delete set null,
  source_excerpt text,
  tally jsonb,
  amount_cents bigint,
  tags text[] not null default '{}',
  superseded_by uuid null references br_decisions(id),
  restricted boolean not null default false,
  created_at timestamptz default now(),
  tsv tsvector generated always as (to_tsvector('english', coalesce(title,'') || ' ' || coalesce(resolution,'') || ' ' || coalesce(rationale,''))) stored
);
create index if not exists br_decisions_tsv on br_decisions using gin(tsv);

create table if not exists br_action_items (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references br_orgs(id) on delete cascade,
  decision_id uuid null references br_decisions(id) on delete set null,
  title text not null,
  owner_id uuid null references br_people(id) on delete set null,
  due_date date,
  status text not null default 'open',   -- open | blocked | completed
  budget_cents bigint,
  spent_cents bigint,
  notes text,
  completed_at timestamptz,
  created_at timestamptz default now()
);

create table if not exists br_conflicts (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references br_orgs(id) on delete cascade,
  person_id uuid not null references br_people(id) on delete cascade,
  year int not null,
  disclosure text not null,
  created_at timestamptz default now(),
  unique (org_id, person_id, year)
);

-- Financials. statement: pl | bs. Amounts in integer cents.
create table if not exists br_fin_periods (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references br_orgs(id) on delete cascade,
  label text not null,
  period_start date not null,
  period_end date not null,
  status text not null default 'draft',   -- draft | approved
  source_note text,
  created_at timestamptz default now()
);
create table if not exists br_fin_lines (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references br_orgs(id) on delete cascade,
  period_id uuid not null references br_fin_periods(id) on delete cascade,
  account text not null,
  statement text not null default 'pl',
  category text,                -- USFRC-aligned category key (src/lib/boardroom/usfrc.ts)
  mapping_approved boolean not null default false,
  actual_cents bigint not null default 0,
  budget_cents bigint,
  prior_cents bigint
);
create index if not exists br_fin_lines_period on br_fin_lines(period_id);

create table if not exists br_briefs (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references br_orgs(id) on delete cascade,
  period_id uuid not null references br_fin_periods(id) on delete cascade,
  status text not null default 'draft',   -- draft | management_review | approved
  insights jsonb not null default '[]'::jsonb,
  metrics jsonb not null default '{}'::jsonb,
  gm_note text,
  approved_by uuid null references br_people(id),
  approved_at timestamptz,
  created_at timestamptz default now()
);

-- Capital / reserve study
create table if not exists br_components (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references br_orgs(id) on delete cascade,
  name text not null,
  category text not null default 'facility',  -- tennis | aquatics | clubhouse | grounds | golf | marina | facility
  quantity numeric,
  unit text,
  install_year int not null,
  useful_life int not null,
  remaining_life_override int,
  condition text default 'fair',              -- good | fair | poor | critical
  cost_cents bigint not null,
  cost_source text,
  cost_year int,
  notes text,
  created_at timestamptz default now()
);

create table if not exists br_reserve_settings (
  org_id uuid primary key references br_orgs(id) on delete cascade,
  reserve_cents bigint not null default 0,
  committed_cents bigint not null default 0,
  annual_contribution_cents bigint not null default 0,
  floor_cents bigint not null default 0,
  inflation_pct numeric not null default 3,
  interest_pct numeric not null default 1,
  member_units int not null default 0,
  as_of date default current_date
);

-- IRS Form 990 data (public, via ProPublica Nonprofit Explorer) for peer benchmarks.
create table if not exists br_benchmarks (
  ein text not null,
  tax_year int not null,
  name text not null,
  city text,
  state text,
  club_type text,               -- swim_tennis | tennis | golf_country | yacht | athletic | other
  revenue bigint, expenses bigint, assets bigint, liabilities bigint, net_assets bigint,
  program_revenue bigint, investment_income bigint, salaries bigint, payroll_tax bigint,
  mortgage bigint,
  fetched_at timestamptz default now(),
  primary key (ein, tax_year)
);

create table if not exists br_ask_log (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references br_orgs(id) on delete cascade,
  person_id uuid null references br_people(id) on delete set null,
  channel text not null default 'portal',   -- portal | mcp
  question text not null,
  answer jsonb,
  cost_micro bigint,
  created_at timestamptz default now()
);

create table if not exists br_audit (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references br_orgs(id) on delete cascade,
  person_id uuid null references br_people(id) on delete set null,
  action text not null,
  target text,
  detail jsonb,
  created_at timestamptz default now()
);
create index if not exists br_audit_org on br_audit(org_id, created_at desc);

-- Signups from the public landing page.
create table if not exists br_leads (
  id uuid primary key default gen_random_uuid(),
  name text, email text not null, club text, role text, message text,
  created_at timestamptz default now()
);

do $$ declare t text; begin
  foreach t in array array['br_orgs','br_people','br_roles','br_documents','br_doc_versions','br_sections','br_rules',
    'br_meetings','br_attendance','br_agenda_items','br_motions','br_motion_versions','br_votes','br_ballot_turnout',
    'br_ballots','br_recusals','br_nudges','br_polls','br_poll_turnout','br_poll_answers','br_minutes','br_decisions',
    'br_action_items','br_conflicts','br_fin_periods','br_fin_lines','br_briefs','br_components','br_reserve_settings',
    'br_benchmarks','br_ask_log','br_audit','br_leads']
  loop execute format('alter table %I enable row level security', t); end loop;
end $$;

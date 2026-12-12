-- Boardroom security build (12/12/26). Additive only.
--
-- 1. br_operator_access: application-level log of ClubMode's own access to a REAL club's pages, API and AI
--    connector (platform owner, or an administrator session without a club seat). Who, which club, the path or
--    action, the reason given, when. Never contents. It does NOT capture direct database access.
-- 2. br_people.access_removed_on / _at / _by: "Remove access now". Roles get term_end = today, and any role ending
--    on or before access_removed_on stops opening Boardroom immediately (security.ts roleSurvivesRemoval).
-- 3. br_people.mcp_first_connected_at / mcp_revoked_at: when a person's AI connector first called, and when an
--    officer last revoked it (Security & Access screen).
-- Club AI permissions live in br_orgs.settings.ai_permissions (jsonb, no schema change).

create table if not exists br_operator_access (
  id             uuid primary key default gen_random_uuid(),
  org_id         uuid not null references br_orgs(id) on delete cascade,
  operator_email text not null,
  operator_kind  text not null check (operator_kind in ('platform_owner', 'admin_without_seat')),
  path           text,
  action         text,
  reason         text,
  created_at     timestamptz not null default now()
);
create index if not exists br_operator_access_org_idx on br_operator_access(org_id, created_at desc);
alter table br_operator_access enable row level security;

alter table br_people add column if not exists access_removed_on date;
alter table br_people add column if not exists access_removed_at timestamptz;
alter table br_people add column if not exists access_removed_by text;
alter table br_people add column if not exists mcp_first_connected_at timestamptz;
alter table br_people add column if not exists mcp_revoked_at timestamptz;

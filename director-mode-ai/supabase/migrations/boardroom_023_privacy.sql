-- Boardroom 023 (12/15/26): privacy build.
-- 1. ai_excluded: "Keep out of AI" on each record an AI could otherwise read. Enforced in boundary.ts and the
--    AI read paths (knowledge.ts, ask.ts, mcp.ts, the act route's AI ops), before anything is retrieved.
-- 2. br_deleted_orgs: a tombstone written when a club deletes itself (no contents: id, name, when, by whom).
--    No foreign key: the club row it names is gone.
-- Two-step email verification (sign-in codes) is boardroom_024/025; the club's "require for everyone" choice lives
-- in br_orgs.settings.require_signin_code (jsonb, no schema change).

alter table br_documents      add column if not exists ai_excluded boolean not null default false;
alter table br_decisions      add column if not exists ai_excluded boolean not null default false;
alter table br_minutes        add column if not exists ai_excluded boolean not null default false;
alter table br_agenda_items   add column if not exists ai_excluded boolean not null default false;
alter table br_attachments    add column if not exists ai_excluded boolean not null default false;
alter table br_motions        add column if not exists ai_excluded boolean not null default false;
alter table br_reference_docs add column if not exists ai_excluded boolean not null default false;

create table if not exists br_deleted_orgs (
  org_id     uuid primary key,
  name       text not null,
  deleted_at timestamptz not null default now(),
  deleted_by text not null
);
alter table br_deleted_orgs enable row level security;

-- Boardroom: the guided document upload (/boardroom/app/setup/documents), 12/13/26.
-- Additive only: two nullable columns on existing tables and one new table. Nothing is dropped or changed.

-- Which file a governing-document version or a set of minutes came from, so the upload page can say
-- "Uploaded: Bylaws 2024.pdf, Dec 13, 2026, by Pat Rivera".
alter table br_doc_versions add column if not exists source_file text;
alter table br_minutes add column if not exists source_file text;
alter table br_minutes add column if not exists uploaded_by uuid null references br_people(id) on delete set null;

-- Reference documents that are not governing documents (first kind: reserve_study). Kept apart from
-- br_documents so they never mix with the bylaws in governing-text search, rule extraction or the
-- "in force" view. Ask the Club searches the current one (replaced_at is null), for people allowed
-- to see financials. Earlier ones stay for the record and the export.
create table if not exists br_reference_docs (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references br_orgs(id) on delete cascade,
  kind text not null,
  title text not null,
  source_file text,
  source_text text not null,
  uploaded_by uuid null references br_people(id) on delete set null,
  replaced_at timestamptz,
  created_at timestamptz default now()
);
create index if not exists br_reference_docs_org on br_reference_docs(org_id, kind);
alter table br_reference_docs enable row level security;

-- Boardroom 008: financial import provenance and revisions (additive only).
--  * Every imported line keeps where it came from (sheet/page and row) and the text as written.
--  * A period keeps its import check (skipped rows, subtotals tied or not, flags) and a revision
--    number; re-importing a period replaces its lines, bumps the revision and sends the brief
--    back to draft so the treasurer must approve it again.

alter table br_fin_lines add column if not exists source_ref text;
alter table br_fin_lines add column if not exists source_text text;
alter table br_fin_lines add column if not exists flags text[];

alter table br_fin_periods add column if not exists revision int not null default 1;
alter table br_fin_periods add column if not exists import_report jsonb;
alter table br_fin_periods add column if not exists source_file text;
alter table br_fin_periods add column if not exists revised_at timestamptz;

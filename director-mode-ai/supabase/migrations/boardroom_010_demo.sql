-- Boardroom 010: keep demo visitors apart.
-- Logged-out visitors to the public demo board all share one login, so Ask history is scoped to a
-- random per-visitor id (cookie br_demo_visitor) instead of the person. Null on real boards.
-- Additive only: the live site uses this database.
alter table br_ask_log add column if not exists demo_visitor text;
create index if not exists br_ask_log_demo_visitor_idx on br_ask_log (org_id, person_id, demo_visitor, created_at desc);

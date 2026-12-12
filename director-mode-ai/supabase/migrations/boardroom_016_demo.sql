-- Boardroom 016: a demo visitor can attach a sample paper that only they see.
-- On the public sample board, a visitor acting as the GM or the treasurer can attach a sample
-- recommendation or funding plan and watch readiness turn green. Those rows carry the visitor's
-- random id (cookie br_demo_visitor) so no other visitor sees them; they are removed after 24 hours
-- or when the visitor resets the sample. Null on every real board, and on the shared sample papers.
-- Additive only: the live site uses this database.
alter table br_attachments add column if not exists demo_visitor text;
create index if not exists br_attachments_demo_visitor_idx on br_attachments (demo_visitor, created_at) where demo_visitor is not null;

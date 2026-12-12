-- Boardroom board packet (12/11/26). Additive only: the live site shares this database.
-- Supporting papers for a meeting's packet: vendor bids, the GM's recommendation, the treasurer's
-- funding plan, reports. Each can hang off a meeting, an agenda item and/or a motion.
create table if not exists br_attachments (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references br_orgs(id) on delete cascade,
  meeting_id uuid null references br_meetings(id) on delete cascade,
  agenda_item_id uuid null references br_agenda_items(id) on delete set null,
  motion_id uuid null references br_motions(id) on delete set null,
  kind text not null default 'other',        -- bid | recommendation | funding_plan | report | other
  title text not null,
  url text,                                  -- link to the paper (Drive, Dropbox, the club's site)
  body text,                                 -- or a short summary pasted in
  amount_cents bigint,                       -- a bid's price, when there is one
  restricted boolean not null default false, -- executive session: never in the ordinary packet
  added_by uuid null references br_people(id) on delete set null,
  created_at timestamptz default now()
);
create index if not exists br_attachments_org on br_attachments(org_id, meeting_id);
create index if not exists br_attachments_motion on br_attachments(motion_id);
alter table br_attachments enable row level security;

-- Which motion an agenda item decides (optional; the packet falls back to matching by title).
alter table br_agenda_items add column if not exists motion_id uuid null references br_motions(id) on delete set null;

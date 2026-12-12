-- Boardroom 007: separate RSVPs, attendance, advance indications and binding votes.
-- Additive only: the live site shares this database.

-- RSVPs ("plans to attend") are not attendance. Attendance is taken once the meeting starts.
create table if not exists br_rsvps (
  meeting_id uuid not null references br_meetings(id) on delete cascade,
  person_id uuid not null references br_people(id) on delete cascade,
  response text not null default 'attending',   -- attending | not_attending | unsure
  responded_at timestamptz not null default now(),
  primary key (meeting_id, person_id)
);
alter table br_rsvps enable row level security;

-- Actual attendance: who marked it, when, and departures (a director who leaves before a vote).
alter table br_attendance add column if not exists marked_at timestamptz;
alter table br_attendance add column if not exists marked_by uuid null references br_people(id) on delete set null;
alter table br_attendance add column if not exists left_at timestamptz;

-- Meeting votes. A row with confirmed_at null on a meeting motion is an ADVANCE INDICATION:
-- non-binding, kept as history. The secretary confirms each director's vote at the meeting on
-- the final version; confirmed_at marks the binding vote. Written consents are binding as signed
-- and keep the exact text the director consented to.
alter table br_votes add column if not exists advance_choice text;
alter table br_votes add column if not exists advance_at timestamptz;
alter table br_votes add column if not exists confirmed_at timestamptz;
alter table br_votes add column if not exists confirmed_by uuid null references br_people(id) on delete set null;
alter table br_votes add column if not exists signed_text text;

-- Votes already recorded from a meeting (recorded_by set) were confirmed at that meeting,
-- and votes on motions already decided were the final record under the old flow.
update br_votes set confirmed_at = coalesce(cast_at, now())
  where confirmed_at is null and recorded_by is not null;
update br_votes v set confirmed_at = coalesce(v.cast_at, now())
  from br_motions m
  where v.motion_id = m.id and v.confirmed_at is null and m.status in ('carried', 'failed', 'disputed');

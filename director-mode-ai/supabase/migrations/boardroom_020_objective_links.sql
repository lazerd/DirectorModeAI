-- Boardroom: a strategic-plan objective can name what is holding it up and link the meeting and motion
-- where that gets decided (review 8: the sample's court objective is blocked on the Dec 15 contract vote).
-- Additive: new nullable columns only.
alter table br_objectives add column if not exists blocker text;
alter table br_objectives add column if not exists meeting_id uuid null references br_meetings(id) on delete set null;
alter table br_objectives add column if not exists motion_id uuid null references br_motions(id) on delete set null;

-- Boardroom 012: readiness becomes assignments.
-- When "Ready to decide?" names an owner for a missing paper (the GM's written recommendation, the
-- treasurer's funding plan), Boardroom creates one open assignment for that person, linked to the
-- motion, and closes it when the paper is attached. Additive only: two nullable columns and an index.
alter table br_action_items add column if not exists motion_id uuid null references br_motions(id) on delete cascade;
alter table br_action_items add column if not exists source_key text;  -- e.g. 'readiness:gm_recommendation'
-- One assignment per motion per readiness item (NULLs are distinct, so ordinary assignments are unaffected).
create unique index if not exists br_action_items_motion_source on br_action_items(motion_id, source_key);
create index if not exists br_action_items_motion on br_action_items(motion_id) where motion_id is not null;
notify pgrst, 'reload schema';

-- An advance indication is not a vote. Its value lives in advance_choice; choice is set only for a
-- binding vote (confirmed at the meeting, or a signed written consent). Relaxing NOT NULL lets new
-- indications leave choice empty; existing rows are unchanged.
alter table br_votes alter column choice drop not null;
notify pgrst, 'reload schema';

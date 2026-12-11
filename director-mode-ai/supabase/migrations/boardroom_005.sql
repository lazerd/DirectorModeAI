-- Votes taken in the room and entered by the secretary: who recorded them.
alter table br_votes add column if not exists recorded_by uuid null references br_people(id) on delete set null;

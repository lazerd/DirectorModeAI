-- An away match whose day and time the host club hasn't posted yet.
-- match_at holds a placeholder (the Monday of the league week) so the match
-- sorts into the right week; nothing player-facing may present it as a date.
-- Additive only. Setting a real date (PATCH match_at / reschedule_to) clears it.
alter table captain_matches add column if not exists date_tbd boolean not null default false;

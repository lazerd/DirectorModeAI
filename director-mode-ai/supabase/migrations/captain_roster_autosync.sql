-- NorCal roster sync (12/15/26): opt-in per team.
alter table captain_teams add column if not exists roster_autosync boolean not null default false;

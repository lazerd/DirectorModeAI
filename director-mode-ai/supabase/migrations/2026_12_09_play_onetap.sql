-- R4: one-tap join needs the name the member played under.
alter table play_alerts add column if not exists name text;

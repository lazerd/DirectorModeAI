-- R2: play_alerts is the Racquets IRL members list. Joiners can opt in from a game page.
-- Area is the venue rounded to 2 decimals (~0.7 mi), never a home address. 18+ only.
alter table play_alerts add column if not exists adult_at timestamptz;
alter table play_alerts add column if not exists source text not null default 'near';
alter table play_alerts add column if not exists source_event_id uuid references play_events(id) on delete set null;
alter table play_alerts add column if not exists weekly_cap int not null default 3;

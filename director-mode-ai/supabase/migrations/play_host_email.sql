-- Racquets IRL: an optional host email, so we can send the host their private link when they
-- create a game and one reminder the morning of. Never shown to players (view() strips it).
alter table play_events add column if not exists host_email text;
alter table play_events add column if not exists host_reminded_at timestamptz;
create index if not exists play_events_host_reminder_idx on play_events (starts_at) where host_email is not null and host_reminded_at is null;

-- R3: matched, capped pings. Members choose days and instant vs Mon/Thu digest; stopping keeps the row (for counts) but never emails.
alter table play_alerts add column if not exists days_ok smallint[];
alter table play_alerts add column if not exists digest boolean not null default false;
alter table play_alerts add column if not exists stopped_at timestamptz;
alter table play_alert_sends add column if not exists kind text not null default 'new';
alter table play_alert_sends drop constraint if exists play_alert_sends_pkey;
alter table play_alert_sends add primary key (alert_id, event_id, kind);
create index if not exists play_alert_sends_week_idx on play_alert_sends (alert_id, sent_at);

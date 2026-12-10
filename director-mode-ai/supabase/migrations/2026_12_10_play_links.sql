-- R5: tracked links + host funnel. Counts only; no names leave these tables.
create table if not exists play_links (
  ref        text primary key,
  event_id   uuid not null references play_events(id) on delete cascade,
  alert_id   uuid references play_alerts(id) on delete set null,
  channel    text not null,
  created_at timestamptz not null default now()
);
create index if not exists play_links_event_idx on play_links (event_id);
alter table play_links enable row level security;

create table if not exists play_link_clicks (
  ref      text not null,
  event_id uuid not null references play_events(id) on delete cascade,
  channel  text not null,
  visitor  text not null,
  at       timestamptz not null default now(),
  primary key (ref, visitor)
);
create index if not exists play_link_clicks_event_idx on play_link_clicks (event_id);
alter table play_link_clicks enable row level security;

alter table play_rsvps add column if not exists src text;
alter table play_alert_sends add column if not exists resend_id text;
alter table play_alert_sends add column if not exists opened_at timestamptz;
create index if not exists play_alert_sends_resend_idx on play_alert_sends (resend_id) where resend_id is not null;

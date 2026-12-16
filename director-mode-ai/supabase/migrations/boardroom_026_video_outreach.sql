-- Boardroom cold-email test (12/16/26): one row per email sent, and what each recipient did on /boardroom/video.
-- The email link carries only an opaque token (?r=...), so the subject line being tested never shows in the URL.
-- Both tables are written only by the service role (the send script and /api/boardroom/video-event).

create table if not exists public.boardroom_outreach_sends (
  token        text primary key,
  email        text not null,
  first_name   text,
  gm_name      text,
  club         text not null,
  state        text,
  subject_key  text not null,
  subject      text not null,
  resend_id    text,
  sent_at      timestamptz,
  status       text not null default 'planned',   -- planned | sent | failed | unsubscribed
  last_event   text,                              -- from Resend: delivered | bounced | complained ...
  note         text,
  created_at   timestamptz not null default now()
);

create table if not exists public.boardroom_video_events (
  id         bigserial primary key,
  token      text not null references public.boardroom_outreach_sends(token) on delete cascade,
  kind       text not null check (kind in ('view', 'play', 'complete', 'demo')),
  user_agent text,
  created_at timestamptz not null default now()
);
create index if not exists boardroom_video_events_token on public.boardroom_video_events(token);

alter table public.boardroom_outreach_sends enable row level security;
alter table public.boardroom_video_events enable row level security;
-- No policies: anon and authenticated users can neither read nor write. Service role only.

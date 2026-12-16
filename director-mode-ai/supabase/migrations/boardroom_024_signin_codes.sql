-- Boardroom 024 (12/15/26): two-step email verification (sign-in codes). br_user_security is re-keyed by email in 025.
-- After signing in, people who need it (GM, president and administrators on real clubs, anyone on a club that requires
-- it for everyone, and anyone who turned it on for themselves) get a 6-digit code by email before Boardroom opens.
-- Only a hash of each code is stored. Codes last 10 minutes, allow 5 tries and work once. A device is remembered for
-- 30 days by a signed cookie; "Sign out of all devices" raises devices_epoch, which ends every remembered device.

create table if not exists br_signin_codes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  email text not null,
  code_hash text not null,
  attempts int not null default 0,
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists br_signin_codes_user on br_signin_codes (user_id, created_at desc);
alter table br_signin_codes enable row level security;

create table if not exists br_user_security (
  user_id uuid primary key,
  devices_epoch int not null default 0,
  code_opt_in boolean not null default false,
  updated_at timestamptz not null default now()
);
alter table br_user_security enable row level security;
-- No policies: only the server (service role) reads or writes these tables.

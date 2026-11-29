-- ClubMode Connector (11/29/26): the installable club-computer program, one per club.
-- The installer asks for a pairing code; the director texts "CONNECT 123456" from their staff
-- line; that binds the connector's key to the line's club. Only a hash of the key is stored.
create table if not exists bridge_connectors (
  id uuid primary key default gen_random_uuid(),
  club_id uuid,                       -- null until paired
  user_id uuid,
  token_hash text not null unique,
  pair_code text,
  pair_expires timestamptz,
  host text,
  kinds text[] not null default '{}', -- job kinds this connector can run
  created_at timestamptz not null default now(),
  paired_at timestamptz,
  revoked_at timestamptz
);
create index if not exists bridge_connectors_code on bridge_connectors (pair_code) where pair_code is not null;
alter table bridge_connectors enable row level security;

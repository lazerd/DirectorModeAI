-- Boardroom onboarding (12/10/26): self-serve club start, director invites, and "is their AI connected?"
alter table br_people add column if not exists invited_at timestamptz;
alter table br_people add column if not exists invite_count int not null default 0;
alter table br_people add column if not exists joined_at timestamptz;          -- first time they opened the Boardroom website
alter table br_people add column if not exists mcp_connected_at timestamptz;   -- last time their Claude/ChatGPT connector called us
alter table br_people add column if not exists mcp_client text;                -- 'Claude' | 'ChatGPT' | other, from the connector's user agent

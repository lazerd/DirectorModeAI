-- MixerMode "Email players" (Darrin 12/10/26): a player can carry an email so the
-- director can send the event reminder + game-day link from ClubMode.
alter table public.players add column if not exists email text;
alter table public.events add column if not exists email_note text;

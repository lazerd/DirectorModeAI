-- Round styles (Darrin 12/10/26): the director picks how each round is made.
-- events.round_styles[i] = style for round i+1 (last one repeats); rounds.style = what a made round used.
alter table public.events add column if not exists round_styles text[];
alter table public.rounds add column if not exists style text;

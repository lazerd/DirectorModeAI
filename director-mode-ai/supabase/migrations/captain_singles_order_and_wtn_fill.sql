-- Two strength orders. sort_order stays the doubles order (most courts are
-- doubles, and every existing ranking was made for them); singles_order is the
-- captain's separate ranking for singles courts. Null = not ranked.
alter table captain_players add column if not exists singles_order integer;

-- A player linked to the identity hub starts with the WTNs the hub already
-- has. Fills blanks only: a number the captain entered on the team is kept.
create or replace function captain_players_fill_wtn() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.master_player_id is not null and (new.wtn is null or new.wtn_doubles is null) then
    select coalesce(new.wtn, mp.wtn), coalesce(new.wtn_doubles, mp.wtn_doubles)
      into new.wtn, new.wtn_doubles
      from master_players mp where mp.id = new.master_player_id;
  end if;
  return new;
end $$;

drop trigger if exists captain_players_fill_wtn on captain_players;
create trigger captain_players_fill_wtn
  before insert or update of master_player_id on captain_players
  for each row execute function captain_players_fill_wtn();

update captain_players p
   set wtn = coalesce(p.wtn, mp.wtn), wtn_doubles = coalesce(p.wtn_doubles, mp.wtn_doubles)
  from master_players mp
 where mp.id = p.master_player_id
   and ((p.wtn is null and mp.wtn is not null) or (p.wtn_doubles is null and mp.wtn_doubles is not null));

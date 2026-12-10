-- Boardroom: "who did it" references survive a person or org being deleted (set null), so a
-- board (or the demo) can be removed cleanly. Also records motion params (applied earlier by hand).
alter table br_motions add column if not exists params jsonb not null default '{}'::jsonb;
do $$ declare r record; begin
  for r in select conrelid::regclass::text t, conname, pg_get_constraintdef(oid) d from pg_constraint
    where contype = 'f' and conrelid::regclass::text like 'br\_%' and confdeltype = 'a'
  loop
    execute format('alter table %I drop constraint %I', r.t, r.conname);
    execute format('alter table %I add constraint %I %s on delete set null', r.t, r.conname, r.d);
  end loop;
end $$;

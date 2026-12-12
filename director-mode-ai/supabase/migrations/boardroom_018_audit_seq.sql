-- Boardroom: a deterministic order for the audit trail. Two entries can share a timestamp (a motion
-- created and opened in the same instant); seq breaks the tie in the order the entries were written.
-- Additive: existing rows get numbers in their current order, oldest first; nothing else changes.
alter table br_audit add column if not exists seq bigint;
create sequence if not exists br_audit_seq_seq owned by br_audit.seq;
do $$
begin
  if exists (select 1 from br_audit where seq is null) then
    with ordered as (
      select id, row_number() over (order by created_at, id) as rn from br_audit where seq is null
    )
    update br_audit a set seq = (select coalesce(max(seq), 0) from br_audit) + o.rn from ordered o where a.id = o.id;
  end if;
end $$;
select setval('br_audit_seq_seq', greatest((select coalesce(max(seq), 0) from br_audit), 1));
alter table br_audit alter column seq set default nextval('br_audit_seq_seq');
alter table br_audit alter column seq set not null;
create unique index if not exists br_audit_seq_unique on br_audit(seq);
create index if not exists br_audit_org_at_seq on br_audit(org_id, created_at, seq);

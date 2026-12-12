-- boardroom_006: the AI boundary. Additive only (the live site shares this database).
--
-- 1. Stored Ask answers can be hidden (and their text purged) when they refer to a restricted record.
-- 2. A director can dismiss the home-page "connect your AI" card.
-- 3. The club's connector setting lives in br_orgs.settings->>'ai_connector'
--    ('boardroom_only' | 'governance' | 'governance_finance'); no column needed.

alter table br_ask_log add column if not exists hidden_at timestamptz;
alter table br_ask_log add column if not exists hidden_reason text;
alter table br_people add column if not exists connect_card_dismissed_at timestamptz;

-- Purge stored answers that mention an executive-session (restricted) decision, agenda item or motion,
-- by id, title or resolution text. The question goes too: it can name the subject.
update br_ask_log l
set answer = jsonb_build_object(
      'answer', 'This answer was removed because it referred to a restricted board record.',
      'headline', 'This answer was removed.',
      'why', 'It referred to a restricted board record, which Boardroom''s AI no longer reads or discusses.',
      'status', 'restricted', 'citations', '[]'::jsonb, 'warnings', '[]'::jsonb),
    question = 'Question removed (it concerned a restricted board record).',
    hidden_at = now(),
    hidden_reason = 'restricted_reference'
where l.hidden_at is null
  and (
    exists (
      select 1 from br_decisions d
      where d.org_id = l.org_id and d.restricted
        and (l.answer::text ilike '%' || d.id::text || '%'
             or l.answer::text ilike '%' || d.title || '%'
             or l.answer::text ilike '%' || left(d.resolution, 60) || '%')
    )
    or exists (
      select 1 from br_agenda_items a
      where a.org_id = l.org_id and a.restricted and length(a.title) > 6
        and l.answer::text ilike '%' || a.title || '%'
    )
    or exists (
      select 1 from br_motions m
      where m.org_id = l.org_id and m.restricted and length(m.title) > 6
        and l.answer::text ilike '%' || m.title || '%'
    )
  );

create index if not exists br_ask_log_person on br_ask_log (org_id, person_id, created_at desc) where hidden_at is null;

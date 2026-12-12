-- Boardroom: two rules the authority engine now reads, added to the Oak Valley sample board that was seeded
-- before they existed (new seeds get them from oakValleyRules.ts). Additive: inserts only, never overwrites.
--   membership_caps      §2.2: 360 Regular / 40 Associate; raising either needs the members (§12.3(b)).
--   bylaw_member_topics  §12.3: bylaw topics only the members can change, however the motion is labeled.
insert into br_rules (org_id, key, label, route, params, section_ref, quote, status)
select o.id, r.key, r.label, 'members', r.params::jsonb, r.section_ref, r.quote, 'verified'
from br_orgs o
cross join (values
  ('membership_caps', 'Number of memberships',
   '{"caps":{"regular":360,"associate":40},"member_threshold":"a majority of the votes cast, with votes cast equal to at least 40% of the Regular Memberships","member_vote":{"voters":"Regular Members in good standing, one vote per Regular Membership","voters_short":"Regular Members","max_memberships":360,"quorum_pct":25,"threshold":{"kind":"majority_votes_cast"},"how":"at a meeting of members or by written ballot","min_turnout_pct":40},"also_section_refs":["Article XII – Amendments › Section 12.3 Amendments Requiring Member Approval"]}',
   'Article II – Membership › Section 2.2 Number of Memberships',
   'The number of Regular Memberships shall not exceed three hundred sixty (360). The number of Associate Memberships shall not exceed forty (40) in any calendar year. Neither limit may be raised without the approval of the members under Section 12.3.'),
  ('bylaw_member_topics', 'Amendments requiring member approval',
   '{"member_topics":["a","b","c","d","e"],"member_threshold":"a majority of the votes cast, with votes cast equal to at least 40% of the Regular Memberships","member_vote":{"voters":"Regular Members in good standing, one vote per Regular Membership","voters_short":"Regular Members","max_memberships":360,"quorum_pct":25,"threshold":{"kind":"majority_votes_cast"},"how":"at a meeting of members or by written ballot","min_turnout_pct":40}}',
   'Article XII – Amendments › Section 12.3 Amendments Requiring Member Approval',
   'The Board may not, without the approval of the members, adopt, amend or repeal any Bylaw that would:')
) as r(key, label, params, section_ref, quote)
where o.slug = 'oak-valley-demo'
on conflict (org_id, key) do nothing;

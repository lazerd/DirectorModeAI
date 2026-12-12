// Check the sample board's records are in order in time (chronology.ts) and its roster matches the
// bylaws' term rules (terms.ts). Run after a reseed: npx tsx --conditions=react-server scripts/boardroom-chronology.ts
import { readFileSync } from 'fs';
for (const l of readFileSync('.env.local', 'utf8').split('\n')) { const i = l.indexOf('='); if (i < 1) continue; process.env[l.slice(0, i).trim()] = l.slice(i + 1).trim().replace(/^"|"$/g, ''); }
(async () => {
  const { getSupabaseAdmin } = await import('../src/lib/supabase/admin');
  const { chronologyProblems } = await import('../src/lib/boardroom/demo/chronology');
  const { rosterCheck, termRulesFrom } = await import('../src/lib/boardroom/terms');
  const db = getSupabaseAdmin();
  const slug = process.argv[2] ?? 'oak-valley-demo';
  const { data: org } = await db.from('br_orgs').select('id').eq('slug', slug).single();
  const O = org!.id;
  const all = async (t: string, sel = '*') => ((await db.from(t).select(sel).eq('org_id', O)).data ?? []) as any[];
  const [meetings, motions, minutes, decisions, action_items, roles, people, rules, briefs] = await Promise.all(['br_meetings', 'br_motions', 'br_minutes', 'br_decisions', 'br_action_items', 'br_roles', 'br_people', 'br_rules', 'br_briefs'].map((t) => all(t)));
  const audit = ((await db.from('br_audit').select('action, target, created_at, seq, person_id, detail').eq('org_id', O).order('created_at').order('seq').limit(5000)).data ?? []) as any[];
  const mids = motions.map((m) => m.id);
  const [{ data: votes }, { data: motion_versions }, { data: attendance }] = await Promise.all([
    db.from('br_votes').select('*').in('motion_id', mids), db.from('br_motion_versions').select('*').in('motion_id', mids),
    db.from('br_attendance').select('*').in('meeting_id', meetings.map((m) => m.id)),
  ]);
  const problems = chronologyProblems({ meetings, motions, minutes, decisions, action_items, roles, people, votes: votes ?? [], motion_versions: motion_versions ?? [], attendance: attendance ?? [], audit, rules, briefs });
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' });
  const name = new Map(people.map((p) => [p.id, p.name]));
  const live = roles.filter((r) => r.term_start <= today && (!r.term_end || r.term_end >= today)).map((r) => ({ ...r, name: name.get(r.person_id) ?? '?' }));
  const terms = rosterCheck(live, termRulesFrom(rules));
  console.log(`Chronology: ${problems.length ? `${problems.length} problem(s)` : 'OK'} (${motions.length} motions, ${(votes ?? []).length} votes, ${(attendance ?? []).length} attendance rows, ${minutes.length} minutes, ${audit.length} audit entries)`);
  for (const p of problems) console.log(' -', p);
  console.log(`Terms: ${terms.problems.length ? `${terms.problems.length} problem(s)` : 'OK'}`);
  for (const p of [...terms.problems, ...terms.ok]) console.log(' -', p);
  process.exitCode = problems.length || terms.problems.length ? 1 : 0;
})();

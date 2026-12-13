import { NextResponse } from 'next/server';
import { getSession } from '@/lib/boardroom/access';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { SAMPLE_LABEL } from '@/lib/boardroom/demo/sample';
import { overlayAssignments, visibleToVisitor } from '@/lib/boardroom/demo/visible';
import { groupInForce, replacedChain, type Dec } from '@/lib/boardroom/inForce';
import { annotatePeople, authorityRecords, briefForExport, buildManifest, classifyVotes, decisionsForExport, EXPORT_SCHEMA_VERSION, MONEY_NOTE, motionRecords, redactSampleAudit, rosterHistory, samplePeopleToKeep, withDollars } from '@/lib/boardroom/exportRecord';

/**
 * "Your board's records are yours. Export anytime." Everything the club has put into Boardroom, as one
 * JSON file, for the president, secretary or an administrator. Secret ballots stay unlinked from voters
 * in the export exactly as they are in the database.
 *
 * Executive-session (restricted) agenda items, motions, decisions and papers, and everything hanging off
 * them, are included only for people allowed to see executive session. Calendar-feed tokens never leave.
 * ?format=csv&table=decisions returns one table as CSV (no zip library in the app, so one table per file).
 */
export const dynamic = 'force-dynamic';
export const maxDuration = 120;

const TABLES = [
  'br_people', 'br_roles', 'br_documents', 'br_doc_versions', 'br_sections', 'br_rules', 'br_meetings', 'br_agenda_items',
  'br_minutes', 'br_motions', 'br_decisions', 'br_action_items', 'br_conflicts', 'br_polls', 'br_fin_periods', 'br_fin_lines',
  'br_briefs', 'br_components', 'br_objectives', 'br_reserve_settings', 'br_reference_docs', 'br_attachments', 'br_audit',
];
/** Child tables with no org_id: fetched through their parent's ids. */
const CHILDREN: [string, string, string][] = [
  ['br_attendance', 'meeting_id', 'meetings'], ['br_motion_versions', 'motion_id', 'motions'], ['br_votes', 'motion_id', 'motions'],
  ['br_recusals', 'motion_id', 'motions'], ['br_ballots', 'motion_id', 'motions'], ['br_ballot_turnout', 'motion_id', 'motions'],
  ['br_poll_answers', 'poll_id', 'polls'], ['br_poll_turnout', 'poll_id', 'polls'],
];

/** What each part of the file holds, so a successor (or their lawyer) can read it without ClubMode. */
const GUIDE: Record<string, string> = {
  people: 'Everyone who has ever held a role: current and former directors, officers, the GM and committee members. former: true means every term has ended; access: \'none\' means the person has no access to Boardroom today (being in the record grants nothing). current_roles, terms_held, first_term_start and last_term_end summarize their roles.',
  roles: 'Every office, seat and committee role anyone has held, with term start and end dates, expired terms included. A role was held on a date when term_start <= date and (term_end is empty or term_end >= date).',
  board_roster_history: 'Derived, for successors: the historical roster. One row per term ever held, oldest first, each marked current, ended or future, with the person\'s name. To establish who served on the board at a past meeting, take the director rows held on that date (term_start <= date <= term_end) and compare them with that meeting\'s attendance and minutes.',
  documents: 'Governing documents (bylaws, rules, policies).', doc_versions: 'Every version of each governing document, with the full text and adoption dates.',
  sections: 'Each document version split into numbered sections.', rules: 'Voting, quorum and approval rules the board verified, with the exact quoted text.',
  meetings: 'Board meetings.', agenda_items: 'Agenda items for each meeting.', attendance: 'Who was present at each meeting.',
  minutes: 'Minutes, draft and approved, with version numbers.', motions: 'Motions, including the final result and vote counts (result).',
  motion_versions: 'Every version of each motion’s text.',
  votes: 'One row per director per motion version. record_kind says what it is: binding_vote (confirmed at the meeting), written_consent (signed; signed_text is the exact text consented to), or advance_indication (a non-binding preference before the meeting, never counted). binding_vote holds the vote that counts; advance_indication holds the preference; choice is filled only for binding votes and consents.',
  authority_records: 'Derived: every versioned authority record, in order, per motion. Each is an immutable receipt made when the motion’s authority became “Authority confirmed”: the initial-screen answers, every checklist value exactly as confirmed (with who confirmed it and when, and its signature), the rules applied, the calculated result (who approves, the threshold, the votes) and the one-line summary. superseded is true once a later record replaced it or the motion or its facts changed (superseded_at, superseded_reason); current marks the one in force.',
  motion_records: 'Derived, for successors: each decided motion with the final text it was decided on, the result, and every confirmed vote or signed consent (with the exact text signed). Advance indications are never in the tally; two counts describe them on the final version: outstanding_unconfirmed_indications (a preference given before the meeting by a director who never cast a confirmed vote) and historical_indications_superseded_by_confirmed_votes (a preference given before the meeting by a director who then cast a confirmed vote, which replaced it). Indications on earlier versions are in votes only.',
  ballots: 'Secret-ballot choices, deliberately not linked to voters.', ballot_turnout: 'Who returned a secret ballot (not how they voted).',
  recusals: 'Directors who stepped aside from a vote.', decisions: 'The decision log. superseded_by points to the decision that replaced it. provenance says where each entry comes from: motion (decided on a motion recorded in Boardroom), minutes (recorded in approved minutes; minutes_id), source_excerpt (a quoted source), or historical_unattached ("Historical entry — original record not attached": entered without its motion, minutes or a source excerpt; missing paperwork does not by itself make a decision invalid). original_record_attached is false for those.',
  decisions_in_force: 'Derived: the decisions in force today by topic, with the chain each one replaced.',
  action_items: 'Assignments from decisions, with owners, due dates and status.', conflicts: 'Annual conflict-of-interest disclosures.',
  polls: 'Temperature checks (non-binding).', poll_answers: 'Temperature-check answers.', poll_turnout: 'Who answered a temperature check.',
  fin_periods: 'Financial reporting periods.', fin_lines: 'Financial statement lines for each period, in US cents (actual_cents, budget_cents, prior_cents) with matching _dollars fields.', briefs: 'Treasurer’s Briefs. Money metrics (unit USD or USD_per_unit) give value_cents, budget_cents and prior_cents with matching value_dollars, budget_dollars and prior_dollars; insights about money give value_cents and value_dollars, others value_unit.',
  components: 'Reserve study components.', reserve_settings: 'Reserve balance, floor and contribution settings.', objectives: 'Strategic plan objectives.',
  reference_docs: 'Reference documents uploaded for search, with their full text (kind reserve_study: the outside reserve study). replaced_at is set when a newer one was uploaded; the one with no replaced_at is current.',
  attachments: 'Board packet papers (bids, recommendations, funding plans).',
  money: MONEY_NOTE,
  audit: 'Audit trail of changes made in Boardroom: who did what, when. Ordered by created_at, then seq: seq is a sequence number assigned as each entry is written, so entries with the same timestamp keep the order they happened in. On a sample board, guest visitors are shown as "demo visitor (removed)" and their emails are removed.',
};

function csv(rows: any[]): string {
  const cols = Array.from(rows.reduce((set: Set<string>, r) => { Object.keys(r ?? {}).forEach((k) => set.add(k)); return set; }, new Set<string>())).filter((c) => c !== 'tsv'); // search index, not data
  const cell = (v: unknown) => {
    const t = v == null ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v);
    return /[",\r\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
  };
  return '\uFEFF' + [cols.join(','), ...rows.map((r) => cols.map((c) => cell(r?.[c])).join(','))].join('\r\n');
}

export async function GET(req: Request) {
  const s = await getSession();
  if (!s) return NextResponse.json({ error: 'Sign in first.' }, { status: 401 });
  if (!s.can.manage) return NextResponse.json({ error: 'Only the president, secretary or an administrator can export the board’s records.' }, { status: 403 });
  const db = getSupabaseAdmin();
  // A demo board's export says so up front, leaves out visitors (guest accounts), and keeps the audit trail with visitors removed.
  const out: Record<string, unknown> = { ...(s.org.is_demo ? { sample: `${s.org.settings?.sample_label ?? SAMPLE_LABEL}. Oak Valley is a fictional club made up for the Boardroom demo.` } : {}), club: s.org, exported_at: new Date().toISOString(), exported_by: s.org.is_demo ? 'demo visitor' : s.email };
  for (const t of TABLES) {
    const rows: unknown[] = [];
    for (let from = 0; ; from += 1000) {
      // The audit trail in a deterministic order: by time, then by seq (the order entries were written) for ties.
      const q = db.from(t).select('*').eq('org_id', s.org.id);
      const { data, error } = await (t === 'br_audit' ? q.order('created_at', { ascending: true }).order('seq', { ascending: true }) : q).range(from, from + 999);
      if (error) { out[`${t}_error`] = error.message; break; }
      rows.push(...(data ?? []));
      if ((data ?? []).length < 1000) break;
    }
    out[t.replace(/^br_/, '')] = rows;
  }
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' });
  if (s.org.is_demo) {
    // The sample's personas and its former directors (their terms are history); never guest visitors.
    const ids = samplePeopleToKeep(((out.people as any[]) ?? []), ((out.roles as any[]) ?? []), today);
    out.people = ((out.people as any[]) ?? []).filter((p) => ids.has(p.id));
    out.roles = ((out.roles as any[]) ?? []).filter((r) => ids.has(r.person_id));
    // The audit trail stays in the file; guest visitors' identities don't.
    out.audit = redactSampleAudit((out.audit as any[]) ?? [], ids);
    // Sample papers a visitor attached are theirs alone: other visitors' never appear, and their own close the matching assignments.
    const mine = visibleToVisitor(((out.attachments as any[]) ?? []), s.demoVisitor);
    out.attachments = mine;
    out.action_items = overlayAssignments(((out.action_items as any[]) ?? []), mine.filter((a) => a.demo_visitor));
  }
  // Executive session stays with the people allowed to see it.
  if (!s.can.restricted) {
    const hidden = new Set<string>();
    for (const k of ['agenda_items', 'motions', 'decisions', 'attachments']) {
      out[k] = ((out[k] as any[]) ?? []).filter((r) => (r.restricted ? (hidden.add(r.id), false) : true));
    }
    out.action_items = ((out.action_items as any[]) ?? []).filter((a) => !hidden.has(a.decision_id) && !hidden.has(a.motion_id));
    out.attachments = ((out.attachments as any[]) ?? []).filter((a) => !hidden.has(a.motion_id) && !hidden.has(a.agenda_item_id));
    out.decisions = ((out.decisions as any[]) ?? []).map((d) => (hidden.has(d.superseded_by) ? { ...d, superseded_by: null } : d));
    if (out.audit) out.audit = (out.audit as any[]).filter((a) => !hidden.has(a.target));
  }
  out.people = ((out.people as any[]) ?? []).map(({ cal_token, ...p }) => p);
  // The historical roster: former directors flagged (former: true, access: 'none') and every term listed, so the file alone shows who served when.
  out.people = annotatePeople((out.people as any[]), ((out.roles as any[]) ?? []), today);
  out.board_roster_history = rosterHistory((out.people as any[]), ((out.roles as any[]) ?? []), today);
  for (const [t, key, parent] of CHILDREN) {
    const ids = ((out[parent] as any[]) ?? []).map((r) => r.id);
    const rows: unknown[] = [];
    for (let i = 0; i < ids.length; i += 200) {
      const { data, error } = await db.from(t).select('*').in(key, ids.slice(i, i + 200));
      if (error) { out[`${t}_error`] = error.message; break; }
      rows.push(...(data ?? []));
    }
    out[t.replace(/^br_/, '')] = rows;
  }
  // Votes: explicit labels, so an advance indication can never be read as a vote.
  out.votes = classifyVotes(((out.votes as any[]) ?? []), ((out.motions as any[]) ?? []));
  out.authority_records = authorityRecords(((out.motions as any[]) ?? []));
  out.motion_records = motionRecords({ motions: (out.motions as any[]) ?? [], motion_versions: (out.motion_versions as any[]) ?? [], votes: out.votes as any[], people: (out.people as any[]) ?? [] });
  const decs = ((out.decisions as any[]) ?? []) as Dec[];
  out.decisions_in_force = groupInForce(decs).map((g) => ({
    topic: g.label,
    in_force: g.items.map(({ d }) => ({ id: d.id, title: d.title, decided_on: d.decided_on, resolution: d.resolution, replaced: replacedChain(d, decs).map((r) => ({ id: r.id, title: r.title, decided_on: r.decided_on })) })),
    turned_down: g.declined.map((d) => ({ id: d.id, title: d.title, decided_on: d.decided_on })),
  }));
  // Where each decision comes from, and money with explicit units (cents fields get a dollars twin; brief metrics renamed).
  out.decisions = decisionsForExport(((out.decisions as any[]) ?? []));
  out.briefs = ((out.briefs as any[]) ?? []).map(briefForExport);
  for (const k of Object.keys(out)) if (Array.isArray(out[k])) out[k] = withDollars(out[k]);
  out.guide = GUIDE;
  const generatedAt = String(out.exported_at);
  const manifest = buildManifest(out, GUIDE, {
    generatedAt, sample: !!s.org.is_demo, club: s.org.name,
    notes: [
      `Schema version ${EXPORT_SCHEMA_VERSION}. Every collection is listed with its row count; an *_error key means that collection could not be read.`,
      'Secret ballots are stored without any link between voters (ballot_turnout) and choices (ballots).',
      MONEY_NOTE,
      'Every decision has a provenance field; entries without a linked motion, minutes or source excerpt say "Historical entry — original record not attached".',
      'The roster is historical: people and roles include former directors and every expired term (former: true, access: none), and board_roster_history lists every term in date order, so the file alone establishes who served at any past meeting.',
      ...(s.can.restricted ? [] : ['Executive-session items and anything attached to them are left out for this account.']),
      ...(s.org.is_demo ? ['Sample board: fictional club. Its former directors are included; guest visitor accounts are left out of people and roles, and removed from the audit trail.'] : []),
    ],
  });

  const url = new URL(req.url);
  const format = url.searchParams.get('format');
  const table = url.searchParams.get('table') ?? '';
  await db.from('br_audit').insert({ org_id: s.org.id, person_id: s.realPerson?.id ?? null, action: 'records_exported', target: s.org.id, detail: { by: s.email, format: format ?? 'json', table: table || undefined } });
  if (format === 'csv') {
    const rows = out[table];
    if (!Array.isArray(rows) || table === 'decisions_in_force') return NextResponse.json({ error: 'Pick a table.', tables: Object.keys(GUIDE).filter((k) => k !== 'decisions_in_force' && Array.isArray(out[k])) }, { status: 400 });
    const csvName = `${s.org.slug}${s.org.is_demo ? '-sample' : ''}-${table}-${new Date().toISOString().slice(0, 10)}.csv`;
    return new NextResponse(csv(rows), { headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="${csvName}"` } });
  }
  const name = `${s.org.slug}${s.org.is_demo ? '-sample' : ''}-boardroom-export-${new Date().toISOString().slice(0, 10)}.json`;
  return new NextResponse(JSON.stringify({ manifest, ...out }, null, 1), { headers: { 'content-type': 'application/json; charset=utf-8', 'content-disposition': `attachment; filename="${name}"` } });
}

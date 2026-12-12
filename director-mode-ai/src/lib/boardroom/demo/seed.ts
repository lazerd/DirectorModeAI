import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { parseSections } from '../sections';
import { demoFinancialPackage, DEMO_PACKAGE_FILE } from './finLines';
import { DEMO_RULES } from './oakValleyRules';
import { OAK_VALLEY_BYLAWS, OAK_VALLEY_BYLAWS_VERSION } from './oakValleyBylaws';
import { DEMO_BENCHMARK_FIGURES, SAMPLE_LABEL } from './sample';

/**
 * The public demo board: Oak Valley Swim & Tennis Club, a FICTIONAL club. Everything on it is
 * made up for the demo: the sample bylaws (oakValleyBylaws.ts, written for the demo), the board,
 * decisions, minutes, votes, financials and reserve study. No real club's documents, filings or
 * EIN are used. Re-running replaces the demo board entirely.
 */

export const DEMO_SLUG = 'oak-valley-demo';

/**
 * The roster follows the sample bylaws. §6.4: nine directors in staggered three-year terms, three
 * elected at each October annual meeting (Oct 15, 2024; Oct 14, 2025; Oct 13, 2026). §8.1: the board
 * elects officers each year at its first meeting after the annual meeting (Oct 14, 2026), for one-year
 * terms. A director seat and an office are separate roles, so an officer can step down as president
 * and keep serving as a director. Each director's term ends the day before the annual meeting that
 * elects their successor; officers serve until the next annual meeting.
 */
export const DIRECTOR_CLASSES: Record<number, { start: string; end: string }> = {
  2027: { start: '2024-10-15', end: '2027-10-11' },
  2028: { start: '2025-10-14', end: '2028-10-09' },
  2029: { start: '2026-10-13', end: '2029-10-08' },
};
export const OFFICER_TERM = { start: '2026-10-14', end: '2027-10-11' };
/**
 * Earlier terms, so everyone named in the minutes held a seat that day (chronology.ts checks it, minutes
 * included). Each current director is in their second consecutive term, the most §6.4 allows ("no director
 * may serve more than two (2) consecutive full terms"):
 *  - class of 2027 (Pat Rivera, Taylor Kim, Riley Chen): first elected October 12, 2021;
 *  - class of 2028 (Jordan Lee, Morgan Ellis, Sam Ortiz): first elected October 11, 2022;
 *  - class of 2029 (Casey Brooks, Drew Patel, Avery Stone): first elected October 17, 2023.
 * So the seats before those elections were held by other, now-departed directors (FORMER_DIRECTORS);
 * they are the ones the June 2022 and September 2023 minutes name. The 2025–26 officers were the same
 * four, elected at the first board meeting after the 2025 annual meeting.
 */
export const PRIOR_TERMS: Record<number, { start: string; end: string }> = {
  2027: { start: '2021-10-12', end: '2024-10-14' },
  2028: { start: '2022-10-11', end: '2025-10-13' },
  2029: { start: '2023-10-17', end: '2026-10-12' },
};
export const PRIOR_OFFICER_TERM = { start: '2025-10-15', end: '2026-10-12' };

/** Directors whose terms ended before the current directors' first terms began. Not demo personas: they no longer serve. */
export const FORMER_DIRECTORS: { key: string; name: string; start: string; end: string }[] = [
  // Class whose seats Jordan Lee, Morgan Ellis and Sam Ortiz took in October 2022.
  { key: 'f1', name: 'Lee Harmon', start: '2019-10-15', end: '2022-10-10' },
  { key: 'f2', name: 'Jamie Fischer', start: '2019-10-15', end: '2022-10-10' },
  { key: 'f3', name: 'Quinn Alvarez', start: '2019-10-15', end: '2022-10-10' },
  // Class whose seats Casey Brooks, Drew Patel and Avery Stone took in October 2023.
  { key: 'f4', name: 'Dana Whitfield', start: '2020-10-13', end: '2023-10-16' },
  { key: 'f5', name: 'Robin Hale', start: '2020-10-13', end: '2023-10-16' },
  { key: 'f6', name: 'Leslie Grant', start: '2020-10-13', end: '2023-10-16' },
];

const PEOPLE: { key: string; name: string; office?: string; cls?: 2027 | 2028 | 2029; gm?: boolean; committee?: string }[] = [
  { key: 'pres', name: 'Pat Rivera', office: 'president', cls: 2027 },
  { key: 'vp', name: 'Jordan Lee', office: 'vice_president', cls: 2028 },
  { key: 'sec', name: 'Casey Brooks', office: 'secretary', cls: 2029 },
  { key: 'tres', name: 'Morgan Ellis', office: 'treasurer', cls: 2028 },
  { key: 'd1', name: 'Taylor Kim', cls: 2027, committee: 'Facilities' },
  { key: 'd2', name: 'Riley Chen', cls: 2027, committee: 'Membership' },
  { key: 'd3', name: 'Sam Ortiz', cls: 2028, committee: 'Tennis' },
  { key: 'd4', name: 'Drew Patel', cls: 2029, committee: 'Aquatics' },
  { key: 'd5', name: 'Avery Stone', cls: 2029, committee: 'Finance' },
  { key: 'gm', name: 'Chris Walker', gm: true },
];

/** The rows the roster becomes in br_roles (pure, so a test can check it against the term rules). */
export function demoRoleRows(): { key: string; name: string; role: string; voting: boolean; committee: string | null; term_start: string; term_end: string | null }[] {
  const out: ReturnType<typeof demoRoleRows> = [];
  for (const p of PEOPLE) {
    if (p.gm) { out.push({ key: p.key, name: p.name, role: 'gm', voting: false, committee: null, term_start: '2019-04-01', term_end: null }); continue; }
    const c = DIRECTOR_CLASSES[p.cls!];
    const prior = PRIOR_TERMS[p.cls!];
    if (prior) out.push({ key: p.key, name: p.name, role: 'director', voting: true, committee: p.committee ?? null, term_start: prior.start, term_end: prior.end });
    if (p.office) out.push({ key: p.key, name: p.name, role: p.office, voting: false, committee: null, term_start: PRIOR_OFFICER_TERM.start, term_end: PRIOR_OFFICER_TERM.end });
    out.push({ key: p.key, name: p.name, role: 'director', voting: true, committee: p.committee ?? null, term_start: c.start, term_end: c.end });
    // The office votes through the director seat; the appointment itself is not a second vote.
    if (p.office) out.push({ key: p.key, name: p.name, role: p.office, voting: false, committee: null, term_start: OFFICER_TERM.start, term_end: OFFICER_TERM.end });
    if (p.committee) out.push({ key: p.key, name: p.name, role: 'committee_member', voting: false, committee: p.committee, term_start: c.start, term_end: c.end });
  }
  for (const f of FORMER_DIRECTORS) out.push({ key: f.key, name: f.name, role: 'director', voting: true, committee: null, term_start: f.start, term_end: f.end });
  return out;
}

/** The bylaws' term rules (verbatim quotes from §6.4 and §8.1), used by the People page's terms check. */
export const TERM_RULES = [
  {
    key: 'director_terms', label: 'Director terms', route: 'members', status: 'verified',
    params: { term_years: 3, staggered: true, elected_per_year: 3 },
    section_ref: 'Article VI – Board of Directors › Section 6.4 Terms and Elections',
    quote: 'Directors serve staggered terms of three (3) years, so that three (3) directors are elected at each annual meeting.',
  },
  {
    key: 'officer_terms', label: 'Officer terms', route: 'board_meeting', status: 'verified',
    params: { term_years: 1, must_be_director: true },
    section_ref: 'Article VIII – Officers and General Manager › Section 8.1 Officers',
    quote: 'Each officer must be a director. The Board elects the officers each year at its first meeting after the annual meeting, for terms of one (1) year.',
  },
];

const d = (s: string) => s;
const $ = (n: number) => Math.round(n * 100);

/** A Pacific wall-clock time on a date, as an ISO timestamp (daylight saving handled). */
export function pt(date: string, time = '19:00'): string {
  const guess = new Date(`${date}T${time}:00Z`);
  const off = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', timeZoneName: 'shortOffset' }).formatToParts(guess).find((x) => x.type === 'timeZoneName')?.value ?? 'GMT-8';
  const h = Number(off.replace('GMT', '')) || 0;
  return new Date(guess.getTime() - h * 3600_000).toISOString();
}

/** Approved minutes on the sample board. Every decision's source_excerpt must quote one of these exactly (seedExcerpts.test.ts). */
export const DEMO_MINUTES: { date: string; title: string; body: string }[] = [
  { date: '2022-06-14', title: 'Regular Board Meeting, June 14, 2022', body: `Present: Pat Rivera, Taylor Kim, Riley Chen, Lee Harmon, Jamie Fischer, Quinn Alvarez, Dana Whitfield, Robin Hale, Leslie Grant. Also present: Chris Walker (GM). A quorum was present.
Court 8 pickleball conversion. Quinn Alvarez moved to convert Court 8 to permanent pickleball use with four pickleball courts. Taylor Kim seconded. Discussion covered tennis court capacity on weekend mornings and noise for neighbors on Briarwood Lane. The motion failed, 3 in favor, 5 opposed, 1 abstaining.
Pool heater. The GM reported the pool heater was repaired under warranty. No action taken.
The meeting adjourned at 8:52 pm.` },
  { date: '2023-09-19', title: 'Regular Board Meeting, September 19, 2023', body: `Present: Pat Rivera, Jordan Lee, Morgan Ellis, Taylor Kim, Riley Chen, Sam Ortiz, Dana Whitfield, Robin Hale. Absent: Leslie Grant. Also present: Chris Walker (GM). A quorum was present.
Junior program enrollment. Riley Chen moved that nonmembers may enroll in junior tennis and swim programs, limited to 30% of each program's roster, with members given a two-week priority registration window. Jordan Lee seconded. The motion carried, 7 in favor, 1 opposed.
Reserve floor. Morgan Ellis moved that the club maintain a minimum capital reserve balance of $150,000 at all times, and that no capital project be approved that would take reserves below that floor without a funding plan. Robin Hale seconded. The motion carried unanimously, 8 in favor.
The meeting adjourned at 9:05 pm.` },
  // The original record behind each decision in the log (round 7: guest fee, 2025 dues, 2026 budget had none).
  { date: '2024-10-08', title: 'Regular Board Meeting, October 8, 2024', body: `Present: all nine directors. Also present: Chris Walker (GM). A quorum was present.
Guest fees. The GM reported guest visits up sharply over the summer. On motion duly made and seconded, the board set the guest fee at $15 per visit, with a limit of 6 visits per guest per season. The motion carried unanimously, 9 in favor.
The meeting adjourned at 8:35 pm.` },
  { date: '2024-11-12', title: 'Regular Board Meeting, November 12, 2024', body: `Present: all nine directors. Also present: Chris Walker (GM). A quorum was present.
2025 dues. On motion duly made and seconded, the board increased annual dues by 4% effective January 1, 2025, to cover payroll and insurance increases. The increase is within the 5% the board may approve without a member vote. The motion carried, 7 in favor, 2 opposed.
The meeting adjourned at 8:50 pm.` },
  { date: '2025-11-18', title: 'Regular Board Meeting, November 18, 2025', body: `Present: all nine directors. Also present: Chris Walker (GM). A quorum was present.
2026 budget. The treasurer presented the 2026 operating budget, with operating revenue of $2,180,000 and operating expenses of $1,960,000. On motion duly made and seconded, the board adopted the 2026 operating budget as presented by the treasurer. The motion carried unanimously, 9 in favor.
The meeting adjourned at 8:44 pm.` },
  { date: '2025-02-11', title: 'Regular Board Meeting, February 11, 2025', body: `Present: all nine directors. Also present: Chris Walker (GM). A quorum was present.
Junior program enrollment. Following member feedback about waitlists, Riley Chen moved to reduce the nonmember cap in junior programs from 30% to 25% of each roster, effective with summer 2025 registration. Sam Ortiz seconded. The motion carried, 8 in favor, 1 opposed.
Guest fees. The board reviewed the guest fee adopted October 8, 2024 and made no change.
The meeting adjourned at 8:40 pm.` },
  { date: '2025-08-12', title: 'Regular Board Meeting, August 12, 2025', body: `Present: Pat Rivera, Jordan Lee, Casey Brooks, Morgan Ellis, Taylor Kim, Riley Chen, Avery Stone. Absent: Sam Ortiz, Drew Patel. A quorum was present.
GM spending authority. Morgan Ellis moved that the General Manager may approve unbudgeted purchases and contracts up to $7,500 each, reported to the board at its next meeting. Pat Rivera seconded. The motion carried, 7 in favor.
Court 11 pickleball lines. Taylor Kim moved to add pickleball lines to Court 11 for shared use, with tennis priority before noon on weekends. Jordan Lee seconded. The motion carried, 6 in favor, 1 opposed.
The meeting adjourned at 8:31 pm.` },
  { date: '2026-05-14', title: 'Regular Board Meeting, May 14, 2026', body: `Present: all nine directors. Also present: Chris Walker (GM). A quorum was present.
1. Call to order at 7:02 pm.
2. Minutes. The minutes of April 9, 2026 were approved as distributed.
3. GM report. Pool opening is set for May 23. Two lifeguards remain to be hired.
4. Treasurer's report. Morgan Ellis reported first-quarter results close to budget, with repairs running ahead of plan.
5. Swim team. The board received the swim team schedule for the summer season. No action taken.
6. Court resurfacing. Taylor Kim reported that Courts 1–8 are past their resurfacing cycle, with cracking on Courts 3 and 6. Taylor Kim moved that the General Manager obtain three bids for acrylic resurfacing of Courts 1–8 and bring a recommendation to the board before the contract is awarded. Jordan Lee seconded. The motion carried, 7 in favor, 2 opposed. No contract was approved; the contract will come back to the board for a separate vote.
7. Adjournment at 8:47 pm.` },
  { date: '2026-03-10', title: 'Regular Board Meeting, March 10, 2026', body: `Present: all nine directors. Also present: Chris Walker (GM). A quorum was present.
1. Call to order at 7:00 pm.
2. GM report. Spring tennis clinics are full. The snack bar will reopen April 1.
3. Executive session. The board went into executive session at 8:10 pm to consider a confidential member matter. Any action taken is recorded in the separate executive-session minutes.
4. The board returned to open session at 8:35 pm.
5. Adjournment at 8:41 pm.` },
  { date: '2026-10-14', title: 'Regular Board Meeting, October 14, 2026', body: `Present: Pat Rivera, Jordan Lee, Casey Brooks, Morgan Ellis, Taylor Kim, Riley Chen, Drew Patel, Avery Stone. Absent: Sam Ortiz. Also present: Chris Walker (GM). A quorum was present.
1. Call to order at 7:00 pm.
2. Election of officers. At the annual meeting of members on October 13, 2026, Casey Brooks, Drew Patel and Avery Stone were re-elected to three-year terms as directors. As Section 8.1 requires at the first board meeting after the annual meeting, the directors present elected the officers for one-year terms, without objection: Pat Rivera, President; Jordan Lee, Vice President; Casey Brooks, Secretary; Morgan Ellis, Treasurer.
3. Minutes. The minutes of September 9, 2026 were approved as distributed.
4. 2027 pool season. Drew Patel moved to open the pool for the 2027 season on Saturday, May 22, 2027 and close it on Sunday, September 26, 2027, with lifeguards on duty during all open swim hours. Jordan Lee seconded. Riley Chen preferred closing after Labor Day weekend to reduce lifeguard costs. A roll-call vote was taken on the motion as circulated (version 1): Pat Rivera, Jordan Lee, Casey Brooks, Morgan Ellis, Taylor Kim, Drew Patel and Avery Stone voted yes; Riley Chen voted no; Sam Ortiz was absent. The motion carried, 7 in favor, 1 opposed.
5. Adjournment at 8:22 pm.` },
];

export async function seedDemoBoard(bylawsText: string = OAK_VALLEY_BYLAWS) {
  const db = getSupabaseAdmin();
  const { data: olds } = await db.from('br_orgs').select('id').eq('slug', DEMO_SLUG).eq('is_demo', true);
  for (const old of olds ?? []) await db.from('br_orgs').delete().eq('id', old.id);

  const { data: org, error: oe } = await db.from('br_orgs').insert({
    name: 'Oak Valley Swim & Tennis Club (Sample)', slug: DEMO_SLUG, legal_name: 'Oak Valley Swim and Tennis Association (fictional)',
    entity_form: 'ca_mutual_benefit', state: 'CA', tax_status: '501c7', ein: null, is_demo: true,
    settings: {
      club_type: 'swim_tennis', sample_label: SAMPLE_LABEL, demo_benchmarks: DEMO_BENCHMARK_FIGURES,
      demo_note: 'Oak Valley is a fictional club. Its bylaws, board, decisions, minutes, votes and financials were all written for this demo. Changes you make here are not saved, except sample papers you attach, which only you see.',
    },
  }).select('*').single();
  if (oe) throw oe;
  const O = org.id;

  // One clock for the whole seed: live business (the December motions) is placed relative to it.
  const NOW = Date.now();
  const ago = (hours: number) => new Date(NOW - hours * 3600_000).toISOString();

  // The audit trail, in the order things happened: onboarding in September 2026, the October meeting,
  // then December's business. Inserted at the end with the timestamps of the records they describe.
  const trail: Trail = [];
  const log: Log = (at, who, action, target, detail) => trail.push({ at, who, action, target: target ?? null, detail: detail ?? {} });
  const ONBOARD = (day: string, time: string) => pt(`2026-09-${day}`, time);

  const pid: Record<string, string> = {};
  for (const p of PEOPLE) {
    const email = `${p.name.toLowerCase().replace(/[^a-z]+/g, '.')}@example.com`;
    const { data } = await db.from('br_people').insert({ org_id: O, name: p.name, email, is_demo_persona: true }).select('id').single();
    pid[p.key] = data!.id;
  }
  for (const f of FORMER_DIRECTORS) {
    const { data } = await db.from('br_people').insert({ org_id: O, name: f.name, email: `${f.name.toLowerCase().replace(/[^a-z]+/g, '.')}@example.com`, is_demo_persona: false }).select('id').single();
    pid[f.key] = data!.id;
  }
  await db.from('br_roles').insert(demoRoleRows().map(({ key, name: _n, ...r }) => ({ org_id: O, person_id: pid[key], ...r })));
  // Pat Rivera started the board on Boardroom and added everyone, past directors included (their terms are history).
  log(ONBOARD('01', '10:00'), 'pres', 'board_started', O, { role: 'president' });
  [...PEOPLE.map((p) => ({ key: p.key, role: p.gm ? 'gm' : p.office ?? 'director', former: false })), ...FORMER_DIRECTORS.map((f) => ({ key: f.key, role: 'director', former: true }))]
    .filter((x) => x.key !== 'pres')
    .forEach((x, i) => log(new Date(new Date(ONBOARD('01', '10:05')).getTime() + i * 60_000).toISOString(), 'pres', 'person_saved', pid[x.key], { role: x.role, ...(x.former ? { past_term_only: true } : {}) }));

  // Governing documents
  const { data: doc } = await db.from('br_documents').insert({ org_id: O, kind: 'bylaws', title: 'Bylaws', precedence: 20 }).select('id').single();
  const { data: ver } = await db.from('br_doc_versions').insert({ org_id: O, document_id: doc!.id, version_label: OAK_VALLEY_BYLAWS_VERSION.label, adopted_date: OAK_VALLEY_BYLAWS_VERSION.adopted, effective_from: OAK_VALLEY_BYLAWS_VERSION.effective, status: 'verified', source_text: bylawsText }).select('id').single();
  const secs = parseSections(bylawsText);
  log(ONBOARD('01', '11:00'), 'sec', 'document_uploaded', ver!.id, { sections: secs.length, title: 'Bylaws' });
  for (let i = 0; i < secs.length; i += 50) {
    await db.from('br_sections').insert(secs.slice(i, i + 50).map((s) => ({ org_id: O, document_id: doc!.id, version_id: ver!.id, ref: s.ref, heading: s.heading, body: s.body, ord: s.ord })));
  }
  const rules = [...DEMO_RULES, ...TERM_RULES, {
    key: 'delegated_spend', label: 'GM spending authority (board resolution)', route: 'delegated', status: 'verified',
    params: { limit_cents: $(7500) }, section_ref: 'Board resolution, Aug 12, 2025 (demo)',
    quote: 'The General Manager may approve unbudgeted purchases and contracts up to $7,500 each, reported to the board at its next meeting.',
  }];
  const { data: ruleRows } = await db.from('br_rules').insert(rules.map((r: any) => ({ org_id: O, key: r.key, label: r.label, route: r.route, params: r.params, section_ref: r.section_ref, quote: r.quote, status: r.status, verified_by: pid.sec }))).select('id, key');
  (ruleRows ?? []).forEach((r: any, i: number) => log(new Date(new Date(ONBOARD('02', '09:30')).getTime() + i * 4 * 60_000).toISOString(), 'sec', 'rule_verified', r.id, { rule: r.key }));

  // Minutes (approved) and the decisions they record
  const minutes = DEMO_MINUTES;
  // Minutes are approved at the board's next regular meeting, never on the night they record.
  const APPROVED_AT: Record<string, string> = {
    '2022-06-14': pt('2022-07-12', '19:05'), '2023-09-19': pt('2023-10-17', '19:05'), '2025-02-11': pt('2025-03-11', '19:05'),
    '2024-10-08': pt('2024-11-12', '19:05'), '2024-11-12': pt('2024-12-10', '19:05'), '2025-11-18': pt('2025-12-09', '19:05'),
    '2025-08-12': pt('2025-09-09', '19:05'), '2026-03-10': pt('2026-04-09', '19:05'), '2026-05-14': pt('2026-06-11', '19:05'),
    '2026-10-14': pt('2026-11-18', '19:06'),
  };

  // The October 14, 2026 meeting, held: attendance taken at the start, the vote confirmed in the room.
  const { data: oct } = await db.from('br_meetings').insert({ org_id: O, kind: 'regular', title: 'Regular Board Meeting', starts_at: pt('2026-10-14', '19:00'), location: 'Clubhouse and video', status: 'held', notice_sent_at: pt('2026-10-06', '10:00'), created_at: pt('2026-09-30', '09:00') }).select('id').single();
  const minId: Record<string, string> = {};
  for (const m of minutes) {
    const { data } = await db.from('br_minutes').insert({ org_id: O, meeting_id: m.date === '2026-10-14' ? oct!.id : null, meeting_date: m.date, title: m.title, body: m.body, status: 'approved', approved_at: APPROVED_AT[m.date] }).select('id').single();
    minId[m.date] = data!.id;
  }
  // Minutes approved before the club joined were imported as approved; later ones were approved in Boardroom (below).
  minutes.filter((m) => APPROVED_AT[m.date] < ONBOARD('01', '00:00')).forEach((m, i) => log(new Date(new Date(ONBOARD('03', '14:00')).getTime() + i * 3 * 60_000).toISOString(), 'sec', 'minutes_added', minId[m.date], { meeting_date: m.date, imported: true, status: 'approved' }));
  log(pt('2026-09-30', '09:00'), 'sec', 'meeting_created', oct!.id, { starts_at: pt('2026-10-14', '19:00') });
  log(pt('2026-10-06', '10:00'), 'sec', 'meeting_notice_sent', oct!.id, { to: 'all directors' });
  log(pt('2026-10-16', '10:30'), 'sec', 'minutes_drafted', minId['2026-10-14'], { meeting_date: '2026-10-14' });
  log(APPROVED_AT['2026-10-14'], 'sec', 'minutes_approved', minId['2026-10-14'], { meeting_date: '2026-10-14', approved_at_meeting: '2026-11-18' });

  const dec = async (x: any) => (await db.from('br_decisions').insert({ org_id: O, review_status: 'approved', ...x }).select('id').single()).data!.id;
  // Earlier decisions were entered from the archived minutes during onboarding and checked by the secretary.
  log(ONBOARD('03', '15:00'), 'sec', 'decisions_imported', O, { from: 'archived minutes and resolutions', reviewed: true });
  const pickle = await dec({ title: 'Convert Court 8 to permanent pickleball', resolution: 'Convert Court 8 to permanent pickleball use with four pickleball courts.', rationale: 'Concerns about weekend tennis capacity and neighbor noise on Briarwood Lane.', decided_on: d('2022-06-14'), status: 'defeated', minutes_id: minId['2022-06-14'], tally: { yes: 3, no: 5, abstain: 1 }, tags: ['pickleball', 'courts', 'facilities'], source_excerpt: 'The motion failed, 3 in favor, 5 opposed, 1 abstaining.' });
  const jr30 = await dec({ title: 'Nonmember cap in junior programs (30%)', resolution: "Nonmembers may enroll in junior tennis and swim programs, limited to 30% of each program's roster, with members given a two-week priority registration window.", decided_on: d('2023-09-19'), status: 'superseded', minutes_id: minId['2023-09-19'], tally: { yes: 7, no: 1 }, tags: ['juniors', 'nonmembers', 'programs'] });
  await dec({ title: 'Capital reserve floor of $150,000', resolution: 'The club maintains a minimum capital reserve balance of $150,000 at all times; no capital project is approved that would take reserves below that floor without a funding plan.', rationale: 'Protect against a special assessment when major components fail.', decided_on: d('2023-09-19'), status: 'adopted', minutes_id: minId['2023-09-19'], tally: { yes: 8, no: 0 }, amount_cents: $(150000), tags: ['reserves', 'capital', 'finance', 'policy'] });
  const jr25 = await dec({ title: 'Nonmember cap in junior programs reduced to 25%', resolution: 'Reduce the nonmember cap in junior programs from 30% to 25% of each roster, effective with summer 2025 registration.', rationale: 'Member feedback about waitlists.', decided_on: d('2025-02-11'), status: 'adopted', minutes_id: minId['2025-02-11'], tally: { yes: 8, no: 1 }, tags: ['juniors', 'nonmembers', 'programs'] });
  await db.from('br_decisions').update({ superseded_by: jr25 }).eq('id', jr30);
  await dec({ title: 'Guest fee: $15 per visit, 6 visits per guest per season', resolution: 'Set the guest fee at $15 per visit, with a limit of 6 visits per guest per season.', decided_on: d('2024-10-08'), status: 'adopted', minutes_id: minId['2024-10-08'], tally: { yes: 9, no: 0 }, tags: ['guests', 'fees', 'policy'], source_excerpt: 'On motion duly made and seconded, the board set the guest fee at $15 per visit, with a limit of 6 visits per guest per season. The motion carried unanimously, 9 in favor.' });
  await dec({ title: '2025 dues increase of 4%', resolution: 'Increase annual dues by 4% effective January 1, 2025.', rationale: 'Payroll and insurance increases; within the 5% the board may approve without a member vote.', decided_on: d('2024-11-12'), status: 'adopted', minutes_id: minId['2024-11-12'], tally: { yes: 7, no: 2 }, tags: ['dues', 'budget'], source_excerpt: 'On motion duly made and seconded, the board increased annual dues by 4% effective January 1, 2025, to cover payroll and insurance increases. The increase is within the 5% the board may approve without a member vote. The motion carried, 7 in favor, 2 opposed.' });
  await dec({ title: 'Get three bids for resurfacing Courts 1–8', resolution: 'The General Manager obtains three bids for acrylic resurfacing of Courts 1–8 and brings a recommendation to the board before the contract is awarded.', rationale: 'Courts 1–8 are past their resurfacing cycle, with cracking on Courts 3 and 6.', decided_on: d('2026-05-14'), status: 'adopted', minutes_id: minId['2026-05-14'], tally: { yes: 7, no: 2 }, tags: ['courts', 'resurfacing', 'capital', 'facilities', 'bids'], source_excerpt: 'The motion carried, 7 in favor, 2 opposed. No contract was approved; the contract will come back to the board for a separate vote.' });
  const gm = await dec({ title: 'GM spending authority up to $7,500', resolution: 'The General Manager may approve unbudgeted purchases and contracts up to $7,500 each, reported to the board at its next meeting.', decided_on: d('2025-08-12'), status: 'adopted', minutes_id: minId['2025-08-12'], tally: { yes: 7, no: 0 }, amount_cents: $(7500), tags: ['authority', 'gm', 'spending', 'policy'] });
  await dec({ title: 'Pickleball lines on Court 11 (shared use)', resolution: 'Add pickleball lines to Court 11 for shared use, with tennis priority before noon on weekends.', decided_on: d('2025-08-12'), status: 'adopted', minutes_id: minId['2025-08-12'], tally: { yes: 6, no: 1 }, tags: ['pickleball', 'courts', 'facilities'] });
  await dec({ title: '2026 operating budget', resolution: 'Adopt the 2026 operating budget as presented by the treasurer, with operating revenue of $2,180,000 and operating expenses of $1,960,000.', decided_on: d('2025-11-18'), status: 'adopted', minutes_id: minId['2025-11-18'], tally: { yes: 9, no: 0 }, amount_cents: $(1960000), tags: ['budget', 'finance'], source_excerpt: 'On motion duly made and seconded, the board adopted the 2026 operating budget as presented by the treasurer. The motion carried unanimously, 9 in favor.' });
  // A fully decided motion with its whole voting history, so the export's motion_records can rebuild it.
  await seedDecidedMotion(db, O, pid, oct!.id, minId['2026-10-14'], log);
  await dec({ title: 'Member conduct matter (executive session)', resolution: 'Executive session: suspension of a member for 30 days under the Rules and Regulations, after notice and a written response.', decided_on: d('2026-03-10'), status: 'adopted', restricted: true, tally: { yes: 8, no: 0 }, tags: ['discipline'], minutes_id: minId['2026-03-10'] });

  const { data: novDraft } = await db.from('br_minutes').insert({ org_id: O, meeting_date: '2026-11-18', title: 'Regular Board Meeting, November 18, 2026 (draft)', status: 'draft', created_at: pt('2026-11-20', '10:00'), body: `Present: Pat Rivera, Jordan Lee, Casey Brooks, Morgan Ellis, Taylor Kim, Riley Chen, Drew Patel, Avery Stone. Absent: Sam Ortiz. Also present: Chris Walker (GM). A quorum was present.
1. Call to order at 7:03 pm.
2. Minutes. The minutes of October 14, 2026 were approved as distributed.
3. GM report. Chris Walker reported that three resurfacing bids for Courts 1–8 have been received and a comparison will be in the December packet. Winter pool hours begin December 1.
4. Treasurer's report. Morgan Ellis reported results through October close to budget, with repairs and maintenance $30,000 over plan.
5. 2027 dues. Morgan Ellis will present 4% and 6% dues scenarios at the December meeting. No action taken.
6. Adjournment at 8:38 pm.` }).select('id').single();
  log(pt('2026-11-20', '10:00'), 'sec', 'minutes_drafted', novDraft?.id ?? null, { meeting_date: '2026-11-18' });

  // Upcoming meeting + agenda
  const { data: mtg } = await db.from('br_meetings').insert({ org_id: O, kind: 'regular', title: 'Regular Board Meeting', starts_at: '2026-12-16T03:00:00Z', location: 'Clubhouse and video', status: 'scheduled', created_at: ago(24 * 21) }).select('id').single();
  log(ago(24 * 21), 'sec', 'meeting_created', mtg!.id, { starts_at: '2026-12-16T03:00:00Z' });
  const items = [
    ['Approve minutes of November 18, 2026', 'consent', 'Casey Brooks', false],
    ["GM report and Treasurer's Brief (January–November)", 'information', 'Chris Walker, Morgan Ellis', false],
    ['Court resurfacing, Courts 1–8', 'decision', 'Taylor Kim', false],
    ['2027 dues proposal', 'discussion', 'Morgan Ellis', false],
    ['Member conduct matter', 'decision', 'Pat Rivera', true],
  ] as const;
  for (let i = 0; i < items.length; i++) {
    await db.from('br_agenda_items').insert({ org_id: O, meeting_id: mtg!.id, ord: i + 1, title: items[i][0], kind: items[i][1], presenter: items[i][2], restricted: items[i][3], body: items[i][3] ? 'Executive session. Directors only.' : null, created_at: ago(24 * 14) });
  }
  log(ago(24 * 14), 'sec', 'agenda_published', mtg!.id, { items: items.length });
  for (const [i, k] of ['pres', 'vp', 'sec', 'tres', 'd1', 'd2', 'd5'].entries()) await db.from('br_rsvps').insert({ meeting_id: mtg!.id, person_id: pid[k], response: 'attending', responded_at: ago(70 - i * 6) });
  await db.from('br_rsvps').insert({ meeting_id: mtg!.id, person_id: pid.d3, response: 'unsure', responded_at: ago(26) });

  // Motions. Each is created, then opened; every response is timestamped after it opened (see chronology.ts).
  const motion = async (x: any, createdAt: string) => {
    const { data } = await db.from('br_motions').insert({ org_id: O, created_by: pid.sec, created_at: createdAt, ...x }).select('*').single();
    await db.from('br_motion_versions').insert({ motion_id: data!.id, version: 1, title: data!.title, body: data!.body, amount_cents: data!.amount_cents, created_by: pid.sec, created_at: createdAt });
    log(createdAt, 'sec', 'motion_created', data!.id, { title: data!.title });
    if (data!.opens_at) log(data!.opens_at, 'sec', 'motion_opened', data!.id, { method: data!.method });
    return data!;
  };
  // Drafted before it was opened: the audit trail tells the story in order (created, then opened).
  const courtsOpened = ago(72);
  const courtsCreated = ago(72.25);
  const courts = await motion({ meeting_id: mtg!.id, title: 'Resurface Courts 1–8', body: 'Authorize the General Manager to contract for acrylic resurfacing of Courts 1–8 at a cost not to exceed $121,200, funded from the capital reserve, with work scheduled for March 2027.', category: 'spend', amount_cents: $(121200), method: 'roll_call', status: 'open', moved_by: pid.d1, seconded_by: pid.tres, opens_at: courtsOpened, closes_at: null, params: { rationale: 'Courts are two years past their resurfacing cycle; cracking on Courts 3 and 6.' } }, courtsCreated);
  // Advance indications, not votes: the value is in advance_choice; choice stays empty until the room's vote is confirmed.
  for (const [k, c, h] of [['pres', 'yes', 60], ['d1', 'yes', 50], ['tres', 'yes', 30], ['d5', 'no', 20]] as const) {
    await db.from('br_votes').insert({ motion_id: courts.id, motion_version: 1, person_id: pid[k], choice: null, cast_at: ago(h), advance_choice: c, advance_at: ago(h) });
    log(ago(h), k, 'advance_indication', courts.id, { version: 1, method: 'portal' }); // the choice itself is never logged
  }
  const { data: courtsItem } = await db.from('br_agenda_items').select('id').eq('meeting_id', mtg!.id).eq('title', 'Court resurfacing, Courts 1–8').single();
  await db.from('br_agenda_items').update({ motion_id: courts.id }).eq('id', courtsItem!.id);
  // The president confirmed the contract facts when the motion was opened ($121,200 cap, no renewals or excluded costs),
  // so the sample shows Authority confirmed rather than a preliminary reading.
  {
    // Same computation as motions.ts preflightFor (which is server-only), so the signature matches what the app checks.
    const { runPreflight } = await import('../preflight');
    const { preflightInputFromMotion } = await import('../gate');
    const { activeRole } = await import('../boundary');
    const { confirmAllFacts } = await import('../facts');
    const { data: cm } = await db.from('br_motions').select('id, category, amount_cents, params, method, title, body').eq('id', courts.id).single();
    const { data: rules } = await db.from('br_rules').select('key, label, route, params, section_ref, quote, status').eq('org_id', O);
    const { data: vr } = await db.from('br_roles').select('term_start, term_end, voting, br_people!inner(name)').eq('org_id', O).eq('voting', true);
    const voters = ((vr ?? []) as any[]).filter((r) => activeRole(r));
    const { data: orgRow } = await db.from('br_orgs').select('state, entity_form').eq('id', O).single();
    if (cm) {
      // Round 10: Pat also answered the initial screen (as ClubMode suggested) before confirming the facts.
      const { screenFactValues } = await import('../screen');
      const { motionSubject } = await import('../elements');
      const ctx = { inOffice: voters.length, interested: 0, state: orgRow?.state ?? 'CA', entity_form: orgRow?.entity_form ?? null, directorNames: voters.map((v) => v.br_people?.name).filter(Boolean) };
      const pf0 = runPreflight(preflightInputFromMotion(cm as any, ctx), (rules ?? []) as any);
      const fv = screenFactValues(pf0, motionSubject(cm.title, cm.body), cm.params?.fact_values ?? {});
      (fv.screen as any).answered_by = 'Pat Rivera';
      const params0 = { ...(cm.params ?? {}), fact_values: fv };
      const pf = runPreflight(preflightInputFromMotion({ ...cm, params: params0 } as any, ctx), (rules ?? []) as any);
      const facts = confirmAllFacts(pf, 'Pat Rivera', courtsOpened);
      if (Object.keys(facts).length) await db.from('br_motions').update({ params: { ...params0, facts } }).eq('id', courts.id);
    }
  }
  // Three bids are in. The GM's recommendation and the treasurer's funding plan are not, so the motion isn't ready yet.
  // Titles are the vendor's name: the packet already labels each one "Vendor bid".
  await db.from('br_attachments').insert([
    ['Briarwood Court Surfaces', 12120000, 'Acrylic resurfacing, Courts 1–8, crack repair on Courts 3 and 6, 5-year warranty. Work in March 2027.'],
    ['ProCourt West', 12850000, 'Acrylic resurfacing, Courts 1–8, crack repair included, 3-year warranty.'],
    ['Valley Sport Surfaces', 13490000, 'Acrylic resurfacing, Courts 1–8, crack repair billed separately (estimate $6,000), 5-year warranty.'],
  ].map(([title, amount, body]) => ({ org_id: O, meeting_id: mtg!.id, agenda_item_id: courtsItem!.id, motion_id: courts.id, kind: 'bid', title, amount_cents: amount, body, added_by: pid.gm, created_at: ago(71) }))).select('id, title').then((r) => { (r.data ?? []).forEach((a: any) => log(ago(71), 'gm', 'packet_paper_added', a.id, { title: a.title, kind: 'bid' })); return r; });
  log(ago(70.5), 'sec', 'packet_published', mtg!.id, { papers: 3, note: 'Board packet circulated; the GM’s recommendation and the funding plan are listed as missing.' });

  // Written consent: opened eight hours before the seed; the six consents arrive after that, an hour apart.
  const holidayOpened = ago(8);
  const holiday = await motion({ title: 'Approve 2027 holiday closure schedule', body: 'Approve the 2027 holiday closure schedule as circulated by the General Manager: closed New Year’s Day, Thanksgiving Day and Christmas Day.', category: 'general', method: 'written_consent', status: 'open', opens_at: holidayOpened, closes_at: '2026-12-20T07:00:00Z' }, ago(8.25));
  // Each written consent keeps the exact text the director consented to, as the portal does.
  for (const [i, k] of ['pres', 'vp', 'sec', 'tres', 'd1', 'd2'].entries()) {
    const at = ago(7 - i);
    await db.from('br_votes').insert({ motion_id: holiday.id, motion_version: 1, person_id: pid[k], choice: 'yes', cast_at: at, confirmed_at: at, signed_text: holiday.body });
    log(at, k, 'vote_cast', holiday.id, { version: 1, method: 'written_consent' });
  }

  await motion({ title: 'Increase 2027 dues by 6%', body: 'Increase annual dues by 6% effective January 1, 2027, to fund payroll increases and the capital reserve.', category: 'dues_change', method: 'roll_call', status: 'draft', params: { dues_pct: 6 } }, ago(24));

  // Temperature check (anonymous)
  const { data: poll } = await db.from('br_polls').insert({ org_id: O, question: 'Should we explore adding two dedicated pickleball courts in the 2027 capital plan?', options: ['Yes, explore it', 'Not now', 'Need more data'], anonymous: true, created_by: pid.pres, closes_at: '2026-12-31T07:00:00Z', created_at: ago(48) }).select('id').single();
  log(ago(48), 'pres', 'poll_created', poll!.id, { anonymous: true });
  const ans = [['pres', 'Need more data'], ['vp', 'Yes, explore it'], ['d3', 'Yes, explore it'], ['d1', 'Not now'], ['d4', 'Yes, explore it']];
  for (const [k, a] of ans) { await db.from('br_poll_turnout').insert({ poll_id: poll!.id, person_id: pid[k] }); await db.from('br_poll_answers').insert({ poll_id: poll!.id, option: a }); }

  // Action items
  // "Ready to decide?" on the court motion names two owners for missing papers. Each is a linked
  // assignment that closes by itself once the paper is attached (source_key matches readiness).
  await db.from('br_action_items').insert([
    { org_id: O, motion_id: courts.id, source_key: 'readiness:gm_recommendation', title: 'Attach a written recommendation: Resurface Courts 1–8', owner_id: pid.gm, due_date: '2026-12-12', status: 'open', created_at: ago(71), notes: 'The May 14, 2026 motion asked for a recommendation before the contract is awarded. The three bids are in the packet; the recommendation isn’t.' },
    { org_id: O, motion_id: courts.id, source_key: 'readiness:funding_plan', title: 'Attach a funding plan for the shortfall: Resurface Courts 1–8', owner_id: pid.tres, due_date: '2026-12-12', status: 'open', created_at: ago(71), notes: 'The funding plan should confirm the March 2027 payment date and the reserve contributions it relies on: paid in March, the monthly forecast’s low point is $178,525, $28,525 above the $150,000 floor. It should also cover the $1,200 shortfall if the contractor is paid sooner (paying today leaves $148,800 after $40,000 already committed).' },
  ]);
  await db.from('br_action_items').insert([
    // Exactly what the Aug 12, 2025 resolution requires: every unbudgeted purchase or contract approved under it, at the next meeting.
    { org_id: O, decision_id: gm, title: 'Report unbudgeted purchases and contracts approved under the $7,500 authority at the next board meeting', owner_id: pid.gm, due_date: '2026-12-15', status: 'open', created_at: pt('2025-08-13', '09:00'), notes: 'Recurring. The August 12, 2025 resolution: the GM may approve unbudgeted purchases and contracts up to $7,500 each, reported to the board at its next meeting. Every one counts, whatever the amount. Next regular meeting: December 15, 2026.' },
    { org_id: O, title: 'Get three bids for pool plaster replacement', owner_id: pid.gm, due_date: '2026-11-15', status: 'open', budget_cents: $(175000), created_at: pt('2026-10-15', '09:00') },
    { org_id: O, title: 'Draft 2027 budget with 4% and 6% dues scenarios', owner_id: pid.tres, due_date: '2026-12-10', status: 'open', created_at: pt('2026-11-19', '09:00') },
    { org_id: O, title: 'Update junior program registration to enforce the 25% nonmember cap', owner_id: pid.gm, due_date: '2025-04-01', status: 'completed', completed_at: pt('2025-03-20', '15:00'), created_at: pt('2025-02-12', '09:00'), decision_id: jr25 },
    { org_id: O, title: 'Neighbor outreach before any pickleball expansion', owner_id: pid.d1, due_date: '2027-01-31', status: 'blocked', notes: 'Waiting on the temperature check.', created_at: ago(48) },
  ]);
  // The strategic plan: one objective carried across board turnover, held up by the contract the board
  // decides on December 15 (linked to that meeting and the court motion).
  await db.from('br_objectives').insert({
    org_id: O, title: 'Restore all eight tennis courts before the 2027 summer season', area: 'Racquets',
    measure: 'Courts 1–8 resurfaced, with the cracks on Courts 3 and 6 repaired, and open for play before the pool opens on May 22, 2027.',
    owner_id: pid.gm, committee: 'Facilities', status: 'at_risk', pct: 30, target_date: '2027-05-21',
    blocker: 'Board approval of resurfacing contract', meeting_id: mtg!.id, motion_id: courts.id,
    update_note: 'Three bids are in; the lowest is $121,200 (Briarwood Court Surfaces), with work in March 2027. Without a contract approved on December 15, the March work slot is at risk.',
    created_at: pt('2026-10-20', '09:00'), updated_at: pt('2026-11-24', '09:00'),
  });

  await db.from('br_conflicts').insert([
    { org_id: O, person_id: pid.d3, year: 2026, disclosure: 'Spouse coaches in the junior tennis program as a paid contractor.', created_at: ONBOARD('08', '20:15') },
    { org_id: O, person_id: pid.d1, year: 2026, disclosure: 'No conflicts.', created_at: ONBOARD('09', '08:40') },
  ]);
  log(ONBOARD('08', '20:15'), 'd3', 'conflict_disclosed', null, { year: 2026 });
  log(ONBOARD('09', '08:40'), 'd1', 'conflict_disclosed', null, { year: 2026 });
  log(ago(71), null, 'assignment_created', courts.id, { title: 'Attach a written recommendation: Resurface Courts 1–8', by: 'Ready to decide? check' });
  log(ago(71), null, 'assignment_created', courts.id, { title: 'Attach a funding plan for the shortfall: Resurface Courts 1–8', by: 'Ready to decide? check' });

  // Financial package: Jan–Nov 2026 (illustrative). Run through the real importer (demo/finLines.ts), so every
  // line keeps its page-and-line reference and the row as written, and the subtotals are tied like an upload's.
  const pkg = demoFinancialPackage();
  const { data: per } = await db.from('br_fin_periods').insert({ org_id: O, label: 'January–November 2026', period_start: '2026-01-01', period_end: '2026-11-30', status: 'approved', source_note: DEMO_PACKAGE_FILE, source_file: DEMO_PACKAGE_FILE, import_report: pkg.report }).select('id').single();
  await db.from('br_fin_lines').insert(pkg.lines.map((l) => ({ org_id: O, period_id: per!.id, ...l, mapping_approved: true })));
  log(ago(24 * 4), 'tres', 'financials_imported', per!.id, { lines: pkg.lines.length, period: 'January–November 2026' });

  // Reserve study (illustrative)
  await db.from('br_reserve_settings').insert({ org_id: O, reserve_cents: $(310000), committed_cents: $(40000), annual_contribution_cents: $(172800), floor_cents: $(150000), inflation_pct: 3.5, interest_pct: 2, member_units: 360 });
  const C: [string, string, number, number, number, string, string | null][] = [
    ['Courts 1–8 acrylic resurfacing', 'tennis', 2018, 7, 121200, 'poor', 'Cracking on Courts 3 and 6.'],
    ['Court fencing & windscreens', 'tennis', 2010, 20, 95000, 'fair', null],
    ['Court lighting (Courts 9–10)', 'tennis', 2004, 25, 80000, 'poor', 'Lighting pledge drive under way.'],
    ['Pool plaster', 'aquatics', 2014, 15, 175000, 'fair', 'Bids requested.'],
    ['Pool heater', 'aquatics', 2019, 12, 62000, 'good', null],
    ['Pool pumps & filtration', 'aquatics', 2016, 15, 48000, 'fair', null],
    ['Pool deck', 'aquatics', 2008, 25, 140000, 'fair', null],
    ['Clubhouse roof', 'clubhouse', 2006, 25, 110000, 'fair', null],
    ['Clubhouse HVAC', 'clubhouse', 2014, 15, 38000, 'fair', null],
    ['Locker room renovation', 'clubhouse', 2008, 25, 260000, 'poor', null],
    ['Parking lot reseal & stripe', 'grounds', 2022, 6, 28000, 'good', null],
  ];
  await db.from('br_components').insert(C.map(([name, category, install_year, useful_life, cost, condition, notes]) => ({ org_id: O, name, category, install_year, useful_life, cost_cents: $(cost), condition, notes, cost_source: name.startsWith('Courts 1–8') ? 'Fixed-price bid for March 2027 work (Briarwood Court Surfaces)' : 'Illustrative demo estimate', cost_year: name.startsWith('Courts 1–8') ? 2027 : 2026 })));
  // The chronological audit trail, then the reseed itself (the sample board is rebuilt from scratch).
  // Stable sort: entries with the same timestamp keep the order they were logged in, and the rows are
  // inserted in that order, so br_audit.seq (assigned as each row is written) breaks every tie the same way.
  trail.sort((a, b) => a.at.localeCompare(b.at));
  const rowsOut = [...trail.map((t) => ({ org_id: O, person_id: t.who ? pid[t.who] : null, action: t.action, target: t.target, detail: { ...t.detail, sample: true }, created_at: t.at })),
    { org_id: O, person_id: null, action: 'demo_seeded', target: O, detail: { sections: secs.length, note: 'Sample board rebuilt. Earlier entries reproduce the sample club’s history.' }, created_at: new Date(NOW).toISOString() }];
  for (let i = 0; i < rowsOut.length; i += 100) await db.from('br_audit').insert(rowsOut.slice(i, i + 100));
  return { orgId: O, sections: secs.length, periodId: per!.id, now: NOW };
}

/**
 * A motion decided at the October 14, 2026 meeting, with its complete voting history: drafted and
 * circulated with the packet, advance indications before the meeting, attendance marked when the
 * meeting started, each director's vote confirmed by the secretary on the final text, the recorded
 * result, the decision record, and the approved minutes that report it. Everything is in order in time.
 */
type Trail = { at: string; who: string | null; action: string; target: string | null; detail: Record<string, unknown> }[];
type Log = (at: string, who: string | null, action: string, target?: string | null, detail?: Record<string, unknown>) => void;

async function seedDecidedMotion(db: ReturnType<typeof getSupabaseAdmin>, O: string, pid: Record<string, string>, meetingId: string, minutesId: string, log: Log) {
  const start = pt('2026-10-14', '19:00');
  const created = pt('2026-10-06', '10:15');
  const opened = pt('2026-10-06', '10:20');
  const decidedAt = pt('2026-10-14', '19:47');
  const body = 'Open the pool for the 2027 season on Saturday, May 22, 2027 and close it on Sunday, September 26, 2027, with lifeguards on duty during all open swim hours.';
  const title = 'Adopt the 2027 pool season dates';

  const items: [string, string, string][] = [
    ['Election of officers for 2026–27', 'information', 'Pat Rivera'],
    ['Approve minutes of September 9, 2026', 'consent', 'Casey Brooks'],
    ['2027 pool season dates', 'decision', 'Drew Patel'],
  ];
  const itemIds: string[] = [];
  for (let i = 0; i < items.length; i++) {
    const { data } = await db.from('br_agenda_items').insert({ org_id: O, meeting_id: meetingId, ord: i + 1, title: items[i][0], kind: items[i][1], presenter: items[i][2], created_at: pt('2026-10-06', '10:00') }).select('id').single();
    itemIds.push(data!.id);
  }

  // Sam Ortiz was absent; everyone else was marked present by the secretary as the meeting began.
  const all = ['pres', 'vp', 'sec', 'tres', 'd1', 'd2', 'd3', 'd4', 'd5'];
  await db.from('br_attendance').insert(all.map((k, i) => ({ meeting_id: meetingId, person_id: pid[k], present: k !== 'd3', marked_at: new Date(new Date(start).getTime() + 60_000 + i * 5_000).toISOString(), marked_by: pid.sec })));
  all.forEach((k, i) => log(new Date(new Date(start).getTime() + 60_000 + i * 5_000).toISOString(), 'sec', 'attendance_marked', meetingId, { person: pid[k], state: k !== 'd3' ? 'present' : 'absent' }));

  const choice: Record<string, string> = { pres: 'yes', vp: 'yes', sec: 'yes', tres: 'yes', d1: 'yes', d2: 'no', d4: 'yes', d5: 'yes', d3: 'absent' };
  const names: Record<string, string> = {};
  const { data: people } = await db.from('br_people').select('id, name').eq('org_id', O);
  const nameOf = new Map((people ?? []).map((p: any) => [p.id, p.name]));
  for (const k of all) names[nameOf.get(pid[k]) ?? k] = choice[k] === 'absent' ? 'no response' : choice[k];
  const tally = { yes: 7, no: 1, abstain: 0, recuse: 0 };
  const result = {
    outcome: 'carried', tally, requiredYes: 5, inOffice: 9, present: 8, presentAtStart: 8, notes: [], version: 1, names, legal_review: null,
    closedBy: 'Casey Brooks, from the vote taken at the meeting', recordedFromMeeting: true, request_id: null,
    attendance: { presentAtStart: 8, presentAtVote: 8 }, minutes_id: minutesId,
  };
  const { data: m } = await db.from('br_motions').insert({
    org_id: O, meeting_id: meetingId, title, body, category: 'general', method: 'roll_call', status: 'carried', version: 1,
    moved_by: pid.d4, seconded_by: pid.vp, created_by: pid.sec, created_at: created, opens_at: opened, decided_at: decidedAt, result,
    params: { rationale: 'Matches the school calendar at both ends of the season; lifeguard hours are in the 2027 budget draft.' },
  }).select('id').single();
  await db.from('br_motion_versions').insert({ motion_id: m!.id, version: 1, title, body, amount_cents: null, created_by: pid.sec, created_at: created });
  await db.from('br_agenda_items').update({ motion_id: m!.id }).eq('id', itemIds[2]);
  log(created, 'sec', 'motion_created', m!.id, { title });
  log(opened, 'sec', 'motion_opened', m!.id, { method: 'roll_call' });
  log(pt('2026-10-06', '10:25'), 'sec', 'packet_published', meetingId, { papers: 0, note: 'Board packet circulated with the agenda and the motion.' });

  // Advance indications given before the meeting stay as history beside the confirmed votes.
  const advance: Record<string, [string, string]> = { d4: ['yes', pt('2026-10-07', '09:00')], pres: ['yes', pt('2026-10-08', '18:30')], d2: ['no', pt('2026-10-09', '20:10')] };
  const confirmedBase = new Date(pt('2026-10-14', '19:46')).getTime();
  await db.from('br_votes').insert(all.filter((k) => choice[k] !== 'absent').map((k, i) => {
    const at = new Date(confirmedBase + i * 5_000).toISOString();
    return {
      motion_id: m!.id, motion_version: 1, person_id: pid[k], choice: choice[k], cast_at: at, recorded_by: pid.sec, confirmed_at: at, confirmed_by: pid.sec,
      advance_choice: advance[k]?.[0] ?? null, advance_at: advance[k]?.[1] ?? null,
    };
  }));
  for (const [k, [, at]] of Object.entries(advance)) log(at, k, 'advance_indication', m!.id, { version: 1, method: 'portal' });
  all.filter((k) => choice[k] !== 'absent').forEach((k, i) => log(new Date(confirmedBase + i * 5_000).toISOString(), 'sec', 'vote_confirmed', m!.id, { person: pid[k], version: 1 })); // who voted, never how
  log(decidedAt, 'sec', 'room_vote_recorded', m!.id, { status: 'carried', yes: 7, no: 1 });

  log(new Date(new Date(decidedAt).getTime() + 60_000).toISOString(), 'sec', 'decision_recorded', m!.id, { title });
  await db.from('br_decisions').insert({
    org_id: O, title, resolution: body, decided_on: '2026-10-14', status: 'adopted', review_status: 'approved', motion_id: m!.id, minutes_id: minutesId,
    tally, tags: ['aquatics', 'pool', 'calendar'], rationale: 'Matches the school calendar at both ends of the season.',
    source_excerpt: 'The motion carried, 7 in favor, 1 opposed.',
  });
}

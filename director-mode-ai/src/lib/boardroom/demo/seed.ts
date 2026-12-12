import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { parseSections } from '../sections';
import { guessCategory } from '../usfrc';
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

const PEOPLE: { key: string; name: string; role: string; voting: boolean; committee?: string }[] = [
  { key: 'pres', name: 'Pat Rivera', role: 'president', voting: true },
  { key: 'vp', name: 'Jordan Lee', role: 'vice_president', voting: true },
  { key: 'sec', name: 'Casey Brooks', role: 'secretary', voting: true },
  { key: 'tres', name: 'Morgan Ellis', role: 'treasurer', voting: true },
  { key: 'd1', name: 'Taylor Kim', role: 'director', voting: true, committee: 'Facilities' },
  { key: 'd2', name: 'Riley Chen', role: 'director', voting: true, committee: 'Membership' },
  { key: 'd3', name: 'Sam Ortiz', role: 'director', voting: true, committee: 'Tennis' },
  { key: 'd4', name: 'Drew Patel', role: 'director', voting: true, committee: 'Aquatics' },
  { key: 'd5', name: 'Avery Stone', role: 'director', voting: true, committee: 'Finance' },
  { key: 'gm', name: 'Chris Walker', role: 'gm', voting: false },
];

const d = (s: string) => s;
const $ = (n: number) => Math.round(n * 100);

export async function seedDemoBoard(bylawsText: string = OAK_VALLEY_BYLAWS) {
  const db = getSupabaseAdmin();
  const { data: olds } = await db.from('br_orgs').select('id').eq('slug', DEMO_SLUG).eq('is_demo', true);
  for (const old of olds ?? []) await db.from('br_orgs').delete().eq('id', old.id);

  const { data: org, error: oe } = await db.from('br_orgs').insert({
    name: 'Oak Valley Swim & Tennis Club (Sample)', slug: DEMO_SLUG, legal_name: 'Oak Valley Swim and Tennis Association (fictional)',
    entity_form: 'ca_mutual_benefit', state: 'CA', tax_status: '501c7', ein: null, is_demo: true,
    settings: {
      club_type: 'swim_tennis', sample_label: SAMPLE_LABEL, demo_benchmarks: DEMO_BENCHMARK_FIGURES,
      demo_note: 'Oak Valley is a fictional club. Its bylaws, board, decisions, minutes, votes and financials were all written for this demo. Changes you make here are not saved.',
    },
  }).select('*').single();
  if (oe) throw oe;
  const O = org.id;

  const pid: Record<string, string> = {};
  for (const p of PEOPLE) {
    const email = `${p.name.toLowerCase().replace(/[^a-z]+/g, '.')}@example.com`;
    const { data } = await db.from('br_people').insert({ org_id: O, name: p.name, email, is_demo_persona: true }).select('id').single();
    pid[p.key] = data!.id;
    await db.from('br_roles').insert({ org_id: O, person_id: data!.id, role: p.role, voting: p.voting, committee: p.committee ?? null, term_start: '2024-10-15', term_end: '2027-10-14' });
    if (p.committee) await db.from('br_roles').insert({ org_id: O, person_id: data!.id, role: 'committee_member', voting: false, committee: p.committee, term_start: '2024-10-15', term_end: '2027-10-14' });
  }

  // Governing documents
  const { data: doc } = await db.from('br_documents').insert({ org_id: O, kind: 'bylaws', title: 'Bylaws', precedence: 20 }).select('id').single();
  const { data: ver } = await db.from('br_doc_versions').insert({ org_id: O, document_id: doc!.id, version_label: OAK_VALLEY_BYLAWS_VERSION.label, adopted_date: OAK_VALLEY_BYLAWS_VERSION.adopted, effective_from: OAK_VALLEY_BYLAWS_VERSION.effective, status: 'verified', source_text: bylawsText }).select('id').single();
  const secs = parseSections(bylawsText);
  for (let i = 0; i < secs.length; i += 50) {
    await db.from('br_sections').insert(secs.slice(i, i + 50).map((s) => ({ org_id: O, document_id: doc!.id, version_id: ver!.id, ref: s.ref, heading: s.heading, body: s.body, ord: s.ord })));
  }
  const rules = [...DEMO_RULES, {
    key: 'delegated_spend', label: 'GM spending authority (board resolution)', route: 'delegated', status: 'verified',
    params: { limit_cents: $(7500) }, section_ref: 'Board resolution, Aug 12, 2025 (demo)',
    quote: 'The General Manager may approve unbudgeted purchases and contracts up to $7,500 each, reported to the board at its next meeting.',
  }];
  await db.from('br_rules').insert(rules.map((r: any) => ({ org_id: O, key: r.key, label: r.label, route: r.route, params: r.params, section_ref: r.section_ref, quote: r.quote, status: r.status, verified_by: pid.sec })));

  // Minutes (approved) and the decisions they record
  const minutes = [
    { date: '2022-06-14', title: 'Regular Board Meeting, June 14, 2022', body: `Present: Pat Rivera, Jordan Lee, Casey Brooks, Morgan Ellis, Taylor Kim, Riley Chen, Sam Ortiz, Drew Patel, Avery Stone. Also present: Chris Walker (GM). A quorum was present.
Court 8 pickleball conversion. Sam Ortiz moved to convert Court 8 to permanent pickleball use with four pickleball courts. Taylor Kim seconded. Discussion covered tennis court capacity on weekend mornings and noise for neighbors on Briarwood Lane. The motion failed, 3 in favor, 5 opposed, 1 abstaining.
Pool heater. The GM reported the pool heater was repaired under warranty. No action taken.
The meeting adjourned at 8:52 pm.` },
    { date: '2023-09-19', title: 'Regular Board Meeting, September 19, 2023', body: `Present: Pat Rivera, Jordan Lee, Casey Brooks, Morgan Ellis, Taylor Kim, Riley Chen, Sam Ortiz, Avery Stone. Absent: Drew Patel. Also present: Chris Walker (GM). A quorum was present.
Junior program enrollment. Riley Chen moved that nonmembers may enroll in junior tennis and swim programs, limited to 30% of each program's roster, with members given a two-week priority registration window. Jordan Lee seconded. The motion carried, 7 in favor, 1 opposed.
Reserve floor. Morgan Ellis moved that the club maintain a minimum capital reserve balance of $150,000 at all times, and that no capital project be approved that would take reserves below that floor without a funding plan. Avery Stone seconded. The motion carried unanimously, 8 in favor.
The meeting adjourned at 9:05 pm.` },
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
  ];
  const minId: Record<string, string> = {};
  for (const m of minutes) {
    const { data } = await db.from('br_minutes').insert({ org_id: O, meeting_date: m.date, title: m.title, body: m.body, status: 'approved', approved_at: m.date }).select('id').single();
    minId[m.date] = data!.id;
  }

  const dec = async (x: any) => (await db.from('br_decisions').insert({ org_id: O, review_status: 'approved', ...x }).select('id').single()).data!.id;
  const pickle = await dec({ title: 'Convert Court 8 to permanent pickleball', resolution: 'Convert Court 8 to permanent pickleball use with four pickleball courts.', rationale: 'Concerns about weekend tennis capacity and neighbor noise on Briarwood Lane.', decided_on: d('2022-06-14'), status: 'defeated', minutes_id: minId['2022-06-14'], tally: { yes: 3, no: 5, abstain: 1 }, tags: ['pickleball', 'courts', 'facilities'], source_excerpt: 'The motion failed, 3 in favor, 5 opposed, 1 abstaining.' });
  const jr30 = await dec({ title: 'Nonmember cap in junior programs (30%)', resolution: "Nonmembers may enroll in junior tennis and swim programs, limited to 30% of each program's roster, with members given a two-week priority registration window.", decided_on: d('2023-09-19'), status: 'superseded', minutes_id: minId['2023-09-19'], tally: { yes: 7, no: 1 }, tags: ['juniors', 'nonmembers', 'programs'] });
  await dec({ title: 'Capital reserve floor of $150,000', resolution: 'The club maintains a minimum capital reserve balance of $150,000 at all times; no capital project is approved that would take reserves below that floor without a funding plan.', rationale: 'Protect against a special assessment when major components fail.', decided_on: d('2023-09-19'), status: 'adopted', minutes_id: minId['2023-09-19'], tally: { yes: 8, no: 0 }, amount_cents: $(150000), tags: ['reserves', 'capital', 'finance', 'policy'] });
  const jr25 = await dec({ title: 'Nonmember cap in junior programs reduced to 25%', resolution: 'Reduce the nonmember cap in junior programs from 30% to 25% of each roster, effective with summer 2025 registration.', rationale: 'Member feedback about waitlists.', decided_on: d('2025-02-11'), status: 'adopted', minutes_id: minId['2025-02-11'], tally: { yes: 8, no: 1 }, tags: ['juniors', 'nonmembers', 'programs'] });
  await db.from('br_decisions').update({ superseded_by: jr25 }).eq('id', jr30);
  await dec({ title: 'Guest fee: $15 per visit, 6 visits per guest per season', resolution: 'Set the guest fee at $15 per visit, with a limit of 6 visits per guest per season.', decided_on: d('2024-10-08'), status: 'adopted', tally: { yes: 9, no: 0 }, tags: ['guests', 'fees', 'policy'] });
  await dec({ title: '2025 dues increase of 4%', resolution: 'Increase annual dues by 4% effective January 1, 2025.', rationale: 'Payroll and insurance increases; within the 5% the board may approve without a member vote.', decided_on: d('2024-11-12'), status: 'adopted', tally: { yes: 7, no: 2 }, tags: ['dues', 'budget'] });
  await dec({ title: 'Get three bids for resurfacing Courts 1–8', resolution: 'The General Manager obtains three bids for acrylic resurfacing of Courts 1–8 and brings a recommendation to the board before the contract is awarded.', rationale: 'Courts 1–8 are past their resurfacing cycle, with cracking on Courts 3 and 6.', decided_on: d('2026-05-14'), status: 'adopted', minutes_id: minId['2026-05-14'], tally: { yes: 7, no: 2 }, tags: ['courts', 'resurfacing', 'capital', 'facilities', 'bids'], source_excerpt: 'The motion carried, 7 in favor, 2 opposed. No contract was approved; the contract will come back to the board for a separate vote.' });
  const gm = await dec({ title: 'GM spending authority up to $7,500', resolution: 'The General Manager may approve unbudgeted purchases and contracts up to $7,500 each, reported to the board at its next meeting.', decided_on: d('2025-08-12'), status: 'adopted', minutes_id: minId['2025-08-12'], tally: { yes: 7, no: 0 }, amount_cents: $(7500), tags: ['authority', 'gm', 'spending', 'policy'] });
  await dec({ title: 'Pickleball lines on Court 11 (shared use)', resolution: 'Add pickleball lines to Court 11 for shared use, with tennis priority before noon on weekends.', decided_on: d('2025-08-12'), status: 'adopted', minutes_id: minId['2025-08-12'], tally: { yes: 6, no: 1 }, tags: ['pickleball', 'courts', 'facilities'] });
  await dec({ title: '2026 operating budget', resolution: 'Adopt the 2026 operating budget as presented by the treasurer, with operating revenue of $2,180,000 and operating expenses of $1,960,000.', decided_on: d('2025-11-18'), status: 'adopted', tally: { yes: 9, no: 0 }, amount_cents: $(1960000), tags: ['budget', 'finance'] });
  await dec({ title: 'Member conduct matter (executive session)', resolution: 'Executive session: suspension of a member for 30 days under the Rules and Regulations, after notice and a written response.', decided_on: d('2026-03-10'), status: 'adopted', restricted: true, tally: { yes: 8, no: 0 }, tags: ['discipline'], minutes_id: minId['2026-03-10'] });

  await db.from('br_minutes').insert({ org_id: O, meeting_date: '2026-11-18', title: 'Regular Board Meeting, November 18, 2026 (draft)', status: 'draft', body: `Present: Pat Rivera, Jordan Lee, Casey Brooks, Morgan Ellis, Taylor Kim, Riley Chen, Drew Patel, Avery Stone. Absent: Sam Ortiz. Also present: Chris Walker (GM). A quorum was present.
1. Call to order at 7:03 pm.
2. Minutes. The minutes of October 14, 2026 were approved as distributed.
3. GM report. Chris Walker reported that three resurfacing bids for Courts 1–8 have been received and a comparison will be in the December packet. Winter pool hours begin December 1.
4. Treasurer's report. Morgan Ellis reported results through October close to budget, with repairs and maintenance $30,000 over plan.
5. 2027 dues. Morgan Ellis will present 4% and 6% dues scenarios at the December meeting. No action taken.
6. Adjournment at 8:38 pm.` });

  // Upcoming meeting + agenda
  const { data: mtg } = await db.from('br_meetings').insert({ org_id: O, kind: 'regular', title: 'Regular Board Meeting', starts_at: '2026-12-16T03:00:00Z', location: 'Clubhouse and video', status: 'scheduled' }).select('id').single();
  const items = [
    ['Approve minutes of November 18, 2026', 'consent', 'Casey Brooks', false],
    ["GM report and Treasurer's Brief (January–November)", 'information', 'Chris Walker, Morgan Ellis', false],
    ['Court resurfacing, Courts 1–8', 'decision', 'Taylor Kim', false],
    ['2027 dues proposal', 'discussion', 'Morgan Ellis', false],
    ['Member conduct matter', 'decision', 'Pat Rivera', true],
  ] as const;
  for (let i = 0; i < items.length; i++) {
    await db.from('br_agenda_items').insert({ org_id: O, meeting_id: mtg!.id, ord: i + 1, title: items[i][0], kind: items[i][1], presenter: items[i][2], restricted: items[i][3], body: items[i][3] ? 'Executive session. Directors only.' : null });
  }
  for (const k of ['pres', 'vp', 'sec', 'tres', 'd1', 'd2', 'd5']) await db.from('br_rsvps').insert({ meeting_id: mtg!.id, person_id: pid[k], response: 'attending' });
  await db.from('br_rsvps').insert({ meeting_id: mtg!.id, person_id: pid.d3, response: 'unsure' });

  // Motions
  const motion = async (x: any) => {
    const { data } = await db.from('br_motions').insert({ org_id: O, created_by: pid.sec, ...x }).select('*').single();
    await db.from('br_motion_versions').insert({ motion_id: data!.id, version: 1, title: data!.title, body: data!.body, amount_cents: data!.amount_cents, created_by: pid.sec });
    return data!;
  };
  const courts = await motion({ meeting_id: mtg!.id, title: 'Resurface Courts 1–8', body: 'Authorize the General Manager to contract for acrylic resurfacing of Courts 1–8 at a cost not to exceed $121,200, funded from the capital reserve, with work scheduled for March 2027.', category: 'spend', amount_cents: $(121200), method: 'roll_call', status: 'open', moved_by: pid.d1, seconded_by: pid.tres, opens_at: new Date().toISOString(), closes_at: null, params: { rationale: 'Courts are two years past their resurfacing cycle; cracking on Courts 3 and 6.' } });
  for (const [k, c] of [['pres', 'yes'], ['d1', 'yes'], ['tres', 'yes'], ['d5', 'no']] as const) await db.from('br_votes').insert({ motion_id: courts.id, motion_version: 1, person_id: pid[k], choice: c, advance_choice: c, advance_at: new Date().toISOString() });
  const { data: courtsItem } = await db.from('br_agenda_items').select('id').eq('meeting_id', mtg!.id).eq('title', 'Court resurfacing, Courts 1–8').single();
  await db.from('br_agenda_items').update({ motion_id: courts.id }).eq('id', courtsItem!.id);
  // Three bids are in. The GM's recommendation and the treasurer's funding plan are not, so the motion isn't ready yet.
  await db.from('br_attachments').insert([
    ['Bid: Briarwood Court Surfaces', 12120000, 'Acrylic resurfacing, Courts 1–8, crack repair on Courts 3 and 6, 5-year warranty. Work in March 2027.'],
    ['Bid: ProCourt West', 12850000, 'Acrylic resurfacing, Courts 1–8, crack repair included, 3-year warranty.'],
    ['Bid: Valley Sport Surfaces', 13490000, 'Acrylic resurfacing, Courts 1–8, crack repair billed separately (estimate $6,000), 5-year warranty.'],
  ].map(([title, amount, body]) => ({ org_id: O, meeting_id: mtg!.id, agenda_item_id: courtsItem!.id, motion_id: courts.id, kind: 'bid', title, amount_cents: amount, body, added_by: pid.gm })));

  const holiday = await motion({ title: 'Approve 2027 holiday closure schedule', body: 'Approve the 2027 holiday closure schedule as circulated by the General Manager: closed New Year’s Day, Thanksgiving Day and Christmas Day.', category: 'general', method: 'written_consent', status: 'open', opens_at: new Date().toISOString(), closes_at: '2026-12-20T07:00:00Z' });
  for (const k of ['pres', 'vp', 'sec', 'tres', 'd1', 'd2']) await db.from('br_votes').insert({ motion_id: holiday.id, motion_version: 1, person_id: pid[k], choice: 'yes' });

  await motion({ title: 'Increase 2027 dues by 6%', body: 'Increase annual dues by 6% effective January 1, 2027, to fund payroll increases and the capital reserve.', category: 'dues_change', method: 'roll_call', status: 'draft', params: { dues_pct: 6 } });

  // Temperature check (anonymous)
  const { data: poll } = await db.from('br_polls').insert({ org_id: O, question: 'Should we explore adding two dedicated pickleball courts in the 2027 capital plan?', options: ['Yes, explore it', 'Not now', 'Need more data'], anonymous: true, created_by: pid.pres, closes_at: '2026-12-31T07:00:00Z' }).select('id').single();
  const ans = [['pres', 'Need more data'], ['vp', 'Yes, explore it'], ['d3', 'Yes, explore it'], ['d1', 'Not now'], ['d4', 'Yes, explore it']];
  for (const [k, a] of ans) { await db.from('br_poll_turnout').insert({ poll_id: poll!.id, person_id: pid[k] }); await db.from('br_poll_answers').insert({ poll_id: poll!.id, option: a }); }

  // Action items
  await db.from('br_action_items').insert([
    { org_id: O, decision_id: gm, title: 'Report GM-approved purchases over $1,000 each month', owner_id: pid.gm, due_date: '2026-12-16', status: 'open' },
    { org_id: O, title: 'Get three bids for pool plaster replacement', owner_id: pid.gm, due_date: '2026-11-15', status: 'open', budget_cents: $(175000) },
    { org_id: O, title: 'Draft 2027 budget with 4% and 6% dues scenarios', owner_id: pid.tres, due_date: '2026-12-10', status: 'open' },
    { org_id: O, title: 'Update junior program registration to enforce the 25% nonmember cap', owner_id: pid.gm, due_date: '2025-04-01', status: 'completed', completed_at: '2025-03-20', decision_id: jr25 },
    { org_id: O, title: 'Neighbor outreach before any pickleball expansion', owner_id: pid.d1, due_date: '2027-01-31', status: 'blocked', notes: 'Waiting on the temperature check.' },
  ]);
  await db.from('br_conflicts').insert([
    { org_id: O, person_id: pid.d3, year: 2026, disclosure: 'Spouse coaches in the junior tennis program as a paid contractor.' },
    { org_id: O, person_id: pid.d1, year: 2026, disclosure: 'No conflicts.' },
  ]);

  // Financial package: Jan–Nov 2026 (illustrative)
  const { data: per } = await db.from('br_fin_periods').insert({ org_id: O, label: 'January–November 2026', period_start: '2026-01-01', period_end: '2026-11-30', status: 'approved', source_note: 'Fictional sample figures for the demo club.' }).select('id').single();
  const L: [string, 'pl' | 'bs', number, number | null, number | null][] = [
    ['Membership Dues', 'pl', 1480000, 1470000, 1410000], ['Tennis Lessons & Programs', 'pl', 210000, 195000, 188000], ['Swim Team & Lessons', 'pl', 145000, 140000, 138000],
    ['Guest Fees', 'pl', 38000, 40000, 36000], ['Snack Bar Sales', 'pl', 62000, 65000, 60000], ['Camps & Events', 'pl', 84000, 80000, 79000], ['Nonmember Program Fees', 'pl', 96000, 85000, 70000],
    ['Initiation Fees', 'pl', 120000, 150000, 165000], ['Capital Dues', 'pl', 172800, 172800, 172800], ['Interest Income', 'pl', 3500, 3000, 2800],
    ['Wages & Salaries', 'pl', 960000, 925000, 890000], ['Payroll Taxes & Benefits', 'pl', 132000, 125000, 118000], ['Tennis Supplies & Balls', 'pl', 46000, 42000, 41000],
    ['Pool Chemicals & Supplies', 'pl', 78000, 70000, 69000], ['Snack Bar Cost of Goods', 'pl', 44000, 45000, 42000], ['Repairs & Maintenance', 'pl', 210000, 180000, 170000],
    ['Utilities', 'pl', 165000, 150000, 148000], ['Accounting & Administrative', 'pl', 120000, 118000, 112000], ['Insurance', 'pl', 112000, 100000, 92000],
    ['Property Taxes', 'pl', 28000, 28000, 27000], ['Marketing & Member Relations', 'pl', 12000, 15000, 11000], ['Interest Expense', 'pl', 71000, 72000, 75000],
    ['Depreciation', 'pl', 165000, 165000, 160000], ['Capital Expenditures', 'pl', 95000, 140000, 120000],
    ['Operating Checking', 'bs', 182000, null, null], ['Reserve Savings', 'bs', 310000, null, null], ['Land', 'bs', 400000, null, null],
    ['Buildings, Courts & Equipment', 'bs', 4650000, null, null], ['Accumulated Depreciation', 'bs', 2050000, null, null], ['Accounts Receivable', 'bs', 28000, null, null],
    ['Mortgage Loan', 'bs', 1540000, null, null], ['Accounts Payable & Accrued', 'bs', 64000, null, null], ['Deferred Dues', 'bs', 41000, null, null], ['Net Assets', 'bs', 1875000, null, null],
  ];
  await db.from('br_fin_lines').insert(L.map(([account, st, a, b, p]) => ({ org_id: O, period_id: per!.id, account, statement: st, category: guessCategory(account, st), mapping_approved: true, actual_cents: $(a), budget_cents: b == null ? null : $(b), prior_cents: p == null ? null : $(p) })));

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
  await db.from('br_audit').insert({ org_id: O, action: 'demo_seeded', detail: { sections: secs.length } });
  return { orgId: O, sections: secs.length, periodId: per!.id };
}

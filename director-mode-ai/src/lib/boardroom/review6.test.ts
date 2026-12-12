import { describe, expect, test } from 'vitest';
import { resolveElements, resolveKind, negatedMention, cleanCategorySource } from './elements';
import { decisionOf, runPreflight, categoryLabel, KIND_HEADLINE, type Category } from './preflight';
import { balanceRole, moneyInText, numberConflicts, cleanAiNumbers, aiNumbersFromSuggest } from './numbers';
import { borrowingCheck, borrowingFactsFromText, borrowingScenarios } from './borrowing';
import { DEMO_RULES } from './demo/oakValleyRules';
import { annotatePeople, buildManifest, rosterHistory, samplePeopleToKeep, servedOn } from './exportRecord';
import { demoRoleRows, FORMER_DIRECTORS } from './demo/seed';
import { auditOrder, auditProblems, chronologyProblems, minutesNames, type ChronoData } from './demo/chronology';

/**
 * Round 6 review. Every number the rules depend on is reconciled between the wording, the fields and
 * "Classify with AI"; a kind of action the classifier chose is withdrawn when the wording that triggered it
 * is gone. Each case is the reviewer's exact input, and each draft must converge with a fresh proposal.
 */
const CA = { state: 'CA', entity_form: 'ca_mutual_benefit' };
const RULES = [...DEMO_RULES, { key: 'delegated_spend', label: 'GM spending authority', route: 'delegated' as const, status: 'verified' as const, params: { limit_cents: 750000 }, section_ref: 'Board resolution (demo)', quote: null }];
const pf = (category: Category, title: string, body: string, extra: Record<string, unknown> = {}) =>
  runPreflight({ category, method: 'roll_call', inOffice: 9, ...CA, subject: [title, body].filter(Boolean).join('. '), ...extra } as any, RULES);
const BORROW = DEMO_RULES.find((r) => r.key === 'borrowing')!;

describe('Issue 1: numeric borrowing facts stated in the wording', () => {
  const title = 'Operating line';
  const body = 'Draw $90,000 on our existing operating line of credit for ordinary payroll. $10,001 is already outstanding.';
  const EXPECTED = 'The motion says $10,001 is already outstanding. The borrowing field says $0. This changes who can approve the draw. Correct one before proceeding.';

  test('the reviewer’s input: field says $0, wording says $10,001 → Needs review, the exact message', () => {
    const p = pf('borrowing', title, body, { amount_cents: 9000000, borrowing: { outstanding_cents: 0 } });
    expect(p.status).toBe('discrepancy');
    expect(p.borrowing!.result).toBe('conflict');
    expect(p.discrepancies![0].message).toBe(EXPECTED);
    expect(decisionOf(p).decider).toBe('review');
    expect(decisionOf(p).headline).not.toBe('Board vote at a meeting');
    expect(p.votes).toEqual([]);
    expect(p.unresolved[0]).toBe(EXPECTED);
  });
  test('the same wording with the field blank: $100,001 outstanding → member approval, like Ask', () => {
    const p = pf('borrowing', title, body, { amount_cents: 9000000 });
    expect(p.borrowing!.facts.outstanding_cents).toMatchObject({ value: 1000100, from: 'wording' });
    expect(p.borrowing!.facts.after_cents).toMatchObject({ value: 10000100, from: 'computed' });
    expect(p.borrowing!.result).toBe('outside');
    expect(decisionOf(p).headline).toBe('Member approval required');
    // Ask runs the same check on the same words.
    const ask = borrowingScenarios(body, BORROW);
    expect(ask).toHaveLength(1);
    expect(ask[0].check.result).toBe('outside');
    expect(ask[0].check.message).toBe(p.borrowing!.message);
    expect(ask[0].check.message).toMatch(/it would leave \$100,001 outstanding, above the \$100,000 limit/);
  });
  test('the field set to the same $10,001: agree, member approval', () => {
    const p = pf('borrowing', title, body, { amount_cents: 9000000, borrowing: { outstanding_cents: 1000100 } });
    expect(p.discrepancies).toEqual([]);
    expect(decisionOf(p).headline).toBe('Member approval required');
  });
  test('Ask: a balance stated in its own sentence after a question mark stays with its scenario', () => {
    const q = 'Can the board approve a $90,000 payroll draw on our existing operating line of credit? $10,001 is already outstanding.';
    const s = borrowingScenarios(q, BORROW);
    expect(s).toHaveLength(1);
    expect(s[0].check.result).toBe('outside');
  });

  const phrasings: [string, { o?: number[]; a?: number[] }][] = [
    ['$10,001 is already outstanding.', { o: [1000100] }],
    ['$10,001 already outstanding on the line.', { o: [1000100] }],
    ['The line has a current balance of $10,001.', { o: [1000100] }],
    ['The current balance of the line is $10,001.', { o: [1000100] }],
    ['We owe $10,001 on it today.', { o: [1000100] }],
    ['The club currently owes $10,001 on the line.', { o: [1000100] }],
    ['The existing balance is $10,001.', { o: [1000100] }],
    ['The outstanding balance on the line is $10,001.', { o: [1000100] }],
    ['$10,001 has already been drawn.', { o: [1000100] }],
    ['There is no other balance on the line.', { o: [0] }],
    ['Nothing is currently outstanding.', { o: [0] }],
    ['This brings the balance to $100,001.', { a: [10000100] }],
    ['After this draw the line will be at $100,001.', { a: [10000100] }],
    ['That leaves $100,001 outstanding.', { a: [10000100] }],
    ['The total outstanding will be $100,001.', { a: [10000100] }],
  ];
  for (const [extra, want] of phrasings) {
    test(`reads “${extra}”`, () => {
      const r = borrowingFactsFromText(`Draw $90,000 on the existing operating line of credit for payroll. ${extra}`);
      expect(r.all.outstanding_cents).toEqual(want.o ?? []);
      expect(r.all.after_cents).toEqual(want.a ?? []);
      expect(r.amount_cents).toBe(9000000);
    });
  }
  test('a reserve or bank balance is not a balance on the line', () => {
    const r = borrowingFactsFromText('Draw $90,000 on the existing operating line for payroll. The reserve balance is $300,000. The club currently owes $5,000 on the line.');
    expect(r.all.outstanding_cents).toEqual([500000]);
    expect(moneyInText('The reserve balance is $300,000 and we owe $5,000 on the line.').map((m) => m.role)).toEqual([null, 'outstanding']);
    expect(balanceRole('The balance will be ', '')).toBe('after');
    expect(moneyInText('The total cost will be $121,200.')[0].role).toBeNull();
  });
  test('every balance disagreement, stated in full', () => {
    const base = 'Draw $90,000 on the existing operating line of credit for ordinary payroll.';
    // Text says no existing balance, field says $20,000.
    const a = pf('borrowing', '', `${base} There is no existing balance.`, { amount_cents: 9000000, borrowing: { outstanding_cents: 2_000_000 } });
    expect(a.discrepancies![0].message).toBe('The motion says nothing is already outstanding (“There is no existing balance”). The borrowing field says $20,000. This changes who can approve the draw. Correct one before proceeding.');
    // Resulting balance in words vs the field.
    const b = pf('borrowing', '', `${base} After this draw the line will be at $100,001.`, { amount_cents: 9000000, borrowing: { after_cents: 9_000_000 } });
    expect(b.status).toBe('discrepancy');
    expect(b.discrepancies![0].message).toBe('The motion says the balance after this draw will be $100,001. The borrowing field for the balance after the draw says $90,000. This changes who can approve the draw. Correct one before proceeding.');
    // The wording contradicts itself.
    const c = pf('borrowing', '', `${base} $10,001 is already outstanding, bringing the balance to $95,000.`, { amount_cents: 9000000 });
    expect(c.status).toBe('discrepancy');
    expect(c.discrepancies![0].message).toMatch(/^\$10,001 already outstanding plus this \$90,000 draw is \$100,001, but the balance after the draw is given as \$95,000\. This changes who can approve the draw\./);
    // Two figures for the same balance.
    const d = pf('borrowing', '', `${base} $10,001 is already outstanding. We owe $5,000 on the line.`, { amount_cents: 9000000 });
    expect(d.discrepancies![0].message).toBe('The motion gives 2 different figures for how much is already outstanding: $10,001 and $5,000. Correct the wording before proceeding.');
    // A disagreement that doesn't move the answer is still a discrepancy.
    const e = pf('borrowing', '', `${base} $1,000 is already outstanding.`, { amount_cents: 9000000, borrowing: { outstanding_cents: 200000 } });
    expect(e.status).toBe('discrepancy');
    expect(e.discrepancies![0].message).toBe('The motion says $1,000 is already outstanding. The borrowing field says $2,000. Correct one before proceeding.');
  });
  test('the balances never count as the motion’s amount', () => {
    expect(numberConflicts({ text: 'Draw $90,000 on the operating line. $10,001 is already outstanding.', amount_cents: 1000100 })).toHaveLength(1);
    expect(numberConflicts({ text: 'Draw $90,000 on the operating line. $10,001 is already outstanding.', amount_cents: 9000000 })).toEqual([]);
  });
  test('Classify with AI is a third source: it fills in what the patterns can’t read, and must agree with the fields', () => {
    const words = 'Draw ninety thousand dollars on our existing operating line of credit for ordinary payroll. Ten thousand and one dollars is already outstanding.';
    const ai = aiNumbersFromSuggest({ amount_dollars: 90000, outstanding_dollars: 10001, after_dollars: 100001, dues_pct: null })!;
    expect(ai).toEqual({ amount_cents: 9000000, outstanding_cents: 1000100, after_cents: 10000100 });
    const p = pf('borrowing', title, words, { amount_cents: 9000000, borrowing: { outstanding_cents: 0 }, aiNumbers: ai, aiElements: ['borrowing'] });
    expect(p.status).toBe('discrepancy');
    // The shared parser (text.ts) now reads spelled-out figures itself, so the wording, not the classifier, reports it.
    expect(p.discrepancies!.map((d) => d.message)).toContain('The motion says $10,001 is already outstanding. The borrowing field says $0. This changes who can approve the draw. Correct one before proceeding.');
    const agree = pf('borrowing', title, words, { amount_cents: 9000000, aiNumbers: ai, aiElements: ['borrowing'] });
    expect(decisionOf(agree).headline).toBe('Member approval required');
    // Dues and amount too, when the wording spells the figure out.
    // Spelled-out figures are read from the wording now; the classifier is only needed where the parser can't place a figure.
    expect(numberConflicts({ text: 'Raise annual dues by six percent.', dues_pct: 4, ai: { dues_pct: 6 } })[0].message).toBe('The motion says 6%. The dues field says 4%. Correct one before determining who can approve this motion.');
    expect(numberConflicts({ text: 'Approve resurfacing for one hundred twenty-one thousand two hundred dollars.', amount_cents: 12000000, ai: { amount_cents: 12120000 } })[0].key).toBe('amount');
    expect(numberConflicts({ text: 'Approve the resurfacing plan as presented.', amount_cents: 12000000, ai: { amount_cents: 12120000 } })[0].key).toBe('ai_amount');
    // Where the wording states the figure, the wording decides and the classifier doesn't add noise.
    expect(numberConflicts({ text: 'Raise annual dues by 4%.', dues_pct: 4, ai: { dues_pct: 6 } })).toEqual([]);
    expect(cleanAiNumbers({ amount_cents: 'x', dues_pct: 5 })).toEqual({ dues_pct: 5 });
  });
  test('the earlier boundaries still hold', () => {
    const b = 'Draw $90,000 on our existing operating line of credit for ordinary payroll.';
    expect(decisionOf(pf('borrowing', '', b, { amount_cents: 9000000, borrowing: { outstanding_cents: 1_000_000 } })).headline).toBe('Board vote at a meeting');
    expect(decisionOf(pf('borrowing', '', b, { amount_cents: 9000000, borrowing: { outstanding_cents: 1_000_100 } })).headline).toBe('Member approval required');
    expect(decisionOf(pf('borrowing', '', `${b} $10,000 is already outstanding.`, { amount_cents: 9000000 })).headline).toBe('Board vote at a meeting');
    expect(pf('borrowing', '', b, { amount_cents: 9000000 }).borrowing!.result).toBe('check');
  });
});

describe('Issue 2: a kind Classify chose doesn’t survive a rewrite', () => {
  const t1 = '2027 dues and courts';
  const b1 = 'Raise annual dues by 4% and charge every Regular Membership a $337 one-time court improvement fee.';
  const t2 = '2027 dues';
  const b2 = 'Increase annual dues by 4% for 2027. No assessment is authorized.';
  const subj = (t: string, b: string) => `${t}. ${b}`;
  const aiSource = { by: 'ai' as const, category: 'assessment', prev: 'dues_change', prev_by: 'user' as const, evidence: ['charge every Regular Membership'], basis: subj(t1, b1) };

  test('before the rewrite: Classify’s Special assessment holds (its wording is there)', () => {
    const p = pf('assessment', t1, b1, { dues_pct: 4, aiElements: ['assessment', 'dues_increase'], categorySource: aiSource });
    expect(p.kind!.reverted).toBe(false);
    expect(decisionOf(p).headline).toBe('Member approval required');
  });
  test('the reviewer’s sequence: rewrite, reconfirm dues → the AI kind is withdrawn; same as a fresh Dues change', () => {
    const dues = resolveElements({ category: 'assessment', text: subj(t1, b1), ai: ['assessment', 'dues_increase'] }).find((e) => e.key === 'dues_increase')!;
    const answers = { dues_increase: { answer: 'yes' as const, evidence: dues.evidenceKey, basis: subj(t1, b1) } };
    const after = pf('assessment', t2, b2, { dues_pct: 4, elements: answers, categorySource: aiSource });
    expect(after.kind).toMatchObject({ chosen: 'assessment', effective: 'dues_change', by: 'ai', reverted: true });
    expect(after.kind!.message).toBe('Classify with AI had changed the kind of action to Special assessment because the motion said “charge every Regular Membership”. The motion now says no assessment is authorized. The kind is back to Dues change, the one chosen before.');
    expect(after.elements!.some((e) => e.key === 'assessment')).toBe(false);
    const fresh = pf('dues_change', t2, b2, { dues_pct: 4 });
    expect(decisionOf(after)).toEqual(decisionOf(fresh));
    expect(after.status).toBe(fresh.status);
    expect(fresh.status).toBe('eligible');
    expect(decisionOf(fresh).headline).toBe('Board vote at a meeting');
    // The form then stores the reverted kind as the proposer's: still the same answer.
    const stored = pf('dues_change', t2, b2, { dues_pct: 4, elements: answers, categorySource: { by: 'user', category: 'dues_change' } });
    expect(decisionOf(stored)).toEqual(decisionOf(fresh));
  });
  test('the second draft (fresh Dues change, same final wording) converges too', () => {
    const p = pf('dues_change', t2, b2, { dues_pct: 4, categorySource: { by: 'user', category: 'dues_change' } });
    expect(decisionOf(p).headline).toBe('Board vote at a meeting');
    expect(p.status).toBe('eligible');
  });
  test('the proposer chose Special assessment, the motion rules it out → Needs review with the exact message', () => {
    const p = pf('assessment', t2, b2, { dues_pct: 4, categorySource: { by: 'user', category: 'assessment' } });
    expect(p.status).toBe('discrepancy');
    expect(p.discrepancies![0]).toEqual({ key: 'kind', kind: 'kind', message: 'The selected action is a special assessment, but the motion explicitly says no assessment is authorized. Confirm the correct action.' });
    expect(decisionOf(p).headline).toBe(KIND_HEADLINE);
    expect(decisionOf(p).decider).toBe('review');
    // No source recorded (an older motion) is treated as the proposer's choice.
    expect(pf('assessment', t2, b2, { dues_pct: 4 }).discrepancies![0].key).toBe('kind');
    // Correcting the kind clears it.
    expect(pf('dues_change', t2, b2, { dues_pct: 4 }).discrepancies).toEqual([]);
  });
  test('other kinds and wordings', () => {
    const labelOf = categoryLabel;
    expect(negatedMention('Pay for it from reserves. No borrowing is authorized.', 'borrowing')).toBe('No borrowing is authorized.');
    expect(resolveKind({ category: 'borrowing', source: { by: 'user' }, text: 'Replace the pool heater for $40,000 from reserves. No borrowing is authorized.', labelOf }).conflict).toMatch(/^The selected action is borrowing \/ loan|^The selected action is a borrowing/);
    // An AI kind with a still-present trigger holds through an unrelated edit.
    const src = { by: 'ai' as const, category: 'assessment', prev: 'spend', evidence: ['levy a one-time $337 assessment'], basis: 'x' };
    expect(resolveKind({ category: 'assessment', source: src, text: 'Approve resurfacing for $121,200 and levy a one-time $337 assessment on each Regular Membership.', labelOf }).reverted).toBe(false);
    // The AI kind holds on the very wording it read even with no pattern behind it; any change withdraws it.
    const only = { by: 'ai' as const, category: 'borrowing', prev: 'spend', evidence: [], basis: 'Approve the court project.' };
    expect(resolveKind({ category: 'borrowing', source: only, text: 'Approve the court project.', labelOf }).reverted).toBe(false);
    expect(resolveKind({ category: 'borrowing', source: only, text: 'Approve the court project as presented.', labelOf })).toMatchObject({ reverted: true, effective: 'spend' });
    // After the proposer picks a kind themselves, the AI's record no longer applies.
    expect(resolveKind({ category: 'spend', source: src, text: 'anything', labelOf }).reverted).toBe(false);
    expect(cleanCategorySource({ by: 'robot' })).toBeNull();
    expect(cleanCategorySource({ by: 'ai', category: 'assessment', prev: 'dues_change', evidence: ['a'] })).toMatchObject({ by: 'ai', prev_by: 'user' });
  });
});


describe('Issue 4: the export keeps the historical roster', () => {
  // The sample board as the export reads it: people and roles (with ids), plus a guest visitor who must stay out.
  const rows = demoRoleRows();
  const names = Array.from(new Set(rows.map((r) => r.name)));
  const persona = new Set(rows.filter((r) => !FORMER_DIRECTORS.some((f) => f.key === r.key)).map((r) => r.name));
  const people = [
    ...names.map((n) => ({ id: `p-${n}`, name: n, email: `${n.toLowerCase().replace(/[^a-z]+/g, '.')}@example.com`, is_demo_persona: persona.has(n) })),
    { id: 'guest', name: 'guest@visitor.test', email: 'guest@visitor.test', is_demo_persona: false },
  ];
  const roles = [
    ...rows.map((r, i) => ({ id: `r${i}`, person_id: `p-${r.name}`, role: r.role, voting: r.voting, committee: r.committee, term_start: r.term_start, term_end: r.term_end })),
    { id: 'rg', person_id: 'guest', role: 'director', voting: true, committee: null, term_start: '2026-12-01', term_end: null },
  ];
  const TODAY = '2026-12-11';
  const keep = samplePeopleToKeep(people, roles, TODAY);
  const ex = {
    people: annotatePeople(people.filter((p) => keep.has(p.id)), roles, TODAY),
    roles: roles.filter((r) => keep.has(r.person_id)),
  };

  test('16 distinct people: the 10 current personas and the 6 former directors; no guest visitor', () => {
    expect(ex.people).toHaveLength(16);
    expect(keep.has('guest')).toBe(false);
    const former = ex.people.filter((p) => p.former).map((p) => p.name).sort();
    expect(former).toEqual(['Dana Whitfield', 'Jamie Fischer', 'Lee Harmon', 'Leslie Grant', 'Quinn Alvarez', 'Robin Hale']);
    // In the record, without access.
    for (const p of ex.people.filter((x) => x.former)) { expect(p.access).toBe('none'); expect(p.current_roles).toEqual([]); }
    for (const p of ex.people.filter((x) => !x.former)) expect(p.access).toBe('current');
    // Every expired term is there.
    expect(ex.roles.filter((r) => r.person_id === 'p-Dana Whitfield')).toEqual([expect.objectContaining({ role: 'director', term_start: '2020-10-13', term_end: '2023-10-16' })]);
    expect(ex.roles.filter((r) => r.term_end && r.term_end < TODAY).length).toBeGreaterThanOrEqual(6 + 9 + 4);
  });
  test('the file alone establishes who served at the June 14, 2022 and September 19, 2023 meetings', () => {
    const june = servedOn(ex, '2022-06-14', { role: 'director' }).map((x) => x.name);
    expect(june).toHaveLength(9);
    expect(june).toEqual(['Dana Whitfield', 'Jamie Fischer', 'Lee Harmon', 'Leslie Grant', 'Pat Rivera', 'Quinn Alvarez', 'Riley Chen', 'Robin Hale', 'Taylor Kim']);
    const sept = servedOn(ex, '2023-09-19', { role: 'director' }).map((x) => x.name);
    expect(sept).toHaveLength(9);
    expect(sept).toEqual(expect.arrayContaining(['Dana Whitfield', 'Robin Hale', 'Leslie Grant', 'Jordan Lee', 'Morgan Ellis', 'Sam Ortiz']));
    // Every director the minutes name for those meetings is in the export's roster that day.
    const juneMinutes = 'Present: Pat Rivera, Taylor Kim, Riley Chen, Lee Harmon, Jamie Fischer, Quinn Alvarez, Dana Whitfield, Robin Hale, Leslie Grant. Also present: Chris Walker (GM). A quorum was present.';
    for (const n of minutesNames(juneMinutes).filter((x) => x.seat)) expect(june).toContain(n.name);
    // And today's board is the nine current directors.
    expect(servedOn(ex, TODAY, { role: 'director' })).toHaveLength(9);
  });
  test('board_roster_history: every term, oldest first; manifest counts it', () => {
    const hist = rosterHistory(ex.people, ex.roles, TODAY);
    expect(hist).toHaveLength(ex.roles.length);
    expect(hist[0]).toMatchObject({ person: expect.any(String), term_start: '2019-04-01' });
    expect(hist.filter((h) => h.former_person).map((h) => h.person).sort()).toEqual(['Dana Whitfield', 'Jamie Fischer', 'Lee Harmon', 'Leslie Grant', 'Quinn Alvarez', 'Robin Hale']);
    expect(hist.filter((h) => h.former_person).every((h) => h.status === 'ended')).toBe(true);
    const m = buildManifest({ people: ex.people, roles: ex.roles, board_roster_history: hist }, { board_roster_history: 'roster' }, { generatedAt: 'x', sample: true, club: 'Oak Valley' });
    expect(m.collections.find((c) => c.name === 'people')!.rows).toBe(16);
    expect(m.collections.find((c) => c.name === 'board_roster_history')!.rows).toBe(hist.length);
  });
});

describe('Issue 5: the audit trail has a deterministic order and every approval has its entry', () => {
  const base: ChronoData = {
    now: '2026-12-11T20:00:00Z', meetings: [], attendance: [], motion_versions: [], votes: [], decisions: [], action_items: [], roles: [],
    motions: [{ id: 'm1', title: 'Resurface Courts 1–8', method: 'roll_call', status: 'open', created_at: '2026-12-08T20:00:00Z', opens_at: '2026-12-08T20:00:00Z' }],
    minutes: [{ id: 'n1', meeting_date: '2026-10-14', status: 'approved', approved_at: '2026-11-19T03:06:00Z', title: 'October minutes' }],
    rules: [{ id: 'r1', key: 'board_quorum', status: 'verified' }],
    briefs: [{ id: 'b1', status: 'approved', created_at: '2026-12-08T20:00:00Z', approved_at: '2026-12-11T19:00:00Z', approved_by: 'tres' }],
    people: [{ id: 'tres', name: 'Morgan Ellis' }, { id: 'sec', name: 'Casey Brooks' }],
  };
  const good = [
    { action: 'motion_created', target: 'm1', created_at: '2026-12-08T20:00:00Z', seq: 1, person_id: 'sec' },
    { action: 'motion_opened', target: 'm1', created_at: '2026-12-08T20:00:00Z', seq: 2, person_id: 'sec' },
    { action: 'minutes_approved', target: 'n1', created_at: '2026-11-19T03:06:00Z', seq: 3, person_id: 'sec' },
    { action: 'rule_verified', target: 'r1', created_at: '2026-09-02T16:30:00Z', seq: 4, person_id: 'sec' },
    { action: 'brief_approved', target: 'b1', created_at: '2026-12-11T19:00:00Z', seq: 5, person_id: 'tres' },
  ];
  test('same timestamp: seq puts motion_created before motion_opened', () => {
    expect(auditOrder([...good].reverse()).map((r) => r.action).slice(-3)).toEqual(['motion_created', 'motion_opened', 'brief_approved']);
    expect(auditProblems({ ...base, audit: good })).toEqual([]);
    expect(chronologyProblems({ ...base, audit: good })).toEqual([]);
  });
  test('the round-6 defect is caught: opened written before created at the same instant', () => {
    const bad = good.map((r) => (r.action === 'motion_created' ? { ...r, seq: 2 } : r.action === 'motion_opened' ? { ...r, seq: 1 } : r));
    expect(auditProblems({ ...base, audit: bad })).toEqual(['The audit trail shows “Resurface Courts 1–8” opened before it was created.']);
  });
  test('missing approval events are caught: the Treasurer’s Brief, minutes, a verified rule', () => {
    const p = auditProblems({ ...base, audit: good.filter((r) => !['brief_approved', 'minutes_approved', 'rule_verified'].includes(r.action)) });
    expect(p).toEqual([
      '“October minutes” are approved but the audit trail has no entry approving or importing them as approved.',
      'The rule “board_quorum” is verified but the audit trail has no entry verifying it.',
      'The Treasurer’s Brief b1 is approved but the audit trail has no brief_approved entry.',
    ]);
    // Approved by the wrong person, or a missing sequence number.
    expect(auditProblems({ ...base, audit: good.map((r) => (r.action === 'brief_approved' ? { ...r, person_id: 'sec' } : r)) })).toEqual(['The Treasurer’s Brief was approved by Morgan Ellis, but its audit entry names Casey Brooks.']);
    expect(auditProblems({ ...base, audit: good.map((r, i) => (i === 0 ? { ...r, seq: null } : r)) })[0]).toMatch(/no sequence number/);
    expect(auditProblems({ ...base, audit: good.map((r, i) => (i === 0 ? { ...r, seq: 2 } : r)) })[0]).toMatch(/share a sequence number/);
  });
  test('no audit supplied: the check is skipped (older callers)', () => {
    expect(auditProblems(base)).toEqual([]);
  });
});

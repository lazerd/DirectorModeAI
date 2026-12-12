import { readFileSync } from 'fs';
import path from 'path';
import { describe, expect, test } from 'vitest';
import { decisionOf, runPreflight, type Category, type Preflight } from './preflight';
import { gateTransition, preflightInputFromMotion, type MotionContext } from './gate';
import { DEMO_RULES } from './demo/oakValleyRules';
import { answerScreenAsSuggested } from './screen';
import { authorityWarnings, cleanFactValues, confirmAllFacts, factBasis, stampFactValues, AUTHORITY_CONFIRMED, type FactConfirmations, type FactValues } from './facts';
import { duesAnalysis, duesTimeline, fmtPct, pctExceeds } from './numbers';

/**
 * Round 9 (external reviewer, live):
 *  1. A value a person enters may fill a gap the wording leaves open, never contradict it ("no ceiling" + $850).
 *  2. Nothing from an earlier proposal or earlier wording is carried into a motion (a stale $0).
 *  3. Dues percents are compared with the cap exactly: 5% + one cent is above 5%.
 *  4. Dues are reported per membership class; the §3.3 cap applies to Regular dues only, never compounded with Associate.
 */
const CA = { state: 'CA', entity_form: 'ca_mutual_benefit' };
const RULES: any = [...DEMO_RULES, { key: 'delegated_spend', label: 'GM spending authority', route: 'delegated', status: 'verified', params: { limit_cents: 750000 }, section_ref: 'Board resolution (demo)', quote: null }];
type X = { amount_cents?: number | null; dues_pct?: number | null; factValues?: FactValues; interested?: number };
const subjectOf = (title: string, body: string) => [title, body].filter(Boolean).join('. ');
const run = (category: Category, title: string, body: string, x: X = {}, extra: { factConfirmations?: FactConfirmations; figures?: any } = {}): Preflight =>
  runPreflight({ category, method: 'roll_call', inOffice: 9, ...CA, directorNames: ['Pat Rivera', 'Riley Chen'], subject: subjectOf(title, body), title, ...x, ...extra } as any, RULES);
/** A person confirms everything that can be confirmed, exactly as shown (repeated until stable). */
function confirmAll(category: Category, title: string, body: string, x: X = {}): Preflight {
  let p = run(category, title, body, x);
  // Round 10: the person also answers the initial screen (as suggested) and selects the lender's fees as the wording states them.
  let y: any = x;
  for (let i = 0; i < 5; i++) {
    y = answerScreenAsSuggested(p, y);
    const figures = Object.fromEntries((p.proposals ?? []).map((q) => [q.key, { basis: subjectOf(title, body), by: 'Riley Chen', at: '2026-12-12T17:00:00Z' }]));
    p = run(category, title, body, y, { factConfirmations: confirmAllFacts(p), figures });
  }
  return p;
}
const who = (p: Preflight) => decisionOf(p).decider;
const state = (p: Preflight) => p.authority!.state;
const group = (p: Preflight, kind: string) => p.facts!.find((g) => g.kind === kind);
const fact = (p: Preflight, kind: string, key: string) => group(p, kind)?.items.find((i) => i.key === key)?.text;
const disputes = (p: Preflight, kind: string) => group(p, kind)?.disputes.join(' ') ?? '';

/** The invariant: "Authority confirmed" never shows beside a warning, a dispute or an unknown, and only then does the gate open. */
function invariant(p: Preflight) {
  expect(p.authority).toBeDefined();
  const open = gateTransition('open', p, { status: 'draft', restricted: !!p.restricted }).ok;
  if (p.authority!.state !== 'confirmed') { expect(open).toBe(false); return; }
  expect(p.authority!.label).toBe(AUTHORITY_CONFIRMED);
  expect(authorityWarnings(p)).toEqual([]);
  expect(p.discrepancies ?? []).toEqual([]);
  for (const g of p.facts ?? []) { expect(g.confirmed).toBe(true); expect(g.unknown).toEqual([]); expect(g.disputes).toEqual([]); }
  expect(open).toBe(true);
}

/* ------------------------------------------------------------------------------------------------ */

const NO_CEILING = 'Authorize a pool repair contract with a not-to-exceed price of $5,000 for labor and materials. City permit fees are excluded from that ceiling and will be reimbursed with no ceiling.';
const OPEN_GAP = 'Authorize a pool repair contract with a not-to-exceed price of $5,000 for labor and materials. City permit fees are excluded from that ceiling and will be reimbursed separately.';
const RENEW = 'Approve a maintenance agreement costing $6,000 for the initial twelve months. It automatically renews for another twelve months at $6,000, and the club waives its right to cancel that first renewal. The GM may sign.';
const LEASE = 'Grant the operator exclusive possession of the club’s pro shop under a lease for an initial term of four years. It automatically continues for another two years, with no right for the club to terminate before both terms end.';
const BALLOTS_YES = 'For the next director election, let each adult in a Regular Membership submit a separate ballot instead of the current one ballot per membership. Each ballot counts separately.';
const CONDUCT = 'For thirty days, deny court reservations and pool entry to the households named in the attached conduct report. All other memberships retain access. The purpose is to enforce the conduct policy while the complaints are reviewed.';
const INTEREST = 'Approve a $4,000 landscaping contract with GreenCo, a company owned by director Pat Rivera’s brother.';

describe('1. An entered value may fill a gap, never contradict the wording', () => {
  test('the reviewer’s case: “no ceiling” + $850 entered → Needs review, never “Authority confirmed” for management', () => {
    const x = { amount_cents: 500000, factValues: { contract: { excluded_max_cents: 85000 } } };
    const p = run('spend', 'Pool repair', NO_CEILING, x);
    expect(state(p)).toBe('needs_review');
    expect(who(p)).not.toBe('management');
    expect(disputes(p, 'contract')).toMatch(/The motion says there is no ceiling on city permit fees; the checklist says \$850\. Change the wording to add the cap, or remove the entry\./);
    expect(fact(p, 'contract', 'max')).toMatch(/^Unknown/);
    const c = confirmAll('spend', 'Pool repair', NO_CEILING, x);
    expect(state(c)).toBe('needs_review'); expect(who(c)).not.toBe('management'); expect(c.authority!.label).not.toBe(AUTHORITY_CONFIRMED);
    expect(gateTransition('open', c, { status: 'draft' }).ok).toBe(false);
    invariant(p); invariant(c);
  });
  test('“no ceiling” with nothing entered: no box to fill in, not management, not confirmed', () => {
    const p = confirmAll('spend', 'Pool repair', NO_CEILING, { amount_cents: 500000 });
    const item = group(p, 'contract')!.items.find((i) => i.key === 'excluded')!;
    expect(item.text).toMatch(/no ceiling, as the motion says/); expect(item.input).toBeUndefined();
    expect(who(p)).not.toBe('management'); expect(state(p)).not.toBe('confirmed'); invariant(p);
  });
  test.each([
    'City permit fees are excluded from that ceiling and are uncapped.',
    'City permit fees are excluded from that ceiling, with no limit.',
    'City permit fees are excluded from that ceiling and are unlimited.',
    'City permit fees are excluded from that ceiling and will be reimbursed without any cap.',
    'City permit fees are excluded from that ceiling. They will not be capped.',
  ])('every way of saying uncapped: %s', (tail) => {
    const body = `Authorize a pool repair contract with a not-to-exceed price of $5,000 for labor and materials. ${tail}`;
    const p = confirmAll('spend', 'Pool repair', body, { amount_cents: 500000, factValues: { contract: { excluded_max_cents: 85000 } } });
    expect(who(p)).not.toBe('management'); expect(state(p)).toBe('needs_review'); expect(disputes(p, 'contract')).toMatch(/no ceiling/); invariant(p);
  });
  test('control: the wording leaves the maximum open, so the entered $850 fills the gap → $5,850, management, confirmed', () => {
    const p = confirmAll('spend', 'Pool repair', OPEN_GAP, { amount_cents: 500000, factValues: { contract: { excluded_max_cents: 85000 } } });
    expect(fact(p, 'contract', 'max')).toMatch(/^\$5,850/); expect(disputes(p, 'contract')).toBe('');
    expect(who(p)).toBe('management'); expect(state(p)).toBe('confirmed'); invariant(p);
  });
  test('renewal: the wording says the club can’t cancel; “Yes, it can” entered → dispute, still $12,000 → board', () => {
    const p = confirmAll('spend', 'Maintenance agreement', RENEW, { amount_cents: 600000, factValues: { contract: { renewal_cancellable: 'yes' } } });
    expect(disputes(p, 'contract')).toMatch(/The motion says the club can’t cancel the renewal .*; the checklist says it can\. Change the wording, or remove the entry\./);
    expect(fact(p, 'contract', 'max')).toMatch(/^\$12,000/);
    expect(who(p)).not.toBe('management'); expect(state(p)).toBe('needs_review'); invariant(p);
  });
  test('renewal: an entry that agrees with the wording is no dispute', () => {
    const p = confirmAll('spend', 'Maintenance agreement', RENEW, { amount_cents: 600000, factValues: { contract: { renewal_cancellable: 'no' } } });
    expect(disputes(p, 'contract')).toBe(''); expect(state(p)).toBe('confirmed'); expect(who(p)).toBe('board'); invariant(p);
  });
  test('lease: the wording gives the club no right to terminate; “Yes” entered → dispute, the term stays unavoidable', () => {
    const p = confirmAll('general', 'Pro shop lease', LEASE, { factValues: { lease: { club_can_terminate: 'yes' } } });
    expect(disputes(p, 'lease')).toMatch(/The motion says the club has no right to end the lease early; the checklist says it can\./);
    expect(fact(p, 'lease', 'unavoidable')).toMatch(/6 years|72 months|six years/i);
    expect(state(p)).toBe('needs_review'); invariant(p);
  });
  test('ballots: the wording says each ballot counts separately; “No” entered → dispute; the wording still decides (members)', () => {
    const p = confirmAll('general', 'Ballots', BALLOTS_YES, { factValues: { election: { independent: 'no' } } });
    expect(disputes(p, 'election')).toMatch(/The motion says each ballot counts as its own vote; the checklist says/);
    expect(who(p)).toBe('members'); expect(state(p)).toBe('needs_review'); invariant(p);
  });
  test('discipline: the wording names who is affected; a different member entered → dispute', () => {
    const p = confirmAll('discipline', 'Conduct', CONDUCT, { factValues: { discipline: { parties: 'Membership 999' } } });
    expect(disputes(p, 'discipline')).toMatch(/the checklist says “Membership 999”\. Change the wording, or remove the entry\./);
    expect(state(p)).not.toBe('confirmed'); invariant(p);
  });
  test('discipline: an entry that repeats the wording is no dispute', () => {
    const p = run('discipline', 'Conduct', CONDUCT, { factValues: { discipline: { parties: 'the attached conduct report' } } });
    expect(disputes(p, 'discipline')).toBe('');
  });
  test('interested director: the wording names Pat Rivera; “Riley Chen” entered → dispute', () => {
    const p = confirmAll('self_dealing' as Category, 'Landscaping', INTEREST, { interested: 1, factValues: { interest: { director: 'Riley Chen' } } });
    expect(disputes(p, 'interest')).toMatch(/The motion names Pat Rivera as the interested director; the checklist says “Riley Chen”/);
    expect(state(p)).not.toBe('confirmed'); invariant(p);
  });
});

describe('2. Nothing carries over from earlier wording or an earlier proposal', () => {
  const CTX: MotionContext = { inOffice: 9, interested: 0, state: 'CA', entity_form: 'ca_mutual_benefit', directorNames: ['Pat Rivera', 'Riley Chen'] };
  const m = { category: 'spend', method: 'roll_call', title: 'Pool repair', body: OPEN_GAP, amount_cents: 500000 };
  const stored = (params: any) => runPreflight(preflightInputFromMotion({ ...m, params }, CTX), RULES);
  test('cleanFactValues with the wording keeps only groups stamped for it', () => {
    const here = subjectOf('Pool repair', OPEN_GAP);
    expect(cleanFactValues({ contract: { excluded_max_cents: 0 } }, here)).toBeNull();
    expect(cleanFactValues({ contract: { excluded_max_cents: 0, for: factBasis('Some other motion') } }, here)).toBeNull();
    expect(cleanFactValues({ contract: { excluded_max_cents: 0, for: factBasis(here) } }, here)?.contract?.excluded_max_cents).toBe(0);
    expect(stampFactValues({ contract: { excluded_max_cents: 100 } }, here)?.contract?.for).toBe(factBasis(here));
  });
  test('a $0 cap entered for a previous proposal is dropped: never a cap here, so never management', () => {
    const p = stored({ fact_values: { contract: { excluded_max_cents: 0, for: factBasis('Pool repair. A different motion text from the last proposal') } } });
    expect(fact(p, 'contract', 'excluded')).toMatch(/maximum unknown/);
    expect(who(p)).not.toBe('management'); expect(state(p)).not.toBe('confirmed'); invariant(p);
  });
  test('an unstamped stored value (no wording tied to it) is dropped too', () => {
    const p = stored({ fact_values: { contract: { excluded_max_cents: 0 } } });
    expect(fact(p, 'contract', 'excluded')).toMatch(/maximum unknown/); expect(who(p)).not.toBe('management');
  });
  test('editing the wording drops values entered for the old wording', () => {
    const old = subjectOf('Pool repair', OPEN_GAP.replace('$5,000', '$4,000'));
    const p = stored({ fact_values: { contract: { excluded_max_cents: 85000, for: factBasis(old) } } });
    expect(fact(p, 'contract', 'max')).toMatch(/^Unknown/);
  });
  test('a $0 entered explicitly for this wording counts, as entered', () => {
    const p = stored({ fact_values: { contract: { excluded_max_cents: 0, for: factBasis(subjectOf('Pool repair', OPEN_GAP)) } } });
    expect(fact(p, 'contract', 'excluded')).toMatch(/at most \$0 \(entered\)/);
  });
  test('the propose form resets everything on Cancel and on opening, and per kind where it applies', () => {
    const src = readFileSync(path.join(__dirname, '../../components/boardroom/NewMotion.tsx'), 'utf8');
    const reset = /const resetAll = \(\) => \{([\s\S]*?)\};/.exec(src)?.[1] ?? '';
    for (const s of ['setF(blank())', 'setPf(null)', 'setAi(null)', 'setAnswers({})', 'setBorrowing({})', 'setCatSource(', 'setFigures({})', 'setFactValues({})', 'setFactConf({})']) expect(reset).toContain(s);
    expect(src).toMatch(/onClick=\{\(\) => \{ resetAll\(\); setOpen\(true\); \}\}/);
    expect(src).toMatch(/onClick=\{\(\) => \{ resetAll\(\); setOpen\(false\); \}\}/);
    expect(src).toMatch(/setFactConf\(\{\}\);\s*\n\s*if \(c !== 'borrowing'\) setBorrowing\(\{\}\);/);
    expect(src).toMatch(/v\?\.for === basis/);
  });
});

describe('3. Dues percents are compared with the cap exactly', () => {
  test('exactly 5%: $2,500 → $2,625 → board', () => {
    const p = confirmAll('dues_change', 'Dues', 'Raise Regular Membership annual dues from $2,500 to $2,625 effective January 1, 2027.');
    expect(fact(p, 'dues', 'pct')).toBe('5%'); expect(who(p)).toBe('board'); expect(state(p)).toBe('confirmed'); invariant(p);
  });
  test('5% + $0.01: $2,500 → $2,625.01 (5.0004%) → members, and shown as 5.0004%, not 5%', () => {
    const p = confirmAll('dues_change', 'Dues', 'Raise Regular Membership annual dues from $2,500 to $2,625.01 effective January 1, 2027.');
    expect(fact(p, 'dues', 'pct')).toBe('5.0004%'); expect(who(p)).toBe('members'); invariant(p);
  });
  test('the same in a dated timeline: opening $2,500, proposed $2,625 board; $2,625.01 members', () => {
    const t = (to: string) => `Regular Membership annual dues were $2,500 at the start of fiscal 2027. Set them at ${to} effective July 1, 2027.`;
    expect(who(confirmAll('dues_change', 'Dues', t('$2,625')))).toBe('board');
    const p = confirmAll('dues_change', 'Dues', t('$2,625.01'));
    expect(who(p)).toBe('members'); expect(fact(p, 'dues', 'pct')).toBe('5.0004%'); invariant(p);
  });
  test('a large base: one cent over 5% of $250,000 is still above the cap', () => {
    const p = confirmAll('dues_change', 'Dues', 'Raise Regular Membership annual dues from $250,000 to $262,500.01 effective January 1, 2027.');
    expect(who(p)).toBe('members');
  });
  test('the dues field: 5 → board; 5.0004 → members', () => {
    expect(who(confirmAll('dues_change', 'Dues', 'Raise annual dues for Regular Memberships.', { dues_pct: 5 }))).toBe('board');
    expect(who(confirmAll('dues_change', 'Dues', 'Raise annual dues for Regular Memberships.', { dues_pct: 5.0004 }))).toBe('members');
  });
  test('the comparison and the display, directly', () => {
    expect(pctExceeds(5, 5)).toBe(false); expect(pctExceeds(5.0004, 5)).toBe(true); expect(pctExceeds((1.025 * 1.02439024 - 1) * 100, 5)).toBe(false);
    expect(fmtPct(5.0004)).toBe('5.0004%'); expect(fmtPct(4.9996)).toBe('4.9996%'); expect(fmtPct(6.08)).toBe('6.08%'); expect(fmtPct(5)).toBe('5%');
    expect(duesAnalysis('Raise Regular Membership dues from $2,500 to $2,625.01 effective January 1, 2027.').regularPct).toBe(5.0004);
  });
});

describe('4. Dues are per membership class; the §3.3 cap applies to Regular dues only', () => {
  test('the rule on file says Regular Memberships', () => {
    expect(DEMO_RULES.find((r: any) => r.key === 'dues_increase_cap')!.quote).toMatch(/annual dues for Regular Memberships/);
  });
  test.each([
    'Increase Regular Membership dues by 4% and Associate Membership dues by 8% effective January 1, 2027.',
    'Increase annual dues by 4% for Regular Memberships and by 8% for Associate Memberships, effective January 1, 2027.',
    'Raise annual dues 4% (Regular) and 8% (Associate) effective January 1, 2027.',
    'Raise Regular and Associate dues by 4% and 8% respectively, effective January 1, 2027.',
    'Increase Regular Membership dues by 4% on January 1, 2027. Increase Associate Membership dues by 8% on January 1, 2027.',
    'Raise Regular dues from $2,500 to $2,600 and Associate dues from $1,000 to $1,080, effective January 1, 2027.',
  ])('4% Regular + 8% Associate → Regular 4%, the board; never 12.32%: %s', (body) => {
    const a = duesAnalysis(body);
    expect(a.regularPct).toBe(4);
    expect(a.changes.find((c) => c.cls === 'associate')?.pct).toBe(8);
    const p = confirmAll('dues_change', 'Dues', body);
    expect(fact(p, 'dues', 'pct')).toBe('4%');
    expect(fact(p, 'dues', 'other_class')).toMatch(/8%|\$1,000 to \$1,080/);
    expect(JSON.stringify(p)).not.toMatch(/12\.32/);
    expect(who(p)).toBe('board'); expect(state(p)).toBe('confirmed'); invariant(p);
  });
  test('a dollar timeline with both classes: the Regular timeline is Regular only, Associate reported separately', () => {
    const body = 'Regular Membership dues were $2,500 at the start of fiscal 2027. Associate Membership dues were $1,000 at the start of fiscal 2027. Set Regular dues at $2,600 and Associate dues at $1,080 effective January 1, 2027.';
    const t = duesTimeline(body)!;
    expect(t.steps.map((s) => s.cents)).toEqual([250000, 260000]); expect(t.pct).toBe(4);
    expect(t.otherClass.join(' ')).toMatch(/\$1,000.*\$1,080/);
    const p = confirmAll('dues_change', 'Dues', body);
    expect(fact(p, 'dues', 'pct')).toBe('4%'); expect(who(p)).toBe('board'); expect(state(p)).toBe('confirmed'); invariant(p);
  });
  test('4% Regular in January + 2% Regular in July → 6.08% in the fiscal year → members', () => {
    const p = confirmAll('dues_change', 'Dues', 'Increase Regular Membership dues by 4% effective January 1, 2027 and by a further 2% effective July 1, 2027.');
    expect(fact(p, 'dues', 'pct')).toBe('6.08%'); expect(who(p)).toBe('members'); invariant(p);
  });
  test('Associate alone, 8% → not capped by §3.3 → the board', () => {
    const p = confirmAll('dues_change', 'Dues', 'Increase Associate Membership dues by 8% effective January 1, 2027.');
    expect(who(p)).toBe('board'); invariant(p);
  });
  test('one change for both classes ("Regular and Associate … by 6%") includes Regular → members', () => {
    const p = confirmAll('dues_change', 'Dues', 'Increase dues for Regular and Associate Memberships by 6% effective January 1, 2027.');
    expect(fact(p, 'dues', 'pct')).toBe('6%'); expect(who(p)).toBe('members'); invariant(p);
  });
});

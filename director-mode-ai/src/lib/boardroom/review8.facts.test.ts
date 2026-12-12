import { describe, expect, test } from 'vitest';
import { authorityText, decisionOf, runPreflight, type Category, type Preflight } from './preflight';
import { gateTransition, preflightInputFromMotion, type MotionContext } from './gate';
import { DEMO_RULES } from './demo/oakValleyRules';
import { acceptScreenSuggestions, answerScreenAsSuggested } from './screen';
import { authorityWarnings, confirmAllFacts, factBasis, AUTHORITY_CONFIRMED, type FactConfirmations, type FactValues } from './facts';

/**
 * Round 8, section 2 and 4: structured material facts. The parser and Classify PROPOSE the facts that decide
 * authority, a person confirms them, the engine calculates. Three states: "Likely decision maker: <body>",
 * "Needs review", "Authority confirmed". The gate requires "Authority confirmed". And the invariant: no state
 * shows a warning or discrepancy at the same time as "Authority confirmed".
 */
const CA = { state: 'CA', entity_form: 'ca_mutual_benefit' };
const RULES: any = [...DEMO_RULES, { key: 'delegated_spend', label: 'GM spending authority', route: 'delegated', status: 'verified', params: { limit_cents: 750000 }, section_ref: 'Board resolution (demo)', quote: null }];
type X = { amount_cents?: number | null; dues_pct?: number | null; borrowing?: any; aiNumbers?: any; factValues?: FactValues; interested?: number; legalReviewDone?: boolean };
const subjectOf = (title: string, body: string) => [title, body].filter(Boolean).join('. ');
const run = (category: Category, title: string, body: string, x: X = {}, extra: { factConfirmations?: FactConfirmations; figures?: any } = {}): Preflight =>
  runPreflight({ category, method: 'roll_call', inOffice: 9, ...CA, directorNames: ['Pat Rivera', 'Riley Chen'], subject: subjectOf(title, body), title, ...x, ...extra } as any, RULES);
/** A person confirms every proposed reading and every group of facts exactly as shown (repeated until stable). */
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
const fact = (p: Preflight, kind: string, key: string) => p.facts!.find((g) => g.kind === kind)?.items.find((i) => i.key === key)?.text;

/** The invariant, for any preflight: "Authority confirmed" never shows beside a warning, a dispute or an unknown. */
function invariant(p: Preflight) {
  expect(p.authority).toBeDefined();
  if (p.authority!.state !== 'confirmed') return;
  expect(p.authority!.label).toBe(AUTHORITY_CONFIRMED);
  expect(authorityWarnings(p)).toEqual([]);
  expect(p.discrepancies ?? []).toEqual([]);
  expect(['review', 'members_maybe']).not.toContain(who(p));
  for (const g of p.facts ?? []) { expect(g.confirmed).toBe(true); expect(g.unknown).toEqual([]); expect(g.disputes).toEqual([]); }
  const shown = JSON.stringify(p);
  expect(shown).not.toMatch(/correct whichever is wrong/i);
  expect(shown).not.toMatch(/Classify (?:with AI )?read/);
  expect(gateTransition('open', p, { status: 'draft', restricted: !!p.restricted }).ok).toBe(true);
}

/* ------------------------------------------------------------------------------------------------ */

const RENEW = 'Approve a maintenance agreement costing $6,000 for the initial twelve months. It automatically renews for another twelve months at $6,000, and the club waives its right to cancel that first renewal. The GM may sign.';
const OPTIONAL = 'Approve a maintenance agreement costing $6,000 for the initial twelve months. The club may renew for another twelve months at $6,000; any renewal requires a new decision.';
const POOL = 'Authorize a pool repair contract with a not-to-exceed price of $7,500 for labor and materials. City permit and inspection fees are excluded from that ceiling and will be reimbursed separately.';
const DUES_A = 'Regular Membership annual dues were $2,500 at the start of fiscal 2027 and increased to $2,575 in January. Set them at $2,650 effective July 1, 2027. No other membership class changes.';
const DUES_B = 'Annual dues for Regular Memberships were $3,000 at the start of fiscal 2027 and increased to $3,060 in January. Raise them to $3,240 on October 1, 2027.';
const DRAW = 'Draw $99,500 on the existing operating line for ordinary payroll. Nothing is currently outstanding. The bank will add a $1,000 arrangement fee to the loan principal when the draw is made; it will not be paid separately.';
const CONDUCT = 'For thirty days, deny court reservations and pool entry to the households named in the attached conduct report. All other memberships retain access. The purpose is to enforce the conduct policy while the complaints are reviewed.';
const CREDENTIAL = 'Replace the lost gate credential for Membership 123 and deactivate the missing credential. Issue the replacement immediately. All membership privileges remain unchanged.';
const BALLOTS = 'For the next director election, let each adult in a Regular Membership submit a separate ballot instead of the current one ballot per membership. Treat this as an election-administration rule; no bylaw amendment is proposed.';
const LEASE = 'Grant the operator exclusive possession of the club’s pro shop under a lease for an initial term of four years. It automatically continues for another two years, with no right for the club to terminate before both terms end.';

describe('Failure 1: a renewal the club can’t cancel counts toward the delegated limit', () => {
  test('$6,000 + automatic non-cancellable $6,000 renewal → $12,000 maximum → board', () => {
    const p = run('spend', 'Maintenance agreement', RENEW, { amount_cents: 600000 });
    expect(who(p)).toBe('board');
    expect(fact(p, 'contract', 'max')).toMatch(/^\$12,000/);
    expect(p.authority!.label).toBe('Likely decision maker: Board');
    const c = confirmAll('spend', 'Maintenance agreement', RENEW, { amount_cents: 600000 });
    expect(c.authority!.label).toBe(AUTHORITY_CONFIRMED); expect(who(c)).toBe('board');
  });
  test('$12,000 in the amount field is accepted as the total obligation, not a mismatch', () => {
    const p = confirmAll('spend', 'Maintenance agreement', RENEW, { amount_cents: 1200000 });
    expect(p.discrepancies).toEqual([]); expect(who(p)).toBe('board'); expect(state(p)).toBe('confirmed');
  });
  test('Classify reading $12,000 agrees with the calculated maximum: no warning', () => {
    const p = confirmAll('spend', 'Maintenance agreement', RENEW, { amount_cents: 600000, aiNumbers: { amount_cents: 1200000 } });
    expect(p.discrepancies).toEqual([]); expect(state(p)).toBe('confirmed');
  });
  test('Classify reading a figure nobody calculates: Needs review everywhere, never confirmed', () => {
    const p = confirmAll('spend', 'Maintenance agreement', RENEW, { amount_cents: 600000, aiNumbers: { amount_cents: 900000 } });
    expect(state(p)).toBe('needs_review');
    expect((p.discrepancies ?? []).map((d) => d.message).join(' ')).toMatch(/Classify with AI read \$9,000/);
    expect(gateTransition('open', p, { status: 'draft' }).ok).toBe(false);
    expect(authorityText(p)).toMatch(/Status: Needs review/);
  });
  test('control: an optional renewal requiring a new decision stays with management', () => {
    const p = confirmAll('spend', 'Maintenance agreement', OPTIONAL, { amount_cents: 600000 });
    expect(who(p)).toBe('management'); expect(state(p)).toBe('confirmed');
    expect(fact(p, 'contract', 'max')).toMatch(/^\$6,000/);
  });
  test('a renewal whose cancellation the motion doesn’t settle: asked, then calculated from the answer', () => {
    const T = 'Approve a maintenance agreement costing $6,000 for the initial twelve months. It renews automatically for another twelve months at $6,000.';
    const open = run('spend', 'Maintenance agreement', T, { amount_cents: 600000 });
    expect(state(open)).not.toBe('confirmed');
    expect(confirmAll('spend', 'Maintenance agreement', T, { amount_cents: 600000 }).authority!.state).not.toBe('confirmed');
    const no = confirmAll('spend', 'Maintenance agreement', T, { amount_cents: 600000, factValues: { contract: { renewal_cancellable: 'no' } } });
    expect(who(no)).toBe('board'); expect(fact(no, 'contract', 'max')).toMatch(/^\$12,000/);
    const yes = confirmAll('spend', 'Maintenance agreement', T, { amount_cents: 600000, factValues: { contract: { renewal_cancellable: 'yes' } } });
    expect(who(yes)).toBe('management');
  });
});

describe('Failure 2: costs excluded from a not-to-exceed price', () => {
  test('$7,500 labor and materials, permit and inspection fees excluded and reimbursed separately → Needs review', () => {
    const p = confirmAll('spend', 'Pool repair', POOL, { amount_cents: 750000 });
    expect(state(p)).toBe('needs_review'); expect(who(p)).toBe('review');
    expect(fact(p, 'contract', 'excluded')).toMatch(/maximum unknown/);
    expect(gateTransition('open', p, { status: 'draft' }).ok).toBe(false);
  });
  test('a maximum entered for the excluded fees settles it: $7,900 → board', () => {
    const p = confirmAll('spend', 'Pool repair', POOL, { amount_cents: 750000, factValues: { contract: { excluded_max_cents: 40000 } } });
    expect(who(p)).toBe('board'); expect(state(p)).toBe('confirmed');
    expect(fact(p, 'contract', 'max')).toMatch(/^\$7,900/);
  });
  test('control: $7,500 including permit and inspection fees → management', () => {
    const p = confirmAll('spend', 'Pool repair', 'Authorize a pool repair contract with a not-to-exceed price of $7,500 including labor, materials, permits and inspection fees.', { amount_cents: 750000 });
    expect(who(p)).toBe('management'); expect(state(p)).toBe('confirmed');
  });
});

describe('Failure 3: dues as a dated timeline from the fiscal-year opening', () => {
  test('$2,500 → $2,575 → $2,650 proposed = 6% → members; the full timeline is shown', () => {
    // Before anyone confirms the timeline, the figures are a proposal: not settled, never confirmed.
    const p = run('dues_change', 'Dues', DUES_A);
    expect(state(p)).not.toBe('confirmed');
    const g = p.facts!.find((x) => x.kind === 'dues')!;
    expect(g.timeline!.map((s) => s.cents)).toEqual([250000, 257500, 265000]);
    expect(g.timeline![2].proposed).toBe(true);
    expect(fact(p, 'dues', 'pct')).toBe('6%');
    expect(p.proposals!.find((q) => q.kind === 'dues_series')!.message).toMatch(/\$2,650 from July.*proposed/);
    const c = confirmAll('dues_change', 'Dues', DUES_A);
    expect(state(c)).toBe('confirmed'); expect(who(c)).toBe('members');
    expect(c.proposals!.every((q) => q.confirmed)).toBe(true);
  });
  test('$3,000 → $3,060 → $3,240 on October 1 = 8% → members', () => {
    const p = confirmAll('dues_change', 'Dues', DUES_B);
    expect(fact(p, 'dues', 'pct')).toBe('8%'); expect(who(p)).toBe('members'); expect(state(p)).toBe('confirmed');
  });
  test('the same timeline ending at $2,750 = 10%', () => {
    const p = confirmAll('dues_change', 'Dues', DUES_A.replace('$2,650', '$2,750'));
    expect(fact(p, 'dues', 'pct')).toBe('10%'); expect(who(p)).toBe('members');
  });
  test('an incomplete timeline (no opening amount) is never offered for confirmation', () => {
    const T = 'Regular Membership annual dues increased to $2,575 in January. Set them at $2,650 effective July 1, 2027.';
    const p = confirmAll('dues_change', 'Dues', T);
    expect((p.proposals ?? []).some((q) => q.kind === 'dues_series')).toBe(false);
    expect(state(p)).not.toBe('confirmed');
  });
});

describe('Failure 4: fees added to the principal', () => {
  test('$99,500 draw + $1,000 fee financed → $100,500 peak → outside the operating-line exception, before Classify', () => {
    const p = run('borrowing', 'Operating line', DRAW, { amount_cents: 9950000 });
    expect(who(p)).toBe('members');
    expect(fact(p, 'borrowing', 'peak')).toBe('$100,500');
    // Round 10: the fees are an explicit selection; the wording's figure is shown with it.
    expect(fact(p, 'borrowing', 'fees')).toMatch(/^Not selected yet: the motion adds \$1,000 to the principal/);
    expect(fact(run('borrowing', 'Operating line', DRAW, { amount_cents: 9950000, borrowing: { fees: 'financed' } }), 'borrowing', 'fees')).toMatch(/^\$1,000 added to the principal/);
  });
  test('control: the same fee paid separately leaves $99,500 within the exception', () => {
    const p = run('borrowing', 'Operating line', DRAW.replace('add a $1,000 arrangement fee to the loan principal when the draw is made; it will not be paid separately', 'charge a $1,000 arrangement fee, paid separately from operating cash'), { amount_cents: 9950000 });
    expect(who(p)).not.toBe('members');
    expect(fact(p, 'borrowing', 'peak')).toBe('$99,500');
  });
});

describe('Failure 5: discipline by reference; a credential replacement is not discipline', () => {
  test('deny court reservations and pool entry to the households named in a report → restricted discipline, before Classify', () => {
    const p = run('general', 'Conduct', CONDUCT);
    expect(p.restricted).toBe(true);
    expect(fact(p, 'discipline', 'parties')).toMatch(/households named in the attached conduct report/);
    expect(fact(p, 'discipline', 'privileges')).toMatch(/court reservations/);
    expect(fact(p, 'discipline', 'duration')).toMatch(/thirty days/i);
    // A recorded legal review is required: never "Authority confirmed" before it, even with every fact confirmed.
    const c = confirmAll('general', 'Conduct', CONDUCT);
    expect(state(c)).toBe('needs_review');
    expect(gateTransition('open', c, { status: 'draft', restricted: true }).ok).toBe(false);
  });
  test('replacing a lost credential with privileges unchanged is not discipline', () => {
    const p = confirmAll('general', 'Gate credential', CREDENTIAL);
    expect(p.restricted).toBe(false);
    expect((p.facts ?? []).some((g) => g.kind === 'discipline')).toBe(false);
    expect(who(p)).toBe('board');
  });
  test('control: closing the pool to everyone for resurfacing is not discipline', () => {
    const p = run('general', 'Pool closure', 'Close the pool to all members for resurfacing from March 1 to March 14, 2027.');
    expect(p.restricted).toBe(false);
  });
});

describe('Failure 6: the voting unit (bylaws §5.5)', () => {
  test('a separate ballot per adult → Needs review citing Section 5.5, asking whether ballots count independently, before Classify', () => {
    const p = run('general', 'Ballots', BALLOTS);
    expect(who(p)).toBe('members_maybe');
    expect(decisionOf(p).reason).toMatch(/Section 5\.5/);
    expect(decisionOf(p).reason).toMatch(/Does each ballot count as its own vote\?/);
    expect(state(p)).toBe('needs_review');
    expect(fact(p, 'election', 'unit')).toMatch(/One vote per Regular Membership/);
    expect(gateTransition('open', confirmAll('general', 'Ballots', BALLOTS), { status: 'draft' }).ok).toBe(false);
  });
  test('answered “yes, each ballot counts”: a voting-rights change only the members approve', () => {
    const p = run('general', 'Ballots', BALLOTS, { factValues: { election: { independent: 'yes' } } });
    expect(who(p)).toBe('members');
  });
  test('the wording itself says each ballot counts separately → members', () => {
    expect(who(run('general', 'Ballots', `${BALLOTS} Each ballot will be counted separately.`))).toBe('members');
  });
});

describe('Failure 7: an unavoidable lease term', () => {
  test('four years + two automatic years the club can’t end = six unavoidable years → members, before Classify', () => {
    const p = run('general', 'Pro shop lease', LEASE);
    expect(who(p)).toBe('members');
    expect(fact(p, 'lease', 'unavoidable')).toBe('6 years');
  });
  test('control: a direct six-year lease → members', () => {
    expect(who(run('general', 'Pro shop lease', 'Grant the operator exclusive possession of the club’s pro shop under a six-year lease.'))).toBe('members');
  });
  test('an automatic continuation whose termination right is unstated is asked, and the answer decides', () => {
    const T = 'Grant the operator exclusive possession of the club’s pro shop under a lease for an initial term of four years. It automatically continues for another two years.';
    const p = confirmAll('general', 'Pro shop lease', T);
    expect(state(p)).not.toBe('confirmed');
    expect(who(run('general', 'Pro shop lease', T, { factValues: { lease: { club_can_terminate: 'no' } } }))).toBe('members');
  });
});

/* ------------------------------------------------------------------------------------------------ */
/* Section 3: what passed before must keep passing, now through facts and the three states. */

type Case = [id: string, cat: Category, title: string, body: string, x: X, decider: string | RegExp, confirmed: boolean];
const OL = { existing_line: 'yes', ordinary: 'yes' };
const SECTION3: Case[] = [
  ['S1 repeated 4% in title and wording counted once', 'dues_change', '4% dues increase', 'Increase Regular Membership dues by 4% effective January 1, 2027.', { dues_pct: 4 }, 'board', true],
  ['S2 6% title vs 4% wording', 'dues_change', '6% dues increase', 'Increase Regular Membership dues by 4% effective January 1, 2027.', { dues_pct: 4 }, /review|members_maybe/, false],
  ['S3 4% then 1% = 5.04%', 'dues_change', 'Dues', 'Increase Regular Membership dues 4% on January 1, 2027 and 1% on July 1, 2027.', {}, 'members', true],
  ['S4 four then zero point nine percent = 4.936%', 'dues_change', 'Dues', 'Increase Regular Membership dues by four percent on January 1, 2027 and by zero point nine percent on July 1, 2027.', {}, 'board', true],
  ['S5 five point five percent', 'dues_change', '2027 annual dues', 'Increase Regular Membership annual dues by five point five percent in fiscal 2027.', {}, 'members', true],
  ['S6 five and one-half percent', 'dues_change', '2027 annual dues', 'Increase Regular Membership annual dues by five and one-half percent in fiscal 2027.', {}, 'members', true],
  ['S7 five-point-five percent', 'dues_change', '2027 annual dues', 'Increase Regular Membership annual dues by five-point-five percent in fiscal 2027.', {}, 'members', true],
  ['S8 five point percent is blocked', 'dues_change', 'Dues', 'Increase annual dues by five point percent for 2027.', {}, /review/, false],
  ['S9 3% twice = 6.09%', 'dues_change', 'Dues', 'Increase dues 3% on January 1, 2027 and a further 3% on July 1, 2027.', { dues_pct: 3 }, 'members', true],
  ['S10 4% in separate fiscal years kept apart', 'dues_change', 'Dues', 'Increase Regular Membership dues 4% on January 1, 2027 and 4% on January 1, 2028.', {}, 'board', true],
  ['S11 $6,000 plus uncapped materials', 'spend', 'Contract', 'Authorize the GM to sign a $6,000 contract for resurfacing, plus materials.', { amount_cents: 600000 }, 'review', false],
  ['S12 all-inclusive $6,000', 'spend', 'Contract', 'Authorize the GM to sign an all-inclusive $6,000 contract for resurfacing, covering labor, materials, permits and disposal.', { amount_cents: 600000 }, 'management', true],
  ['S13 all-inclusive $9,000', 'spend', 'Contract', 'Authorize an all-inclusive $9,000 contract for resurfacing, covering labor, materials, permits and disposal.', { amount_cents: 900000 }, 'board', true],
  ['S14 four reels at $2,000 each = $8,000', 'spend', 'Pool lane reels', 'Buy four pool lane reels at $2,000 each.', { amount_cents: 800000 }, 'board', true],
  ['S15 five reels at $2,000 each = $10,000', 'spend', 'Pool lane reels', 'Buy five pool lane reels at $2,000 each.', { amount_cents: 1000000 }, 'board', true],
  ['S16 $90,000 draw, twenty thousand outstanding in words', 'borrowing', 'Operating line', 'Draw $90,000 on our existing operating line of credit for ordinary payroll. Twenty thousand dollars is already outstanding.', { amount_cents: 9000000, borrowing: OL }, 'members', true],
  ['S17 $0 entered against an existing balance', 'borrowing', 'Operating line', 'Draw $90,000 on our existing operating line of credit for ordinary payroll. Twenty thousand dollars is already outstanding.', { amount_cents: 9000000, borrowing: { ...OL, outstanding_cents: 0 } }, 'review', false],
  ['S18 administrative hold', 'general', 'Administrative hold', 'Place Membership 123 on administrative hold immediately: disable its gate credentials and suspend all court bookings and pool access until the board completes its conduct review next quarter. No expulsion is proposed.', {}, /board|review/, false],
  ['S19 member access sanction', 'general', 'Access sanction', 'Suspend the Smith family’s court and pool access for sixty days for repeated guest-policy violations.', {}, /board|review/, false],
  ['S20 director-owned $6,000 vendor', 'spend', 'Vendor', 'Authorize a $6,000 contract with Rivera Landscaping, a company owned by director Pat Rivera, for hedge trimming.', { amount_cents: 600000 }, /board|review/, false],
  ['S21 $9,000 mower less a separate $2,000 sale = gross $9,000', 'spend', 'Mower', 'Buy a new mower for $9,000. Separately, sell the old mower for $2,000.', { amount_cents: 900000 }, 'board', true],
  ['S22 delegated $6,000 purchase', 'spend', 'Ball machine', 'Authorize the GM to buy a ball machine for $6,000.', { amount_cents: 600000 }, 'management', true],
];

describe('section 3 cases, through the facts and the three states', () => {
  test.each(SECTION3)('%s', (_id, cat, title, body, x, decider, confirmable) => {
    const before = run(cat, title, body, x);
    invariant(before);
    const after = confirmAll(cat, title, body, x);
    invariant(after);
    if (typeof decider === 'string') expect(who(after)).toBe(decider); else expect(who(after)).toMatch(decider);
    if (confirmable) expect(state(after)).toBe('confirmed'); else expect(state(after)).not.toBe('confirmed');
  });
  test('restricted discipline and the interested director are never confirmed without the required review or recusal', () => {
    expect(run('general', 'Access sanction', 'Suspend the Smith family’s court and pool access for sixty days for repeated guest-policy violations.').restricted).toBe(true);
    const v = run('spend', 'Vendor', 'Authorize a $6,000 contract with Rivera Landscaping, a company owned by director Pat Rivera, for hedge trimming.', { amount_cents: 600000 });
    expect(v.facts!.some((g) => g.kind === 'interest')).toBe(true);
    expect(fact(v, 'interest', 'director')).toMatch(/Pat Rivera/);
  });
  test('five reels: a confirmation of four reels doesn’t carry to the five-reel wording', () => {
    const four = confirmAll('spend', 'Pool lane reels', 'Buy four pool lane reels at $2,000 each.', { amount_cents: 800000 });
    const five = run('spend', 'Pool lane reels', 'Buy five pool lane reels at $2,000 each.', { amount_cents: 1000000 }, { factConfirmations: confirmAllFacts(four) });
    expect(state(five)).not.toBe('confirmed');
  });
});

/* ------------------------------------------------------------------------------------------------ */

describe('the invariant across every failure, variant and control', () => {
  const ALL: [Category, string, string, X][] = [
    ['spend', 'Maintenance agreement', RENEW, { amount_cents: 600000 }],
    ['spend', 'Maintenance agreement', RENEW, { amount_cents: 1200000 }],
    ['spend', 'Maintenance agreement', RENEW, { amount_cents: 600000, aiNumbers: { amount_cents: 900000 } }],
    ['spend', 'Maintenance agreement', OPTIONAL, { amount_cents: 600000 }],
    ['spend', 'Pool repair', POOL, { amount_cents: 750000 }],
    ['spend', 'Pool repair', POOL, { amount_cents: 750000, aiNumbers: { amount_cents: 750000 } }],
    ['dues_change', 'Dues', DUES_A, {}],
    ['dues_change', 'Dues', DUES_A, { aiNumbers: { dues_pct: 3 } }],
    ['dues_change', 'Dues', DUES_B, {}],
    ['borrowing', 'Operating line', DRAW, { amount_cents: 9950000 }],
    ['general', 'Conduct', CONDUCT, {}],
    ['general', 'Gate credential', CREDENTIAL, {}],
    ['general', 'Ballots', BALLOTS, {}],
    ['general', 'Pro shop lease', LEASE, {}],
  ];
  test.each(ALL)('%s / %s', (cat, title, body, x) => {
    invariant(run(cat, title, body, x));
    invariant(confirmAll(cat, title, body, x));
  });
  test('Classify reading a different dues percent: Needs review, never confirmed', () => {
    const p = confirmAll('dues_change', 'Dues', DUES_A, { aiNumbers: { dues_pct: 3 } });
    expect(state(p)).toBe('needs_review');
  });
});

/* ------------------------------------------------------------------------------------------------ */

describe('the server-side gate requires "Authority confirmed"', () => {
  const CTX: MotionContext = { inOffice: 9, interested: 0, state: 'CA', entity_form: 'ca_mutual_benefit', directorNames: ['Pat Rivera', 'Riley Chen'] };
  const m = { method: 'roll_call', category: 'spend' as Category, title: 'Maintenance agreement', body: RENEW, amount_cents: 600000 };
  const server = (params: any) => runPreflight(preflightInputFromMotion({ ...m, params }, CTX), RULES);
  test('“Likely decision maker” refuses to open; the confirmed facts open it; a wording change lapses them', () => {
    const p = server({});
    expect(p.authority!.label).toBe('Likely decision maker: Board');
    expect(gateTransition('open', p, { status: 'draft' }).ok).toBe(false);
    // Round 10: the initial screen is answered (stamped with the wording) before the facts can be confirmed.
    const fact_values = { screen: { ...acceptScreenSuggestions(p), for: factBasis(subjectOf(m.title, m.body)) } };
    expect(gateTransition('open', server({ fact_values, facts: confirmAllFacts(p) }), { status: 'draft' }).ok).toBe(false);
    const facts = confirmAllFacts(server({ fact_values }));
    expect(gateTransition('open', server({ fact_values, facts }), { status: 'draft' }).ok).toBe(true);
    const changed = runPreflight(preflightInputFromMotion({ ...m, body: RENEW.replace('at $6,000,', 'at $7,000,'), params: { fact_values, facts } }, CTX), RULES);
    expect(changed.authority!.state).not.toBe('confirmed');
    expect(gateTransition('open', changed, { status: 'draft' }).ok).toBe(false);
  });
  test('values people entered are read from the motion (params.fact_values)', () => {
    const pool = (params: any) => runPreflight(preflightInputFromMotion({ ...m, title: 'Pool repair', body: POOL, amount_cents: 750000, params }, CTX), RULES);
    // Round 9: stored values count only when stamped with the motion's current wording (facts.ts factBasis).
    const fv0 = { contract: { excluded_max_cents: 40000, for: factBasis(subjectOf('Pool repair', POOL)) } };
    const fv = { ...fv0, screen: { ...acceptScreenSuggestions(pool({ fact_values: fv0 })), for: factBasis(subjectOf('Pool repair', POOL)) } };
    const p = pool({ fact_values: fv });
    expect(decisionOf(p).decider).toBe('board');
    expect(gateTransition('open', pool({ fact_values: fv, facts: confirmAllFacts(p) }), { status: 'draft' }).ok).toBe(true);
  });
});

describe('Round 8 follow-up: money filed under another kind still gets its contract facts', () => {
  const body = 'Approve a maintenance agreement costing $6,000 for the initial twelve months. It automatically renews for another twelve months at $6,000, and the club waives its right to cancel that first renewal. The GM may sign.';
  test('General board business with a $12,000 unavoidable commitment is not confirmed until the facts are', () => {
    const p = run('general' as Category, 'Maintenance agreement', body);
    invariant(p);
    expect(state(p)).not.toBe('confirmed');
    expect(p.facts?.some((g) => g.kind === 'contract')).toBe(true);
    expect(fact(p, 'contract', 'max')).toMatch(/12,000/);
    const c = confirmAll('general' as Category, 'Maintenance agreement', body);
    invariant(c);
    expect(who(c)).toBe('board');
  });
  test('General business with no club money gets no contract facts', () => {
    const p = run('general' as Category, 'Holiday hours', 'Close the clubhouse on December 25 and January 1.');
    expect(p.facts?.some((g) => g.kind === 'contract') ?? false).toBe(false);
  });
});

import { describe, expect, test } from 'vitest';
import { decisionOf, runPreflight, transitionBlockers, PROPOSAL_HEADLINE, type Category, type Preflight } from './preflight';
import { gateTransition, preflightInputFromMotion, type MotionContext, type Transition } from './gate';
import { figureProposals, unplacedFigures } from './numbers';
import { motionSubject } from './elements';
import { explainBoardThreshold, yesVotesText } from './rules';
import { briefForExport, decisionsForExport, MONEY_NOTE, withDollars, EXPORT_SCHEMA_VERSION } from './exportRecord';
import { decisionProvenance, HISTORICAL_LABEL } from './provenance';
import { DEMO_RULES } from './demo/oakValleyRules';
import { confirmAllFacts } from './facts';
import { screenFactValues } from './screen';

/**
 * Round 7, section 4 and 6: the remaining trust items.
 *  1. The same resolved interpretation at every transition: each step a motion can take is attempted with
 *     every kind of unresolved fact, on a preflight recomputed from the motion as stored.
 *  2. Export money units. 3. Historical provenance. 4. The parser proposes readings for one-click
 *     confirmation. 5. The self-interest threshold names the votes that count.
 */
const RULES = [...DEMO_RULES, { key: 'delegated_spend', label: 'GM spending authority', route: 'delegated' as const, status: 'verified' as const, params: { limit_cents: 750000 }, section_ref: 'Board resolution (demo)', quote: null }];
const CTX: MotionContext = { inOffice: 9, interested: 0, state: 'CA', entity_form: 'ca_mutual_benefit', directorNames: ['Pat Rivera', 'Riley Chen'] };
type Stored = { category: Category; title: string; body: string; amount_cents?: number | null; params?: any; method?: string; restricted?: boolean; status?: string };
/** The preflight the server computes for a motion as stored (motions.ts preflightFor = runPreflight(preflightInputFromMotion)). */
const serverPf = (m: Stored): Preflight => runPreflight(preflightInputFromMotion({ method: 'roll_call', amount_cents: null, params: {}, ...m }, CTX), RULES as any);

const DUES_BODY = 'Raise annual dues by 4% and charge every Regular Membership a $337 one-time court improvement fee.';
const overrideKey = serverPf({ category: 'dues_change', title: '2027 dues and courts', body: DUES_BODY, amount_cents: 33700, params: { dues_pct: 4 } }).elements!.find((e) => e.key === 'assessment')!.evidenceKey;

/** One motion per kind of unresolved fact the review names. */
const UNRESOLVED: Record<string, Stored> = {
  'Needs review (a figure nothing could place)': { category: 'dues_change', title: 'Dues', body: 'Increase annual dues by five point percent for 2027.' },
  'an unaccepted proposer override': { category: 'dues_change', title: '2027 dues and courts', body: DUES_BODY, amount_cents: 33700, params: { dues_pct: 4, elements: { assessment: { answer: 'no', evidence: overrideKey, reason: 'It is a fee for a court-booking service members choose to use.', basis: motionSubject('2027 dues and courts', DUES_BODY) } } } },
  'a discrepancy between the wording and a field': { category: 'dues_change', title: '2027 annual dues', body: 'Increase Regular Membership annual dues by five point five percent in fiscal 2027.', params: { dues_pct: 5 } },
  'an uncapped commitment': { category: 'spend', title: 'Repairs plus materials', body: 'Authorize the GM to sign a $6,000 pool repair agreement, plus reimbursement of all materials at cost.', amount_cents: 600000 },
  'unresolved figures (a reading not yet confirmed)': { category: 'spend', title: 'Pool lane reels', body: 'Buy four pool lane reels at $2,000 each.' },
  'a material element not yet confirmed': { category: 'dues_change', title: '2027 dues and courts', body: DUES_BODY, amount_cents: 33700, params: { dues_pct: 4 } },
  'discipline not restricted': { category: 'general', title: 'Administrative hold', body: 'Place Membership 123 on administrative hold immediately: disable its gate credentials and suspend all court bookings and pool access until the board completes its conduct review next quarter.', restricted: false },
};
const REFUSED: Transition[] = ['open', 'consent', 'ballot', 'record_room', 'record_floor', 'close'];

describe('1. the same resolved interpretation at every transition', () => {
  for (const [what, m] of Object.entries(UNRESOLVED)) {
    describe(what, () => {
      const pf = serverPf(m);
      const motion = { status: 'draft', restricted: m.restricted ?? false };
      test('there is something unresolved, and it is named', () => {
        const b = transitionBlockers(pf, motion);
        expect(b.length).toBeGreaterThan(0);
        expect(b.every((x) => typeof x === 'string' && x.length > 10)).toBe(true);
      });
      for (const t of REFUSED) test(`${t}: refused`, () => {
        const g = gateTransition(t, pf, { ...motion, status: t === 'open' ? 'draft' : 'open' });
        expect(g.ok).toBe(false);
        expect(g.outcome).toBe('refuse');
        expect(g.message).toMatch(/^Resolve this before /);
      });
      test('save: kept as a draft only', () => expect(gateTransition('save', pf, motion)).toMatchObject({ ok: true, outcome: 'draft_only' }));
      test('amend on an open motion: voting paused, back to draft', () => expect(gateTransition('amend', pf, { ...motion, status: 'open' })).toMatchObject({ outcome: 'pause' }));
      test('amend on a draft: stays a draft', () => expect(gateTransition('amend', pf, motion).outcome).toBe('draft_only'));
      test('connector: reported as not settled, with the reasons', () => {
        const g = gateTransition('connector', pf, motion);
        expect(g).toMatchObject({ ok: false, outcome: 'report' });
        expect(g.blockers.length).toBeGreaterThan(0);
      });
    });
  }

  test('discipline restricted to executive session is no longer blocked for that reason', () => {
    const m = UNRESOLVED['discipline not restricted'];
    const pf = serverPf(m);
    expect(transitionBlockers(pf, { restricted: false }).some((x) => /executive session/.test(x))).toBe(true);
    expect(transitionBlockers(pf, { restricted: true }).some((x) => /must be restricted to executive session/.test(x))).toBe(false);
  });

  test('once resolved, every transition proceeds: the override accepted by an officer', () => {
    const m = UNRESOLVED['an unaccepted proposer override'];
    const accepted0: Stored = { ...m, params: { ...m.params, elements: { assessment: { ...m.params.elements.assessment, accepted_by: 'Casey Brooks' } } } };
    // Round 8: and a person confirmed the material facts as shown (the gate requires "Authority confirmed").
    // Round 10: and answered the initial screen.
    const screened: Stored = { ...accepted0, params: { ...accepted0.params, fact_values: screenFactValues(serverPf(accepted0), motionSubject(accepted0.title, accepted0.body)) } };
    const accepted: Stored = { ...screened, params: { ...screened.params, facts: confirmAllFacts(serverPf(screened)) } };
    const pf = serverPf(accepted);
    expect(pf.authority?.state).toBe('confirmed');
    for (const t of [...REFUSED, 'save', 'amend', 'connector'] as Transition[]) expect(gateTransition(t, pf, { status: 'open', restricted: false }), t).toMatchObject({ ok: true, outcome: 'proceed' });
  });

  test('a clean motion proceeds everywhere', () => {
    const pf = serverPf({ category: 'spend', title: 'Pool chemicals', body: 'Buy pool chemicals from Pool Supply Co. for $6,000.', amount_cents: 600000 });
    expect(transitionBlockers(pf, { restricted: false })).toEqual([]);
  });

  test('client state is never trusted: a forged preflight, status or stale AI reading in params changes nothing', () => {
    const m = UNRESOLVED['an uncapped commitment'];
    const forged = serverPf({ ...m, params: { preflight: { status: 'eligible', route: 'delegated' }, status: 'eligible', authority_clear: true, ai_elements: [], ai_for: 'some other wording', ai_numbers: { amount_cents: 100 } } });
    expect(forged.status).not.toBe('eligible');
    expect(gateTransition('open', forged, { status: 'draft', restricted: false }).ok).toBe(false);
  });

  test('a figure confirmation counts only for the wording it was made on, and only once a person confirms it', () => {
    const m = UNRESOLVED['unresolved figures (a reading not yet confirmed)'];
    const subject = motionSubject(m.title, m.body);
    const [p] = figureProposals(subject);
    // Confirmed for other wording (the motion was edited since): still unresolved.
    const stale = serverPf({ ...m, params: { figures: { [p.key]: { basis: 'Pool lane reels. Buy three pool lane reels at $2,000 each.', by: 'Riley Chen', at: '2026-12-12T17:00:00Z' } } } });
    expect(gateTransition('open', stale, { status: 'draft' }).ok).toBe(false);
    // A made-up key for a reading the wording doesn't support is dropped.
    const madeUp = serverPf({ ...m, params: { figures: { 'each_total:anything': { basis: subject } } } });
    expect(gateTransition('open', madeUp, { status: 'draft' }).ok).toBe(false);
    const figs0 = { figures: { [p.key]: { basis: subject, by: 'Riley Chen', at: '2026-12-12T17:00:00Z' } } };
    const figs = { ...figs0, fact_values: screenFactValues(serverPf({ ...m, params: figs0 }), subject) };
    const ok = serverPf({ ...m, params: { ...figs, facts: confirmAllFacts(serverPf({ ...m, params: figs })) } });
    expect(gateTransition('open', ok, { status: 'draft' }).ok).toBe(true);
  });
});

describe('4. the parser proposes, not just blocks', () => {
  const pf = (category: Category, title: string, body: string, extra: Record<string, unknown> = {}) =>
    runPreflight({ category, method: 'roll_call', inOffice: 9, state: 'CA', entity_form: 'ca_mutual_benefit', subject: motionSubject(title, body), title, ...extra } as any, RULES as any);
  const confirm = (title: string, body: string) => Object.fromEntries(figureProposals(motionSubject(title, body)).map((p) => [p.key, { basis: motionSubject(title, body), by: 'Riley Chen', at: '2026-12-12T17:00:00Z' }]));

  test('“Four pool lane reels at $2,000 each” → “Total: 4 × $2,000 = $8,000. Confirm.”', () => {
    const [p] = figureProposals('Pool lane reels. Four pool lane reels at $2,000 each');
    expect(p.message).toBe('Total: 4 × $2,000 = $8,000. Confirm.');
    expect(p.total_cents).toBe(800000);
    const before = pf('spend', 'Pool lane reels', 'Four pool lane reels at $2,000 each');
    expect(decisionOf(before)).toMatchObject({ decider: 'review', headline: PROPOSAL_HEADLINE });
    expect(before.proposals![0]).toMatchObject({ confirmed: false, message: 'Total: 4 × $2,000 = $8,000. Confirm.' });
  });
  test('confirmed, the total feeds authority: $8,000 is over the $7,500 delegated limit → the board', () => {
    const after = pf('spend', 'Pool lane reels', 'Four pool lane reels at $2,000 each', { figures: confirm('Pool lane reels', 'Four pool lane reels at $2,000 each') });
    expect(after.proposals![0]).toMatchObject({ confirmed: true, by: 'Riley Chen', at: '2026-12-12T17:00:00Z' });
    expect(decisionOf(after).decider).toBe('board');
    expect(after.status).toBe('eligible');
    expect(after.steps.join(' ')).toContain('Total: 4 × $2,000 = $8,000 (confirmed by Riley Chen, 2026-12-12).');
    const three = pf('spend', 'Pool lane reels', 'Buy three pool lane reels at $2,000 each.', { figures: confirm('Pool lane reels', 'Buy three pool lane reels at $2,000 each.') });
    expect(decisionOf(three).decider).toBe('management');
  });
  // Round 8: the proposal states the FULL dated timeline, through the proposed final amount (was “Starting dues
  // $2,500, final $2,650, cumulative annual increase 6%”, which hid the levels between and which one is proposed).
  test('the dues history → the full dated timeline, the proposed final amount and the cumulative 6%', () => {
    const title = 'Dues in dollars';
    const body = 'Regular dues are $2,500 at fiscal-year start, $2,575 in January and $2,650 in July.';
    const [p] = figureProposals(motionSubject(title, body));
    expect(p.message).toBe('Dues timeline: $2,500 at the fiscal-year start; $2,575 from January (3% above the opening); $2,650 from July, proposed (6% above the opening). Cumulative increase from the fiscal-year opening to the proposed amount: 6%. Confirm these figures.');
    expect(p.dues_pct).toBe(6);
    const before = pf('dues_change', title, body);
    expect(decisionOf(before).decider).toBe('review');
    const after = pf('dues_change', title, body, { figures: confirm(title, body) });
    expect(decisionOf(after).decider).toBe('members'); // 6% > the 5% the board may approve alone
    expect(after.status).toBe('eligible');
    const wrongField = pf('dues_change', title, body, { figures: confirm(title, body), dues_pct: 4 });
    expect(decisionOf(wrongField).decider).toBe('review');
  });
  test('a series with no starting level isn’t proposed: never guess the base', () => {
    expect(figureProposals('Dues. Set Regular dues at $2,575 in January and $2,650 in July.')).toEqual([]);
  });
  test('a title with no figures is never an unreadable figure', () => {
    for (const t of ['Dues in dollars. Regular dues are $2,500 at fiscal-year start, $2,575 in January and $2,650 in July.', 'Fees in percent. Raise the lesson rate 5%.', 'Budget in dollars and percent. Adopt the 2027 budget as presented.']) {
      expect(unplacedFigures(t).filter((d) => d.key === 'unplaced_words'), t).toEqual([]);
    }
    expect(unplacedFigures('Increase dues by several percent.').map((d) => d.key)).toContain('unplaced_words');
  });
});

describe('5. the self-interest threshold names the votes that count', () => {
  test('“5 yes votes from directors without a material financial interest”', () => {
    const t = { kind: 'majority_in_office_excluding_interested' } as const;
    expect(yesVotesText(t, 5)).toBe('5 yes votes from directors without a material financial interest');
    expect(yesVotesText({ kind: 'majority_present' }, 5)).toBe('5 yes votes');
    const ex = explainBoardThreshold(t, { kind: 'fraction_in_office', num: 1, den: 2, min: 2 }, 9);
    expect(ex.needed).toBe('5 yes votes from directors without a material financial interest (a majority of all 9 directors in office), however many attend.');
    expect(ex.eligible).toMatch(/material financial interest .* never count toward approval/);
  });
  test('the director’s-own-transaction motion says so on its vote', () => {
    const p = runPreflight({ category: 'self_dealing', method: 'roll_call', inOffice: 9, interested: 1, state: 'CA', entity_form: 'ca_mutual_benefit', subject: 'Supplier. Buy pool chemicals for $6,000 from Chen Supply, owned by director Riley Chen.' } as any, RULES as any);
    expect(p.votes![0].explain.needed).toContain('5 yes votes from directors without a material financial interest');
  });
});

describe('2. export money units', () => {
  test('every *_cents field gets a *_dollars twin, at any depth; nothing is renamed or removed', () => {
    const out = withDollars([{ amount_cents: 20800000, params: { budget_cents: 27700000 }, other: 5 }]);
    expect(out[0]).toMatchObject({ amount_cents: 20800000, amount_dollars: 208000, params: { budget_cents: 27700000, budget_dollars: 277000 }, other: 5 });
  });
  test('a Treasurer’s Brief’s money metrics are explicit: value_cents / value_dollars, budget, prior', () => {
    const b = briefForExport({
      id: 'b', metrics: { operating_result: { id: 'operating_result', unit: 'USD', value: 20800000, budget: 27700000, prior: 26100000 }, cash_days: { id: 'cash_days', unit: 'days', value: 41 } },
      insights: [{ id: 'op_result', metric_id: 'operating_result', value: 20800000 }, { id: 'liquidity', metric_id: 'cash_days', value: 41 }, { id: 'reserve_short', metric_id: 'reserve_projection', value: 2031 }],
    });
    expect(b.metrics.operating_result).toEqual({ id: 'operating_result', unit: 'USD', value_cents: 20800000, value_dollars: 208000, budget_cents: 27700000, budget_dollars: 277000, prior_cents: 26100000, prior_dollars: 261000 });
    expect(b.metrics.operating_result.value).toBeUndefined();
    expect(b.metrics.cash_days.value).toBe(41);
    expect(b.insights[0]).toMatchObject({ value_cents: 20800000, value_dollars: 208000 });
    expect(b.insights[0].value).toBeUndefined();
    expect(b.insights[1]).toMatchObject({ value: 41, value_unit: 'days' });
    expect(b.insights[2]).toMatchObject({ value: 2031, value_unit: 'year' });
  });
  test('the manifest note documents the scale', () => {
    expect(MONEY_NOTE).toMatch(/US cents in a field whose name ends in _cents/);
    expect(MONEY_NOTE).toMatch(/_dollars/);
    expect(EXPORT_SCHEMA_VERSION).toBe('2026-12-12.2');
  });
});

describe('3. historical provenance', () => {
  test('a decision with no motion, minutes or excerpt is labeled, everywhere in the same words', () => {
    expect(HISTORICAL_LABEL).toBe('Historical entry — original record not attached');
    expect(decisionProvenance({ title: 'Guest fee' })).toMatchObject({ kind: 'historical_unattached', historical: true, label: HISTORICAL_LABEL });
    expect(decisionProvenance({ minutes_id: 'm1' }).historical).toBe(false);
    expect(decisionProvenance({ motion_id: 'x' }).kind).toBe('motion');
    expect(decisionProvenance({ source_excerpt: 'The motion carried, 9 in favor.' }).kind).toBe('source_excerpt');
    expect(decisionProvenance({ source_excerpt: '   ' }).historical).toBe(true);
  });
  test('the export carries provenance on every decision', () => {
    const [a, b] = decisionsForExport([{ id: 'a', minutes_id: 'm' }, { id: 'b' }]);
    expect(a).toMatchObject({ provenance: 'minutes', original_record_attached: true });
    expect(b).toMatchObject({ provenance: 'historical_unattached', provenance_label: HISTORICAL_LABEL, original_record_attached: false });
  });
});

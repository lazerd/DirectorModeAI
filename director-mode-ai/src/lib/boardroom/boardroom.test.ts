import { describe, expect, test } from 'vitest';
import { evaluateVote } from './rules';
import { runPreflight } from './preflight';
import { fundingScenario, projectReserves, fullyFundedBalance, deferredCents, firstYearBelow } from './reserve';
import { computeMetrics, briefInsights, type Line } from './finance';
import { guessCategory } from './usfrc';
import { parseSections } from './sections';
import { verifyQuotes } from './quotes';
import { DEMO_RULES } from './demo/oakValleyRules';
import { OAK_VALLEY_BYLAWS } from './demo/oakValleyBylaws';

const T = (yes: number, no = 0, abstain = 0, recuse = 0) => ({ yes, no, abstain, recuse });

describe('voting engine (acceptance cases 19, 20, 18)', () => {
  test('#19 CA default: 9 in office, 6 present, 3Y 2N 1A fails, needs 4', () => {
    const r = evaluateVote({ method: 'roll_call', threshold: { kind: 'majority_present' }, quorum: { kind: 'fraction_in_office', num: 1, den: 2, min: 2 }, inOffice: 9, present: 6, tally: T(3, 2, 1), closed: true });
    expect(r.requiredYes).toBe(4);
    expect(r.outcome).toBe('failed');
  });
  test('4Y 2N passes; 3Y 0N 3A fails; 5Y 1A passes', () => {
    const base = { method: 'roll_call' as const, threshold: { kind: 'majority_present' as const }, quorum: { kind: 'fraction_in_office' as const, num: 1, den: 2, min: 2 }, inOffice: 9, present: 6, closed: true };
    expect(evaluateVote({ ...base, tally: T(4, 2) }).outcome).toBe('carried');
    expect(evaluateVote({ ...base, tally: T(3, 0, 3) }).outcome).toBe('failed');
    expect(evaluateVote({ ...base, tally: T(5, 0, 1) }).outcome).toBe('carried');
  });
  test('no quorum: 4 of 9 present with a 50% rule', () => {
    const r = evaluateVote({ method: 'roll_call', threshold: { kind: 'majority_present' }, quorum: { kind: 'fraction_in_office', num: 1, den: 2, min: 2 }, inOffice: 9, present: 4, tally: T(4), closed: true });
    expect(r.outcome).toBe('no_quorum');
  });
  test('#20 written consent: 8 of 9 is never unanimous; silence is not consent', () => {
    const open = evaluateVote({ method: 'written_consent', threshold: { kind: 'unanimous_in_office' }, quorum: { kind: 'none' }, inOffice: 9, present: null, tally: T(8), closed: false });
    expect(open.outcome).toBe('pending');
    const closed = evaluateVote({ method: 'written_consent', threshold: { kind: 'unanimous_in_office' }, quorum: { kind: 'none' }, inOffice: 9, present: null, tally: T(8), closed: true });
    expect(closed.outcome).toBe('failed');
    const one_no = evaluateVote({ method: 'written_consent', threshold: { kind: 'unanimous_in_office' }, quorum: { kind: 'none' }, inOffice: 9, present: null, tally: T(8, 1), closed: false });
    expect(one_no.outcome).toBe('failed');
    expect(evaluateVote({ method: 'written_consent', threshold: { kind: 'unanimous_in_office' }, quorum: { kind: 'none' }, inOffice: 9, present: null, tally: T(9), closed: false }).outcome).toBe('carried');
  });
  test('2/3 of the entire board counts the whole board, not who showed up', () => {
    const r = evaluateVote({ method: 'roll_call', threshold: { kind: 'fraction_in_office', num: 2, den: 3 }, quorum: { kind: 'fraction_in_office', num: 1, den: 2, min: 2 }, inOffice: 9, present: 7, tally: T(5, 2), closed: true });
    expect(r.requiredYes).toBe(6);
    expect(r.outcome).toBe('failed');
  });
});

describe('preflight against the demo club rules', () => {
  test('a 7% dues increase needs the members', () => {
    const p = runPreflight({ category: 'dues_change', dues_pct: 7, method: 'roll_call', inOffice: 9 }, DEMO_RULES);
    expect(p.route).toBe('multiple_steps');
    expect(p.steps.join(' ')).toMatch(/members/i);
  });
  test('a 4% dues increase is a board decision', () => {
    const p = runPreflight({ category: 'dues_change', dues_pct: 4, method: 'roll_call', inOffice: 9 }, DEMO_RULES);
    expect(p.route).toBe('board_meeting');
    expect(p.status).toBe('eligible');
  });
  test('bylaw amendment flags the two conflicting provisions and does not pick one', () => {
    const p = runPreflight({ category: 'bylaw_amendment', method: 'roll_call', inOffice: 9 }, DEMO_RULES);
    expect(p.status).toBe('conflicting_rules');
    expect(p.thresholdRule).toBeNull();
    expect(p.competing?.map((c) => c.thresholdText)).toEqual(['2/3 of the entire board', 'a majority of the directors in office']);
  });
  test('written consent always means unanimous', () => {
    const p = runPreflight({ category: 'spend', amount_cents: 12_000_000, method: 'written_consent', inOffice: 9 }, DEMO_RULES);
    expect(p.threshold).toMatch(/every director/);
    expect(p.route).toBe('written_consent');
  });
  test('assessment is a two-step board then members action', () => {
    const p = runPreflight({ category: 'assessment', amount_cents: 3_000_000, method: 'roll_call', inOffice: 9 }, DEMO_RULES);
    expect(p.route).toBe('multiple_steps');
  });
  test('secret ballot is refused for ordinary decisions', () => {
    const p = runPreflight({ category: 'general', method: 'secret_ballot', inOffice: 9 }, DEMO_RULES);
    expect(p.methodOk).toBe(false);
  });
});

describe('reserve + funding (acceptance cases 15, 16)', () => {
  test('#16 exact funding example', () => {
    const f = fundingScenario({ reserve_cents: 18_000_000, committed_cents: 4_000_000, quote_cents: 12_000_000, floor_cents: 5_000_000, units: 400, months: 12 });
    expect(f.cashAfterProject).toBe(2_000_000);
    expect(f.gap).toBe(3_000_000);
    expect(f.oneTimePerUnit).toBe(7_500);
    expect(f.monthlyPerUnit).toBe(625);
  });
  test('#15 zero denominator gives no per-member cost but keeps totals', () => {
    const f = fundingScenario({ reserve_cents: 18_000_000, committed_cents: 4_000_000, quote_cents: 12_000_000, floor_cents: 5_000_000, units: 0, months: 12 });
    expect(f.oneTimePerUnit).toBeNull();
    expect(f.gap).toBe(3_000_000);
    expect(f.state).toBe('review_required');
  });
  test('projection, FFB, deferred', () => {
    const cs = [
      { id: 'a', name: 'Courts 1-4 resurface', category: 'tennis', install_year: 2018, useful_life: 7, remaining_life_override: null, cost_cents: 6_000_000 },
      { id: 'b', name: 'Pool plaster', category: 'aquatics', install_year: 2015, useful_life: 15, remaining_life_override: null, cost_cents: 15_000_000 },
    ];
    expect(deferredCents(cs, 2026)).toBe(6_000_000);
    expect(fullyFundedBalance(cs, 2026)).toBe(6_000_000 + Math.round((15_000_000 * 11) / 15));
    const rows = projectReserves(cs, { reserve_cents: 5_000_000, committed_cents: 0, annual_contribution_cents: 1_000_000, floor_cents: 0, inflation_pct: 0, interest_pct: 0, member_units: 360 }, 2026, 5);
    expect(rows[0].spend).toBe(6_000_000);
    expect(firstYearBelow(rows, 1)).toBe(2026);
    expect(firstYearBelow(rows, 0)).toBe(2030);
  });
});

describe('finance metrics', () => {
  const L = (account: string, category: string, actual: number, budget: number | null = null, statement: 'pl' | 'bs' = 'pl'): Line => ({ account, statement, category, actual_cents: actual * 100, budget_cents: budget == null ? null : budget * 100, prior_cents: null });
  test('Alder Cove operating figures match the ChatGPT workbook', () => {
    const lines = [L('Dues', 'dues', 1_206_000, 1_200_000), L('Wages', 'payroll', 678_000, 648_000), L('Other', 'admin', 498_000, 492_000)];
    const { metrics } = computeMetrics(lines, { periodDays: 334, memberUnits: 400 });
    const op = metrics.find((m) => m.id === 'operating_result')!;
    expect(op.value).toBe(3_000_000);
    expect(op.budget).toBe(6_000_000);
    expect(metrics.find((m) => m.id === 'payroll_variance')!.value).toBe(3_000_000);
    const ins = briefInsights(metrics, { balanced: null, unmapped: 0 });
    expect(ins.some((i) => i.id === 'payroll_budget')).toBe(true);
  });
  test('missing is missing, not zero', () => {
    const { metrics } = computeMetrics([], { periodDays: 30, memberUnits: null });
    expect(metrics.find((m) => m.id === 'operating_margin')!.state).toBe('missing');
  });
  test('#13 unbalanced balance sheet holds back', () => {
    const lines = [L('Checking', 'cash_operating', 100_000, null, 'bs'), L('Loan', 'debt', 10_000, null, 'bs'), L('Equity', 'net_assets', 50_000, null, 'bs')];
    const r = computeMetrics(lines, { periodDays: 30, memberUnits: 360 });
    expect(r.balanced).toBe(false);
    expect(briefInsights(r.metrics, { balanced: r.balanced, unmapped: 0 })[0].id).toBe('tieout');
  });
  test('account guesses', () => {
    expect(guessCategory('Tennis Lesson Income', 'pl')).toBe('racquets_rev');
    expect(guessCategory('Payroll Taxes', 'pl')).toBe('payroll_burden');
    expect(guessCategory('Initiation Fees', 'pl')).toBe('initiation');
    expect(guessCategory('Accumulated Depreciation', 'bs')).toBe('accum_depreciation');
    expect(guessCategory('Pool Chemicals', 'pl')).toBe('aquatics_exp');
  });
});

describe('quotes are verbatim', () => {
  test('a quote not in the sources is rejected', () => {
    const src = [{ id: 's1', text: 'The act of a majority of the directors present shall be the act of the Board.' }];
    const r = verifyQuotes([{ source_id: 's1', quote: 'majority of the directors present' }, { source_id: 's1', quote: 'two-thirds of the board' }, { source_id: 'nope', quote: 'x' }], src);
    expect(r.ok.length).toBe(1);
    expect(r.rejected.length).toBe(2);
  });
  test('curly vs straight quotes and spacing still match', () => {
    const src = [{ id: 's', text: 'the Board’s  power to  act' }];
    expect(verifyQuotes([{ source_id: 's', quote: "the Board's power to act" }], src).ok.length).toBe(1);
  });
});

describe('demo club sample bylaws (fictional Oak Valley)', () => {
  const sections = parseSections(OAK_VALLEY_BYLAWS);
  test('parses into citable sections', () => {
    expect(sections.length).toBeGreaterThanOrEqual(40);
    expect(sections.length).toBeLessThanOrEqual(65);
    expect(sections.some((s) => s.ref === 'Article VI – Board of Directors › Section 6.10 Quorum')).toBe(true);
    expect(new Set(sections.map((s) => s.ref)).size).toBe(sections.length);
  });
  test('says it is a 501(c)(7) club and never names the real club it replaced', () => {
    expect(OAK_VALLEY_BYLAWS).toMatch(/501\(c\)\(7\)/);
    expect(OAK_VALLEY_BYLAWS).not.toMatch(/501\(c\)\(6\)|hollow|proprietary/i);
  });
  test('keeps both amendment provisions so the conflict check has something to find', () => {
    const amend = DEMO_RULES.filter((r) => r.key.startsWith('bylaw_amendment_') && r.route === 'board_meeting');
    expect(amend.map((r) => r.section_ref)).toEqual(expect.arrayContaining([expect.stringContaining('12.1'), expect.stringContaining('13.2')]));
  });
  test('every rule quote appears verbatim in the section it cites', () => {
    for (const r of DEMO_RULES) {
      const s = sections.find((x) => x.ref === r.section_ref);
      expect(s, r.key).toBeTruthy();
      const v = verifyQuotes([{ source_id: 'x', quote: r.quote! }], [{ id: 'x', text: s!.body }]);
      expect(v.ok.length, `${r.key}: ${r.quote}`).toBe(1);
    }
  });
});

describe('ARTICLE / Section n.n bylaws (most country clubs)', () => {
  const text = [
    'AMENDED AND RESTATED BYLAWS OF LAKESIDE COUNTRY CLUB', '', 'ARTICLE I', 'NAME AND PURPOSE', '',
    'Section 1.1 Name. The name of the corporation is Lakeside Country Club.', '',
    'ARTICLE III - BOARD OF DIRECTORS', '',
    'Section 3.2 Quorum. A majority of the directors then in office shall constitute a quorum.', '',
    'SECTION 3.3. ACTION WITHOUT MEETING. Any action may be taken without a meeting if all directors consent in writing.', '',
    '4.2 President. The President shall preside at all meetings of the Board.',
  ].join('\n');
  test('articles and numbered sections become citable refs', () => {
    const refs = parseSections(text).map((s) => s.ref);
    expect(refs).toContain('Article I – Name and Purpose › Section 1.1 Name');
    expect(refs).toContain('Article III – Board of Directors › Section 3.2 Quorum');
    expect(refs).toContain('Article III – Board of Directors › Section 3.3 Action Without Meeting');
    expect(refs).toContain('Article III – Board of Directors › Section 4.2 President');
  });
});

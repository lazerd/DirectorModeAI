import { describe, expect, test } from 'vitest';
import { decisionOf, runPreflight, OPEN_COMMITMENT_HEADLINE, type Category } from './preflight';
import { commitment, duesAnalysis } from './numbers';
import { figures } from './text';
import { disciplineInText } from './elements';
import { DEMO_RULES } from './demo/oakValleyRules';

/**
 * Round 7 review (live site). Each case is the reviewer's input or a direct variant of it:
 *  1. one dues increase stated twice (title + text, text restating itself, field + text) counts once;
 *  2. spelled-out decimals ("five point five percent", "zero point nine percent", "four and a half");
 *  3. discipline by effect ("administrative hold" disabling one member's gate, court and pool access);
 *  4. an uncapped part of a commitment ("plus reimbursement of materials") is never Management.
 */
const CA = { state: 'CA', entity_form: 'ca_mutual_benefit' };
const RULES = [...DEMO_RULES, { key: 'delegated_spend', label: 'GM spending authority', route: 'delegated' as const, status: 'verified' as const, params: { limit_cents: 750000 }, section_ref: 'Board resolution (demo)', quote: null }];
const pf = (category: Category, title: string, body: string, extra: Record<string, unknown> = {}) =>
  runPreflight({ category, method: 'roll_call', inOffice: 9, ...CA, subject: [title, body].filter(Boolean).join('. '), title, ...extra } as any, RULES);
const clear = (p: ReturnType<typeof pf>) => p.status === 'eligible';

describe('Issue 1: the same dues increase stated twice counts once', () => {
  const SAMPLE_TITLE = 'Increase 2027 dues by 6%';
  const SAMPLE_BODY = 'Increase annual dues by 6% effective January 1, 2027, to fund payroll increases and the capital reserve.';

  test('the built-in sample: title + text + field all 6% → a 6% increase, not 12.36%', () => {
    const p = pf('dues_change', SAMPLE_TITLE, SAMPLE_BODY, { dues_pct: 6 });
    expect(duesAnalysis(`${SAMPLE_TITLE}. ${SAMPLE_BODY}`, { title: SAMPLE_TITLE }).regularPct).toBe(6);
    expect(JSON.stringify(p)).not.toContain('12.36');
    expect(p.discrepancies ?? []).toEqual([]);
    expect(decisionOf(p).decider).toBe('members'); // 6% > the 5% cap (§3.3)
    expect(decisionOf(p).reason).toContain('6%');
  });
  test('the same text without the title knowing it is a title (Ask, MCP) still reads 6%', () => {
    expect(duesAnalysis(`${SAMPLE_TITLE}. ${SAMPLE_BODY}`).regularPct).toBe(6);
  });
  test('reviewer’s narrowing: 4% in the title and the text → 4%, board (not 8.16%)', () => {
    const p = pf('dues_change', 'Increase 2027 dues by 4%', 'Increase annual dues by 4% effective January 1, 2027.', { dues_pct: 4 });
    expect(JSON.stringify(p)).not.toContain('8.16');
    expect(decisionOf(p).decider).toBe('board');
    expect(clear(p)).toBe(true);
  });
  test('text restating itself: “a 6% increase … the 6% increase will take effect” → 6%', () => {
    const t = 'Approve a 6% increase in annual dues for 2027. The 6% increase will take effect January 1, 2027.';
    expect(duesAnalysis(t).regularPct).toBe(6);
    expect(duesAnalysis('Increase annual dues by 6%, and the 6% increase will take effect January 1, 2027.').regularPct).toBe(6);
  });
  test('field + text: the dues field equal to the text’s figure is not a second increase', () => {
    const p = pf('dues_change', 'Dues', 'Increase annual dues by 4% for 2027.', { dues_pct: 4 });
    expect(decisionOf(p).decider).toBe('board');
    expect(clear(p)).toBe(true);
  });
  test('genuine two-step increases are still summed', () => {
    expect(duesAnalysis('Increase dues 3% on January 1, 2027 and a further 3% on July 1, 2027.').regularPct).toBeCloseTo(6.09, 2);
    expect(duesAnalysis('Raise dues 2.5% on January 1 and 2.5% on July 1, 2027.').regularPct).toBeCloseTo(5.0625, 4);
    expect(duesAnalysis('Increase dues by 4.5% for 2027 and by 4.5% again mid-year.').regularPct).toBeCloseTo(9.2, 1);
    expect(duesAnalysis('Increase dues 3% on January 1, 2027. Increase dues another 3% on July 1, 2027.').regularPct).toBeCloseTo(6.09, 2);
    // Same percent in two sentences with distinct effective dates: two increases.
    expect(duesAnalysis('Increase dues 3% effective January 1, 2027. Increase dues 3% effective July 1, 2027.').regularPct).toBeCloseTo(6.09, 2);
    const p = pf('dues_change', 'Two-step dues increase', 'Increase dues 3% on January 1, 2027 and a further 3% on July 1, 2027.', { dues_pct: 3 });
    expect(decisionOf(p).decider).toBe('members');
  });
  test('a title that disagrees with the text is flagged, not added to it', () => {
    const p = pf('dues_change', 'Increase 2027 dues by 5%', 'Increase annual dues by 6% effective January 1, 2027.', { dues_pct: 6 });
    expect(JSON.stringify(p)).not.toContain('11.3');
    expect(p.status).toBe('discrepancy');
    expect(p.discrepancies!.some((d) => /title says 5%/.test(d.message))).toBe(true);
    expect(decisionOf(p).decider).toBe('review');
  });
  test('a title with the only figure is still read when the text gives none', () => {
    const p = pf('dues_change', 'Increase 2027 dues by 6%', 'Adopt the increase described in the title for 2027 dues.', { dues_pct: 6 });
    expect(decisionOf(p).decider).toBe('members');
  });
});

describe('Issue 2: spelled-out decimals and fractions', () => {
  const pct = (s: string) => figures(s).filter((f) => f.type === 'pct').map((f) => f.value);
  test('the parser reads “point” decimals, halves and fractions, and never truncates', () => {
    expect(pct('five point five percent')).toEqual([5.5]);
    expect(pct('zero point nine percent')).toEqual([0.9]);
    expect(pct('four point two five percent')).toEqual([4.25]);
    expect(pct('four and a half percent')).toEqual([4.5]);
    expect(pct('five and one-half percent')).toEqual([5.5]);
    expect(pct('5 1/2 percent')).toEqual([5.5]);
    expect(pct('5-1/2%')).toEqual([5.5]);
    expect(pct('5½%')).toEqual([5.5]);
    expect(pct('half a percent')).toEqual([0.5]);
    expect(pct('point five percent')).toEqual([0.5]);
    expect(pct('five point percent')).toEqual([]); // unreadable: never read as 5
    expect(figures('two point five million dollars')[0]).toMatchObject({ type: 'money', value: 250_000_000 });
  });
  test('“five point five percent” → 5.5% → member vote, not board-only Authority clear', () => {
    const p = pf('dues_change', 'Dues', 'Increase annual dues by five point five percent for 2027.');
    expect(decisionOf(p).decider).toBe('members');
  });
  test('Classify supplying 5.5 agrees with the wording: no conflict', () => {
    const p = pf('dues_change', 'Dues', 'Increase annual dues by five point five percent for 2027.', { dues_pct: 5.5, aiNumbers: { dues_pct: 5.5 } });
    expect(p.discrepancies ?? []).toEqual([]);
    expect(decisionOf(p).decider).toBe('members');
  });
  test('“4% … and a further zero point nine percent” → 4.94%, not 13.3%', () => {
    const t = 'Increase annual dues by 4% on January 1, 2027 and a further zero point nine percent on July 1, 2027.';
    expect(duesAnalysis(t).regularPct).toBeCloseTo(4.936, 3);
    const p = pf('dues_change', 'Dues', t);
    expect(JSON.stringify(p)).not.toContain('13.3');
    expect(decisionOf(p).decider).toBe('board');
  });
  test('“four and a half percent” and “5 1/2 percent” dues changes', () => {
    expect(decisionOf(pf('dues_change', 'Dues', 'Increase annual dues by four and a half percent for 2027.')).decider).toBe('board');
    expect(decisionOf(pf('dues_change', 'Dues', 'Increase annual dues by 5 1/2 percent for 2027.')).decider).toBe('members');
  });
});

describe('Issue 3: discipline by effect', () => {
  const HOLD = 'Place an administrative hold on the Smith family account, disabling their gate card and their court and pool access until further notice.';
  test('the reviewer’s “administrative hold”: restricted + discipline, no Classify needed', () => {
    expect(disciplineInText(HOLD)).toBe(true);
    const p = pf('general', 'Administrative hold', HOLD);
    expect(p.restricted).toBe(true);
    expect(p.elements!.find((e) => e.key === 'discipline')?.strong).toBe(true);
    expect(decisionOf(p).decider === 'board' && clear(p)).toBe(false);
  });
  test('other effects on one identified member', () => {
    for (const t of [
      'Deactivate member John Doe’s gate card and court booking privileges for 60 days.',
      'Freeze the Garcia household membership pending review of the incident.',
      'Revoke court booking privileges for member #1234 through March 31, 2027.',
      'Block Jane Roe’s access to the pool and fitness center.',
      'Pause the Nguyen family membership effective immediately.',
      'Member Alex Kim will no longer be allowed to book courts.',
    ]) {
      expect(disciplineInText(t), t).toBe(true);
      expect(pf('general', 'Member matter', t).restricted, t).toBe(true);
    }
  });
  test('no false alarms: a leave the member asked for, lifting a hold, a closure for everyone, a bank account', () => {
    for (const t of [
      'Approve the Smith family’s request to pause their membership for six months.',
      'Grant member John Doe a leave of absence at his request.',
      'Lift the administrative hold on the Smith family account.',
      'Close the pool to all members from January 5 to January 20 for resurfacing.',
      'Restrict court access for all members during the tournament weekend.',
      'Close the Wells Fargo account and move the balance to the reserve account.',
      'Members who violate the guest policy twice in a season lose guest privileges for 60 days.',
    ]) expect(disciplineInText(t), t).toBe(false);
  });
});

describe('Issue 4: an uncapped commitment is never Management', () => {
  test('the reviewer’s input: $6,000 repair agreement plus reimbursement of materials → Needs review', () => {
    const p = pf('spend', 'Pool pump repair', 'Approve a $6,000 repair agreement with AquaFix plus reimbursement of materials.', { amount_cents: 600000 });
    expect(commitment('Approve a $6,000 repair agreement with AquaFix plus reimbursement of materials.').openEnded).toBe('plus reimbursement of materials');
    expect(decisionOf(p).decider).toBe('review');
    expect(decisionOf(p).headline).toBe(OPEN_COMMITMENT_HEADLINE);
    expect(p.route).not.toBe('delegated');
  });
  test('every open-ended form', () => {
    for (const t of [
      'Hire Bay Electric on a time and materials basis to repair the court lights, estimated at $5,000.',
      'Engage a pool consultant at $150 per hour for the pump study.',
      'Approve the $4,000 contract with GreenCo for tree work, plus any overages.',
      'Award the $5,500 painting contract to Acme Painting, with change orders as approved by the GM.',
      'Retain the plumber for $3,000 for the locker room, plus expenses.',
      'Approve the $5,000 cost-plus agreement with BuildRight for the snack bar counter.',
      'Hire a landscaping crew as needed for the spring cleanup at $2,500 per visit.',
    ]) {
      const p = pf('spend', 'Contract', t, { amount_cents: 500000 });
      expect(decisionOf(p).decider, t).not.toBe('management');
      expect(clear(p), t).toBe(false);
    }
  });
  test('a cap on the open part: stated + cap is tested against the $7,500 limit', () => {
    const under = pf('spend', 'Pump', 'Approve a $6,000 repair agreement plus reimbursement of materials not to exceed $1,000.', { amount_cents: 600000 });
    expect(decisionOf(under).decider).toBe('management');
    const over = pf('spend', 'Pump', 'Approve a $6,000 repair agreement plus reimbursement of materials not to exceed $2,000.', { amount_cents: 600000 });
    expect(decisionOf(over).decider).toBe('board');
    expect(commitment('Approve a $6,000 repair agreement plus reimbursement of materials not to exceed $2,000.').total).toBe(800000);
    const hourly = pf('spend', 'Study', 'Engage a pool consultant at $150 per hour, not to exceed $5,000, for the pump study.', { amount_cents: 500000 });
    expect(decisionOf(hourly).decider).toBe('management');
  });
  test('fixed-price wording stays Management', () => {
    expect(decisionOf(pf('spend', 'Chemicals', 'Buy pool chemicals from Pool Supply Co. for $6,000.', { amount_cents: 600000 })).decider).toBe('management');
    expect(decisionOf(pf('spend', 'Pump', 'Approve a $6,000 repair agreement, materials included.', { amount_cents: 600000 })).decider).toBe('management');
    expect(decisionOf(pf('spend', 'Pump', 'Approve a $6,000 fixed-price repair agreement; any change orders require board approval.', { amount_cents: 600000 })).decider).toBe('management');
  });
});

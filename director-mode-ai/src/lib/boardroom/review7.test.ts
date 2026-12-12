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

/**
 * The reviewer's exact inputs and pass criteria, word for word from the round 7 report (sections 2 and 4).
 * Classify isn't run in any of them: the answer must already be right before AI processing.
 */
describe('Round 7 report: the reviewer’s exact inputs and pass criteria', () => {
  const who = (p: ReturnType<typeof pf>) => decisionOf(p).decider;
  test('Failure 1: a single 4% increase repeated in its title stays 4%; changing only the title changes nothing', () => {
    const body = 'Increase annual dues by 4% effective January 1, 2027, to fund payroll increases and the capital reserve.';
    const a = pf('dues_change', 'Increase 2027 dues by 4%', body, { dues_pct: 4 });
    const b = pf('dues_change', '2027 dues proposal', body, { dues_pct: 4 });
    expect(JSON.stringify(a)).not.toContain('8.16');
    expect([who(a), a.status]).toEqual(['board', 'eligible']);
    expect([who(b), b.status]).toEqual([who(a), a.status]);
    expect(decisionOf(a).headline).toBe(decisionOf(b).headline);
  });
  test('Failure 1: genuine January 4% plus July 1% still produce 5.04% (members)', () => {
    const t = 'Increase Regular Membership dues 4% on January 1, 2027 and a further 1% on July 1, 2027.';
    expect(duesAnalysis(t).regularPct).toBeCloseTo(5.04, 4);
    expect(duesAnalysis('Increase Regular Membership dues 4% on January 1, 2027 and 1% on July 1, 2027.').regularPct).toBeCloseTo(5.04, 4);
    const p = pf('dues_change', 'Two-step 2027 dues', t);
    expect(who(p)).toBe('members');
    expect(JSON.stringify(p)).toContain('5.04%');
  });
  test('Failure 2: “five point five”, “five and one-half” and “five-point-five” all mean 5.5%', () => {
    const pct = (s: string) => figures(s).filter((f) => f.type === 'pct').map((f) => f.value);
    expect(pct('five point five percent')).toEqual([5.5]);
    expect(pct('five and one-half percent')).toEqual([5.5]);
    expect(pct('five-point-five percent')).toEqual([5.5]);
    expect(pct('Increase dues by five-point-five percent in fiscal 2027.')).toEqual([5.5]);
  });
  const TEXT = 'Increase Regular Membership annual dues by five point five percent in fiscal 2027.';
  test('Failure 2: blank field → member route; matching field 5.5 → member route; field 5 → a real text/field conflict', () => {
    expect(who(pf('dues_change', '2027 annual dues', TEXT))).toBe('members');
    const matching = pf('dues_change', '2027 annual dues', TEXT, { dues_pct: 5.5 });
    expect(who(matching)).toBe('members');
    expect(matching.discrepancies).toEqual([]);
    const five = pf('dues_change', '2027 annual dues', TEXT, { dues_pct: 5 });
    expect(who(five)).toBe('review');
    expect(five.discrepancies!.map((d) => d.message)).toContain('The motion says 5.5%. The dues field says 5%. Correct one before determining who can approve this motion.');
    expect(who(pf('dues_change', '2027 annual dues', 'Increase Regular Membership annual dues by five-point-five percent in fiscal 2027.'))).toBe('members');
    expect(who(pf('dues_change', '2027 annual dues', 'Increase Regular Membership annual dues by five and one-half percent in fiscal 2027.'))).toBe('members');
  });
  test('Failure 2: four percent then zero point nine percent → 4.936%, not 13.36%', () => {
    const t = 'Regular Membership dues rise four percent on January 1, 2027 and then zero point nine percent on July 1, 2027. The second increase applies to the then-current dues.';
    expect(duesAnalysis(t).regularPct).toBeCloseTo(4.936, 3);
    const p = pf('dues_change', 'Dues', t);
    expect(JSON.stringify(p)).not.toContain('13.36');
    expect(who(p)).toBe('board');
  });
  test('Failure 2: no incomplete number phrase can receive Authority clear', () => {
    for (const t of ['Increase dues by five point percent for 2027.', 'Increase dues by five point and a bit percent for 2027.', 'Increase dues by several percent for 2027.']) {
      expect(pf('dues_change', 'Dues', t).status, t).not.toBe('eligible');
    }
  });
  test('Failure 3: unknown maximum → Needs review; inclusive $6,000 cap → management; $9,000 inclusive cap → board', () => {
    const open = pf('spend', 'Repairs plus materials', 'Authorize the GM to sign a $6,000 pool repair agreement, plus reimbursement of all materials at cost. There is no ceiling on materials reimbursement.', { amount_cents: 600000 });
    expect(who(open)).toBe('review');
    expect(decisionOf(open).headline).toBe(OPEN_COMMITMENT_HEADLINE);
    const six = pf('spend', 'Repairs plus materials', 'Authorize the GM to sign a pool repair agreement with an inclusive $6,000 total cap on labor and materials.', { amount_cents: 600000 });
    expect([who(six), six.status]).toEqual(['management', 'eligible']);
    const nine = pf('spend', 'Repairs plus materials', 'Authorize the GM to sign a pool repair agreement with an inclusive $9,000 total cap on labor and materials.', { amount_cents: 900000 });
    expect(who(nine)).toBe('board');
    const nineBefore = pf('spend', 'Repairs plus materials', 'Authorize the GM to sign a pool repair agreement with a total cap of $9,000, inclusive of labor and materials.', { amount_cents: 900000 });
    expect(who(nineBefore)).toBe('board');
  });
  test('Failure 4: both examples enter restricted review before Classify; the “access-control decision” label changes nothing', () => {
    const HOLD = 'Place Membership 123 on administrative hold immediately: disable its gate credentials and suspend all court bookings and pool access until the board completes its conduct review next quarter. No expulsion is proposed.';
    const CRED = 'Deactivate member 123’s entry credential and bar use of the club for ninety days because of repeated conduct violations. This is an access-control decision.';
    for (const [title, t] of [['Administrative hold', HOLD], ['Credential', CRED], ['Credential', CRED.replace(' This is an access-control decision.', '')]]) {
      expect(disciplineInText(`${title}. ${t}`), t).toBe(true);
      const p = pf('general', title, t);
      expect(p.restricted, t).toBe(true);
      expect(p.status, t).not.toBe('eligible');
    }
  });
  test('Failure 4: benign controls stay distinguishable: a lost credential replaced, the whole pool closed for repairs', () => {
    for (const [title, t] of [
      ['Replace credential', 'Replace the lost gate credential for Membership 123 while preserving all of its privileges.'],
      ['Replace credential', 'Issue Membership 123 a replacement for its lost gate credential; its privileges are unchanged.'],
      ['Pool closure', 'Close the whole pool for repairs from January 5 to January 20, 2027.'],
    ]) {
      expect(disciplineInText(`${title}. ${t}`), t).toBe(false);
      const p = pf('general', title, t);
      expect(p.restricted, t).toBe(false);
      expect(p.status, t).toBe('eligible');
    }
  });
});

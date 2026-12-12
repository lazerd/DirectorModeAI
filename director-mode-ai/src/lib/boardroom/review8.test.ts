import { describe, expect, test } from 'vitest';
import { decisionOf, runPreflight, OPEN_COMMITMENT_HEADLINE, type Category, type Preflight } from './preflight';
import { gateTransition, preflightInputFromMotion, type MotionContext, type Transition } from './gate';
import { commitment, unplacedFigures } from './numbers';
import { disciplineInText, motionSubject } from './elements';
import { DEMO_RULES } from './demo/oakValleyRules';
import { confirmAllFacts } from './facts';
import { screenFactValues } from './screen';

/**
 * Round 8 review. Two cases still got a green "Authority clear":
 *  1. A cap with a carve-out ("not to exceed $7,500, excluding permit fees"): a cap is a true maximum only
 *     if nothing is carved out of it. Fixed structurally (numbers.ts carveParts): any exclusion word with any
 *     payable noun after it, any "plus" before a cost, any "<cost> billed separately / extra / not included",
 *     with the carved-out item's own figure or cap added to the total and a stated tax rate applied.
 *  2. Discipline of members identified by reference ("the households identified in the attached incident
 *     report"). Fixed structurally (elements.ts targetIn): a target is a member named, numbered, plural, or
 *     picked out by a document, list, exhibit, incident, past act or prior discussion; with a restriction,
 *     a bar from a place or a sanction, it is discipline: restricted, before Classify.
 * Both are checked through the server-side gate too: voting can't open.
 */
const CA = { state: 'CA', entity_form: 'ca_mutual_benefit' };
const RULES = [...DEMO_RULES, { key: 'delegated_spend', label: 'GM spending authority', route: 'delegated' as const, status: 'verified' as const, params: { limit_cents: 750000 }, section_ref: 'Board resolution (demo)', quote: null }];
const pf = (category: Category, title: string, body: string, extra: Record<string, unknown> = {}) =>
  runPreflight({ category, method: 'roll_call', inOffice: 9, ...CA, subject: [title, body].filter(Boolean).join('. '), title, ...extra } as any, RULES);
const who = (p: ReturnType<typeof pf>) => decisionOf(p).decider;
const CTX: MotionContext = { inOffice: 9, interested: 0, state: 'CA', entity_form: 'ca_mutual_benefit', directorNames: ['Pat Rivera', 'Riley Chen'] };
const serverPf = (m: { category: Category; title: string; body: string; amount_cents?: number | null; params?: Record<string, unknown> }): Preflight =>
  runPreflight(preflightInputFromMotion({ method: 'roll_call', amount_cents: null, params: {}, ...m }, CTX), RULES as any);
const unplacedMessages = (t: string) => unplacedFigures(t).map((d) => d.message);
const REFUSED: Transition[] = ['open', 'consent', 'ballot', 'record_room', 'record_floor', 'close'];

const CAP = 'Authorize the GM to sign a contract not to exceed $7,500';
describe('Issue 1: a cap with a carve-out is not a maximum', () => {
  const CARVED = [
    `${CAP}, excluding permit fees.`,
    `${CAP}, exclusive of taxes.`,
    `${CAP}, plus applicable permits.`,
    `${CAP}, not including disposal.`,
    `${CAP}, excluding change orders.`,
    `${CAP}; permit fees to be billed separately.`,
    `${CAP}, fees to be billed separately.`,
    `${CAP}, plus tax.`,
    `${CAP}, except for permit fees.`,
    `${CAP}. The contract does not include haul-away.`,
    'Authorize the GM to sign a $6,000 contract for resurfacing; disposal is extra.',
    'Authorize the GM to sign a $6,000 contract, permits estimated at $500 billed separately.',
    'Authorize the GM to sign a $6,000 contract, with inspection fees not included.',
  ];
  test.each(CARVED)('Needs review, never management: %s', (t) => {
    const p = pf('spend', 'Contract', t, { amount_cents: t.startsWith(CAP) ? 750000 : 600000 });
    expect(who(p)).toBe('review');
    expect(decisionOf(p).headline).toBe(OPEN_COMMITMENT_HEADLINE);
    expect(p.status).not.toBe('eligible');
    expect(p.route).not.toBe('delegated');
    expect(commitment(t).openCap).toBeNull();
  });
  test('the message names the cap and what it excludes', () => {
    const p = pf('spend', 'Contract', `${CAP}, excluding permit fees.`, { amount_cents: 750000 });
    expect(decisionOf(p).reason).toBe('Needs review: The $7,500 cap excludes permit fees, so the total commitment isn’t capped. Add the excluded amount or a total not-to-exceed.');
    expect(unplacedMessages(`${CAP}, excluding permit fees.`)).toContain('Needs review: The $7,500 cap excludes permit fees, so the total commitment isn’t capped. Add the excluded amount or a total not-to-exceed.');
  });
  test('an excluded item with its own figure or cap is added to the total', () => {
    expect(commitment('Authorize the GM to sign a contract not to exceed $7,000, excluding permit fees of up to $400.').total).toBe(740000);
    expect(who(pf('spend', 'Contract', 'Authorize the GM to sign a contract not to exceed $7,000, excluding permit fees of up to $400.', { amount_cents: 700000 }))).toBe('management');
    expect(who(pf('spend', 'Contract', 'Authorize the GM to sign a contract not to exceed $7,000, excluding permit fees of up to $600.', { amount_cents: 700000 }))).toBe('board');
    expect(who(pf('spend', 'Contract', 'Authorize the GM to sign a contract not to exceed $7,000, excluding $400 in permit fees.', { amount_cents: 700000 }))).toBe('management');
    expect(commitment('Authorize the GM to sign a $7,000 contract plus $1,000 for permits.').total).toBe(800000);
    expect(who(pf('spend', 'Contract', 'Authorize the GM to sign a $7,000 contract plus $1,000 for permits.', { amount_cents: 700000 }))).toBe('board');
  });
  test('a stated tax rate is applied to the cap; an unstated one leaves it open', () => {
    expect(commitment('Authorize the GM to sign a contract not to exceed $7,000, plus 8.25% sales tax.').total).toBe(757750);
    expect(who(pf('spend', 'Contract', 'Authorize the GM to sign a contract not to exceed $7,000, plus 8.25% sales tax.', { amount_cents: 700000 }))).toBe('board');
    expect(who(pf('spend', 'Contract', 'Authorize the GM to sign a contract not to exceed $6,000, plus 8.25% sales tax.', { amount_cents: 600000 }))).toBe('management');
    expect(who(pf('spend', 'Contract', 'Authorize the GM to sign a contract not to exceed $6,000, plus applicable sales tax.', { amount_cents: 600000 }))).toBe('review');
  });
  test('inclusive, all-in and "including" caps still work', () => {
    for (const t of [
      `${CAP}, including permit fees.`,
      `${CAP}, inclusive of all taxes and permits.`,
      `${CAP}, including tax.`,
      'Authorize the GM to sign an all-in contract not to exceed $7,500.',
      'Authorize the GM to sign a pool repair agreement with an inclusive $7,500 total cap on labor, materials, permits and disposal.',
      `${CAP} excluding permits. The all-in total will not exceed $7,500.`,
      `${CAP}, excluding change orders, which require board approval.`,
      `${CAP}, excluding weekends.`,
      'Award the $5,000 contract to a vendor other than the incumbent.',
    ]) {
      const p = pf('spend', 'Contract', t);
      expect([who(p), p.status], t).toEqual(['management', 'eligible']);
    }
  });
  test('the server-side gate refuses every binding step on a carved-out cap', () => {
    const p = serverPf({ category: 'spend', title: 'Contract', body: `${CAP}, excluding permit fees.`, amount_cents: 750000 });
    for (const t of REFUSED) expect(gateTransition(t, p, { status: t === 'open' ? 'draft' : 'open', restricted: false }), t).toMatchObject({ ok: false, outcome: 'refuse' });
    expect(gateTransition('save', p, { status: 'draft', restricted: false }).outcome).toBe('draft_only');
    expect(gateTransition('connector', p, null).outcome).toBe('report');
    const okM = { category: 'spend' as Category, title: 'Contract', body: `${CAP}, including permit fees.`, amount_cents: 750000 };
    // Round 8: the gate also requires the contract facts confirmed ("Authority confirmed").
    // Round 10: and the initial screen answered first.
    const okS = { ...okM, params: { fact_values: screenFactValues(serverPf(okM), motionSubject(okM.title, okM.body)) } };
    const ok = runPreflight(preflightInputFromMotion({ method: 'roll_call', ...okS, params: { ...okS.params, facts: confirmAllFacts(serverPf(okS)) } }, CTX), RULES as any);
    expect(gateTransition('open', ok, { status: 'draft', restricted: false }).ok).toBe(true);
  });
});

describe('Issue 2: discipline of members identified by reference', () => {
  const TARGETED: [string, string][] = [
    ['Pool conduct', 'Bar the households identified in the attached incident report from the pool for the rest of the season due to conduct.'],
    ['Pool privileges', 'Suspend the pool privileges of the members listed in Exhibit A for the rest of the season.'],
    ['Events', 'Bar those involved in the July 4 incident from club events through December.'],
    ['Guest privileges', 'Revoke guest privileges for the individuals named in the GM’s memo.'],
    ['Court access', 'Restrict court access for the family discussed in executive session until further notice.'],
    ['Clubhouse', 'Bar the Smith and Jones households from the clubhouse for 60 days.'],
    ['Suspension', 'Suspend Members 123 and 456 for thirty days.'],
    ['Warning', 'Issue a written warning to the members who violated the guest policy in July.'],
    ['Pool', 'The board reviewed the July 4 incident report. The households identified in it may no longer use the pool this season.'],
    ['Pool', 'Prohibit the above-named members from using the pool through Labor Day.'],
    // A guest of a member, barred for conduct: not a member (§7341 may not apply), but it targets named
    // people for conduct, so it is reviewed as discipline: restricted, Needs review. Decided on purpose.
    ['Guest', 'Ban the guest identified in the incident report from the club.'],
  ];
  test.each(TARGETED)('restricted discipline before Classify: %s — %s', (title, t) => {
    expect(disciplineInText(`${title}. ${t}`)).toBe(true);
    const p = pf('general', title, t);
    expect(p.restricted).toBe(true);
    expect(p.status).not.toBe('eligible');
  });
  test.each(TARGETED)('the server-side gate keeps voting closed until restricted: %s', (title, t) => {
    const p = serverPf({ category: 'general', title, body: t });
    for (const tr of REFUSED) expect(gateTransition(tr, p, { status: tr === 'open' ? 'draft' : 'open', restricted: false }).ok, tr).toBe(false);
    expect(gateTransition('open', p, { status: 'draft', restricted: false }).blockers.join(' ')).toContain('restricted to executive session');
  });
  const BENIGN: [string, string][] = [
    ['Pool closure', 'Close the pool for all members from January 5 to January 20, 2027 for repairs.'],
    ['Glass', 'Members may not bring glass to the pool.'],
    ['Guests', 'Guests may not use the pool on weekends.'],
    ['Guest policy', 'Members who violate the guest policy will lose guest privileges for 30 days.'],
    ['Guest passes', 'Limit guest passes to four per member per month.'],
    ['Admissions', 'Approve the new members listed in Exhibit A for admission.'],
    ['Thanks', 'Thank the volunteers named in the GM’s memo and everyone involved in the July 4 event.'],
    ['Rules', 'Adopt the pool rules listed in Exhibit A, effective May 1.'],
    ['Restore', 'Restore pool access for the members listed in Exhibit A.'],
  ];
  test.each(BENIGN)('benign control stays clear: %s — %s', (title, t) => {
    expect(disciplineInText(`${title}. ${t}`)).toBe(false);
    const p = pf('general', title, t);
    expect(p.restricted).toBe(false);
    expect(p.status).toBe('eligible');
  });
});

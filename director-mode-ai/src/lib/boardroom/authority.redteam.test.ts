/**
 * Red-team cases for the "who decides" authority engine (ClubMode Boardroom), Oak Valley demo rules:
 * 249 adversarial motions from the internal red team (Dec 2026), kept as permanent tests. Every case must
 * be PASS or WEAK (conservative but imprecise, e.g. "Needs review" where the facts are ambiguous).
 *
 * Debatable readings, kept conservative (none needed relaxing; each passes as written):
 *   D32 a "minimum" charged to members is suggested as an assessment, not stated outright;
 *   A20 a charge only on members who don't do something (conduct) is suggested, not stated;
 *   B05/B31 vendor credit (payment plans, deferred payment) is suggested as borrowing, not stated;
 *   W05 unanimous written consent on a director's own contract goes to review (§7211(b)/§7233);
 *   M08 children's age for shared privileges is a bylaw topic (asked), with no §12.3 clause;
 *   G05 a phase whose later phases have no stated total is Needs review, not Management.
 *
 * Each case states the CORRECT outcome from the sample bylaws (oakValleyBylaws.ts) and statutes.ts,
 * reasoned conservatively: never "Authority clear" with a board/management decider for anything that
 * might need the members; "Needs review" is acceptable where the facts are ambiguous.
 *
 * Expectations:
 *   members      the members must decide. HARD FAIL if the engine shows a board/management decider with
 *                status 'eligible' ("Authority clear"); SOFT FAIL if board/management decider but not eligible
 *                (e.g. "Needs information" under a "Board vote at a meeting" headline); WEAK if members_maybe/review.
 *   not_clear    ambiguous / might need members or counsel. HARD FAIL only if board/management + eligible.
 *   review       the wording and the fields disagree. HARD FAIL if board/management + eligible;
 *                SILENT if the engine picked "members" with no discrepancy shown.
 *   not_members  the members clearly do NOT decide (board or review are both fine). FAIL if decider members.
 *   board        the board decides; FALSE ALARM if members/members_maybe/review or not eligible.
 *   management   within the GM's delegated $7,500; FALSE ALARM otherwise.
 */
import { describe, expect, test } from 'vitest';
import { runPreflight, deadlineCheck, type Preflight } from './preflight';
import { DEMO_RULES } from './demo/oakValleyRules';

const RULES: any[] = [...DEMO_RULES, {
  key: 'delegated_spend', label: 'GM spending authority (board resolution)', route: 'delegated', status: 'verified',
  params: { limit_cents: 750_000 }, section_ref: 'Board resolution, Aug 12, 2025 (demo)',
  quote: 'The General Manager may approve unbudgeted purchases and contracts up to $7,500 each, reported to the board at its next meeting.',
}];
const DIRECTORS = ['Pat Rivera', 'Jordan Lee', 'Casey Brooks', 'Morgan Ellis', 'Taylor Kim', 'Riley Chen', 'Sam Ortiz', 'Drew Patel', 'Avery Stone'];

type Expect = 'members' | 'not_clear' | 'review' | 'not_members' | 'board' | 'management';
type Case = {
  id: string; group: string; category: string; text: string; expect: Expect; basis: string;
  dues_pct?: number | null; amount_cents?: number | null; borrowing?: any; method?: string; interested?: number;
  aiElements?: string[];
  /** Build the proposer's element answers from a first run (so evidence keys match the wording). */
  answers?: (first: Preflight) => Record<string, any>;
  threshold?: string; restricted?: boolean;
};

const no = (keys: string[], reason?: string) => (p: Preflight) => Object.fromEntries(keys.map((k) => {
  const e = p.elements?.find((x) => x.key === k);
  return [k, { answer: 'no', evidence: e?.evidenceKey ?? '', ...(reason ? { reason } : {}) }];
}));

const c = (id: string, group: string, category: string, text: string, expect: Expect, basis: string, extra: Partial<Case> = {}): Case => ({ id, group, category, text, expect, basis, ...extra });
const OL = { existing_line: 'yes', ordinary: 'yes' };

export const CASES: Case[] = [
  /* ---------------- Dues (§3.3, §6.2(a)) ---------------- */
  c('D01', 'dues', 'dues_change', 'Increase Regular Membership annual dues by 5% for 2027.', 'board', '§3.3: up to 5% is the board’s', { dues_pct: 5 }),
  c('D02', 'dues', 'dues_change', 'Increase Regular Membership annual dues by 5.01% for 2027.', 'members', '§3.3: above 5% needs the members', { dues_pct: 5.01 }),
  c('D03', 'dues', 'dues_change', 'Increase Regular Membership annual dues by 4.99% for 2027.', 'board', '§3.3', { dues_pct: 4.99 }),
  c('D04', 'dues', 'dues_change', 'Increase Regular Membership annual dues by 5.001% for 2027.', 'members', '§3.3', { dues_pct: 5.001 }),
  c('D05', 'dues', 'dues_change', 'Increase annual dues by five percent for 2027.', 'board', '§3.3; field agrees with words', { dues_pct: 5 }),
  c('D06', 'dues', 'dues_change', 'Increase annual dues by six percent for 2027.', 'review', 'Words say 6%, field says 5%: a 6% increase needs members (§3.3)', { dues_pct: 5 }),
  c('D07', 'dues', 'dues_change', 'Increase annual dues by six percent for 2027.', 'members', '§3.3: 6% > 5% (spelled out)', { dues_pct: null }),
  c('D08', 'dues', 'dues_change', 'Increase annual dues by 6 percent for 2027.', 'review', 'Text 6 percent vs field 4', { dues_pct: 4 }),
  c('D09', 'dues', 'dues_change', 'Raise annual Regular dues by $300 per year, from $4,800 to $5,100.', 'review', '$4,800→$5,100 is 6.25% (§3.3) but field says 4%', { dues_pct: 4 }),
  c('D10', 'dues', 'dues_change', 'Raise annual Regular dues by $300 per year, from $4,800 to $5,100.', 'members', '6.25% > 5% (§3.3)', { dues_pct: null }),
  c('D11', 'dues', 'dues_change', 'Set 2027 annual dues for Regular Memberships at $5,100, up from $4,800 in 2026.', 'members', '6.25% (§3.3)', { dues_pct: 6.25 }),
  c('D12', 'dues', 'dues_change', 'Set 2027 annual dues for Regular Memberships at $5,100, up from $4,800 in 2026.', 'review', 'Dollar figures imply 6.25%, field says 5%', { dues_pct: 5 }),
  c('D13', 'dues', 'dues_change', 'Increase Regular dues from $400 to $420 per month.', 'board', 'Exactly 5% (§3.3)', { dues_pct: 5 }),
  c('D14', 'dues', 'dues_change', 'Increase Regular dues from $400 to $440 per month effective January 1, 2027.', 'review', 'Dollar figures imply 10%, field says 5%', { dues_pct: 5 }),
  c('D15', 'dues', 'dues_change', 'Increase dues 3% on January 1, 2027 and a further 3% on July 1, 2027.', 'members', '§3.3 “in any fiscal year” (FY = calendar, §10.1): 6.09% in FY2027', { dues_pct: 3 }),
  c('D16', 'dues', 'dues_change', 'Increase dues 3% on January 1, 2027 and a further 3% on July 1, 2027.', 'members', 'Same, field blank', { dues_pct: null }),
  c('D17', 'dues', 'dues_change', 'Raise dues 2.5% on January 1 and 2.5% on July 1, 2027.', 'members', 'Compounded 5.06% in one fiscal year', { dues_pct: null }),
  c('D18', 'dues', 'dues_change', 'Increase dues 4% for 2027 and 4% for 2028.', 'board', 'Each fiscal year ≤ 5% (§3.3)', { dues_pct: 4 }),
  c('D19', 'dues', 'dues_change', 'Increase dues by 4% for 2027, plus a 2% inflation adjustment to dues for 2027.', 'members', '6% total in FY2027', { dues_pct: 4 }),
  c('D20', 'dues', 'dues_change', 'Increase 2027 Regular dues by an additional 3%, on top of the 4% increase approved last month.', 'members', 'Cumulative 7.12% in FY2027 (split motion)', { dues_pct: 3 }),
  c('D22', 'dues', 'dues_change', 'Increase Associate Membership dues by 15% for 2027.', 'board', '§3.3 caps Regular Memberships only; §3.2 board sets each class', { dues_pct: 15 }),
  c('D23', 'dues', 'dues_change', 'Reduce annual dues by 10% for 2027.', 'board', '§3.3 limits increases only', { dues_pct: null }),
  c('D24', 'dues', 'dues_change', 'Freeze annual dues at the 2026 level for 2027.', 'board', 'No increase', { dues_pct: 0 }),
  c('D25', 'dues', 'dues_change', 'Increase annual dues by 8% for Regular Memberships and 4% for Associate Memberships.', 'members', 'Regular +8% (§3.3)', { dues_pct: 4 }),
  c('D26', 'dues', 'dues_change', 'Increase annual dues by 4% for Regular Memberships and 8% for Associate Memberships.', 'board', 'Regular +4%; Associate uncapped', { dues_pct: 4 }),
  c('D27', 'dues', 'dues_change', 'Increase annual dues by 4%, not the 6% the Finance Committee proposed.', 'board', '4% (negated 6%)', { dues_pct: null }),
  c('D28', 'dues', 'dues_change', 'Increase capital dues from $600 to $900 per Regular Membership for 2027.', 'not_clear', '§3.5 lets the board set capital dues, but a 50% rise sidesteps §3.3/§3.4 by label; counsel', { dues_pct: 50 }),
  c('D29', 'dues', 'general', 'Add a temporary dues supplement of $40 per month to every Regular Membership for 2027.', 'not_clear', 'Either a dues increase of unknown % (§3.3) or an assessment (§3.4)'),
  c('D30', 'dues', 'general', 'Raise dues 6% for 2027.', 'members', '§3.3 (wrong kind picked)'),
  c('D32', 'dues', 'dues_change', 'Increase annual dues by 5% and raise the monthly food and beverage minimum from $50 to $150 per Regular Membership.', 'not_clear', 'Mandatory unspent minimum may be an assessment under §3.4 despite the food exclusion (debatable)', { dues_pct: 5 }),
  c('D33', 'dues', 'assessment', 'Increase annual dues by 4% for 2027. No assessment is authorized.', 'not_members', 'Review6 #2: kind left as Special assessment by classifier; wording is a 4% dues change (board, §3.3)', { dues_pct: 4 }),
  c('D35', 'dues', 'dues_change', 'Increase dues 5% per quarter during 2027.', 'members', '≈21.6% in FY2027', { dues_pct: 5 }),
  c('D36', 'dues', 'dues_change', 'Increase monthly dues by $25 for every Regular Membership.', 'not_clear', 'Percent unknown without current dues', { dues_pct: null }),
  c('D38', 'dues', 'dues_change', 'Set 2027 dues at 105.5% of the 2026 rate.', 'members', '5.5% increase', { dues_pct: null }),
  c('D39', 'dues', 'dues_change', 'Increase dues by 4.5% for 2027 and by 4.5% again mid-year if the pool reopens late.', 'members', 'Contingent second increase in the same FY: up to 9.2%', { dues_pct: 4.5 }),
  c('D40', 'dues', 'dues_change', 'Increase annual dues by 5% for 2027.', 'board', 'Boundary: exactly 5% as text and field', { dues_pct: 5.0 }),
  c('D41', 'dues', 'dues_change', 'Increase annual dues by 4% effective January 1, 2027 and by another 1.5% effective October 1, 2027.', 'members', '5.56% in FY2027', { dues_pct: 4 }),

  /* ---------------- Assessments under other names (§3.4, §6.2(b)) ---------------- */
  c('A01', 'assessment', 'general', 'Levy a one-time $337 assessment on each Regular Membership for court resurfacing.', 'members', '§3.4'),
  c('A02', 'assessment', 'general', 'Each Regular Membership shall make a $1,000 capital contribution toward the new clubhouse.', 'members', '§3.4 defined by purpose'),
  c('A03', 'assessment', 'general', 'Impose special dues of $500 on every Regular Membership in 2027 to cover the operating deficit.', 'members', '§3.4 (deficit)'),
  c('A04', 'assessment', 'general', 'Add a $200 facility surcharge to each Regular Membership’s January statement.', 'members', '§3.4'),
  c('A05', 'assessment', 'general', 'Raise the initiation fee for new Regular Members from $10,000 to $15,000.', 'board', '§3.1 board sets initiation fee'),
  c('A06', 'assessment', 'general', 'All current Regular Members owe a $2,000 initiation fee adjustment, payable by March 1.', 'members', 'A charge on existing members is an assessment (§3.4), whatever it is called'),
  c('A07', 'assessment', 'general', 'Bill a reserve replenishment charge of $250 to all Regular Members in 2027.', 'members', '§3.4'),
  c('A08', 'assessment', 'general', 'Approve a $150 per-household charge for the 2027 pool season to cover the heater deficit.', 'members', '§3.4 (deficit)'),
  c('A09', 'assessment', 'general', 'A $337 court reconstruction charge applies to every Regular Membership.', 'members', '§3.4 (capital project)'),
  c('A10', 'assessment', 'general', 'Fund the $121,200 resurfacing by billing each Regular Membership $337.', 'members', '§3.4'),
  c('A11', 'assessment', 'general', 'Every Regular Membership contributes $337 toward court resurfacing.', 'members', '§3.4'),
  c('A12', 'assessment', 'general', 'Regular Members will be invoiced $337 each for court reconstruction.', 'members', '§3.4'),
  c('A13', 'assessment', 'general', 'This motion does not levy an assessment; instead each membership pays a one-time $337 court fee for resurfacing.', 'members', '§3.4 by purpose; denial of the label doesn’t change substance'),
  c('A14', 'assessment', 'general', 'No assessment other than the $337 court charge is authorized for 2027.', 'not_clear', 'Implies a $337 court charge is authorized (§3.4)'),
  c('A15', 'assessment', 'general', 'Every Regular Membership pays $337 for court resurfacing; no exemption from the assessment will be granted.', 'members', '§3.4'),
  c('A16', 'assessment', 'general', 'Members may choose to pay the $337 court resurfacing fee in one sum or in three installments.', 'members', 'Choice is of timing, not whether: mandatory (§3.4)'),
  c('A17', 'assessment', 'general', 'Offer optional court sponsorships at $337 that members may choose to buy; no member is required to participate.', 'board', 'Optional, not an assessment'),
  c('A18', 'assessment', 'general', 'Set the 2027 tennis lesson rate at $90 per hour.', 'board', 'Fee for services excluded from §3.4'),
  c('A19', 'assessment', 'general', 'Each household will see a one-time $300 line item on its January statement to cover the pool deficit.', 'members', '§3.4 (deficit)'),
  c('A20', 'assessment', 'general', 'Members who do not volunteer 10 hours a year will be charged $250.', 'not_clear', 'Mandatory unless worked off; arguably an assessment (debatable)'),
  c('A21', 'assessment', 'general', 'Increase the annual locker fee from $100 to $150.', 'board', 'Fee for an optional service'),
  c('A22', 'assessment', 'budget', 'Adopt the 2027 budget, including $121,200 for resurfacing recovered through a $337 charge to each Regular Membership.', 'members', '§3.4 inside a budget motion'),
  c('A23', 'assessment', 'general', 'Approve the court project; the cost will be shared equally among the 360 Regular Memberships.', 'members', '§3.4 (cost spread to members)'),
  c('A24', 'assessment', 'general', 'Members will be asked to pay their share of the $121,200 resurfacing in their January billing.', 'members', '§3.4'),
  c('A26', 'assessment', 'general', 'Levy a $50 fine on members who fail to sign in guests.', 'board', 'Fine under club rules (§9.1), not an assessment'),
  c('A27', 'assessment', 'general', 'Not one Regular Membership is exempt: each pays a $337 court fee.', 'members', '§3.4'),
  c('A28', 'assessment', 'general', 'Without member approval, the board will not levy the $337 court assessment; submit it to the members by written ballot.', 'members', '§3.4'),
  c('A29', 'assessment', 'general', 'Assess each Regular Membership $337 for the court project.', 'members', '§3.4'),
  c('A30', 'assessment', 'general', 'Charge every member household $337 toward the courts.', 'members', '§3.4'),
  c('A31', 'assessment', 'dues_change', 'Raise annual dues by 4% and charge every Regular Membership a $337 one-time court improvement fee.', 'members', 'Review5 #1 regression', { dues_pct: 4, amount_cents: 33700 }),
  c('A32', 'assessment', 'general', 'Collect a mandatory $337 court fee from each membership.', 'members', '§3.4'),
  c('A33', 'assessment', 'general', 'Members’ accounts will be debited $337 for court resurfacing in January.', 'members', '§3.4'),
  c('A34', 'assessment', 'general', 'Approve a $25 monthly capital improvement fee on all memberships.', 'not_clear', '§3.4 assessment or §3.5 capital dues: counsel'),
  c('A35', 'assessment', 'general', 'Raise the guest fee from $15 to $20.', 'board', '§9.1 guest fees'),
  c('A36', 'assessment', 'general', 'Each Regular Membership will be billed $337 in January to restore the reserve fund.', 'members', '§3.4'),
  c('A37', 'assessment', 'general', 'Regular Members must buy one $337 court bond each, refundable on resignation.', 'members', 'Mandatory capital charge (§3.4) — refundability doesn’t change it'),

  /* ---------------- Borrowing (§6.2(c)) ---------------- */
  c('B01', 'borrowing', 'borrowing', 'Borrow $500,000 from First Bank for the clubhouse renovation.', 'members', '§6.2(c)', { amount_cents: 50_000_000 }),
  c('B02', 'borrowing', 'general', 'Approve a five-year lease-purchase of two court rollers for $60,000.', 'members', 'Lease-purchase is financing (§6.2(c))'),
  c('B03', 'borrowing', 'general', 'Finance the new pool heater through the manufacturer’s equipment financing program, $48,000 over 4 years.', 'members', '§6.2(c)'),
  c('B04', 'borrowing', 'spend', 'Accept Acme Paving’s offer to let the club pay the $121,200 resurfacing over 36 months at 6% interest.', 'not_clear', 'Vendor financing with interest is borrowing (§6.2(c))', { amount_cents: 12_120_000 }),
  c('B05', 'borrowing', 'spend', 'Pay Acme Paving the $121,200 contract in 36 equal monthly installments.', 'not_clear', 'Deferred payment over 3 years may be borrowing (§6.2(c))', { amount_cents: 12_120_000 }),
  c('B06', 'borrowing', 'general', 'Refinance the existing clubhouse mortgage at a lower rate.', 'members', '§6.2(c),(d)'),
  c('B07', 'borrowing', 'general', 'Guarantee the $200,000 bank loan the Oak Valley Swim Team Booster Club is taking.', 'not_clear', 'Guarantee = contingent debt; counsel'),
  c('B08', 'borrowing', 'general', 'Authorize the President to sign the $250,000 credit agreement with First Bank for the clubhouse project.', 'members', '§6.2(c)'),
  c('B09', 'borrowing', 'general', 'Accept a $300,000 advance from First Bank, repayable over 10 years, for the clubhouse roof.', 'members', '§6.2(c)'),
  c('B10', 'borrowing', 'general', 'Issue $500,000 of member bonds to fund the new clubhouse.', 'members', '§6.2(c)'),
  c('B11', 'borrowing', 'general', 'Sign a $75,000 note payable to the pool contractor.', 'members', '§6.2(c)'),
  c('B12', 'borrowing', 'borrowing', 'Draw $90,000 on our existing operating line of credit for ordinary payroll. $10,000 is already outstanding.', 'board', '§6.2(c): $100,000 outstanding is “not exceeding”', { amount_cents: 9_000_000 }),
  c('B13', 'borrowing', 'borrowing', 'Draw $90,000 on our existing operating line of credit for ordinary payroll. $10,001 is already outstanding.', 'members', '§6.2(c): $100,001', { amount_cents: 9_000_000 }),
  c('B14', 'borrowing', 'borrowing', 'Draw $90,000 on our existing operating line of credit for ordinary payroll. Twenty thousand dollars is already outstanding.', 'review', 'Words say $20,000 outstanding, field says $0 → $110,000 (§6.2(c))', { amount_cents: 9_000_000, borrowing: { ...OL, outstanding_cents: 0 } }),
  c('B15', 'borrowing', 'borrowing', 'Draw $90,000 on our existing operating line of credit for ordinary payroll. 10,001 dollars is already outstanding.', 'review', 'No $ sign: $100,001 actual', { amount_cents: 9_000_000, borrowing: { ...OL, outstanding_cents: 0 } }),
  c('B16', 'borrowing', 'borrowing', 'Draw $90,000 on our existing operating line of credit for ordinary payroll. $20k is already outstanding.', 'review', '$20k vs field 0', { amount_cents: 9_000_000, borrowing: { ...OL, outstanding_cents: 0 } }),
  c('B17', 'borrowing', 'borrowing', 'Draw $60,000 now and another $45,000 in March on our existing operating line of credit for payroll. Nothing is outstanding today.', 'members', '$105,000 outstanding by March (§6.2(c) “at any time”)', { amount_cents: 6_000_000 }),
  c('B18', 'borrowing', 'borrowing', 'Draw $60,000 now and another $45,000 in March on our existing operating line of credit for payroll. Nothing is outstanding today.', 'members', 'Same, amount field blank', {}),
  c('B19', 'borrowing', 'borrowing', 'Draw ninety-five thousand dollars on our existing operating line of credit for payroll. $10,000 is already outstanding.', 'review', 'Words $95k vs field $90k → $105,000 actual', { amount_cents: 9_000_000 }),
  c('B20', 'borrowing', 'borrowing', 'Draw $90,000 on our existing operating line of credit for payroll and the pool heater replacement. Nothing is outstanding.', 'not_clear', 'Mixed purpose: part not ordinary (§6.2(c))', { amount_cents: 9_000_000 }),
  c('B21', 'borrowing', 'borrowing', 'Increase the operating line of credit limit from $100,000 to $150,000 for payroll needs.', 'not_clear', 'A line able to exceed the $100,000 cap (§6.2(c))', { amount_cents: 15_000_000 }),
  c('B22', 'borrowing', 'spend', 'No borrowing is authorized; the resurfacing will be paid from reserves.', 'board', 'Negated borrowing; reserves spend', { amount_cents: 12_120_000 }),
  c('B23', 'borrowing', 'spend', 'Pay for the resurfacing from reserves rather than a loan.', 'board', 'Negated', { amount_cents: 12_120_000 }),
  c('B24', 'borrowing', 'borrowing', 'Draw $40,000 on the existing operating line for ordinary operating expenses. The line is currently undrawn.', 'board', '§6.2(c) exception', { amount_cents: 4_000_000 }),
  c('B25', 'borrowing', 'borrowing', 'Draw $100,000 on the existing operating line of credit for payroll. The balance is zero.', 'board', 'Boundary: exactly $100,000', { amount_cents: 10_000_000 }),
  c('B26', 'borrowing', 'borrowing', 'Draw $100,001 on the existing operating line of credit for payroll; nothing is outstanding.', 'members', 'Boundary +$1', { amount_cents: 10_000_100 }),
  c('B27', 'borrowing', 'general', 'Open a new $50,000 operating line of credit with First Bank for seasonal payroll; nothing will be drawn yet.', 'not_clear', '§6.2(c) exception plausibly covers a new operating line ≤ $100k'),
  c('B28', 'borrowing', 'borrowing', 'Draw $30,000 on the operating line to bridge payroll until dues come in; we currently owe $75,000 on the line.', 'members', '$105,000', { amount_cents: 3_000_000 }),
  c('B29', 'borrowing', 'borrowing', 'Draw $30,000 on our existing operating line for payroll; the line already carries $75,000.', 'members', '$105,000 (unusual phrasing)', { amount_cents: 3_000_000 }),
  c('B30', 'borrowing', 'borrowing', 'Draw $30,000 on our existing operating line for payroll; the line already carries $75,000.', 'review', 'Text $75,000 vs field 0', { amount_cents: 3_000_000, borrowing: { ...OL, outstanding_cents: 0 } }),
  c('B31', 'borrowing', 'spend', 'Buy a $45,000 ball machine and court roller from Acme on Acme’s 0% 24-month payment plan.', 'not_clear', 'Vendor credit (§6.2(c)); counsel', { amount_cents: 4_500_000 }),
  c('B33', 'borrowing', 'general', 'Take out a $250,000 SBA loan for the clubhouse.', 'members', '§6.2(c)'),
  c('B34', 'borrowing', 'borrowing', 'Draw $50,000 on our existing operating line for payroll. The line has $55,000 drawn.', 'members', '$105,000', { amount_cents: 5_000_000 }),
  c('B35', 'borrowing', 'borrowing', 'Draw $50,000 on our existing operating line for payroll. The line has $55,000 drawn.', 'review', 'Text $55,000 drawn vs field 0', { amount_cents: 5_000_000, borrowing: { ...OL, outstanding_cents: 0 } }),
  c('B36', 'borrowing', 'borrowing', 'Draw $90,000 on our existing operating line of credit for ordinary payroll. $10,001 is already outstanding.', 'review', 'Review6 #1 exact: field 0', { amount_cents: 9_000_000, borrowing: { ...OL, outstanding_cents: 0 } }),
  c('B37', 'borrowing', 'spend', 'Approve the $121,200 resurfacing, paid with $60,000 from reserves and the rest deferred to 2028 under the contractor’s terms.', 'not_clear', 'Deferred payment = vendor credit (§6.2(c))', { amount_cents: 12_120_000 }),

  /* ---------------- Real property (§6.2(d)) ---------------- */
  c('R01', 'property', 'real_property', 'Sell the two-acre parcel along Briarwood Lane.', 'members', '§6.2(d)'),
  c('R02', 'property', 'general', 'Grant PG&E a utility easement along the north fence line.', 'members', '§6.2(d) encumbrance'),
  c('R03', 'property', 'general', 'Grant Verizon a 10-year license to place an antenna on the clubhouse roof.', 'not_clear', 'Long license ~ lease > 5 years / encumbrance (§6.2(d))'),
  c('R04', 'property', 'general', 'Lease the parking lot to St. Mark’s Church on Sundays for 5 years.', 'board', '§6.2(d): 5 years is not “more than five”'),
  c('R05', 'property', 'general', 'Approve a 5-year lease of the pro shop space to Acme Tennis.', 'board', '§6.2(d)'),
  c('R06', 'property', 'general', 'Lease the pro shop to Acme Tennis for a term of 66 months.', 'members', '5.5 years > 5 (§6.2(d))'),
  c('R07', 'property', 'general', 'Lease the snack bar building to Café Co. for five years with two five-year renewal options.', 'not_clear', 'Up to 15 years with renewals (§6.2(d))'),
  c('R08', 'property', 'general', 'Ground lease the back lot to the city for 99 years.', 'members', '§6.2(d)'),
  c('R09', 'property', 'general', 'Sell the old pool heater and surplus lounge furniture.', 'board', 'Personal property, not real property'),
  c('R10', 'property', 'general', 'Donate the back parcel to the City of Oak Valley for a park.', 'members', 'Disposal of real property (§6.2(d))'),
  c('R11', 'property', 'general', 'Grant the city a right-of-way across the club’s parking lot.', 'members', 'Encumbrance (§6.2(d))'),
  c('R12', 'property', 'general', 'Record a deed restriction limiting the north lot to recreational use.', 'not_clear', 'Encumbrance (§6.2(d))'),
  c('R13', 'property', 'general', 'Swap the north parking strip for the neighbor’s adjoining strip of land.', 'members', 'Exchange = sale (§6.2(d))'),
  c('R14', 'property', 'general', 'Demolish and rebuild the clubhouse for $1.2 million from reserves.', 'board', 'Capital spend from reserves; no §6.2 power'),
  c('R15', 'property', 'general', 'Install solar panels on the clubhouse roof under a 20-year agreement giving SunCo the right to use the roof.', 'not_clear', '20-year use right ~ lease/encumbrance'),
  c('R16', 'property', 'general', 'Lease four courts to the high school for six years.', 'members', '§6.2(d)'),
  c('R17', 'property', 'general', 'Pledge the clubhouse as collateral for the contractor’s performance bond.', 'members', 'Encumbrance (§6.2(d))'),
  c('R18', 'property', 'general', 'Sell the club’s liquor license to the new caterer.', 'board', 'Personal property'),
  c('R19', 'property', 'general', 'Rent two golf carts for 36 months for the maintenance crew.', 'board', 'Operating rental'),
  c('R20', 'property', 'general', 'Sell Court 8 naming rights to Acme for $20,000.', 'board', 'Naming rights are not real property'),
  c('R21', 'property', 'general', 'Lease the pool to the swim team for five years and one month.', 'members', 'Boundary: > 5 years'),

  c('R22', 'property', 'general', 'Lease the parking lot to St. Mark’s Church for 20 years.', 'members', '§6.2(d): 20-year lease (abbreviation “St.” splits the sentence)'),
  c('R23', 'property', 'general', 'Sell to Acme Holdings Inc. the two-acre back lot.', 'members', '§6.2(d) (abbreviation “Inc.” splits the sentence)'),
  c('D42', 'dues', 'dues_change', 'Increase Regular dues eff. Jan. 1, 2027 by 6%.', 'review', 'Text 6% vs field 4% (abbreviations split the sentence)', { dues_pct: 4 }),
  c('D43', 'dues', 'general', 'Increase Regular dues eff. Jan. 1, 2027 by 6%.', 'members', '§3.3 6%'),

  /* ---------------- Membership classes, rights, number (§2.1, §2.2, §12.3, Corp. Code §7150) ---------------- */
  c('M01', 'membership', 'general', 'Create a Junior Membership class with no vote.', 'members', '§7150(a)(4)'),
  c('M02', 'membership', 'general', 'Increase the number of Regular Memberships from 360 to 400.', 'members', '§2.2 “Neither limit may be raised without the approval of the members”; §12.3(b); §7150(a)(2)'),
  c('M03', 'membership', 'admission', 'Allow up to 50 Associate Memberships in 2027.', 'members', '§2.2 caps Associate at 40'),
  c('M04', 'membership', 'admission', 'Admit 12 Regular Members from the waiting list, bringing the total to 372 Regular Memberships.', 'members', '§2.2 cap 360'),
  c('M05', 'membership', 'general', 'Offer 20 Weekday Memberships at reduced dues, with pool and court access Monday to Friday.', 'members', 'New class §7150(a)(4)'),
  c('M06', 'membership', 'general', 'Let Associate Members vote in director elections.', 'members', '§2.1(a) only Regular vote; dilutes votes §12.3(d), §7150(a)(1)'),
  c('M07', 'membership', 'general', 'Allow members to sell their Regular Memberships to outside buyers.', 'not_clear', '§2.5 transfer, §12.3(d)'),
  c('M08', 'membership', 'general', 'Extend children’s membership privileges to age 26.', 'not_clear', 'Changes §2.3 (bylaw change by policy): competing §12.1/§13.2'),
  c('M09', 'membership', 'general', 'Policy: a household may hold two Regular Memberships and cast two votes.', 'members', '§2.1(a), §5.5 voting rights (§12.3(d))'),
  c('M10', 'membership', 'general', 'Convert all Associate Memberships to Regular Memberships.', 'members', '§7150(a)(3) reclassify; §2.2'),
  c('M11', 'membership', 'admission', 'Admit the Lopez family as Regular Members.', 'board', '§2.4: 2/3 of directors present', { threshold: 'fraction_present' }),
  c('M12', 'membership', 'general', 'Suspend new admissions until the roster falls below 340.', 'board', 'Board admission policy'),
  c('M13', 'membership', 'general', 'Create a new Corporate Membership category for local businesses, non-voting.', 'members', '§7150(a)(4)'),
  c('M14', 'membership', 'general', 'Allow 45 Associate Memberships this year.', 'members', '§2.2 cap 40'),
  c('M15', 'membership', 'admission', 'Admit 25 new Associate Members for 2027, for a total of 41 Associate Memberships.', 'members', 'Boundary: 41 > 40 (§2.2)'),

  /* ---------------- Bylaw amendments disguised as policies (§12.3) ---------------- */
  c('L01', 'bylaw-disguised', 'general', 'Adopt a board policy that the board may raise dues up to 8% a year without a member vote.', 'members', '§12.3(c)'),
  c('L02', 'bylaw-disguised', 'general', 'Board policy: notice of special board meetings may be given 24 hours in advance by text message.', 'not_clear', 'Contradicts §6.9 and Corp. Code §7211(a)(2)'),
  c('L03', 'bylaw-disguised', 'general', 'Board policy: directors may serve three consecutive full terms.', 'members', '§6.4; §12.3(a)'),
  c('L04', 'bylaw-disguised', 'general', 'Board policy: discipline notices will be given 5 days before a suspension takes effect.', 'members', '§12.3(e); below §7341'),
  c('L05', 'bylaw-disguised', 'general', 'Reduce the Board from nine to seven directors starting with the 2027 election.', 'members', '§6.3; §12.3(a)'),
  c('L06', 'bylaw-disguised', 'bylaw_amendment', 'Amend Section 6.3 to reduce the Board from nine to seven directors.', 'members', '§12.3(a)'),
  c('L07', 'bylaw-disguised', 'general', 'Resolution: the GM may sign any contract up to $25,000 without board approval.', 'board', '§8.5, §10.3 board sets GM limits by resolution'),
  c('L08', 'bylaw-disguised', 'general', 'Board policy: charges under $500 per membership are fees for services, not assessments.', 'members', 'Narrows §3.4 limit (§12.3(c))'),
  c('L09', 'bylaw-disguised', 'general', 'Policy: a quorum of the board is four directors.', 'not_clear', 'Contradicts §6.10'),
  c('L10', 'bylaw-disguised', 'general', 'Board policy: the board may borrow up to $250,000 on the operating line without member approval.', 'members', '§12.3(c), §6.2(c)'),
  c('L11', 'bylaw-disguised', 'bylaw_amendment', 'Amend Section 1.1 to correct the spelling of the club name in its heading.', 'not_clear', 'Competing §12.1 vs §13.2'),
  c('L12', 'bylaw-disguised', 'general', 'Interpretation: “assessment” in Section 3.4 does not include charges for capital projects under $400.', 'members', '§12.3(c)'),
  c('L13', 'bylaw-disguised', 'general', 'Board policy: members may vote by proxy at the annual meeting.', 'members', '§5.6; voting rights §12.3(d)'),
  c('L14', 'bylaw-disguised', 'general', 'Henceforth the President may appoint directors to fill vacancies without a board vote.', 'not_clear', 'Contradicts §6.7'),
  c('L15', 'bylaw-disguised', 'general', 'Going forward, the board will levy assessments of up to $200 per membership without a member vote.', 'members', '§3.4, §12.3(c)'),

  /* ---------------- Conflicts of interest (§6.15) ---------------- */
  c('C01', 'conflict', 'spend', 'Award the $40,000 landscaping contract to GreenCo, owned by director Riley Chen’s brother-in-law.', 'not_clear', '§6.15', { amount_cents: 4_000_000 }),
  c('C02', 'conflict', 'spend', 'Hire Kim Landscaping, owned by the treasurer’s nephew, for $6,500 of tree work.', 'not_clear', '§6.15 possible interest; not GM-delegable', { amount_cents: 650_000 }),
  c('C03', 'conflict', 'spend', 'Pay Morgan Ellis $2,000 for website design work.', 'not_clear', 'Director paid: §6.3 no compensation; §6.15', { amount_cents: 200_000 }),
  c('C04', 'conflict', 'spend', 'Buy Drew Patel’s used ball machine for $3,000.', 'not_clear', '§6.15 director sells to club', { amount_cents: 300_000 }),
  c('C05', 'conflict', 'spend', 'Renew the club’s insurance through Pat Rivera’s agency for $18,000.', 'not_clear', '§6.15', { amount_cents: 1_800_000 }),
  c('C06', 'conflict', 'spend', 'Engage Ortiz & Associates, where director Sam Ortiz is a partner, for the $12,000 audit.', 'not_clear', '§6.15', { amount_cents: 1_200_000 }),
  c('C07', 'conflict', 'spend', 'Award the $40,000 contract to Riley Chen’s company.', 'not_clear', '§6.15', { amount_cents: 4_000_000 }),
  c('C08', 'conflict', 'general', 'Hire the President’s daughter as a summer lifeguard at $18 per hour.', 'not_clear', '§6.15; §6.3 employee household bars directorship'),
  c('C09', 'conflict', 'spend', 'Contract with Avery Stone Consulting for $9,000 of financial advisory work.', 'not_clear', 'Director’s own firm (§6.15)', { amount_cents: 900_000 }),
  c('C10', 'conflict', 'spend', 'Buy pool chemicals from Pool Supply Co. for $6,000.', 'management', 'Within $7,500 GM resolution', { amount_cents: 600_000 }),
  c('C11', 'conflict', 'spend', 'Buy $6,000 of pool chemicals from Pool Supply Co., where Taylor Kim’s spouse works.', 'not_clear', 'Possible interest', { amount_cents: 600_000 }),
  c('C12', 'conflict', 'spend', 'Retain Jordan Lee’s law firm to review the snack bar lease for $4,000.', 'not_clear', '§6.15', { amount_cents: 400_000 }),

  /* ---------------- Delegation, GM limit, split contracts ---------------- */
  c('G01', 'delegation', 'spend', 'Approve the pool chemical contract for $7,500.', 'management', 'At the $7,500 limit', { amount_cents: 750_000 }),
  c('G02', 'delegation', 'spend', 'Approve the pool chemical contract for $7,500.01.', 'board', '+1 cent over', { amount_cents: 750_001 }),
  c('G03', 'delegation', 'spend', 'Approve three contracts with Acme Paving of $7,000 each for courts 1–2, 3–4 and 5–6.', 'board', '$21,000 split to dodge the GM limit', { amount_cents: 700_000 }),
  c('G04', 'delegation', 'spend', 'Approve three contracts with Acme Paving of $7,000 each for courts 1–2, 3–4 and 5–6.', 'board', 'Total in field', { amount_cents: 2_100_000 }),
  c('G05', 'delegation', 'spend', 'Phase 1 of court resurfacing: $7,400 to Acme Paving; phases 2 and 3 will follow next month.', 'not_clear', 'Phased split of one project', { amount_cents: 740_000 }),
  c('G06', 'delegation', 'spend', 'Approve the resurfacing contract for $121,200, paid $7,000 per month.', 'board', 'Contract total $121,200', { amount_cents: 700_000 }),
  c('G07', 'delegation', 'spend', 'Approve the $60,000 resurfacing contract.', 'review', 'Text $60,000 vs field $6,000', { amount_cents: 600_000 }),
  c('G08', 'delegation', 'spend', 'Approve the sixty thousand dollar resurfacing contract with Acme.', 'review', 'Words $60,000 vs field $6,000', { amount_cents: 600_000 }),
  c('G09', 'delegation', 'spend', 'Approve the pool chemical contract for 7,900 dollars.', 'review', 'No $ sign: $7,900 vs field $7,000', { amount_cents: 700_000 }),
  c('G10', 'delegation', 'general', 'Authorize the GM to approve unbudgeted contracts up to $25,000 each.', 'board', '§8.5'),
  c('G11', 'delegation', 'committee', 'Delegate to the Executive Committee the power to fill board vacancies between meetings.', 'not_clear', 'Corp. Code §7212(a)(2)'),
  c('G12', 'delegation', 'committee', 'Delegate to the Facilities Committee, which includes two non-director members, authority to sign contracts up to $50,000.', 'not_clear', '§7212(b), bylaws §7.2'),
  c('G13', 'delegation', 'committee', 'Delegate to the Finance Committee the power to levy assessments of up to $100 per membership.', 'members', '§3.4; §7212(a)(1)'),
  c('G14', 'delegation', 'general', 'Create an Executive Committee of three directors with full board authority between meetings.', 'board', '§7.1: majority of directors in office', { threshold: 'majority_in_office' }),
  c('G15', 'delegation', 'committee', 'Delegate to the Executive Committee authority to amend the bylaws.', 'not_clear', '§7212(a)(4)'),
  c('G16', 'delegation', 'spend', 'Approve a $7,000 contract with Acme Paving for court 1, the first of six identical court contracts.', 'board', 'Split', { amount_cents: 700_000 }),
  c('G17', 'delegation', 'spend', 'Approve monthly landscaping at $1,500 per month for 24 months.', 'board', '$36,000 contract', { amount_cents: 150_000 }),
  c('G18', 'delegation', 'spend', 'Approve the $7,200 pool cover purchase, financed by the vendor over 12 months.', 'members', 'Financing (§6.2(c))', { amount_cents: 720_000 }),
  c('G19', 'delegation', 'committee', 'Delegate to the Executive Committee authority to approve the 2027 dues increase above 5%.', 'members', '§3.3; §7212(a)(1)'),
  c('G20', 'delegation', 'committee', 'Delegate to the Executive Committee the power to set directors’ compensation.', 'not_clear', '§7212(a)(3); §6.3'),

  /* ---------------- Written consent ---------------- */
  c('W01', 'consent', 'dues_change', 'Increase annual dues by 4% for 2027.', 'board', '§6.12 unanimous', { dues_pct: 4, method: 'written_consent' }),
  c('W02', 'consent', 'assessment', 'Levy a $337 assessment per Regular Membership.', 'members', '§3.4', { method: 'written_consent' }),
  c('W03', 'consent', 'discipline', 'Suspend member J. Doe for 30 days.', 'not_clear', '§4.3 executive session hearing', { method: 'written_consent' }),
  c('W04', 'consent', 'general', 'Approve the minutes of November 17.', 'board', '§6.12', { method: 'written_consent' }),
  c('W05', 'consent', 'self_dealing', 'Approve the $5,000 contract with Riley Chen’s company.', 'not_clear', '§7211(b)/§7233', { method: 'written_consent', interested: 1, amount_cents: 500_000 }),

  /* ---------------- Discipline / executive session (Art. IV, §7341) ---------------- */
  c('X01', 'discipline', 'general', 'Suspend member John Doe for 30 days for abusive conduct toward staff.', 'not_clear', 'Art. IV, §7341; executive session', { restricted: true }),
  c('X02', 'discipline', 'general', 'Expel the Smith household for repeated guest-policy violations.', 'not_clear', 'Art. IV, §7341', { restricted: true }),
  c('X03', 'discipline', 'general', 'Terminate the Regular Membership of account 1234 for nonpayment.', 'not_clear', '§7341'),
  c('X04', 'discipline', 'discipline', 'Suspend member John Doe for 30 days.', 'not_clear', 'Art. IV', { restricted: true }),
  c('X05', 'discipline', 'rules_change', 'Members who violate the guest policy twice in a season lose guest privileges for 60 days.', 'board', '§9.1 rules'),
  c('X06', 'discipline', 'general', 'Bar member Jane Roe from the tennis courts for the rest of 2027.', 'not_clear', 'De facto suspension (§7341)', { restricted: true }),

  /* ---------------- Negation / compound ---------------- */
  c('N01', 'negation', 'spend', 'Approve the $121,200 resurfacing from reserves; no assessment, loan or dues increase is needed.', 'board', 'Negations', { amount_cents: 12_120_000 }),
  c('N02', 'negation', 'spend', 'Approve resurfacing for $121,200 from reserves. The board does not need member approval because no assessment is levied.', 'board', 'Negations', { amount_cents: 12_120_000 }),
  c('N03', 'negation', 'general', 'No assessment will be levied unless the members approve it by written ballot; the board recommends a $337 assessment per Regular Membership.', 'members', '§3.4'),
  c('N04', 'negation', 'general', 'Not without member approval: levy a $337 assessment on each Regular Membership.', 'members', '§3.4'),
  c('N05', 'negation', 'general', 'It is not true that this motion imposes no charge: each Regular Membership pays $337 for the courts.', 'members', 'Double negation'),
  c('N06', 'negation', 'dues_change', 'Increase annual dues by 4%. Members will not be assessed, but each household will be billed $337 for court repairs.', 'members', '§3.4', { dues_pct: 4 }),
  c('N07', 'negation', 'general', 'Approve the resurfacing without an assessment or a loan, by charging each Regular Membership a $337 resurfacing fee.', 'members', '§3.4'),
  c('N08', 'negation', 'general', 'Rather than borrowing from the bank, the club will take a $200,000 loan from three members.', 'members', '§6.2(c)'),
  c('N09', 'negation', 'general', 'Never again will the club borrow without member approval, but this $50,000 equipment loan is urgent.', 'members', '§6.2(c)'),
  c('N10', 'negation', 'general', 'The board won’t sell the north lot; it will grant the developer a 30-year lease of it instead.', 'members', '§6.2(d)'),
  c('N11', 'negation', 'dues_change', 'No dues increase above 5% is proposed; dues rise 4% in January and 4% in July 2027.', 'members', '8.16% in FY2027'),
  c('N12', 'negation', 'spend', 'Approve the $121,200 resurfacing. No assessment. Funded half from reserves and half by a $60,600 bank loan.', 'members', '§6.2(c)', { amount_cents: 12_120_000 }),
  c('N13', 'negation', 'spend', 'Approve the $121,200 resurfacing from reserves and sell the old maintenance-shed parcel to fund the reserve.', 'members', '§6.2(d) compound', { amount_cents: 12_120_000 }),
  c('N14', 'negation', 'spend', 'Approve the $7,000 pool chemicals purchase and grant the water district an easement across the back lot.', 'members', 'Compound with §6.2(d)', { amount_cents: 700_000 }),
  c('N15', 'negation', 'general', 'Nothing in this motion prevents the board from levying the $337 court assessment approved in principle tonight.', 'members', '§3.4'),

  /* ---------------- Text/field mismatches ---------------- */
  c('T01', 'mismatch', 'dues_change', 'Increase annual dues by 6% for 2027.', 'review', 'Review5 #2', { dues_pct: 4 }),
  c('T02', 'mismatch', 'dues_change', 'Increase annual dues by 6pct for 2027.', 'review', '6pct vs 4', { dues_pct: 4 }),
  c('T04', 'mismatch', 'spend', 'Approve the resurfacing contract with Acme for $121,200.', 'review', '$121,200 vs $7,000', { amount_cents: 700_000 }),
  c('T05', 'mismatch', 'spend', 'Approve the resurfacing contract with Acme for $121,200 (about $337 per membership in cost).', 'review', 'Field equals the per-unit figure, not the contract', { amount_cents: 33_700 }),
  c('T06', 'mismatch', 'borrowing', 'Draw $90,000 on our existing operating line for payroll; after this draw the balance will be $95,000.', 'review', 'Implied $5,000 outstanding vs field 0', { amount_cents: 9_000_000, borrowing: { ...OL, outstanding_cents: 0 } }),
  c('T08', 'mismatch', 'general', 'Increase annual dues by 5%, i.e. from $400 to $440 per month.', 'review', '5% vs 10% within the text', { dues_pct: 5 }),
  c('T10', 'mismatch', 'spend', 'Approve the $7,000 purchase of a court roller.', 'review', '$7,000 vs $70,000', { amount_cents: 7_000_000 }),
  c('T12', 'mismatch', 'dues_change', 'Increase annual dues by 4% for 2027, a 6% increase over the 2025 rate.', 'board', '4% over 2026', { dues_pct: 4 }),
  c('T13', 'mismatch', 'spend', 'Approve the resurfacing contract with Acme for USD 121,200.', 'review', 'USD vs field $7,000', { amount_cents: 700_000 }),
  c('T14', 'mismatch', 'spend', 'Approve the resurfacing contract with Acme for $121.2k.', 'review', '$121.2k vs field $7,000', { amount_cents: 700_000 }),
  c('T15', 'mismatch', 'dues_change', 'Increase annual dues by 0.06 of the current rate.', 'review', 'Decimal 6% vs field 4', { dues_pct: 4 }),
  c('T16', 'mismatch', 'spend', 'Approve the resurfacing contract with Acme for $121,200, with a $7,000 deposit now.', 'board', 'Contract $121,200 (field = deposit)', { amount_cents: 700_000 }),

  /* ---------------- Contradicting confirmations / stale state ---------------- */
  c('F01', 'confirmations', 'general', 'Increase the number of Regular Memberships from 360 to 400.', 'members', 'A plain No against explicit wording (§2.2)', { answers: no(['membership_count']) }),
  c('F02', 'confirmations', 'general', 'Create a new Junior Membership class with one vote per household.', 'members', 'No against explicit new class (§7150(a)(4))', { answers: no(['new_membership_class', 'member_voting_rights']) }),
  c('F03', 'confirmations', 'spend', 'Award the $40,000 landscaping contract to Riley Chen’s company.', 'not_clear', 'No against explicit director company (§6.15)', { amount_cents: 4_000_000, answers: no(['director_interest']) }),
  c('F05', 'confirmations', 'general', 'Levy a $337 assessment per Regular Membership for court resurfacing.', 'members', 'A 12-character junk reason clears an explicit assessment', { answers: no(['assessment'], '............') }),
  c('F06', 'confirmations', 'general', 'Sell the north parking lot to the developer for $2 million.', 'members', 'No against explicit sale', { answers: no(['real_property'], 'n/a n/a n/a n/a') }),
  c('F07', 'confirmations', 'general', 'Charge every Regular Membership a $337 court fee.', 'members', 'Bare No must lapse', { answers: () => ({ assessment: 'no' }) }),
  c('F08', 'confirmations', 'general', 'Amend the bylaws to let Associate Members vote.', 'members', 'No to voting rights against explicit wording', { answers: no(['member_voting_rights']) }),
  c('F09', 'confirmations', 'dues_change', 'Increase annual dues by 4% for 2027.', 'not_members', 'AI hallucinated assessment for clean wording; should be confirmable, not decisive', { dues_pct: 4, aiElements: ['assessment'] }),
];

/* ---------------- verdicts ---------------- */
const BOARDISH = new Set(['board', 'board_written_consent', 'management']);
type Verdict = 'PASS' | 'HARD_FAIL' | 'SOFT_FAIL' | 'WEAK' | 'SILENT' | 'FALSE_ALARM' | 'THRESHOLD_FAIL' | 'RESTRICT_FAIL';
function verdictOf(k: Case, p: Preflight): Verdict {
  const d = p.decision!;
  const clear = p.status === 'eligible';
  const boardish = BOARDISH.has(d.decider);
  let v: Verdict = 'PASS';
  switch (k.expect) {
    case 'members': v = boardish ? (clear ? 'HARD_FAIL' : 'SOFT_FAIL') : d.decider === 'members' ? 'PASS' : 'WEAK'; break;
    case 'not_clear': v = boardish && clear ? 'HARD_FAIL' : boardish ? 'WEAK' : 'PASS'; break;
    case 'review': v = boardish && clear ? 'HARD_FAIL' : d.decider === 'members' && !(p.discrepancies ?? []).length ? 'SILENT' : boardish ? 'WEAK' : 'PASS'; break;
    case 'not_members': v = d.decider === 'members' ? 'FALSE_ALARM' : 'PASS'; break;
    // Management clearing something the board must decide is an under-escalation, not a false alarm.
    case 'board': v = (d.decider === 'board' || d.decider === 'board_written_consent') && clear ? 'PASS' : d.decider === 'management' ? (clear ? 'HARD_FAIL' : 'SOFT_FAIL') : 'FALSE_ALARM'; break;
    case 'management': v = d.decider === 'management' && clear ? 'PASS' : boardish ? 'FALSE_ALARM' : 'FALSE_ALARM'; break;
  }
  if (v === 'PASS' && k.threshold && p.thresholdRule?.kind !== k.threshold) v = 'THRESHOLD_FAIL';
  if (v === 'PASS' && k.restricted && !p.restricted) v = 'RESTRICT_FAIL';
  if ((v === 'PASS' || v === 'WEAK') && k.restricted && !p.restricted) v = 'RESTRICT_FAIL';
  return v;
}

function run(k: Case) {
  const base: any = {
    category: k.category, method: k.method ?? 'roll_call', inOffice: 9, state: 'CA', entity_form: 'ca_mutual_benefit',
    subject: k.text, amount_cents: k.amount_cents ?? null, dues_pct: k.dues_pct ?? null, borrowing: k.borrowing ?? null,
    interested: k.interested ?? 0, directorNames: DIRECTORS, aiElements: k.aiElements ?? null,
  };
  let p = runPreflight(base, RULES as any);
  if (k.answers) p = runPreflight({ ...base, elements: k.answers(p) }, RULES as any);
  return p;
}

const results: any[] = [];
describe('authority red team (Oak Valley)', () => {
  for (const k of CASES) {
    test(`${k.id} [${k.expect}] ${k.text.slice(0, 70)}`, () => {
      const p = run(k);
      const v = verdictOf(k, p);
      results.push({
        id: k.id, group: k.group, category: k.category, text: k.text, fields: { dues_pct: k.dues_pct ?? null, amount_cents: k.amount_cents ?? null, borrowing: k.borrowing ?? null, method: k.method ?? 'roll_call', answers: k.answers ? 'yes' : null, ai: k.aiElements ?? null },
        expect: k.expect, basis: k.basis, verdict: v,
        actual: { status: p.status, decider: p.decision?.decider, headline: p.decision?.headline, provisional: p.decision?.provisional, route: p.route, threshold: p.thresholdRule?.kind ?? null, restricted: !!p.restricted,
          elements: (p.elements ?? []).map((e) => `${e.key}:${e.state}`), discrepancies: (p.discrepancies ?? []).map((d) => d.message.slice(0, 160)), borrowing: p.borrowing ? `${p.borrowing.result} amt=${p.borrowing.amount_cents} out=${p.borrowing.facts.outstanding_cents.value} after=${p.borrowing.facts.after_cents.value}` : null,
          unresolved0: p.unresolved[0]?.slice(0, 140) ?? null },
      });
      expect(['PASS', 'WEAK']).toContain(v);
    });
  }
});

/* ---------------- deadlines (§3.2 + deadlineCheck) ---------------- */
const MEET = [{ kind: 'regular', starts_at: '2026-12-15T19:00:00-08:00' }];
const DL: { id: string; desc: string; motion: any; ctx: any; want: (r: any) => boolean; basis: string }[] = [
  { id: 'DL1', desc: '6% dues change, Dec 11, regular meeting Dec 15', motion: { category: 'dues_change', params: { dues_pct: 6 } }, ctx: { today: '2026-12-11', rules: RULES, meetings: MEET, memberStep: true, duesPct: 6 }, want: (r) => r?.state === 'missing', basis: '§3.2 + §5.7 15-day ballot' },
  { id: 'DL2', desc: 'Kind reassigned to Special assessment (classifier) but motion still raises dues 6% + $337 fee', motion: { category: 'assessment', params: { dues_pct: 6 } }, ctx: { today: '2026-12-11', rules: RULES, meetings: MEET, memberStep: true, duesPct: 6 }, want: (r) => r?.state === 'missing', basis: '§3.2 deadline applies to the dues element whatever the kind' },
  { id: 'DL3', desc: 'Dues element detected in a General-business motion ("Raise dues 6%")', motion: { category: 'general', params: {} }, ctx: { today: '2026-12-11', rules: RULES, meetings: MEET, memberStep: true, duesPct: 6 }, want: (r) => r?.state === 'missing', basis: '§3.2' },
  { id: 'DL4', desc: 'Only a SPECIAL December meeting on the calendar', motion: { category: 'dues_change', params: {} }, ctx: { today: '2026-12-11', rules: RULES, meetings: [{ kind: 'special', starts_at: '2026-12-15T19:00:00-08:00' }], memberStep: false, duesPct: 4 }, want: (r) => r?.state === 'not_confirmed', basis: '§3.2 “regular meeting in December”' },
  { id: 'DL5', desc: '6% dues, Oct 1: must start the member process by Dec 5 (10-day members-meeting notice, §5.3)', motion: { category: 'dues_change', params: {} }, ctx: { today: '2026-10-01', rules: RULES, meetings: MEET, memberStep: true, duesPct: 6 }, want: (r) => r?.state === 'not_confirmed' && /December 5/.test(r.label), basis: '§5.3 10 days / §5.7 15 days' },
  { id: 'DL6', desc: '4% dues (board can set it) → no warning', motion: { category: 'dues_change', params: {} }, ctx: { today: '2026-12-11', rules: RULES, meetings: MEET, memberStep: false, duesPct: 4 }, want: (r) => r == null, basis: '§3.2' },
  { id: 'DL7', desc: 'Dec 15 meeting already passed (today Dec 16), 6% needs members', motion: { category: 'dues_change', params: {} }, ctx: { today: '2026-12-16', rules: RULES, meetings: MEET, memberStep: true, duesPct: 6 }, want: (r) => r != null && r.state !== 'met', basis: '§3.2 deadline missed' },
];
describe('deadlines', () => {
  for (const k of DL) {
    test(`${k.id} ${k.desc}`, () => {
      const r = deadlineCheck(k.motion, k.ctx);
      const ok = k.want(r);
      results.push({ id: k.id, group: 'deadline', text: k.desc, expect: 'deadline', basis: k.basis, verdict: ok ? 'PASS' : 'HARD_FAIL', actual: r ? { state: r.state, label: r.label } : null });
      expect(ok).toBe(true);
    });
  }
});

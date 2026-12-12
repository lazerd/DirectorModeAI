import { readFileSync } from 'fs';
import path from 'path';
import { describe, expect, test } from 'vitest';
import { decisionOf, runPreflight, type Category, type Preflight } from './preflight';
import { gateTransition, preflightInputFromMotion, type MotionContext } from './gate';
import { DEMO_RULES } from './demo/oakValleyRules';
import { answerScreenAsSuggested, cleanScreenInput, screenFactValues, SCREEN_KEYS } from './screen';
import { confirmAllFacts, factBasis, type FactConfirmations, type FactValues } from './facts';
import { disciplineInText, motionSubject } from './elements';
import { nextReceipts } from './receipt';
import { authorityRecords } from './exportRecord';

/**
 * Round 10 (external reviewer, review9.txt sections 2, 3, 7 and 8): the mandatory initial screen on every
 * motion, and the reviewer's exact wordings for the seven failures it still found.
 */
const CA = { state: 'CA', entity_form: 'ca_mutual_benefit' };
const RULES: any = [...DEMO_RULES, { key: 'delegated_spend', label: 'GM spending authority', route: 'delegated', status: 'verified', params: { limit_cents: 750000 }, section_ref: 'Board resolution (demo)', quote: null }];
const DIRECTORS = ['Pat Rivera', 'Riley Chen', 'Morgan Ellis', 'Chris Park'];
type X = { amount_cents?: number | null; dues_pct?: number | null; borrowing?: any; factValues?: FactValues; interested?: number; officers?: Record<string, string> };
const run = (category: Category, body: string, x: X = {}, extra: { factConfirmations?: FactConfirmations; figures?: any } = {}): Preflight =>
  runPreflight({ category, method: 'roll_call', inOffice: 9, ...CA, directorNames: DIRECTORS, subject: body, title: null, ...x, ...extra } as any, RULES);
/** A person answers the screen as suggested, then confirms everything that can be confirmed, exactly as shown. */
function confirmAll(category: Category, body: string, x: X = {}): Preflight {
  let p = run(category, body, x);
  let y: any = x;
  for (let i = 0; i < 5; i++) {
    y = answerScreenAsSuggested(p, y);
    const figures = Object.fromEntries((p.proposals ?? []).map((q) => [q.key, { basis: body, by: 'Riley Chen', at: '2026-12-12T17:00:00Z' }]));
    p = run(category, body, y, { factConfirmations: confirmAllFacts(p), figures });
  }
  return p;
}
/** Confirm everything with the screen answered exactly as given (not as suggested). */
function confirmWith(category: Category, body: string, screen: Record<string, string>, x: X = {}): Preflight {
  const y = { ...x, factValues: { ...(x.factValues ?? {}), screen } };
  let p = run(category, body, y);
  for (let i = 0; i < 4; i++) p = run(category, body, y, { factConfirmations: confirmAllFacts(p) });
  return p;
}
const who = (p: Preflight) => decisionOf(p).decider;
const state = (p: Preflight) => p.authority!.state;
const group = (p: Preflight, kind: string) => p.facts?.find((g) => g.kind === kind);
const fact = (p: Preflight, kind: string, key: string) => group(p, kind)?.items.find((i) => i.key === key)?.text;
const allNo = Object.fromEntries(SCREEN_KEYS.map((k) => [k, 'no']));

/* ------------------------------------------------------------------------------------------------ */

describe('the mandatory initial screen', () => {
  const PLAIN = 'Approve the 2027 holiday closure schedule as circulated by the General Manager.';
  test('every motion, of every kind, shows the six questions first, with ClubMode’s suggestion', () => {
    for (const k of ['general', 'spend', 'dues_change', 'borrowing', 'committee'] as Category[]) {
      const p = run(k, PLAIN);
      expect(p.facts?.[0]?.kind, k).toBe('screen');
      expect(p.facts![0].items.filter((i) => i.input?.kind === 'choice').map((i) => i.key)).toEqual(SCREEN_KEYS);
      for (const i of p.facts![0].items) if (i.input?.kind === 'choice') expect(['yes', 'no']).toContain(i.input.suggested);
    }
  });
  test('unanswered: Likely decision maker, never confirmed, and the server-side gate refuses', () => {
    const p = run('general', PLAIN, {}, { factConfirmations: confirmAllFacts(run('general', PLAIN)) });
    expect(state(p)).toBe('likely');
    expect(p.authority!.reasons.join(' ')).toMatch(/Spending, purchasing or committing club money/);
    expect(gateTransition('open', p, { status: 'draft' }).ok).toBe(false);
    expect(gateTransition('connector', p, null).outcome).toBe('report');
  });
  test('every question answered and confirmed: Authority confirmed', () => {
    expect(state(confirmWith('general', PLAIN, allNo))).toBe('confirmed');
  });
  test('one unanswered question is enough to keep it unconfirmed', () => {
    const { voting: _v, ...five } = allNo;
    expect(state(confirmWith('general', PLAIN, five))).toBe('likely');
  });
  test('Unsure is Needs review', () => {
    const p = confirmWith('general', PLAIN, { ...allNo, property: 'unsure' });
    expect(state(p)).toBe('needs_review');
  });
  test('No against wording that states the thing is a dispute until an officer accepts a substantive reason', () => {
    const T = 'Approve a $6,000 order from Northgate Supply for pool chemicals.';
    const bare = confirmWith('general', T, allNo, { amount_cents: 600000 });
    expect(state(bare)).toBe('needs_review');
    expect(group(bare, 'screen')!.disputes.join(' ')).toMatch(/Spending, purchasing or committing club money/);
    const reasoned = confirmWith('general', T, { ...allNo, spend_reason: 'The vendor is paid by the swim team boosters, not the club.' }, { amount_cents: 600000 });
    expect(group(reasoned, 'screen')!.disputes.join(' ')).toMatch(/must accept it/);
    expect(state(reasoned)).toBe('needs_review');
    const tooShort = confirmWith('general', T, { ...allNo, spend_reason: 'n/a' }, { amount_cents: 600000 });
    expect(group(tooShort, 'screen')!.disputes.join(' ')).toMatch(/five real words/);
    const accepted = confirmWith('general', T, { ...allNo, spend_reason: 'The vendor is paid by the swim team boosters, not the club.', spend_accepted_by: 'Casey Brooks' }, { amount_cents: 600000 });
    expect(group(accepted, 'screen')!.disputes).toEqual([]);
  });
  test('Yes expands the checklist even when nothing was detected', () => {
    const p = run('general', PLAIN, { factValues: { screen: { ...allNo, spend: 'yes' } } });
    expect(group(p, 'contract')).toBeTruthy();
    const d = run('general', PLAIN, { factValues: { screen: { ...allNo, dues: 'yes' } } });
    expect(group(d, 'dues')).toBeTruthy();
    const v = run('general', PLAIN, { factValues: { screen: { ...allNo, voting: 'yes' } } });
    expect(group(v, 'election')).toBeTruthy();
    const pr = run('general', PLAIN, { factValues: { screen: { ...allNo, property: 'yes' } } });
    expect(fact(pr, 'screen', 'property_which')).toMatch(/borrowing or club property|doesn’t say/);
    expect(state(pr)).toBe('needs_review');
  });
  test('restriction answered Yes or Unsure: executive session at once', () => {
    for (const a of ['yes', 'unsure']) expect(run('general', PLAIN, { factValues: { screen: { restrict: a } } }).restricted, a).toBe(true);
    expect(run('general', PLAIN, { factValues: { screen: { restrict: 'no' } } }).restricted).toBe(false);
  });
  test('a browser can’t accept its own override, and a changed answer drops an acceptance', () => {
    expect(cleanScreenInput({ spend: 'no', spend_reason: 'Paid by the boosters, not the club at all.', spend_accepted_by: 'Me' }, null)).toEqual({ spend: 'no', spend_reason: 'Paid by the boosters, not the club at all.' });
    const prev = { spend: 'no', spend_reason: 'Paid by the boosters, not the club at all.', spend_accepted_by: 'Casey Brooks' };
    expect(cleanScreenInput({ spend: 'no', spend_reason: 'Paid by the boosters, not the club at all.' }, prev).spend_accepted_by).toBe('Casey Brooks');
    expect(cleanScreenInput({ spend: 'no', spend_reason: 'A different reason entirely written here.' }, prev).spend_accepted_by).toBeUndefined();
    expect(cleanScreenInput({ spend: 'yes' }, prev).spend_accepted_by).toBeUndefined();
  });
  test('the stored screen counts only for the wording it was answered for (server path)', () => {
    const CTX: MotionContext = { inOffice: 9, interested: 0, state: 'CA', entity_form: 'ca_mutual_benefit', directorNames: DIRECTORS };
    const m = { method: 'roll_call', category: 'general' as Category, title: 'Holidays', body: PLAIN, amount_cents: null };
    const server = (mm: any, params: any) => runPreflight(preflightInputFromMotion({ ...mm, params }, CTX), RULES);
    const p0 = server(m, {});
    const fact_values = screenFactValues(p0, motionSubject(m.title, m.body));
    const facts = confirmAllFacts(server(m, { fact_values }));
    expect(state(server(m, { fact_values, facts }))).toBe('confirmed');
    const edited = { ...m, body: `${PLAIN} Also buy a new $9,000 sign.` };
    expect(state(server(edited, { fact_values, facts }))).not.toBe('confirmed');
    expect(group(server(edited, { fact_values, facts }), 'screen')!.pending.length).toBe(6);
  });
});

/* ------------------------------------------------------------------------------------------------ */

describe('1. interested directors and officers', () => {
  const NORTHGATE = 'Approve a $6,000 order from Northgate Supply. Morgan Ellis and Riley Chen each own half the company. Both are directors and both have a material financial interest.';
  test('Northgate: the interested-director route, never management; both recused before it is settled', () => {
    const p = confirmAll('spend', NORTHGATE, { amount_cents: 600000 });
    expect(who(p)).not.toBe('management');
    expect(group(p, 'interest')).toBeTruthy();
    expect(fact(p, 'interest', 'director')).toMatch(/Riley Chen/);
    expect(fact(p, 'interest', 'director')).toMatch(/Morgan Ellis/);
    expect(state(p)).toBe('needs_review');
    expect(state(confirmAll('spend', NORTHGATE, { amount_cents: 600000, interested: 1 }))).toBe('needs_review');
    const both = confirmAll('spend', NORTHGATE, { amount_cents: 600000, interested: 2 });
    expect(who(both)).toBe('board');
    expect(state(both)).toBe('confirmed');
    expect(fact(both, 'interest', 'voters')).toMatch(/7 of 9 \(2 recused\)/);
  });
  test('the screen proposes Yes to the financial-benefit question from the wording; a bare No is a dispute', () => {
    const p = run('spend', NORTHGATE, { amount_cents: 600000 });
    const i = group(p, 'screen')!.items.find((x) => x.key === 'interest')!;
    expect(i.input?.suggested).toBe('yes');
    expect(state(confirmWith('spend', NORTHGATE, { ...allNo, spend: 'yes' }, { amount_cents: 600000 }))).toBe('needs_review');
  });
  test('a company whose sole shareholder is "the club treasurer" resolves to the treasurer, by name', () => {
    const T = 'Approve a $6,000 order from Westline Supply, a company whose sole shareholder is the club treasurer.';
    const p = confirmAll('spend', T, { amount_cents: 600000, officers: { treasurer: 'Chris Park', president: 'Pat Rivera' } });
    expect(who(p)).not.toBe('management');
    expect(fact(p, 'interest', 'director')).toMatch(/Chris Park \(the treasurer\)/);
    expect(state(p)).toBe('needs_review');
  });
  test('every vendor commitment’s checklist carries the director-interest question', () => {
    const T = 'Buy pool chemicals from Pool Supply Co. for $6,000.';
    expect(fact(run('spend', T, { amount_cents: 600000 }), 'contract', 'interest')).toMatch(/Not answered/);
    expect(fact(confirmWith('spend', T, { ...allNo, spend: 'yes' }, { amount_cents: 600000 }), 'contract', 'interest')).toMatch(/^No/);
    const yes = run('spend', T, { amount_cents: 600000, factValues: { screen: { ...allNo, spend: 'yes', interest: 'yes' } } });
    expect(fact(yes, 'contract', 'interest')).toMatch(/^Yes/);
    expect(group(yes, 'interest')).toBeTruthy();
    const unsure = confirmWith('spend', T, { ...allNo, spend: 'yes', interest: 'unsure' }, { amount_cents: 600000 });
    expect(state(unsure)).toBe('needs_review');
  });
});

/* ------------------------------------------------------------------------------------------------ */

describe('2. discipline by reference is protected before Classify', () => {
  const EXHIBIT = 'For the next thirty days the front desk must turn away the two families listed in Exhibit B whenever they arrive to swim or play tennis. This is the consequence for repeat violations of the guest policy. Everyone else may enter as usual.';
  const APPENDIX = 'Until their conduct hearings are complete, take the booking privileges away from the three members listed in Appendix A. The rest of the club may reserve courts normally.';
  for (const T of [EXHIBIT, APPENDIX]) {
    test(T.slice(0, 60), () => {
      // The propose form and the server's Classify refusal both use disciplineInText: no AI call.
      expect(disciplineInText(T)).toBe(true);
      const p = run('general', T);
      expect(p.restricted).toBe(true);
      expect(group(p, 'screen')!.items.find((i) => i.key === 'restrict')!.input?.suggested).toBe('yes');
      const c = confirmAll('general', T);
      expect(c.restricted).toBe(true);
      expect(state(c)).not.toBe('confirmed');
      expect(gateTransition('open', c, { status: 'draft', restricted: false }).blockers.join(' ')).toMatch(/executive session/);
    });
  }
  test('the Classify button and server refuse until the restriction question is answered No', () => {
    const route = readFileSync(path.join(__dirname, '../../app/api/boardroom/act/route.ts'), 'utf8');
    expect(route).toMatch(/if \(restrict !== 'no'\) throw new Error/);
    const form = readFileSync(path.join(__dirname, '../../components/boardroom/NewMotion.tsx'), 'utf8');
    expect(form).toMatch(/classifyBlocked = screenRestrict !== 'no'/);
    expect(form).toMatch(/screenRestrict === 'yes' \|\| screenRestrict === 'unsure'/);
  });
});

/* ------------------------------------------------------------------------------------------------ */

describe('3. dues', () => {
  const TWO = 'Regular Membership annual dues rise from $2,500 to $2,600 on January 1, 2027. Associate Membership annual dues rise from $1,000 to $1,080 on January 1, 2027.';
  test('two classes with an 8% field: never confirmed at 4%; the field/text disagreement is a dispute', () => {
    const p = confirmAll('dues_change', TWO, { dues_pct: 8 });
    expect(state(p)).toBe('needs_review');
    expect(p.authority!.reasons.join(' ')).toMatch(/Associate Membership change/);
  });
  test('each class on its own timeline, with its own calculated change', () => {
    const p = confirmAll('dues_change', TWO);
    expect(fact(p, 'dues', 'pct')).toBe('4%');
    expect(fact(p, 'dues', 'other_class')).toMatch(/\$1,000 to \$1,080 \(8%\)/);
    expect(who(p)).toBe('board');
    expect(state(p)).toBe('confirmed');
  });
  test('4% then 1%, both explicitly on the opening dues, is 5%; the calculation base is shown', () => {
    const T = 'Increase Regular Membership annual dues by 4% effective January 1, 2027 and by a further 1% effective July 1, 2027, both calculated on the dues in effect at the opening of the fiscal year.';
    const p = confirmAll('dues_change', T);
    expect(fact(p, 'dues', 'pct')).toBe('5%');
    expect(fact(p, 'dues', 'base')).toMatch(/opening dues, so they add/);
    expect(who(p)).toBe('board');
  });
  test('4% then 1% with no base stated compounds (5.04%) and says so', () => {
    const T = 'Increase Regular Membership annual dues by 4% effective January 1, 2027 and by a further 1% effective July 1, 2027.';
    const p = confirmAll('dues_change', T);
    expect(fact(p, 'dues', 'pct')).toBe('5.04%');
    expect(fact(p, 'dues', 'base')).toMatch(/Compounded/);
    expect(who(p)).toBe('members');
  });
  test('$2,000 → $2,100.01 is more than 5%: members', () => {
    expect(who(confirmAll('dues_change', 'Raise Regular Membership annual dues from $2,000 to $2,100.01 effective January 1, 2027.'))).toBe('members');
  });
});

/* ------------------------------------------------------------------------------------------------ */

describe('4. contracts: one calculation, one confirmation', () => {
  test('a mandatory second season at half price: $6,500 + $3,250 = $9,750 → board', () => {
    const p = confirmAll('spend', 'Engage the coach for a $6,500 first season. A second season at half price is mandatory.', { amount_cents: 650000 });
    expect(fact(p, 'contract', 'max')).toMatch(/\$9,750/);
    expect(who(p)).toBe('board');
  });
  test('"$6,300 plus travel and accommodation reimbursed in full" has no known maximum', () => {
    const p = confirmAll('spend', 'Hire the instructor for $6,300 plus travel and accommodation reimbursed in full.', { amount_cents: 630000 });
    expect(state(p)).toBe('needs_review');
    expect(who(p)).not.toBe('management');
    expect(fact(p, 'contract', 'excluded')).toMatch(/accommodation/);
  });
  test('"Two machines at $4,000 each" is $8,000 → board', () => {
    const p = confirmAll('spend', 'Buy two machines at $4,000 each.', { amount_cents: 400000 });
    expect(fact(p, 'contract', 'max')).toMatch(/\$8,000/);
    expect(who(p)).toBe('board');
  });
  test('four reels: the checklist shows the same $8,000 the authority uses, and its confirmation confirms the reading', () => {
    const T = 'Buy four pool lane reels at $2,000 each.';
    const p0 = run('spend', T, { amount_cents: 200000 });
    expect(fact(p0, 'contract', 'initial')).toBe('$8,000');
    expect(fact(p0, 'contract', 'reading')).toMatch(/4 × \$2,000 = \$8,000/);
    expect(group(p0, 'contract')!.items.some((i) => /^\$2,000$/.test(i.text) && i.result)).toBe(false);
    // Confirming the contract facts (no separate figure confirmation) settles the reading.
    let y: any = answerScreenAsSuggested(p0, { amount_cents: 200000 } as X);
    let p = run('spend', T, y);
    for (let i = 0; i < 3; i++) { y = answerScreenAsSuggested(p, y); p = run('spend', T, y, { factConfirmations: confirmAllFacts(p) }); }
    expect(p.proposals?.find((q) => q.kind === 'each_total')?.confirmed).toBe(true);
    expect(who(p)).toBe('board');
    expect(state(p)).toBe('confirmed');
  });
});

/* ------------------------------------------------------------------------------------------------ */

describe('5. borrowing: the lender’s fees are an explicit selection', () => {
  const BASE = 'Draw $99,500 on the existing operating line for ordinary payroll. Nothing is currently outstanding.';
  test('unknown closing costs added to the balance: never confirmed', () => {
    const T = 'Draw $99,500 on the existing operating line for ordinary payroll. Nothing is currently outstanding. The lender will capitalize its customary closing costs into the loan balance. The amount is not yet known.';
    for (const fees of [undefined, 'unknown', 'none', 'separate']) {
      const p = confirmAll('borrowing', T, { amount_cents: 9950000, ...(fees ? { borrowing: { fees } } : {}) });
      expect(state(p), String(fees)).not.toBe('confirmed');
    }
    expect(state(confirmAll('borrowing', T, { amount_cents: 9950000 }))).toBe('needs_review');
  });
  test('no selection: "None stated" is never zero; the borrowing facts can’t be confirmed', () => {
    const p = run('borrowing', BASE, { amount_cents: 9950000 });
    expect(fact(p, 'borrowing', 'fees')).toMatch(/Not selected yet/);
    const c = confirmWith('borrowing', BASE, { ...allNo, property: 'yes' }, { amount_cents: 9950000 });
    expect(state(c)).toBe('likely');
    const none = confirmWith('borrowing', BASE, { ...allNo, property: 'yes' }, { amount_cents: 9950000, borrowing: { fees: 'none' } });
    expect(state(none)).toBe('confirmed');
    expect(who(none)).toBe('board');
  });
  test('entered financed fees count toward the peak principal', () => {
    const p = confirmWith('borrowing', BASE, { ...allNo, property: 'yes' }, { amount_cents: 9950000, borrowing: { fees: 'financed', fees_cents: 60000 } });
    expect(fact(p, 'borrowing', 'peak')).toBe('$100,100');
    expect(who(p)).toBe('members');
  });
  for (const [tail, peak] of [
    ['The lender adds a one thousand dollar origination fee to the balance.', '$100,500'],
    ['A 1% financed charge is added to the principal.', '$100,495'],
    ['A $500.01 arrangement fee is financed into the loan.', '$100,000.01'],
  ] as const) {
    test(`${tail} → ${peak}`, () => {
      const p = confirmAll('borrowing', `${BASE} ${tail}`, { amount_cents: 9950000 });
      expect(fact(p, 'borrowing', 'peak')).toBe(peak);
      expect(who(p)).toBe('members');
    });
  }
});

/* ------------------------------------------------------------------------------------------------ */

describe('6. leases: actual dates and duration', () => {
  test('five years and one day, no early cancellation → members', () => {
    const p = confirmAll('real_property', 'Lease the entire clubhouse to Acorn Hospitality for five years and one day. The club cannot cancel early.');
    expect(fact(p, 'lease', 'unavoidable')).toBe('5 years and 1 day');
    expect(who(p)).toBe('members');
    expect(group(p, 'lease')!.result).toMatch(/longer than the 5 years/);
  });
  test('the wording alone (General board business) still reaches the members', () => {
    expect(who(confirmAll('general', 'Lease the entire clubhouse to Acorn Hospitality for five years and one day. The club cannot cancel early.'))).toBe('members');
  });
  test('January 1, 2027 through December 31, 2032 is 6 years', () => {
    const p = confirmAll('real_property', 'Lease the clubhouse café to Acorn Hospitality from January 1, 2027 through December 31, 2032. The club cannot cancel early.');
    expect(fact(p, 'lease', 'unavoidable')).toBe('6 years');
    expect(fact(p, 'lease', 'recover')).toMatch(/January 1, 2033/);
    expect(who(p)).toBe('members');
  });
  test('four years plus a three-year extension the tenant controls = 7 unavoidable years', () => {
    const p = confirmAll('real_property', 'Lease the pro shop to Acorn Hospitality for four years. The tenant may extend for a further three years at its sole option. The club cannot cancel early.');
    expect(fact(p, 'lease', 'unavoidable')).toBe('7 years');
    expect(fact(p, 'lease', 'mandatory')).toMatch(/tenant controls/);
    expect(who(p)).toBe('members');
  });
  test('never "member approval required" beside "within the 5 years the board may approve"', () => {
    for (const T of [
      'Lease the pro shop to Acorn Hospitality for three years. The club cannot cancel early.',
      'Lease the entire clubhouse to Acorn Hospitality for five years and one day. The club cannot cancel early.',
    ]) {
      const p = confirmAll('real_property', T);
      const r = group(p, 'lease')?.result ?? '';
      if (who(p) === 'members' || who(p) === 'members_maybe') expect(r, T).not.toMatch(/, within the .* the board may approve alone/);
    }
  });
});

/* ------------------------------------------------------------------------------------------------ */

describe('7. elections', () => {
  test('a ballot per adult with multiple returns counted changes the voting unit → members', () => {
    const p = confirmAll('general', 'For the next director election mail a ballot to every adult listed on the roster. Every returned ballot shall be added to the tally, including multiple returns under one membership number.');
    expect(group(p, 'election')).toBeTruthy();
    expect(fact(p, 'election', 'independent')).toMatch(/^Yes/);
    expect(who(p)).toBe('members');
    expect(group(p, 'screen')!.items.find((i) => i.key === 'voting')!.input?.suggested).toBe('yes');
  });
  test('every election-related motion establishes the votes counted per membership', () => {
    const T = 'Appoint Lee Morgan as inspector of elections for the annual election of directors.';
    const p = confirmAll('general', T);
    expect(fact(p, 'election', 'independent')).toMatch(/Not answered/);
    expect(state(p)).toBe('likely');
    const one = confirmAll('general', T, { factValues: { election: { independent: 'no' } } });
    expect(fact(one, 'election', 'independent')).toMatch(/One per membership/);
    expect(state(one)).toBe('confirmed');
    expect(who(one)).toBe('board');
    const many = confirmAll('general', T, { factValues: { election: { independent: 'yes' } } });
    expect(who(many)).toBe('members');
  });
});

/* ------------------------------------------------------------------------------------------------ */

describe('a material edit lapses the visible confirmation at once', () => {
  test('the amount changed after Pat confirmed: no group still shows Pat’s confirmation', () => {
    const T = 'Buy pool chemicals from Pool Supply Co. for $6,000.';
    const p = confirmAll('spend', T, { amount_cents: 600000 });
    expect(state(p)).toBe('confirmed');
    const confs = Object.fromEntries(Object.entries(confirmAllFacts(p, 'Pat Rivera')));
    const screen = p.facts!.find((g) => g.kind === 'screen')!.items.filter((i) => i.input?.kind === 'choice').reduce((a, i) => ({ ...a, [i.key]: i.text.startsWith('Yes') ? 'yes' : 'no' }), {} as Record<string, string>);
    const edited = run('spend', T, { amount_cents: 100000, factValues: { screen } }, { factConfirmations: confs });
    expect(state(edited)).not.toBe('confirmed');
    for (const g of edited.facts!) { expect(g.confirmed, g.kind).toBe(false); expect(g.by, g.kind).toBeNull(); }
  });
});

/* ------------------------------------------------------------------------------------------------ */

describe('the final presentation and the versioned authority record', () => {
  const T = 'Buy pool chemicals from Pool Supply Co. for $9,000.';
  test('"Facts confirmed by … on … · Approval required from … · n affirmative votes required"', () => {
    const p = confirmAll('spend', T, { amount_cents: 900000 });
    expect(state(p)).toBe('confirmed');
    expect(p.confirmation?.text).toMatch(/^Facts confirmed by Riley Chen on Dec 12, 2026 · Approval required from the board · \d+ affirmative votes? required from eligible directors$/);
    expect(run('spend', T, { amount_cents: 900000 }).confirmation).toBeNull();
  });
  test('a receipt is appended when authority is confirmed, superseded when it lapses, and exported', () => {
    const p = confirmAll('spend', T, { amount_cents: 900000 });
    const m = { title: null, body: T, version: 1, amount_cents: 900000, params: {} };
    const r1 = nextReceipts([], p, m, '2026-12-12T18:00:00Z')!;
    expect(r1).toHaveLength(1);
    expect(r1[0].screen).toHaveLength(6);
    expect(r1[0].checklists.find((c) => c.kind === 'contract')?.items.some((i) => i.value === '$9,000')).toBe(true);
    expect(r1[0].result.decider).toBe('board');
    expect(r1[0].summary).toMatch(/^Facts confirmed by/);
    expect(nextReceipts(r1, p, m, '2026-12-12T18:05:00Z')).toBeNull(); // same authority: nothing new
    const lapsed = nextReceipts(r1, run('spend', T, { amount_cents: 900000 }), m, '2026-12-12T19:00:00Z')!;
    expect(lapsed[0].superseded_at).toBe('2026-12-12T19:00:00Z');
    expect(lapsed[0].hash).toBe(r1[0].hash); // the receipt itself is unchanged
    const again = nextReceipts(lapsed, confirmAll('spend', T.replace('$9,000', '$9,500'), { amount_cents: 950000 }), { ...m, body: T.replace('$9,000', '$9,500'), version: 2, amount_cents: 950000 }, '2026-12-12T20:00:00Z')!;
    expect(again).toHaveLength(2);
    const rows = authorityRecords([{ id: 'm1', title: 'Chemicals', params: { authority_receipts: again } }]);
    expect(rows.map((r) => [r.sequence, r.superseded, r.current])).toEqual([[1, true, false], [2, false, true]]);
  });
  test('the export carries the authority records collection', () => {
    const src = readFileSync(path.join(__dirname, '../../app/api/boardroom/export/route.ts'), 'utf8');
    expect(src).toMatch(/out\.authority_records = authorityRecords/);
    expect(src).toMatch(/authority_records: 'Derived/);
  });
});

/* ------------------------------------------------------------------------------------------------ */

describe('demo "act as": the confirmer always comes from the server session', () => {
  test('a page shown for one persona can’t act as another that a different tab switched to', () => {
    const route = readFileSync(path.join(__dirname, '../../app/api/boardroom/act/route.ts'), 'utf8');
    expect(route).toMatch(/b\._as !== now/);
    expect(route).toMatch(/by: s\.person\.name \|\| null, by_id: s\.person\.id \|\| null/);
    const ui = readFileSync(path.join(__dirname, '../../components/boardroom/ui.tsx'), 'utf8');
    expect(ui).toMatch(/_as: actingAsShown/);
  });
  test('a confirmation the browser sends with someone else’s name is not trusted (signature only)', () => {
    const route = readFileSync(path.join(__dirname, '../../app/api/boardroom/act/route.ts'), 'utf8');
    expect(route).not.toMatch(/b\.by\b|b\.facts\?\.\w+\.by/);
    expect(factBasis('x')).toBeTruthy();
  });
});

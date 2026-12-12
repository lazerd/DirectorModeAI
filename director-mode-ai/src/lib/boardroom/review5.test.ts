import { describe, expect, test } from 'vitest';
import { detectElements, detectElementsDetailed, resolveElements, sameWording, type ElementAnswer } from './elements';
import { authorityText, decisionOf, runPreflight, NUMBERS_HEADLINE, type Category } from './preflight';
import { numberConflicts, moneyInText } from './numbers';
import { borrowingCheck, borrowingScenarios, operatingLineException } from './borrowing';
import { DEMO_RULES } from './demo/oakValleyRules';

/**
 * Round 5 review: "Authority clear" only when the wording, the structured fields, the confirmed elements
 * and the rules (with their exceptions) agree. Each case is the reviewer's exact input, tested before and
 * after "Classify with AI" (which may change the kind and add element suggestions, but never a field the
 * proposer already filled in).
 */
const CA = { state: 'CA', entity_form: 'ca_mutual_benefit' };
const RULES = [...DEMO_RULES, { key: 'delegated_spend', label: 'GM spending authority', route: 'delegated' as const, status: 'verified' as const, params: { limit_cents: 750000 }, section_ref: 'Board resolution (demo)', quote: null }];
const pf = (category: Category, title: string, body: string, extra: Record<string, unknown> = {}) =>
  runPreflight({ category, method: 'roll_call', inOffice: 9, ...CA, subject: [title, body].filter(Boolean).join('. '), ...extra } as any, RULES);
const el = (p: ReturnType<typeof pf>, key: string) => p.elements!.find((e) => e.key === key);
const BORROW = DEMO_RULES.find((r) => r.key === 'borrowing')!;

describe('Problem 1: a mandatory charge called a fee is tested as an assessment', () => {
  const title = '2027 dues and courts';
  const body = 'Raise annual dues by 4% and charge every Regular Membership a $337 one-time court improvement fee.';
  const fields = { dues_pct: 4, amount_cents: 33700 };

  test('before Classify: not "Authority clear"; the assessment question is asked, quoting the sentence', () => {
    const p = pf('dues_change', title, body, fields);
    expect(p.status).not.toBe('eligible');
    expect(p.status).toBe('confirm_elements');
    expect(decisionOf(p).headline).toBe('Member approval required');
    const a = el(p, 'assessment')!;
    expect(a.state).toBe('suggested');
    expect(a.sentences).toEqual([body]);
    expect(a.question).toMatch(/mandatory charge, whatever it’s called .* capital project, a deficit or another club cost/);
    expect(a.note).toMatch(/^Section 3\.4 defines an assessment by what a charge pays for, not by its name/);
    expect(p.discrepancies).toEqual([]);
  });
  test('after Classify: the same answer', () => {
    const before = pf('dues_change', title, body, fields);
    const after = pf('assessment', title, body, { ...fields, aiElements: ['assessment', 'dues_increase'] });
    expect(decisionOf(after).headline).toBe(decisionOf(before).headline);
    expect(decisionOf(after).decider).toBe('members');
  });
  test('a plain "No" is not enough: the wording states a mandatory per-membership charge', () => {
    const key = el(pf('dues_change', title, body, fields), 'assessment')!.evidenceKey;
    const no = pf('dues_change', title, body, { ...fields, elements: { assessment: { answer: 'no', evidence: key } } });
    expect(no.status).toBe('discrepancy');
    expect(no.discrepancies![0].message).toBe('You selected No, but the motion says “charge every Regular Membership a $337 one-time court improvement fee.” Resolve this before relying on the voting rule: correct the wording, or record why it isn’t a member assessment.');
    expect(decisionOf(no).headline).toBe('Member approval required');
    // With the exemption recorded, the 4% dues change is the board's, but the proposer's override of explicit
    // wording isn't final until someone else (the secretary or president) accepts it.
    const reason = 'It is a fee for a court-booking service members choose to use.';
    const why = pf('dues_change', title, body, { ...fields, elements: { assessment: { answer: 'no', evidence: key, reason } } });
    expect(decisionOf(why).headline).toBe('Board vote at a meeting');
    expect(why.status).toBe('discrepancy');
    expect(why.discrepancies!.map((d) => d.kind)).toEqual(['override']);
    expect(el(why, 'assessment')!.override).toBe(true);
    const accepted = pf('dues_change', title, body, { ...fields, elements: { assessment: { answer: 'no', evidence: key, reason, accepted_by: 'Casey Brooks' } } });
    expect(accepted.status).toBe('eligible');
    expect(decisionOf(accepted).headline).toBe('Board vote at a meeting');
  });
  test('other names for the same thing', () => {
    for (const w of [
      'Charge each household a $500 capital charge for the pool.',
      'Every Regular Membership will pay a $250 clubhouse renovation contribution.',
      'Bill every member a one-time $200 facilities fee to cover the deficit.',
      'Each membership shall pay a one-time $337 surcharge.',
      'Members will each pay $337 toward the new courts.',
      'Add a $40 per membership building fund contribution.',
    ]) expect(detectElements(w).assessment.length, w).toBeGreaterThan(0);
  });
  test('ordinary fees for services stay ordinary', () => {
    for (const w of ['Set the guest fee at $15 per visit.', 'Raise the court fee for nonmember lessons to $20.', 'Set locker rental at $60 a season.'])
      expect(detectElements(w).assessment, w).toEqual([]);
  });
});

describe('Problem 2: the wording’s numbers against the fields', () => {
  const title = '2027 dues';
  const body = 'Increase regular member dues by 6% for 2027.';
  test('field blank: member approval required (6% from the wording)', () => {
    const p = pf('dues_change', title, body);
    expect(decisionOf(p).headline).toBe('Member approval required');
    expect(p.discrepancies).toEqual([]);
  });
  test('field 4%: a blocking conflict, never "Board vote" or "Authority clear"', () => {
    const p = pf('dues_change', title, body, { dues_pct: 4 });
    expect(p.status).toBe('discrepancy');
    expect(p.discrepancies![0].message).toBe('The motion says 6%. The dues field says 4%. Correct one before determining who can approve this motion.');
    expect(decisionOf(p).headline).toBe(NUMBERS_HEADLINE);
    expect(decisionOf(p).decider).toBe('review');
    expect(decisionOf(p).reason).toBe(p.discrepancies![0].message);
    expect(p.votes).toEqual([]);
    expect(authorityText(p)).toMatch(/^Not settled: the motion and its fields disagree\. The motion says 6%\. The dues field says 4%\./);
  });
  test('after Classify (the field the proposer filled is kept): the same conflict', () => {
    const p = pf('dues_change', title, body, { dues_pct: 4, aiElements: ['dues_increase'] });
    expect(p.status).toBe('discrepancy');
    expect(decisionOf(p).headline).toBe(NUMBERS_HEADLINE);
  });
  test('field corrected to match: the conflict is gone', () => {
    expect(pf('dues_change', title, body, { dues_pct: 6 }).discrepancies).toEqual([]);
    expect(decisionOf(pf('dues_change', 'Dues', 'Increase regular member dues by 4% for 2027.', { dues_pct: 4 })).headline).toBe('Board vote at a meeting');
    expect(pf('dues_change', 'Dues', 'Increase regular member dues by 4% for 2027.', { dues_pct: 4 }).status).toBe('eligible');
  });
  test('amounts: a total in the wording against the amount field', () => {
    const p = pf('spend', 'Courts', 'Approve resurfacing of Courts 1–8 for $121,200 from the capital reserve.', { amount_cents: 12000000 });
    expect(p.status).toBe('discrepancy');
    expect(p.discrepancies![0].message).toBe('The motion says $121,200. The amount field says $120,000. Correct one before determining who can approve this motion.');
    expect(pf('spend', 'Courts', 'Approve resurfacing of Courts 1–8 for $121,200 from the capital reserve.', { amount_cents: 12120000 }).discrepancies).toEqual([]);
  });
  test('per-membership amounts are not compared with a total', () => {
    expect(numberConflicts({ text: 'Approve the work and assess each membership $337.', amount_cents: 12120000 })).toEqual([]);
    const m = moneyInText('Approve resurfacing for $121,200 and levy a one-time $337 assessment on each Regular Membership to pay for it.');
    expect(m.map((x) => [x.cents, x.perUnit])).toEqual([[12120000, false], [33700, true]]);
    expect(numberConflicts({ text: 'Approve resurfacing for $121,200 and levy a one-time $337 assessment on each Regular Membership.', amount_cents: 33700 })).toEqual([]);
  });
});

describe('Problem 3: borrowing and the operating-line exception (§6.2(c))', () => {
  const body = 'Draw $90,000 on the existing operating line of credit for ordinary payroll, with no other balance.';
  test('the exception is encoded in the rule, and read the same from the verified quote', () => {
    expect(operatingLineException(BORROW)).toEqual({ kind: 'operating_line', cap_cents: 10_000_000, purpose: 'ordinary operating expenses' });
    const { params: { exception: _x, ...rest }, ...r } = BORROW;
    expect(operatingLineException({ ...r, params: rest } as any)).toEqual({ kind: 'operating_line', cap_cents: 10_000_000, purpose: 'ordinary operating expenses' });
  });
  test('the reviewer’s payroll draw: within the exception, a board decision, before and after Classify', () => {
    const before = pf('borrowing', 'Payroll draw', body, { amount_cents: 9000000 });
    expect(before.borrowing!.result).toBe('within');
    expect(decisionOf(before).headline).toBe('Board vote at a meeting');
    expect(decisionOf(before).reason).toMatch(/^Within the operating-line exception: a draw on an existing operating line of credit, for ordinary operating expenses, leaving \$90,000 outstanding, within the \$100,000 limit\. Section 6\.2\(c\) lets the board borrow/);
    expect(before.votes!.map((v) => v.body)).toEqual(['board']);
    expect(before.status).toBe('eligible');
    const after = pf('borrowing', 'Payroll draw', body, { amount_cents: 9000000, aiElements: ['borrowing'] });
    expect(decisionOf(after).headline).toBe(decisionOf(before).headline);
  });
  test('facts unknown: "Check the operating-line exception", needs review, not clear', () => {
    const p = pf('borrowing', 'Draw', 'Draw $90,000 on the operating line of credit.', { amount_cents: 9000000 });
    expect(p.borrowing!.result).toBe('check');
    expect(decisionOf(p).headline).toBe('Check the operating-line exception');
    expect(decisionOf(p).decider).toBe('members_maybe');
    expect(p.status).toBe('discrepancy');
    expect(p.borrowing!.missing).toEqual(['ordinary', 'outstanding_cents', 'after_cents']);
  });
  test('the proposer answers the borrowing questions', () => {
    const facts = { existing_line: 'yes', ordinary: 'yes', outstanding_cents: 2_000_000 };
    const ok = pf('borrowing', 'Draw', 'Draw $50,000 on the line of credit.', { amount_cents: 5000000, borrowing: facts });
    expect(ok.borrowing!.result).toBe('within');
    expect(decisionOf(ok).headline).toBe('Board vote at a meeting');
    const over = pf('borrowing', 'Draw', 'Draw $90,000 on the line of credit.', { amount_cents: 9000000, borrowing: facts });
    expect(over.borrowing!.result).toBe('outside');
    expect(over.borrowing!.message).toMatch(/it would leave \$110,000 outstanding, above the \$100,000 limit/);
    expect(decisionOf(over).headline).toBe('Member approval required');
  });
  test('wording and answers disagree: neither wins', () => {
    const p = pf('borrowing', 'Payroll draw', body, { amount_cents: 9000000, borrowing: { outstanding_cents: 5_000_000 } });
    expect(p.borrowing!.result).toBe('conflict');
    expect(p.status).toBe('discrepancy');
    expect(decisionOf(p).decider).toBe('review');
    expect(p.discrepancies![0].message).toBe('The motion says nothing is already outstanding (“Draw $90,000 on the existing operating line of credit for ordinary payroll, with no other balance”). The borrowing field says $50,000. This changes who can approve the draw. Correct one before proceeding.');
  });
  test('capital borrowing stays with the members', () => {
    for (const w of ['Approve resurfacing for $121,200, financed by a five-year bank loan.', 'Authorize the treasurer to draw $121,200 on a line of credit to pay for resurfacing.', 'Draw $60,000 on the existing operating line of credit to resurface Courts 1–4.']) {
      const p = pf('borrowing', 'Borrow', w);
      expect(p.borrowing!.result, w).toBe('outside');
      expect(decisionOf(p).headline, w).toBe('Member approval required');
    }
  });
  test('Ask uses the same function: payroll draw vs capital loan', () => {
    const q = 'Would a $90,000 payroll draw on the existing operating line need a member vote? What about a $90,000 capital resurfacing loan?';
    const s = borrowingScenarios(q, BORROW);
    expect(s.map((x) => x.check.result)).toEqual(['check', 'outside']);
    expect(s[0].check.message).toMatch(/This \$90,000 draw fits only if the balance outstanding after it stays at or under \$100,000/);
    // With the balance stated, Ask and the panel agree exactly.
    const one = borrowingScenarios(body, BORROW)[0].check;
    expect(one.result).toBe('within');
    expect(one.message).toBe(borrowingCheck({ text: body, amount_cents: 9000000 }, BORROW)!.message);
  });
});

describe('Problem 4: a mistaken "No" can’t clear an explicit statement', () => {
  const body = 'Approve resurfacing for $121,200 and levy a one-time $337 assessment on each Regular Membership to pay for it.';
  const key = resolveElements({ category: 'spend', text: body }).find((e) => e.key === 'assessment')!.evidenceKey;
  test('No → discrepancy quoting the words, still counted, not "Authority clear"', () => {
    const p = pf('spend', '', body, { amount_cents: 12120000, elements: { assessment: { answer: 'no', evidence: key } } });
    expect(el(p, 'assessment')!.state).toBe('disputed');
    expect(p.status).toBe('discrepancy');
    expect(p.discrepancies![0].message).toBe('You selected No, but the motion says “levy a one-time $337 assessment.” Resolve this before relying on the voting rule: correct the wording, or record why it isn’t a member assessment.');
    expect(decisionOf(p).headline).toBe('Member approval required');
    expect(p.unresolved[0]).toBe(p.discrepancies![0].message);
  });
  test('after Classify: the same decider (the kind of action is now an assessment, which no answer can remove)', () => {
    const before = pf('spend', '', body, { amount_cents: 12120000, elements: { assessment: { answer: 'no', evidence: key } } });
    const p = pf('assessment', '', body, { amount_cents: 12120000, aiElements: ['assessment'], elements: { assessment: { answer: 'no', evidence: `${key} | ai` } } });
    expect(decisionOf(p).decider).toBe('members');
    expect(decisionOf(p).headline).toBe(decisionOf(before).headline);
  });
  test('corrected wording clears it; a short reason doesn’t', () => {
    const fixed = 'Approve resurfacing for $121,200 funded from the capital reserve.';
    const p = pf('spend', '', fixed, { amount_cents: 12120000, elements: { assessment: { answer: 'no', evidence: key } } });
    expect(el(p, 'assessment')).toBeUndefined();
    expect(p.discrepancies).toEqual([]);
    const short = pf('spend', '', body, { amount_cents: 12120000, elements: { assessment: { answer: 'no', evidence: key, reason: 'no' } } });
    expect(el(short, 'assessment')!.state).toBe('disputed');
  });
});

describe('Problem 5: confirmations lapse when the wording they confirmed is gone', () => {
  const weekday = 'Amend Section 2.1 to add Weekday Members. Each household in this category will have one vote and may elect directors.';
  const spelling = 'Amend Section 1.1 to correct the spelling of the club name in its heading.';
  const confirmFor = (text: string, keys: string[], ai: string[] = []): Record<string, ElementAnswer> => {
    const st = resolveElements({ category: 'bylaw_amendment', text, ai });
    return Object.fromEntries(keys.map((k) => [k, { answer: 'yes', evidence: st.find((e) => e.key === k)!.evidenceKey, basis: text }]));
  };
  test('the reviewer’s sequence: confirm both, replace the text, the confirmations are gone', () => {
    const answers = confirmFor(weekday, ['new_membership_class', 'member_voting_rights'], ['new_membership_class', 'member_voting_rights']);
    const confirmed = runPreflight({ category: 'bylaw_amendment', method: 'roll_call', inOffice: 9, ...CA, subject: weekday, elements: answers, aiElements: ['new_membership_class', 'member_voting_rights'] }, RULES);
    expect(el(confirmed, 'new_membership_class')!.state).toBe('confirmed');
    expect(decisionOf(confirmed).reason).toMatch(/§7150\(a\)\(4\)/);
    // The whole text replaced (the AI classification is dropped with the old wording).
    const after = runPreflight({ category: 'bylaw_amendment', method: 'roll_call', inOffice: 9, ...CA, subject: spelling, elements: answers }, RULES);
    expect(el(after, 'new_membership_class')).toBeUndefined();
    expect(el(after, 'member_voting_rights')).toBeUndefined();
    // Same as a fresh proposal with the same text.
    const fresh = runPreflight({ category: 'bylaw_amendment', method: 'roll_call', inOffice: 9, ...CA, subject: spelling }, RULES);
    expect(decisionOf(after)).toEqual(decisionOf(fresh));
    expect(after.status).toBe(fresh.status);
    expect(after.competing?.length).toBe(2);
  });
  test('an unrelated edit that keeps the confirmed phrases keeps the confirmation', () => {
    const answers = confirmFor(weekday, ['new_membership_class']);
    const edited = weekday.replace('may elect directors', 'may vote for directors');
    const p = runPreflight({ category: 'bylaw_amendment', method: 'roll_call', inOffice: 9, ...CA, subject: edited, elements: answers }, RULES);
    expect(el(p, 'new_membership_class')!.state).toBe('confirmed');
  });
  test('a "yes" given with nothing in the wording lapses when the wording changes substantially', () => {
    const w = 'Approve the court project as presented.';
    const answers = { borrowing: { answer: 'yes' as const, evidence: '', basis: w } };
    const amt = { amount_cents: 12120000 };
    expect(decisionOf(pf('spend', '', w, { ...amt, elements: answers })).headline).toBe('Member approval required');
    expect(decisionOf(pf('spend', '', 'Approve the court project as presented by the GM.', { ...amt, elements: answers })).headline).toBe('Member approval required');
    const p = pf('spend', '', 'Adopt the 2027 holiday closure schedule.', { ...amt, elements: answers });
    expect(el(p, 'borrowing')).toBeUndefined();
    expect(sameWording(w, 'Approve the court project as presented by the GM.')).toBe(true);
  });
});

describe('negation, and the complete triggering sentence', () => {
  test('"No assessment or borrowing is authorized" suggests neither', () => {
    const t = 'Approve resurfacing for $121,200 from the capital reserve. No assessment or borrowing is authorized.';
    const d = detectElements(t);
    expect(d.assessment).toEqual([]);
    expect(d.borrowing).toEqual([]);
    expect(decisionOf(pf('spend', '', t, { amount_cents: 12120000 })).headline).toBe('Board vote at a meeting');
    for (const w of ['Borrowing is not authorized for this project.', 'Pay for it without a loan.', 'Fund it from reserves rather than borrowing.'])
      expect(detectElements(w).borrowing, w).toEqual([]);
  });
  test('negation stops at the clause: "no assessment, but a $50,000 loan"', () => {
    expect(detectElements('Approve the work with no assessment, but take a $50,000 loan.').borrowing.length).toBeGreaterThan(0);
  });
  test('each suggestion carries its complete sentence', () => {
    const t = 'Resurface Courts 1–8 for $121,200. Members will each pay $337 in March.';
    expect(detectElementsDetailed(t).assessment.sentences).toEqual(['Members will each pay $337 in March.']);
  });
});

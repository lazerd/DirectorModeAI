import { describe, expect, test } from 'vitest';
import { detectElements, duesPctFromText, resolveElements, wordingKey, type ElementKey } from './elements';
import { authorityText, clubShortName, decisionOf, memberApprovalNote, runPreflight, CONFIRM_ELEMENTS, type Category } from './preflight';
import { DEMO_RULES } from './demo/oakValleyRules';

/**
 * Material elements: authority doesn't depend on wording, or on pressing "Classify with AI".
 * Uses the demo club's real rules (oakValleyRules.ts): assessments, outside borrowing and selling or
 * encumbering land need the Regular Members (§3.4, §6.2); a new membership class needs the members
 * under Corp. Code §7150(a)(4).
 */
const CA = { state: 'CA', entity_form: 'ca_mutual_benefit' };
const NAMES = ['Pat Rivera', 'Jordan Lee', 'Casey Brooks', 'Morgan Ellis', 'Taylor Kim', 'Riley Chen', 'Sam Ortiz', 'Drew Patel', 'Avery Stone'];
// The sample board's GM spending resolution (seeded with the rules): up to $7,500 without a board vote.
const RULES = [...DEMO_RULES, { key: 'delegated_spend', label: 'GM spending authority', route: 'delegated' as const, status: 'verified' as const, params: { limit_cents: 750000 }, section_ref: 'Board resolution, Aug 12, 2025 (demo)', quote: null }];
const pf = (category: Category, subject: string, extra: Record<string, unknown> = {}) =>
  runPreflight({ category, method: 'roll_call', inOffice: 9, ...CA, subject, directorNames: NAMES, ...extra } as any, RULES);
const found = (text: string) => Object.entries(detectElements(text, { directorNames: NAMES })).filter(([, v]) => v.length).map(([k]) => k as ElementKey);

const WORDINGS: Record<ElementKey, string[]> = {
  assessment: [
    'Approve resurfacing for $121,200 and levy a one-time $337 assessment on each Regular Membership to pay for it.',
    'Approve the resurfacing contract for $121,200, funded by a special assessment of the members.',
    'Contract with Briarwood for $121,200; each Regular Membership will pay a one-time charge of $337.',
    'Approve resurfacing at $121,200, to be paid for by a $337 per membership capital contribution.',
    'Award the resurfacing contract ($121,200) and bill every household $337 to cover it.',
    'Resurface Courts 1–8 for $121,200. Members will each pay $337 in March.',
    'Approve $121,200 for resurfacing with a special charge to all members.',
    'Fund the $121,200 resurfacing through a capital levy on members.',
    'Approve the work and assess each membership $337.',
    'Approve resurfacing for $121,200 with a surcharge of $28 a month on every membership for 12 months.',
  ],
  new_membership_class: [
    'Amend Section 2.1 to add Weekday Members. Each household in this category will have one vote and may elect directors.',
    'Amend Section 2.1 to authorize a new voting class of membership called Weekday Members. Each Weekday Membership has one vote.',
    'Create a Junior Membership category for members aged 21 to 35, with reduced dues.',
    'Establish a new tier of membership for weekday-only use.',
    'Offer Social Memberships with clubhouse privileges and no vote.',
    'Introduce a non-voting Senior membership class.',
    'Add a new category of members called Founders, with two votes each.',
    'Amend the bylaws so that Corporate Members may join, with one vote per company.',
  ],
  member_voting_rights: [
    'Amend Section 5.5 to remove the vote from memberships whose privileges are suspended.',
    'Allow members to vote by proxy at members’ meetings.',
    'Give Associate Members a vote in director elections.',
    'Limit voting rights to memberships held for at least one year.',
    'Each household in this category will have one vote and may elect directors.',
  ],
  membership_count: [
    'Raise the cap on Regular Memberships from 360 to 400.',
    'Increase the number of memberships to 400.',
    'Reclassify Associate Memberships as Regular Memberships.',
  ],
  bylaw_change: [
    'Amend Section 6.8 so the regular meeting schedule may be posted on the club website.',
    'Revise Article XII of the bylaws to require 14 days’ notice.',
    'The bylaws are amended to add a Section 6.16 on electronic voting.',
  ],
  borrowing: [
    'Approve resurfacing for $121,200, financed by a five-year bank loan.',
    'Authorize the treasurer to draw $121,200 on a line of credit to pay for resurfacing.',
    'Borrow $121,200 from First Valley Bank for the resurfacing.',
    'Approve the resurfacing with equipment financing over 36 months.',
    'Fund the project through a promissory note to the contractor.',
    'Refinance the clubhouse note.',
  ],
  real_property: [
    'Sell the vacant parcel on Briarwood Lane to the city.',
    'Grant PG&E an easement along the north fence line.',
    'Approve a 10-year lease of Courts 9–10 to the school district.',
    'Mortgage the clubhouse to fund the locker room renovation.',
    'Lease the parking lot to the church for 20 years.',
  ],
  dues_increase: [
    'Increase annual dues by 6% effective January 1, 2027.',
    'Raise dues six percent next year.',
    'Set 2027 dues at $3,180, a 6% increase.',
  ],
  director_interest: [
    'Award the landscaping contract to GreenScape, a company owned by director Sam Ortiz.',
    'Hire Riley Chen’s company to repaint the clubhouse.',
    'Approve the contract with the treasurer’s brother-in-law’s firm.',
    'Approve the lease; Director Kim has a financial interest in the lessor.',
    'Approve the contract despite the conflict of interest disclosed by Jordan Lee.',
  ],
  discipline: [
    'Suspend member John Doe for 60 days for conduct at the pool.',
    'Expel the Smith household for repeated violations of the guest rules.',
    'Terminate the Regular Membership of account 1234 for nonpayment.',
  ],
};

describe('detection: many wordings suggest the same element', () => {
  for (const [key, list] of Object.entries(WORDINGS)) {
    for (const w of list) test(`${key}: ${w}`, () => expect(found(w)).toContain(key));
  }
  test('ordinary motions suggest nothing that changes who decides', () => {
    const clean = [
      'Approve the 2027 holiday closure schedule as circulated by the General Manager: closed New Year’s Day, Thanksgiving Day and Christmas Day.',
      'Authorize the General Manager to contract for acrylic resurfacing of Courts 1–8 at a cost not to exceed $121,200, funded from the capital reserve, with work scheduled for March 2027.',
      'Open the pool for the 2027 season on Saturday, May 22, 2027 and close it on Sunday, September 26, 2027, with lifeguards on duty during all open swim hours.',
      'Approve an engineering assessment of the clubhouse roof for $8,000.',
      'Approve resurfacing for $121,200 funded from the capital reserve, with no special assessment.',
      'Set the guest fee at $15 per visit, with a limit of 6 visits per guest per season.',
      'Approve the Finance Committee’s recommendation on reserve investments.',
      'Admit 12 new Regular Members from the waiting list.',
      'Amend Section 6.11 to change the vote needed for board action.',
    ];
    for (const c of clean) {
      const f = found(c).filter((k) => k !== 'bylaw_change');
      expect(f, c).toEqual([]);
    }
  });
  test('dues percentage from the wording', () => {
    expect(duesPctFromText('Increase annual dues by 6% effective January 1, 2027.')).toBe(6);
    expect(duesPctFromText('Raise dues 4.5 percent.')).toBe(4.5);
    expect(duesPctFromText('Approve resurfacing for $121,200.')).toBeNull();
  });
});

describe('authority: identical before and after "Classify with AI"', () => {
  // After classify, the AI may change the kind of action and add its own element suggestions.
  const cases: { w: string; before: Category; after: Category; ai: ElementKey[]; amount?: number }[] = [
    { w: WORDINGS.assessment[0], before: 'spend', after: 'assessment', ai: ['assessment'], amount: 12120000 },
    ...WORDINGS.assessment.slice(1).map((w) => ({ w, before: 'spend' as Category, after: 'assessment' as Category, ai: ['assessment'] as ElementKey[], amount: 12120000 })),
    ...WORDINGS.new_membership_class.map((w) => ({ w, before: 'general' as Category, after: 'bylaw_amendment' as Category, ai: ['new_membership_class', 'bylaw_change'] as ElementKey[] })),
    ...WORDINGS.new_membership_class.map((w) => ({ w, before: 'bylaw_amendment' as Category, after: 'bylaw_amendment' as Category, ai: ['new_membership_class'] as ElementKey[] })),
    ...WORDINGS.borrowing.map((w) => ({ w, before: 'spend' as Category, after: 'borrowing' as Category, ai: ['borrowing'] as ElementKey[], amount: 12120000 })),
    ...WORDINGS.real_property.map((w) => ({ w, before: 'general' as Category, after: 'real_property' as Category, ai: ['real_property'] as ElementKey[] })),
  ];
  for (const c of cases) {
    test(`${c.before} → ${c.after}: ${c.w}`, () => {
      const before = pf(c.before, c.w, { amount_cents: c.amount ?? null });
      const after = pf(c.after, c.w, { amount_cents: c.amount ?? null, aiElements: c.ai });
      expect(decisionOf(before).decider).toBe('members');
      expect(decisionOf(after).decider).toBe(decisionOf(before).decider);
      expect(decisionOf(after).headline).toBe(decisionOf(before).headline);
      expect(before.status).not.toBe('eligible');
    });
  }

  test('the reviewer’s resurfacing + assessment: Member approval required before Classify, never "Authority clear"', () => {
    const before = pf('spend', WORDINGS.assessment[0], { amount_cents: 12120000 });
    const d = decisionOf(before);
    expect(d.headline).toBe('Member approval required');
    expect(d.reason).toBe('The bylaws reserve assessments to the Regular Members (Sections 3.4 and 6.2). The board’s vote only recommends it to the members.');
    expect(before.status).toBe('confirm_elements');
    expect(before.unresolved[0]).toBe(`${CONFIRM_ELEMENTS}: a member assessment.`);
    expect(before.elements!.find((e) => e.key === 'assessment')!.state).toBe('suggested');
    expect(before.votes!.map((v) => v.body)).toEqual(['board', 'members']);
    expect(authorityText(before)).toMatch(/^Member approval required\. The bylaws reserve assessments/);
    // The proposer confirms it: same answer, now final.
    const yes = pf('spend', WORDINGS.assessment[0], { amount_cents: 12120000, elements: { assessment: 'yes' } });
    expect(decisionOf(yes).headline).toBe('Member approval required');
    expect(yes.status).not.toBe('confirm_elements');
    expect(decisionOf(yes).provisional).toBe(false);
  });

  test('the reviewer’s Weekday Members rewording: Member approval required, not "Provisions disagree"', () => {
    const w = WORDINGS.new_membership_class[0];
    for (const cat of ['bylaw_amendment', 'general'] as Category[]) {
      const p = pf(cat, w);
      expect(decisionOf(p).headline).toBe('Member approval required');
      expect(decisionOf(p).reason).toMatch(/§7150\(a\)\(4\)/);
      expect(p.competing).toBeUndefined();
      expect(p.status).not.toBe('conflicting_rules');
      expect(p.status).not.toBe('eligible');
    }
  });

  test('an AI suggestion the wording missed never yields "Authority clear" until answered', () => {
    const w = 'Approve the Clubhouse Improvement Plan as presented by the GM.';
    const plain = pf('general', w);
    expect(plain.status).toBe('eligible');
    const withAi = pf('general', w, { aiElements: ['assessment'] });
    expect(withAi.status).toBe('confirm_elements');
    expect(decisionOf(withAi).headline).toBe('Member approval required');
  });
});

describe('the proposer confirms each element', () => {
  const w = WORDINGS.assessment[0];
  test('a "no" tied to this wording, with a reason, removes the element; changed wording asks again', () => {
    const states = resolveElements({ category: 'spend', text: w });
    const key = states.find((e) => e.key === 'assessment')!.evidenceKey;
    // The wording says "levy … assessment" outright: a bare "no" is a discrepancy, not a clearance.
    const bare = pf('spend', w, { amount_cents: 12120000, elements: { assessment: { answer: 'no', evidence: key } } });
    expect(bare.elements!.find((e) => e.key === 'assessment')!.state).toBe('disputed');
    expect(bare.status).toBe('discrepancy');
    const reason = 'The board will fund this from reserves; the wording is being corrected.';
    const no = pf('spend', w, { amount_cents: 12120000, elements: { assessment: { answer: 'no', evidence: key, reason } } });
    expect(decisionOf(no).headline).toBe('Board vote at a meeting');
    expect(no.elements!.find((e) => e.key === 'assessment')!.state).toBe('rejected');
    // New wording, different phrases: the earlier "no" no longer applies.
    const w2 = `${w} Members may pay in 12 monthly installments with a special charge.`;
    const again = pf('spend', w2, { amount_cents: 12120000, elements: { assessment: { answer: 'no', evidence: key, reason } } });
    expect(again.elements!.find((e) => e.key === 'assessment')!.state).toBe('suggested');
    expect(decisionOf(again).headline).toBe('Member approval required');
  });
  test('a "yes" on an element the wording never mentioned counts', () => {
    const p = pf('spend', 'Approve the court project as presented.', { amount_cents: 12120000, elements: { borrowing: 'yes' } });
    expect(decisionOf(p).headline).toBe('Member approval required');
    expect(decisionOf(p).reason).toMatch(/reserve borrowing to the Regular Members \(Section 6\.2/);
  });
  test('the chosen kind of action is its own element and can’t be answered away', () => {
    const p = pf('assessment', 'Levy a $337 assessment.', { elements: { assessment: 'no' } });
    expect(decisionOf(p).decider).toBe('members');
  });
  test('wording key changes with the wording, so a stale AI classification is dropped', () => {
    expect(wordingKey('Weekday Members', 'Amend Section 2.1')).toBe(wordingKey('Weekday  Members', 'amend section 2.1'));
    expect(wordingKey('Weekday Members', 'Amend Section 2.1')).not.toBe(wordingKey('Weekday Members', 'Amend Section 2.2'));
  });
});

describe('compound motions: the most restrictive element decides', () => {
  test('a contract within the GM’s limit plus an assessment is not delegated', () => {
    const p = pf('spend', 'Buy a new ball machine for $5,000 and levy $14 per membership to pay for it.', { amount_cents: 500000 });
    expect(p.route).toBe('multiple_steps');
    expect(decisionOf(p).decider).toBe('members');
    expect(p.steps.join(' ')).toMatch(/within the \$7,500 delegated limit, but a member assessment takes it outside management’s authority/);
  });
  test('the same purchase without the assessment is management’s', () => {
    const p = pf('spend', 'Buy a new ball machine for $5,000 from the operating budget.', { amount_cents: 500000 });
    expect(p.route).toBe('delegated');
    expect(p.status).toBe('eligible');
  });
  test('assessment + borrowing: one member vote naming both, both provisions cited', () => {
    const p = pf('spend', 'Approve resurfacing for $121,200, paid with a bank loan and a $337 assessment on each membership.', { amount_cents: 12120000 });
    const members = p.votes!.filter((v) => v.body === 'members');
    expect(members).toHaveLength(1);
    expect(members[0].purpose).toMatch(/the assessment and the borrowing/);
    expect(decisionOf(p).reason).toMatch(/reserve assessments and borrowing to the Regular Members \(Sections 3\.4 and 6\.2\)/);
  });
  test('a new class plus an assessment: the statute decides, and both member steps are listed', () => {
    const p = pf('bylaw_amendment', 'Amend Section 2.1 to add Weekday Members, each with one vote, and levy a $500 assessment on each new Weekday Membership.');
    expect(decisionOf(p).decider).toBe('members');
    expect(decisionOf(p).reason).toMatch(/§7150\(a\)\(4\).*reserve assessments/);
    const members = p.votes!.filter((v) => v.body === 'members');
    expect(members.map((v) => v.explain.needed.slice(0, 24))).toEqual(['At least 144 of 360 memb', 'At least 90 of 360 membe']);
  });
  test('a director’s interest raises the board threshold to the self-dealing rule', () => {
    const p = pf('spend', 'Award the landscaping contract for $40,000 to GreenScape, a company owned by director Sam Ortiz.', { amount_cents: 4000000, interested: 1 });
    expect(p.votes![0].rule).toBe('a majority of the directors in office, not counting interested directors');
    expect(p.steps.join(' ')).toMatch(/Interested directors disclose and don’t vote/);
  });
  test('a 6% dues increase written as general business still needs the members', () => {
    const p = pf('general', 'Increase annual dues by 6% effective January 1, 2027.');
    expect(decisionOf(p).headline).toBe('Member approval required');
    expect(decisionOf(p).reason).toMatch(/A 6% increase exceeds the 5%/);
  });
});

describe('capital funding options say what this club’s rules require', () => {
  test('assessments: member approval, citing both provisions', () => {
    expect(memberApprovalNote(DEMO_RULES, 'assessment', 'Oak Valley Swim & Tennis Club (Sample)')).toBe('Member approval required. Oak Valley’s bylaws require Regular Members to approve assessments (Sections 3.4 and 6.2).');
  });
  test('borrowing keeps the bylaws’ own exception in the wording', () => {
    expect(memberApprovalNote(DEMO_RULES, 'borrowing', 'Oak Valley Swim & Tennis Club (Sample)')).toBe('Member approval required. Oak Valley’s bylaws require Regular Members to approve borrowing beyond the operating line of credit (Section 6.2 Limits on the Board\'s Powers).');
  });
  test('no rule on file: null, so the screen falls back to "check the bylaws"; a board-level rule says so', () => {
    expect(memberApprovalNote([], 'assessment', 'Elm Club')).toBeNull();
    const boardRule = [{ key: 'assessment', label: 'Assessments', route: 'board_meeting' as const, status: 'verified' as const, params: {}, section_ref: 'Article 4 › Section 4.6 Assessments', quote: null }];
    expect(memberApprovalNote(boardRule, 'assessment', 'Elm Grove Tennis Club')).toBe('Elm Grove’s bylaws let the board approve assessments (Section 4.6 Assessments).');
  });
  test('club names read naturally', () => {
    expect(clubShortName('Oak Valley Swim & Tennis Club (Sample)')).toBe('Oak Valley');
    expect(clubShortName('Sleepy Hollow Swim and Tennis Club')).toBe('Sleepy Hollow');
    expect(clubShortName('Diablo Country Club')).toBe('Diablo');
  });
});

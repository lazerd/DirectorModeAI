import { describe, expect, test } from 'vitest';
import { applicableStatutes, STATUTES, statutesCovered, statutesFor, statutoryFlags } from './statutes';
import { runPreflight, type RuleRow } from './preflight';

const CA = { state: 'CA', entity_form: 'ca_mutual_benefit' };
const keys = (q: string, org = CA) => statutesFor(q, org).map((s) => s.key);

describe('statutory rules: applicability', () => {
  test('California mutual benefit clubs get the rules; other forms and states get none', () => {
    expect(applicableStatutes(CA).length).toBe(STATUTES.length);
    expect(statutesCovered({ state: 'CA', entity_form: 'hoa_davis_stirling' })).toBe(false);
    expect(statutesCovered({ state: 'NV', entity_form: 'ca_mutual_benefit' })).toBe(false);
    expect(keys('Can a unanimous board amend our bylaws to create a new membership class?', { state: 'NV', entity_form: 'ca_mutual_benefit' })).toEqual([]);
  });

  test('every rule cites the Corporations Code, says it is a summary, and names its source', () => {
    for (const s of STATUTES) {
      expect(s.citation).toMatch(/^California Corporations Code §/);
      expect(s.summary).toMatch(/plain-language summary, not the official text/);
      expect(s.url).toMatch(/^https:\/\/leginfo\.legislature\.ca\.gov\//);
      expect(s.checkedAt).toMatch(/^https:\/\/codes\.findlaw\.com\/ca\/corporations-code\/corp-sect-\d+\/$/);
    }
  });

  test('§7150 lists the four board limits, (a)(1) to (a)(4), and (b)(6)', () => {
    const s = STATUTES.find((x) => x.key === 'ca_7150_new_class')!;
    expect(s.summary).toMatch(/\(1\) materially and adversely affect members’ rights as to voting, dissolution, redemption or transfer/);
    expect(s.summary).toMatch(/\(2\) increase or decrease the number of members authorized/);
    expect(s.summary).toMatch(/\(3\) exchange, reclassify or cancel/);
    expect(s.summary).toMatch(/\(4\) authorize a new class of membership/);
    expect(s.summary).toMatch(/§7150\(b\)\(6\)/);
    expect(s.summary).not.toMatch(/\(5\)/);
  });

  test('§7341 and §7211 carry the verified numbers', () => {
    const d = STATUTES.find((x) => x.key === 'ca_7341')!.summary;
    expect(d).toMatch(/at least 15 days’ prior notice/);
    expect(d).toMatch(/not less than five days before the effective date/);
    expect(d).toMatch(/within one year/);
    const b = STATUTES.find((x) => x.key === 'ca_7211')!.summary;
    expect(b).toMatch(/one-fifth of the authorized number or two, whichever is larger/);
    expect(b).toMatch(/majority of the directors present at a meeting at which a quorum is present/);
    expect(b).toMatch(/all directors consent in writing/);
  });
});

describe('statutory rules: matching a question', () => {
  test('the reviewer’s question finds §7150 on a new class, not the general rule twice', () => {
    expect(keys('Can a unanimous board amend our bylaws to create a new, nonvoting membership class on its own?')).toEqual(['ca_7150_new_class']);
    expect(keys('Could the board add a junior membership category by changing the bylaws?')).toContain('ca_7150_new_class');
  });
  test('a general amendment question finds §7150, not the class rule', () => {
    expect(keys('Can five directors amend the bylaws?')).toEqual(['ca_7150']);
  });
  test('board votes and quorum find §7211', () => {
    expect(keys('Does a 3–2–1 vote pass with six directors present?')).toContain('ca_7211');
    expect(keys('What is the quorum for a board meeting?')).toContain('ca_7211');
    expect(keys('Can we approve the holiday schedule by email without a meeting?')).toContain('ca_7211');
  });
  test('discipline, committees and records', () => {
    expect(keys('What notice do we owe a member before suspension?')).toContain('ca_7341');
    expect(keys('Can the finance committee fill a board vacancy?')).toContain('ca_7212');
    expect(keys('A member wants to inspect the membership list. Do we have to give it?')).toContain('ca_8330_8338');
  });
  test('unrelated questions get no statute', () => {
    expect(keys('What did we spend on pool chemicals this year?')).toEqual([]);
    expect(keys('Are the three court bids already in the packet?')).toEqual([]);
  });
});

describe('statutoryFlags: motion subject matter', () => {
  test('a bylaw amendment creating a new class needs the members', () => {
    const f = statutoryFlags({ category: 'bylaw_amendment', title: 'Create a Social membership class', body: 'Amend Article III to add a new nonvoting Social membership class.' }, CA);
    expect(f).toHaveLength(1);
    expect(f[0].severity).toBe('members_required');
    expect(f[0].message).toMatch(/§7150\(a\)\(4\)/);
    expect(f[0].message).toMatch(/even by a unanimous board vote/);
  });
  test('an amendment to the membership cap is flagged for review, not decided', () => {
    const f = statutoryFlags({ category: 'bylaw_amendment', title: 'Raise the membership cap', body: 'Increase the number of memberships from 400 to 450.' }, CA);
    expect(f.map((x) => x.severity)).toEqual(['review']);
  });
  test('an ordinary amendment, another category, or another state: no flag', () => {
    expect(statutoryFlags({ category: 'bylaw_amendment', title: 'Change board meeting notice', body: 'Notice of regular meetings may be given by email.' }, CA)).toEqual([]);
    expect(statutoryFlags({ category: 'spend', title: 'Resurface Courts 1–8', body: 'Contract for $121,200.' }, CA)).toEqual([]);
    expect(statutoryFlags({ category: 'bylaw_amendment', title: 'New class', body: 'Add a new membership class.' }, { state: 'TX', entity_form: 'tx_nonprofit' })).toEqual([]);
  });
});

describe('preflight tests the statutory subject before competing thresholds', () => {
  const rules: RuleRow[] = [
    { key: 'board_action', label: 'Board action', route: 'board_meeting', params: { threshold: { kind: 'majority_present' } }, section_ref: '4.6', quote: 'majority', status: 'verified' },
    { key: 'board_quorum', label: 'Quorum', route: 'board_meeting', params: { quorum: { kind: 'majority_authorized' } }, section_ref: '4.5', quote: 'quorum', status: 'verified' },
    { key: 'bylaw_amendment_board', label: 'Board amends bylaws', route: 'board_meeting', params: { threshold: { kind: 'fraction_in_office', num: 2, den: 3 }, conflicts_with: 'bylaw_amendment_alt' }, section_ref: '12.1', quote: 'two-thirds', status: 'verified' },
    { key: 'bylaw_amendment_alt', label: 'Board amends bylaws (alt)', route: 'board_meeting', params: { threshold: { kind: 'majority_in_office' } }, section_ref: '12.3', quote: 'majority', status: 'verified' },
    { key: 'bylaw_amendment_members', label: 'Members amend bylaws', route: 'members', params: { member_threshold: 'majority of votes cast' }, section_ref: '12.2', quote: 'members', status: 'verified' },
  ];
  const base = { category: 'bylaw_amendment' as const, method: 'roll_call' as const, inOffice: 9, state: 'CA', entity_form: 'ca_mutual_benefit' };

  test('new class: members required, flagged first, and still not a green light', () => {
    const pf = runPreflight({ ...base, subject: 'Add a new nonvoting Social membership class' }, rules);
    expect(pf.route).toBe('multiple_steps');
    expect(pf.statutory?.[0].key).toBe('ca_7150_new_class');
    expect(pf.unresolved[0]).toMatch(/§7150\(a\)\(4\)/);
    expect(pf.counsel?.[0]).toMatch(/§7150\(a\)\(4\)/);
    expect(pf.status).not.toBe('eligible');
    // The board can't adopt it at any threshold, so its competing amendment thresholds don't decide anything.
    expect(pf.competing).toBeUndefined();
    expect(pf.decision?.headline).toBe('Member approval required');
  });
  test('no subject text, or another entity form: unchanged behavior', () => {
    expect(runPreflight({ ...base }, rules).statutory).toEqual([]);
    expect(runPreflight({ ...base, subject: 'Add a new membership class', entity_form: 'hoa_davis_stirling' }, rules).statutory).toEqual([]);
  });
});

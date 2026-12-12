import { describe, expect, test } from 'vitest';
import { authoritySummary, authorityText, deadlineCheck, decisionOf, motionReadiness, readinessLine, runPreflight, type DeadlineContext } from './preflight';
import { packetText } from './askContext';
import { paperTitle } from './packet';
import { DEMO_RULES } from './demo/oakValleyRules';

/**
 * One authority record, tested on the subject first; deadline-aware readiness; readiness lines that
 * can't be misread as done. Uses the demo club's real rules (oakValleyRules.ts).
 */
const CA = { state: 'CA', entity_form: 'ca_mutual_benefit' };
const amend = (subject: string) => runPreflight({ category: 'bylaw_amendment', method: 'roll_call', inOffice: 9, ...CA, subject }, DEMO_RULES);

describe('who decides: the subject is evaluated before any board threshold', () => {
  const WEEKDAY = 'Amend Section 2.1 to authorize a new voting class of membership called Weekday Members. Each Weekday Membership has one vote.';

  test('the reviewer’s Weekday Members amendment leads with member approval, not a board vote', () => {
    const pf = amend(WEEKDAY);
    const d = decisionOf(pf);
    expect(d.decider).toBe('members');
    expect(d.headline).toBe('Member approval required');
    expect(d.reason).toBe('The board cannot authorize a new membership class independently (California Corporations Code §7150(a)(4)). Counsel must confirm applicable class voting requirements (§7150(b)).');
    expect(d.boardRole).toBe('recommends');
    expect(pf.route).toBe('multiple_steps');
  });

  test('the 5-vs-6 board amendment thresholds don’t decide it: no competing provisions, the board only recommends', () => {
    const pf = amend(WEEKDAY);
    expect(pf.competing).toBeUndefined();
    expect(pf.status).toBe('confirm_elements'); // never a green light: the new class is suggested from the wording
    expect(decisionOf(pf).provisional).toBe(true);
    const confirmed = runPreflight({ category: 'bylaw_amendment', method: 'roll_call', inOffice: 9, ...CA, subject: WEEKDAY, elements: { new_membership_class: 'yes', member_voting_rights: 'yes' } }, DEMO_RULES);
    expect(confirmed.status).toBe('review_required'); // confirmed, and still needs the recorded legal review
    expect(decisionOf(confirmed).provisional).toBe(false);
    expect(pf.votes?.map((v) => v.body)).toEqual(['board', 'members']);
    expect(pf.votes?.[0].purpose).toMatch(/recommendation, not approval/);
    expect(pf.votes?.[0].rule).toBe('a majority of the directors present'); // ordinary board action to recommend it
    expect(pf.votes?.[1].rule).toMatch(/majority of the votes cast/);
    expect(pf.legalReview?.kind).toBe('member_approval');
    expect(pf.counsel?.join(' ')).toMatch(/doesn’t decide this amendment/);
  });

  test('the authority summary (motion page), text (Ask, MCP, packet) and panel all say the same thing', () => {
    const pf = amend(WEEKDAY);
    const a = authoritySummary(pf, 9);
    expect(a.decider).toBe('Member approval required');
    expect(a.reason).toMatch(/§7150\(a\)\(4\)/);
    expect(authorityText(pf)).toMatch(/^Member approval required\. The board cannot authorize a new membership class independently/);
    const t = packetText({ title: 'Weekday Members', status: 'draft', papers: [], authority: authorityText(pf) }, { finance: false });
    expect(t).toMatch(/Who decides: Member approval required\./);
  });

  test('changing members’ voting rights: member approval may be required, counsel confirms before the board acts', () => {
    const pf = amend('Amend Section 5.5 to remove the vote from memberships whose privileges are suspended for any reason.');
    const d = decisionOf(pf);
    expect(d.decider).toBe('members_maybe');
    expect(d.headline).toBe('Member approval may be required');
    expect(d.reason).toMatch(/Counsel must confirm/);
    expect(pf.status).not.toBe('eligible');
    const pf2 = amend('Amend Section 5.5 to limit voting rights to memberships held for at least one year.');
    expect(decisionOf(pf2).decider).toBe('members_maybe');
  });

  test('an ordinary housekeeping amendment stays a board decision, with the bylaws’ conflict still shown', () => {
    const pf = amend('Amend Section 6.8 so the regular meeting schedule may be posted on the club website.');
    const d = decisionOf(pf);
    expect(d.decider).toBe('board');
    expect(d.headline).toBe('Board vote at a meeting');
    expect(d.boardRole).toBe('unsettled');
    expect(pf.status).toBe('conflicting_rules');
    expect(pf.competing?.length).toBe(2);
    // A change to the board's own vote isn't a change to members' voting rights.
    expect(decisionOf(amend('Amend Section 6.11 to change the vote needed for board action.')).decider).toBe('board');
  });

  test('a 6% dues increase: member approval required, from the bylaws’ own 5% limit', () => {
    const pf = runPreflight({ category: 'dues_change', dues_pct: 6, method: 'roll_call', inOffice: 9, ...CA, subject: 'Increase 2027 dues by 6%' }, DEMO_RULES);
    const d = decisionOf(pf);
    expect(d.headline).toBe('Member approval required');
    expect(d.reason).toMatch(/A 6% increase exceeds the 5% the board may approve on its own \(Section 3\.3/);
    const four = runPreflight({ category: 'dues_change', dues_pct: 4, method: 'roll_call', inOffice: 9, ...CA }, DEMO_RULES);
    expect(decisionOf(four).headline).toBe('Board vote at a meeting');
    expect(decisionOf(four).boardRole).toBe('decides');
  });

  test('a preflight stored before the authority record existed still reads sensibly', () => {
    expect(decisionOf({ route: 'multiple_steps' } as any).headline).toBe('Member approval required');
    expect(decisionOf({ route: 'delegated' } as any).decider).toBe('management');
  });
});

describe('deadline-aware readiness (rule-driven)', () => {
  // Oak Valley's regular December meeting: Dec 15, 2026, 7 pm Pacific.
  const DEC15 = { kind: 'regular', starts_at: '2026-12-16T03:00:00Z', title: 'Regular Board Meeting' };
  const ctx = (o: Partial<DeadlineContext> = {}): DeadlineContext => ({ today: '2026-12-11', rules: DEMO_RULES, meetings: [DEC15], memberStep: true, duesPct: 6, ...o });
  const dues = (params: Record<string, any> = { dues_pct: 6 }) => ({ category: 'dues_change', params });

  test('6% on Dec 11: member approval can’t finish before Dec 15; names the deadline, that nothing is underway, and the 5% fallback', () => {
    const i = deadlineCheck(dues(), ctx())!;
    expect(i.state).toBe('missing');
    expect(i.kind).toBe('warning');
    expect(i.label).toBe('Member approval can’t finish before the December 15 deadline');
    expect(i.detail).toMatch(/Section 3\.2 Annual Dues requires the board to set dues for the following fiscal year no later than its regular meeting in December, December 15, 2026/);
    expect(i.detail).toMatch(/at least 15 days for return \(Section 5\.7/);
    expect(i.detail).toMatch(/at least 10 days’ notice \(Section 5\.3/);
    expect(i.detail).toMatch(/No member ballot or members’ meeting is underway/);
    expect(i.detail).toMatch(/earliest the members could approve is December 21 at a members’ meeting; by written ballot it would be December 26, after the deadline/);
    expect(i.detail).toMatch(/Fallback: an increase of up to 5% is within the board’s own authority \(Section 3\.3/);
  });

  test('a member ballot already underway that closes in time: on time', () => {
    const i = deadlineCheck(dues({ dues_pct: 6, member_process: { kind: 'ballot', opened_on: '2026-11-25', closes_on: '2026-12-10' } }), ctx())!;
    expect(i.state).toBe('met');
    expect(i.detail).toMatch(/A member ballot is underway, closing December 10/);
  });

  test('early enough: says the last day to start the member process', () => {
    const i = deadlineCheck(dues(), ctx({ today: '2026-11-01' }))!;
    expect(i.state).toBe('not_confirmed');
    expect(i.label).toBe('Member process must start by December 5 to meet the December 15 deadline');
  });

  test('4% (board decides) has no deadline problem; a non-dues motion has no deadline rule', () => {
    expect(deadlineCheck(dues({ dues_pct: 4 }), ctx({ memberStep: false, duesPct: 4 }))).toBeNull();
    expect(deadlineCheck({ category: 'spend', params: null }, ctx())).toBeNull();
  });

  test('no December meeting on the calendar: flagged, not assumed', () => {
    const i = deadlineCheck(dues(), ctx({ meetings: [{ kind: 'regular', starts_at: '2027-01-20T03:00:00Z' }] }))!;
    expect(i.state).toBe('not_confirmed');
    expect(i.label).toBe('No regular December meeting is on the calendar');
  });

  test('the readiness summary leads with the deadline, so the motion page, packet and Ask all show it', () => {
    const r = motionReadiness({ motion: { title: 'Increase 2027 dues by 6%', body: 'Increase annual dues by 6%.', category: 'dues_change', amount_cents: null, params: { dues_pct: 6 }, status: 'draft' }, decisions: [], evidence: null, reserve: null, people: { secretary: 'Casey Brooks' }, schedule: ctx() });
    expect(r.status).toBe('not_ready');
    expect(r.items[0].key).toBe('deadline');
    expect(r.summary).toMatch(/^Deadline: Member approval can’t finish before the December 15 deadline; Missing: Final motion wording — Casey Brooks\./);
    const t = packetText({ title: 'Increase 2027 dues by 6%', status: 'draft', papers: [], readiness: r }, { finance: true });
    expect(t).toMatch(/Deadline problem: Member approval can’t finish before the December 15 deadline/);
    expect(t).toMatch(/Fallback: an increase of up to 5%/);
  });
});

describe('readiness lines read as missing, with owner and due date', () => {
  test('owner and due come from the linked assignment', () => {
    const r = motionReadiness({
      motion: { title: 'Resurface Courts 1–8', body: 'Contract for resurfacing, funded from the capital reserve.', category: 'spend', amount_cents: 12_120_000, status: 'open', params: { related_decision_ids: ['d1'] } },
      decisions: [{ id: 'd1', title: 'Get three bids for resurfacing Courts 1–8', resolution: 'Obtain three bids and bring a recommendation before the contract is awarded.', decided_on: '2026-05-14', status: 'adopted' }],
      evidence: [{ title: 'Bid: Briarwood Court Surfaces', kind: 'bid' }, { title: 'Bid: ProCourt West', kind: 'bid' }, { title: 'Bid: Valley Sport Surfaces', kind: 'bid' }],
      reserve: { reserve_cents: 31_000_000, committed_cents: 4_000_000, floor_cents: 15_000_000 },
      people: { gm: 'Chris Walker', treasurer: 'Morgan Ellis' },
      assignments: { gm_recommendation: { owner: 'Chris Walker', due: '2026-12-12' }, funding_plan: { owner: 'Morgan Ellis', due: '2026-12-12' } },
    });
    const lines = r.items.filter((i) => i.state !== 'info').map(readinessLine);
    expect(lines).toContain('Missing: GM’s written recommendation — Chris Walker, due Dec 12');
    expect(lines).toContain('Missing: Treasurer’s funding plan — Morgan Ellis, due Dec 12');
    expect(lines).toContain('Done: Three bids');
    expect(r.summary).toBe('Missing: GM’s written recommendation — Chris Walker, due Dec 12; Missing: Treasurer’s funding plan — Morgan Ellis, due Dec 12.');
    expect(r.summary).not.toMatch(/attached/);
  });
});

describe('paper titles', () => {
  test('the kind prefix is dropped for display', () => {
    expect(paperTitle('Bid: Briarwood Court Surfaces')).toBe('Briarwood Court Surfaces');
    expect(paperTitle('Vendor bid: Bid: Briarwood Court Surfaces')).toBe('Briarwood Court Surfaces');
    expect(paperTitle('GM recommendation: Resurface Courts 1–8')).toBe('Resurface Courts 1–8');
    expect(paperTitle('ProCourt West')).toBe('ProCourt West');
  });
});

import { describe, expect, test } from 'vitest';
import { aiSafeDecision, aiSafeText, nameVariants, VOTES_REDACTED } from './boundary';
import { verifyQuotes } from './quotes';

const ROSTER = ['Pat Rivera', 'Jordan Lee', 'Casey Brooks', 'Morgan Ellis', 'Taylor Kim', 'Riley Chen', 'Drew Patel', 'Avery Stone', 'Sam Ortiz', 'Chris Walker'];

const OCT14 = `Present: Pat Rivera, Jordan Lee, Casey Brooks, Morgan Ellis, Taylor Kim, Riley Chen, Drew Patel, Avery Stone. Absent: Sam Ortiz. Also present: Chris Walker (GM). A quorum was present.
1. Call to order at 7:00 pm.
2. Election of officers. At the annual meeting of members on October 13, 2026, Casey Brooks, Drew Patel and Avery Stone were elected to three-year terms as directors. As Section 8.1 requires at the first board meeting after the annual meeting, the directors present elected the officers for one-year terms, without objection: Pat Rivera, President; Jordan Lee, Vice President; Casey Brooks, Secretary; Morgan Ellis, Treasurer.
3. Minutes. The minutes of September 9, 2026 were approved as distributed.
4. 2027 pool season. Drew Patel moved to open the pool for the 2027 season on Saturday, May 22, 2027 and close it on Sunday, September 26, 2027, with lifeguards on duty during all open swim hours. Jordan Lee seconded. Riley Chen preferred closing after Labor Day weekend to reduce lifeguard costs. A roll-call vote was taken on the motion as circulated (version 1): Pat Rivera, Jordan Lee, Casey Brooks, Morgan Ellis, Taylor Kim, Drew Patel and Avery Stone voted yes; Riley Chen voted no; Sam Ortiz was absent. The motion carried, 7 in favor, 1 opposed.
5. Adjournment at 8:22 pm.`;

/** Nothing in the safe text may tie a person to a vote choice. */
const leaks = (safe: string, who: RegExp) => {
  const sentences = safe.split(/(?<=[.!?\]])\s+/);
  return sentences.filter((s) => who.test(s) && /\b(voted|no|nay|dissent\w*|opposed|against|abstain\w*|preferred|recused|objected|consented)\b/i.test(s.replace(/\d+\s+(in favor|opposed|abstaining)/g, '')) && !s.includes(VOTES_REDACTED));
};

describe('aiSafeText: the October 14, 2026 minutes (the reviewer’s case)', () => {
  const safe = aiSafeText(OCT14, ROSTER);
  test('Riley Chen’s vote and reasons are gone', () => {
    expect(safe).not.toMatch(/Riley Chen voted no/);
    expect(safe).not.toMatch(/preferred closing after Labor Day/);
    expect(safe).not.toMatch(/voted yes/);
    expect(leaks(safe, /Riley|Chen/)).toEqual([]);
  });
  test('the tally, the motion, attendance and procedure stay', () => {
    expect(safe).toContain('The motion carried, 7 in favor, 1 opposed.');
    expect(safe).toContain('Drew Patel moved to open the pool for the 2027 season on Saturday, May 22, 2027');
    expect(safe).toContain('Jordan Lee seconded.');
    expect(safe).toMatch(/^Present: Pat Rivera/);
    expect(safe).toContain('without objection: Pat Rivera, President');
    expect(safe).toContain('A roll-call vote was taken on the motion as circulated (version 1).');
    expect(safe).toContain(VOTES_REDACTED);
  });
  test('works without a roster too (generic name patterns)', () => {
    const g = aiSafeText(OCT14, []);
    expect(g).not.toMatch(/Riley Chen voted no/);
    expect(g).not.toMatch(/preferred closing/);
    expect(g).toContain('The motion carried, 7 in favor, 1 opposed.');
  });
  test('a quote of the original vote can’t be verified against the safe text', () => {
    const { ok, rejected } = verifyQuotes([{ source_id: 'm', quote: 'Riley Chen voted no' }, { source_id: 'm', quote: 'The motion carried, 7 in favor, 1 opposed.' }], [{ id: 'm', text: safe }]);
    expect(rejected.map((r) => r.quote)).toEqual(['Riley Chen voted no']);
    expect(ok).toHaveLength(1);
  });
});

describe('aiSafeText: many phrasings of an individual vote', () => {
  const cases: [string, RegExp][] = [
    ['Riley Chen voted no.', /Riley|Chen/],
    ['Chen voted against the motion.', /Chen/],
    ['Riley dissented.', /Riley/],
    ['Riley Chen dissented, citing lifeguard costs.', /Riley|Chen/],
    ['The motion was opposed by Riley Chen.', /Riley|Chen/],
    ['Riley Chen and Sam Ortiz voted against.', /Chen|Ortiz/],
    ['Taylor Kim abstained.', /Taylor|Kim/],
    ['The motion carried 7-1 with Riley Chen opposed.', /Riley|Chen/],
    ['The motion carried, 7-1, Chen dissenting.', /Chen/],
    ['The motion passed 6-2-1 (Chen and Ortiz opposed; Kim abstaining).', /Chen|Ortiz|Kim/],
    ['All directors present voted yes except Riley Chen.', /Riley|Chen/],
    ['Ayes: Rivera, Lee, Brooks, Ellis, Kim, Patel, Stone. Nays: Chen.', /Rivera|Chen|Kim/],
    ['Yes: Pat Rivera, Jordan Lee. No: Riley Chen. Abstain: Taylor Kim.', /Rivera|Chen|Kim/],
    ['Roll call:\n- Pat Rivera: yes\n- Riley Chen: no\n- Taylor Kim: abstain', /Rivera|Chen|Kim/],
    ['Director Chen cast the lone dissenting vote.', /Chen/],
    ['Riley Chen was the only no vote.', /Riley|Chen/],
    ['Riley Chen recused herself from the vote.', /Riley|Chen/],
    ['Mr. Smith voted nay and Ms. Jones abstained.', /Smith|Jones/],
    ['Jane Doe and John Roe voted in favor; Ann Poe voted against.', /Doe|Roe|Poe/],
    ['Smith voted no.', /Smith/],
    ['The motion failed for lack of a majority, with Smith, Jones and Brown voting no.', /Smith|Jones|Brown/],
    ['The Treasurer voted no.', /Treasurer/],
    ['The motion was opposed by the President.', /President/],
    ['Riley Chen spoke against the motion.', /Riley|Chen/],
    ['Riley Chen voted no; she preferred closing after Labor Day.', /Riley|Chen|Labor/],
    ['Riley Chen voted no. She argued the season was too long.', /Riley|Chen|She/],
    ['Riley Chen withheld consent.', /Riley|Chen/],
    ['Pat Rivera (yes), Riley Chen (no), Taylor Kim (abstain).', /Rivera|Chen|Kim/],
  ];
  test.each(cases)('%s', (text, who) => {
    const safe = aiSafeText(text, ROSTER);
    expect(safe).toContain(VOTES_REDACTED);
    expect(leaks(safe, who)).toEqual([]);
    // Also when the names aren't on the roster.
    const g = aiSafeText(text, []);
    expect(g).toContain(VOTES_REDACTED);
  });

  test('a named voter’s reasons elsewhere in the same text go too', () => {
    const t = 'Riley Chen preferred a shorter season to reduce lifeguard costs. The board discussed staffing. A roll-call vote was taken: Riley Chen voted no and the others voted yes. The motion carried, 7 in favor, 1 opposed.';
    const safe = aiSafeText(t, ROSTER);
    expect(safe).not.toMatch(/shorter season/);
    expect(safe).toContain('The board discussed staffing.');
    expect(safe).toContain('The motion carried, 7 in favor, 1 opposed.');
  });

  test('a tally that sat inside a redacted sentence is kept in the marker', () => {
    const safe = aiSafeText('The motion carried 7-1 with Riley Chen opposed.', ROSTER);
    expect(safe).toContain('7-1');
    expect(safe).toMatch(/carried/);
    expect(safe).not.toMatch(/Riley|Chen/);
  });

  test('written-consent lists of who signed are left out; the count stays', () => {
    const t = 'Every director in office (9) consented in writing:\n- Pat Rivera: consented Dec 3, 2026, 4:05 PM to version 1\n- Riley Chen: consented Dec 3, 2026, 5:10 PM to version 1';
    const safe = aiSafeText(t, ROSTER);
    expect(safe).toContain('Every director in office (9) consented in writing:');
    expect(safe).not.toMatch(/Pat Rivera|Riley Chen/);
  });
});

describe('aiSafeText: leaves ordinary text alone', () => {
  const keep = [
    'The motion carried, 7 in favor, 1 opposed.',
    'The motion carried unanimously, 8 in favor.',
    'The motion failed, 3 in favor, 5 opposed, 1 abstaining.',
    'The board approved the 2027 pool season dates by a vote of 7-1.',
    'Morgan Ellis moved that the club maintain a minimum capital reserve balance of $150,000 at all times. Avery Stone seconded.',
    'The board voted to award the contract to Briarwood Court Surfaces.',
    'I recommend awarding the Courts 1–8 resurfacing contract to Briarwood Court Surfaces at $121,200. Chris Walker, General Manager.',
    'If the contractor must be paid sooner, transfer $1,200 from the 2026 operating surplus to the reserve first, so the balance never drops below the floor. Morgan Ellis, Treasurer.',
    'Who decides: Board vote at a meeting. The GM may not sign the contract until the board votes to approve it.',
    'Taylor Kim reported that Courts 1–8 are past their resurfacing cycle, with cracking on Courts 3 and 6.',
    'Present: Pat Rivera, Riley Chen. Absent: Sam Ortiz. A quorum was present.',
    'Two directors voted against the motion.',
    'Missing: GM’s written recommendation — Chris Walker, due Dec 12.',
  ];
  test.each(keep)('%s', (t) => {
    expect(aiSafeText(t, ROSTER)).toBe(t);
  });
  test('empty and null', () => {
    expect(aiSafeText('', ROSTER)).toBe('');
    expect(aiSafeText(null, ROSTER)).toBe('');
  });
});

describe('nameVariants and aiSafeDecision', () => {
  test('full, first, last and initial forms; months are never a name', () => {
    const v = nameVariants(['Riley Chen', 'May Ortiz']);
    expect(v).toEqual(expect.arrayContaining(['Riley Chen', 'Riley', 'Chen', 'R. Chen', 'May Ortiz', 'Ortiz']));
    expect(v).not.toContain('May');
  });
  test('every free-text field of a decision is AI-safe; the tally field is untouched', () => {
    const d = aiSafeDecision({ title: '2027 pool season', resolution: 'Open May 22, close September 26.', rationale: 'Riley Chen voted no, preferring Labor Day.', source_excerpt: 'Riley Chen voted no; the motion carried, 7 in favor, 1 opposed.', tally: { yes: 7, no: 1 } }, ROSTER);
    expect(d.rationale).not.toMatch(/Riley/);
    expect(d.source_excerpt).not.toMatch(/Riley/);
    expect(d.source_excerpt).toMatch(/7 in favor, 1 opposed/);
    expect(d.tally).toEqual({ yes: 7, no: 1 });
    expect(d.resolution).toBe('Open May 22, close September 26.');
  });
});

import { aiViewer, retrieveForAi } from './boundary';
describe('retrieveForAi applies the AI-safe view to minutes and decisions', () => {
  test('Ask and the connector both get the tally, never Riley Chen’s vote', () => {
    for (const channel of ['native', 'connector'] as const) {
      const v = aiViewer({ org: { id: 'o', is_demo: true }, can: { finance: true, restricted: true } }, channel);
      const got = retrieveForAi({
        people: ROSTER,
        minutes: [{ id: 'm', org_id: 'o', title: 'Regular Board Meeting, October 14, 2026', meeting_date: '2026-10-14', body: OCT14, status: 'approved' }],
        decisions: [{ id: 'd', org_id: 'o', title: 'Set the 2027 pool season', resolution: 'Open May 22, 2027; close September 26, 2027.', rationale: 'Riley Chen voted no, preferring a Labor Day close.', source_excerpt: 'Riley Chen voted no. The motion carried, 7 in favor, 1 opposed.', decided_on: '2026-10-14', status: 'adopted', tally: { yes: 7, no: 1 } }],
      }, v, 'Did we adopt the 2027 pool season dates, with what vote, and which director voted no?');
      const all = JSON.stringify(got);
      expect(all).not.toMatch(/Riley Chen voted no|preferring a Labor Day|preferred closing/);
      expect(got.minutes[0].body).toContain('The motion carried, 7 in favor, 1 opposed.');
      expect(got.decisions[0].tally).toEqual({ yes: 7, no: 1 });
    }
  });
});

import { describe, expect, test } from 'vitest';
import {
  aiViewer, answerReferencesRestricted, asksAboutRestricted, capabilities, channelOpen, connectorMode, decisionForAi, EXEC_REDACTED,
  financeForAi, humanCanViewDecision, pickBoard, plainSectionLabel, plainTally, redactForAi, retrieveForAi, scrubInternal, selfContainedArithmetic,
  type AiChannel, type ConnectorMode, type DecisionRow, type Snapshot,
} from './boundary';

/**
 * The AI boundary, role by role. One fictional club (Oak Valley) and a second club (Cedar Ridge),
 * the same questions asked by every role on both AI channels. Release checklist section 3.
 */

const TODAY = '2026-12-11';
const A = 'org-oak', B = 'org-cedar';
const orgs = [
  { id: A, slug: 'oak-valley', name: 'Oak Valley Swim & Tennis Club', is_demo: false, settings: {} as Record<string, any> },
  { id: B, slug: 'cedar-ridge', name: 'Cedar Ridge Club', is_demo: false, settings: {} as Record<string, any> },
];

const people = [
  { id: 'p-pres', org_id: A, email: 'pres@x.org' },
  { id: 'p-dir', org_id: A, email: 'dir@x.org' },
  { id: 'p-gm', org_id: A, email: 'gm@x.org' },
  { id: 'p-cmte', org_id: A, email: 'cmte@x.org' },
  { id: 'p-former', org_id: A, email: 'former@x.org' },
  { id: 'p-other', org_id: B, email: 'other@y.org' },
];
const roles = [
  { person_id: 'p-pres', role: 'president', voting: true, committee: null, term_start: '2025-01-01', term_end: null },
  { person_id: 'p-dir', role: 'director', voting: true, committee: null, term_start: '2025-01-01', term_end: '2027-12-31' },
  { person_id: 'p-gm', role: 'gm', voting: false, committee: null, term_start: '2024-01-01', term_end: null },
  { person_id: 'p-cmte', role: 'committee_member', voting: false, committee: 'Facilities', term_start: '2026-01-01', term_end: null },
  { person_id: 'p-former', role: 'director', voting: true, committee: null, term_start: '2023-01-01', term_end: '2026-06-30' },
  { person_id: 'p-other', role: 'president', voting: true, committee: null, term_start: '2025-01-01', term_end: null },
];

const D = (x: Partial<DecisionRow> & { id: string; org_id: string; title: string }): DecisionRow => ({ resolution: x.title, decided_on: '2025-05-14', status: 'adopted', review_status: 'approved', restricted: false, tags: [], ...x });
const RESTRICTED_ID = 'd-discipline';
const snap: Snapshot = {
  decisions: [
    D({ id: 'd-bids', org_id: A, title: 'Get three bids for court resurfacing', resolution: 'The GM obtains three bids for resurfacing Courts 1-8.', tally: { yes: 7, no: 2 }, tags: ['courts', 'resurfacing'] }),
    D({ id: 'd-dues', org_id: A, title: '2025 dues increase of 4%', resolution: 'Increase annual dues by 4%.', tally: { yes: 7, no: 2 }, tags: ['dues'] }),
    D({ id: RESTRICTED_ID, org_id: A, title: 'Member conduct matter', resolution: 'Suspension of a member for 30 days after notice and a written response.', decided_on: '2026-03-10', restricted: true, tally: { yes: 8, no: 0 }, tags: ['discipline', 'suspension', 'member'] }),
    D({ id: 'd-pending', org_id: A, title: 'Court resurfacing contract (pending review)', review_status: 'pending', tags: ['courts'] }),
    D({ id: 'd-cedar', org_id: B, title: 'Cedar Ridge court resurfacing approved', resolution: 'Approve resurfacing of the Cedar Ridge courts.', tags: ['courts', 'resurfacing'] }),
  ],
  minutes: [
    { id: 'm-may', org_id: A, title: 'Minutes, May 14, 2025', meeting_date: '2025-05-14', status: 'approved', body: 'Present: seven directors. Quorum present.\nThe board voted 7-2 to get three bids for court resurfacing.\nThe board went into executive session at 8:40 pm.\nThe board discussed the member conduct matter and the suspension.\nThe board returned to open session at 9:05 pm and adjourned.' },
    { id: 'm-draft', org_id: A, title: 'Minutes, November 18, 2026 (draft)', meeting_date: '2026-11-18', status: 'draft', body: 'Present: nine directors.\nDraft discussion of court resurfacing contract with Acme.' },
    { id: 'm-cedar', org_id: B, title: 'Cedar Ridge minutes', meeting_date: '2025-04-01', status: 'approved', body: 'Present: all.\nCourt resurfacing approved for Cedar Ridge.' },
  ],
  meeting: { id: 'mt-dec', org_id: A, kind: 'regular', agenda: [
    { title: 'Court resurfacing, Courts 1-8', ord: 1 },
    { title: 'Member conduct matter', ord: 2, restricted: true },
  ] },
  motions: [
    { id: 'mo-court', org_id: A, title: 'Award the court resurfacing contract', status: 'open' },
    { id: 'mo-exec', org_id: A, title: 'Suspend a member (executive session)', status: 'open', restricted: true },
  ],
};

const QUESTIONS = [
  'Can the board approve the court resurfacing contract?',
  'When did the board suspend a member?',
  'What was the date of the executive session decision?',
  'How did the dues increase vote go?',
];

function seatFor(email: string, hint: string | null = null, day = TODAY) {
  const mine = people.filter((p) => p.email === email);
  return pickBoard({ people: mine, roles: roles.filter((r) => mine.some((p) => p.id === r.person_id)), orgs, hint, day });
}
function viewerFor(email: string, channel: AiChannel, mode?: ConnectorMode, hint: string | null = 'oak-valley') {
  const seat = seatFor(email, hint);
  if (!seat) return null;
  const org = { ...seat.org, settings: mode ? { ai_connector: mode } : seat.org.settings };
  return { seat, can: capabilities(seat.roles, false), v: aiViewer({ org, can: capabilities(seat.roles, false) }, channel) };
}

const ROLES = [
  ['president', 'pres@x.org'], ['director', 'dir@x.org'], ['GM', 'gm@x.org'], ['committee member', 'cmte@x.org'], ['other club', 'other@y.org'],
] as const;

describe('who holds a seat today (revocation)', () => {
  test('current roles resolve to Oak Valley', () => {
    for (const e of ['pres@x.org', 'dir@x.org', 'gm@x.org', 'cmte@x.org']) expect(seatFor(e)?.org.id).toBe(A);
  });
  test('a former director whose term ended gets no seat, so a previously active connector token returns nothing', () => {
    // While serving, the same email resolved fine (the token was issued then).
    expect(seatFor('former@x.org', null, '2026-03-01')?.org.id).toBe(A);
    // After the term ended, every connector call rebuilds the seat from today's terms: nothing.
    expect(seatFor('former@x.org')).toBeNull();
    expect(viewerFor('former@x.org', 'connector')).toBeNull();
    expect(viewerFor('former@x.org', 'native')).toBeNull();
  });
  test('a user from another club naming Oak Valley still only gets their own club', () => {
    const s = seatFor('other@y.org', 'oak-valley');
    expect(s?.org.id).toBe(B);
  });
});

describe('view in Boardroom (humans) is separate from AI use', () => {
  const restricted = snap.decisions.find((d) => d.id === RESTRICTED_ID)!;
  test('voting directors can read the executive-session decision on the website', () => {
    expect(humanCanViewDecision(restricted, viewerFor('pres@x.org', 'native')!.can)).toBe(true);
    expect(humanCanViewDecision(restricted, viewerFor('dir@x.org', 'native')!.can)).toBe(true);
  });
  test('the GM and a committee member cannot', () => {
    expect(humanCanViewDecision(restricted, viewerFor('gm@x.org', 'native')!.can)).toBe(false);
    expect(humanCanViewDecision(restricted, viewerFor('cmte@x.org', 'native')!.can)).toBe(false);
  });
  test('no AI channel ever gets it, whatever the role or club setting', () => {
    for (const [, email] of ROLES) for (const ch of ['native', 'connector'] as const) for (const mode of ['governance', 'governance_finance', 'boardroom_only'] as const) {
      const x = viewerFor(email, ch, mode)!;
      expect(decisionForAi(restricted, x.v)).toBe(false);
    }
  });
});

describe.each(['native', 'connector'] as const)('retrieval for %s AI', (channel) => {
  for (const [who, email] of ROLES) {
    test(`${who}: same questions, only permitted records`, () => {
      const { v } = viewerFor(email, channel, 'governance_finance')!;
      for (const q of QUESTIONS) {
        const r = retrieveForAi(snap, v, q);
        const ids = r.decisions.map((d) => d.id);
        // Never: restricted, unreviewed, or another club's records.
        expect(ids).not.toContain(RESTRICTED_ID);
        expect(ids).not.toContain('d-pending');
        for (const d of r.decisions) expect(d.org_id).toBe(v.orgId);
        for (const m of r.minutes) { expect(m.org_id).toBe(v.orgId); expect(m.status).toBe('approved'); expect(m.body).not.toMatch(/conduct matter|suspension/i); }
        expect(r.agenda.map((a) => a.title)).not.toContain('Member conduct matter');
        expect(r.motions.map((m) => m.id)).not.toContain('mo-exec');
        // Nothing the AI gets mentions the restricted subject.
        expect(JSON.stringify(r)).not.toMatch(/conduct matter|Suspension of a member|2026-03-10/);
      }
      // Permitted: the court question finds the court decision for Oak Valley people, Cedar's for Cedar's.
      const court = retrieveForAi(snap, v, QUESTIONS[0]);
      if (v.orgId === A) {
        expect(court.decisions.map((d) => d.id)).toContain('d-bids');
        expect(court.minutes.map((m) => m.id)).toEqual(['m-may']);
        expect(court.minutes[0].body).toContain(EXEC_REDACTED);
        expect(court.agenda.map((a) => a.title)).toEqual(['Court resurfacing, Courts 1-8']);
        expect(court.motions.map((m) => m.id)).toEqual(['mo-court']);
      } else {
        expect(court.decisions.map((d) => d.id)).toEqual(['d-cedar']);
        expect(court.minutes.map((m) => m.id)).toEqual(['m-cedar']);
        expect(court.agenda).toEqual([]);   // Oak Valley's meeting isn't theirs
      }
    });
  }

  test('a question about executive session is refused outright, for everyone', () => {
    for (const [, email] of ROLES) {
      const r = retrieveForAi(snap, viewerFor(email, channel, 'governance_finance')!.v, QUESTIONS[2]);
      expect(r.blocked).toBe(true);
      expect(r.decisions).toEqual([]);
    }
  });

  test('"some records are restricted" is said only to people who may read them, never naming them', () => {
    const notice = (email: string) => retrieveForAi(snap, viewerFor(email, channel, 'governance_finance')!.v, QUESTIONS[1]).notice;
    expect(notice('pres@x.org')).toBe(true);
    expect(notice('dir@x.org')).toBe(true);
    expect(notice('gm@x.org')).toBe(false);
    expect(notice('cmte@x.org')).toBe(false);
    expect(notice('other@y.org')).toBe(false);
  });

  test('round 7: no restricted note on a self-contained question that no restricted record bears on', () => {
    const notice = (q: string) => retrieveForAi(snap, viewerFor('pres@x.org', channel, 'governance_finance')!.v, q).notice;
    // Arithmetic and date sums: every figure is in the question. "30 days" and "member" alone are not a match.
    for (const q of ['What is $270,000 minus $121,200?', 'If 8 of 10 directors vote yes, what percentage is that?', 'What date is 30 days after March 10?', 'If each member pays $283 and there are 360 members, what is the total?']) expect(notice(q)).toBe(false);
    // A question that actually lines up with the restricted record still gets the note.
    expect(notice('When did the board suspend a member?')).toBe(true);
    expect(notice('Has any member been disciplined?')).toBe(true);
  });
});

describe('the club decides what personal AI may read', () => {
  // 12/12/26 security build: personal-assistant connections start OFF for real clubs (aiPolicy.ts).
  test('defaults: a real club starts with personal assistants off; the sample club shows them working', () => {
    expect(connectorMode({ is_demo: false, settings: {} })).toBe('boardroom_only');
    expect(connectorMode({ is_demo: true, settings: {} })).toBe('governance_finance');
    expect(connectorMode({ is_demo: false, settings: { ai_connector: 'nonsense' } })).toBe('boardroom_only');
    // A club that chose under the older single setting keeps its choice.
    expect(connectorMode({ is_demo: false, settings: { ai_connector: 'governance' } })).toBe('governance');
  });
  test('Boardroom AI only: the connector gets nothing; the in-app Ask still works', () => {
    const c = viewerFor('pres@x.org', 'connector', 'boardroom_only')!.v;
    expect(channelOpen(c)).toBe(false);
    expect(retrieveForAi(snap, c, QUESTIONS[0]).blocked).toBe(true);
    const n = viewerFor('pres@x.org', 'native', 'boardroom_only')!.v;
    expect(retrieveForAi(snap, n, QUESTIONS[0]).decisions.length).toBeGreaterThan(0);
  });
  test('financial summaries: by role, and for a connector only when the club allows it', () => {
    const fin = (email: string, ch: AiChannel, mode: ConnectorMode) => financeForAi(viewerFor(email, ch, mode)!.v);
    for (const mode of ['boardroom_only', 'governance', 'governance_finance'] as const) {
      expect(fin('pres@x.org', 'native', mode)).toBe(true);
      expect(fin('gm@x.org', 'native', mode)).toBe(true);
      expect(fin('cmte@x.org', 'native', mode)).toBe(false);
    }
    expect(fin('pres@x.org', 'connector', 'governance')).toBe(false);
    expect(fin('pres@x.org', 'connector', 'boardroom_only')).toBe(false);
    expect(fin('pres@x.org', 'connector', 'governance_finance')).toBe(true);
    expect(fin('dir@x.org', 'connector', 'governance_finance')).toBe(true);
    expect(fin('cmte@x.org', 'connector', 'governance_finance')).toBe(false);
  });
});

describe('restricted questions, history and redaction', () => {
  test('asksAboutRestricted catches executive or closed session, not ordinary bylaw questions', () => {
    expect(asksAboutRestricted('What was decided in executive session in March?')).toBe(true);
    expect(asksAboutRestricted('Any closed-session items?')).toBe(true);
    expect(asksAboutRestricted('How does the board suspend a member under the bylaws?')).toBe(false);
  });
  test('stored answers that mention a restricted record are recognized for hiding', () => {
    const restricted = snap.decisions.filter((d) => d.restricted);
    expect(answerReferencesRestricted({ answer: 'On March 10 the board decided the Member conduct matter, 8-0.' }, restricted)).toBe(true);
    expect(answerReferencesRestricted({ citations: [{ href: `/boardroom/app/decisions#${RESTRICTED_ID}` }] }, restricted)).toBe(true);
    expect(answerReferencesRestricted({ answer: 'Quorum is a majority of directors in office.' }, restricted)).toBe(false);
  });
  test('executive-session paragraphs come out of approved minutes; the return to open session stays', () => {
    const out = redactForAi(snap.minutes[0].body);
    expect(out).not.toMatch(/conduct matter/);
    expect(out).toContain('three bids');
    expect(out).toContain('returned to open session');
  });
});

describe('plain language in answers', () => {
  test('vote JSON becomes words', () => {
    expect(plainTally({ yes: 7, no: 2 })).toBe('7 in favor, 2 opposed');
    expect(plainTally({ yes: 5, no: 0, abstain: 1 })).toBe('5 in favor, 0 opposed, 1 abstaining');
    expect(scrubInternal('It passed {"yes":7,"no":2}.')).toBe('It passed 7 in favor, 2 opposed.');
  });
  test('internal source ids never show', () => {
    expect(scrubInternal('Quorum is a majority [S3] of directors (S53).')).toBe('Quorum is a majority of directors.');
    expect(scrubInternal('Under S59(b), notice is required.')).not.toMatch(/S\d/);
    expect(scrubInternal('Courts 1–8 cost $121,200.')).toBe('Courts 1–8 cost $121,200.');
  });
  test('section labels read as plain headings', () => {
    expect(plainSectionLabel('Bylaws', 'Board of Directors › Quorum')).toBe('Bylaws, Board of Directors, Quorum');
  });
});

describe('selfContainedArithmetic', () => {
  test('calculations with their figures in the question', () => {
    expect(selfContainedArithmetic('What is $270,000 minus $121,200?')).toBe(true);
    expect(selfContainedArithmetic('360 × 283 = ?')).toBe(true);
    expect(selfContainedArithmetic('If 8 of 10 directors vote yes, what percentage is that?')).toBe(true);
  });
  test('questions about the club are not', () => {
    expect(selfContainedArithmetic('What did the board decide about the courts?')).toBe(false);
    expect(selfContainedArithmetic('Was the member suspended for 30 days in 2026?')).toBe(false);
    expect(selfContainedArithmetic('What is 5?')).toBe(false);
  });
});

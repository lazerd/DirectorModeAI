import { describe, expect, test } from 'vitest';
import { evaluateVote, quorumRequired, requiredYes, type Quorum, type Threshold, type VoteInput } from './rules';
import { authoritySummary, compareDisciplineToStatute, disciplineProcedure, motionReadiness, mustBeRestricted, runPreflight, type ReadinessDecision, type RuleRow } from './preflight';
import { canRecordOutcome, canSeeNamedChoices, legalReviewMissing, meetingStarted, roomAttendance, validatePaperAttestation, validateRoomRecord, voteVisibility, DEFAULT_VISIBILITY } from './voting';
import { DEMO_RULES } from './demo/oakValleyRules';

/**
 * Voting scenarios for a California nonprofit mutual benefit corporation. Defaults follow
 * Corp. Code §7211: quorum is a majority of the authorized number of directors (unless the
 * bylaws say otherwise), an act needs a majority of the directors present at a meeting with a
 * quorum, departures are allowed if the action gets a majority of the required quorum, and
 * action without a meeting needs every director's written consent.
 */

const T = (yes: number, no = 0, abstain = 0, recuse = 0) => ({ yes, no, abstain, recuse });
const MAJ_PRESENT: Threshold = { kind: 'majority_present' };
const CA_QUORUM: Quorum = { kind: 'majority_authorized' };
const HALF_IN_OFFICE: Quorum = { kind: 'fraction_in_office', num: 1, den: 2, min: 2 };
const meet = (over: Partial<VoteInput>): VoteInput => ({ method: 'roll_call', threshold: MAJ_PRESENT, quorum: CA_QUORUM, inOffice: 9, present: 9, tally: T(0), closed: true, ...over });

describe('ordinary motion: majority of directors present (§7211(a)(8))', () => {
  test('9 directors, 6 present: 3 yes / 2 no / 1 abstain FAILS, needs 4', () => {
    const r = evaluateVote(meet({ present: 6, tally: T(3, 2, 1) }));
    expect(r.requiredYes).toBe(4);
    expect(r.outcome).toBe('failed');
    expect(r.notes.join(' ')).toMatch(/Abstentions count against/);
  });
  test('9 directors, 6 present: 4 yes passes', () => {
    expect(evaluateVote(meet({ present: 6, tally: T(4, 1, 1) })).outcome).toBe('carried');
    expect(evaluateVote(meet({ present: 6, tally: T(4, 2) })).outcome).toBe('carried');
  });
  test('not "majority of votes cast": 3 yes, 0 no, 3 abstain fails with 6 present', () => {
    expect(evaluateVote(meet({ present: 6, tally: T(3, 0, 3) })).outcome).toBe('failed');
  });
  test('all 9 present: 5 yes carries, 4 yes fails', () => {
    expect(evaluateVote(meet({ present: 9, tally: T(5, 4) })).outcome).toBe('carried');
    expect(evaluateVote(meet({ present: 9, tally: T(4, 3, 2) })).outcome).toBe('failed');
  });
  test('bare quorum of 5: 3 yes carries', () => {
    const r = evaluateVote(meet({ present: 5, tally: T(3, 2) }));
    expect(r.requiredYes).toBe(3);
    expect(r.outcome).toBe('carried');
  });
  test('7 present needs 4; 8 present needs 5', () => {
    expect(evaluateVote(meet({ present: 7, tally: T(4, 3) })).outcome).toBe('carried');
    expect(evaluateVote(meet({ present: 8, tally: T(4, 4) })).requiredYes).toBe(5);
  });
  test('a tie fails', () => {
    const r = evaluateVote(meet({ present: 6, tally: T(3, 3) }));
    expect(r.outcome).toBe('failed');
    expect(r.notes.join(' ')).toMatch(/tie/i);
  });
  test('unanimous room passes', () => {
    expect(evaluateVote(meet({ present: 6, tally: T(6) })).outcome).toBe('carried');
  });
  test('open vote: pending until the outcome is certain, then carried or failed', () => {
    expect(evaluateVote(meet({ present: 6, tally: T(2, 1), closed: false })).outcome).toBe('pending');
    expect(evaluateVote(meet({ present: 6, tally: T(4), closed: false })).outcome).toBe('carried');
    const lost = evaluateVote(meet({ present: 6, tally: T(1, 3), closed: false }));
    expect(lost.outcome).toBe('failed');
    expect(lost.canStillPass).toBe(false);
  });
  test('more votes than directors present is flagged, never carried', () => {
    expect(evaluateVote(meet({ present: 5, tally: T(5, 1) })).outcome).toBe('review_required');
  });
});

describe('quorum', () => {
  test('CA default: majority of the authorized number (9 → 5)', () => {
    expect(quorumRequired(CA_QUORUM, 9)).toBe(5);
    expect(quorumRequired(CA_QUORUM, 8)).toBe(5);
  });
  test('4 of 9 present is no quorum, even if all 4 vote yes', () => {
    expect(evaluateVote(meet({ present: 4, tally: T(4) })).outcome).toBe('no_quorum');
  });
  test('50% of directors in office with a floor of 2 (Sleepy Hollow style): 9 → 5, 8 → 4, 3 → 2', () => {
    expect(quorumRequired(HALF_IN_OFFICE, 9)).toBe(5);
    expect(quorumRequired(HALF_IN_OFFICE, 8)).toBe(4);
    expect(quorumRequired(HALF_IN_OFFICE, 3)).toBe(2);
  });
  test('quorum against the authorized number counts vacancies', () => {
    // 9 seats, 2 vacant: 7 in office. A majority of the authorized number is still 5.
    expect(quorumRequired({ kind: 'fraction_authorized', num: 1, den: 2, min: 2 }, 7, 9)).toBe(5);
    expect(evaluateVote(meet({ quorum: CA_QUORUM, inOffice: 7, authorized: 9, present: 4, tally: T(4) })).outcome).toBe('no_quorum');
  });
  test('quorum against directors in office shrinks with vacancies', () => {
    expect(evaluateVote(meet({ quorum: HALF_IN_OFFICE, inOffice: 7, present: 4, tally: T(3, 1) })).outcome).toBe('carried');
  });
  test('zero present is never a quorum', () => {
    expect(evaluateVote(meet({ quorum: { kind: 'fraction_in_office', num: 0, den: 1 }, present: 0, tally: T(0) })).outcome).toBe('no_quorum');
  });
  test('attendance not taken (null) at a meeting is no quorum', () => {
    expect(evaluateVote(meet({ present: null, tally: T(5) })).outcome).toBe('no_quorum');
  });
});

describe('departures after the meeting starts', () => {
  test('quorum present at the start, still present at the vote: ordinary rule', () => {
    const r = evaluateVote(meet({ presentAtStart: 7, present: 6, tally: T(4, 2) }));
    expect(r.outcome).toBe('carried');
    expect(r.quorum.lostAfterStart).toBe(false);
  });
  test('quorum lost after departures: needs a majority of the required quorum', () => {
    // Quorum 5. Started with 6, two left: 4 remain. Majority of present would be 3, but the action needs 3 (majority of quorum 5).
    const r = evaluateVote(meet({ presentAtStart: 6, present: 4, tally: T(3, 1) }));
    expect(r.quorum.lostAfterStart).toBe(true);
    expect(r.requiredYes).toBe(3);
    expect(r.outcome).toBe('carried');
    expect(r.notes.join(' ')).toMatch(/7211\(a\)\(8\)/);
  });
  test('quorum lost: 2 yes of 3 remaining fails (needs 3 of a quorum of 5)', () => {
    const r = evaluateVote(meet({ presentAtStart: 5, present: 3, tally: T(2, 1) }));
    expect(r.requiredYes).toBe(3);
    expect(r.outcome).toBe('failed');
  });
  test('larger quorum: quorum 6 of 11, 4 remain, needs 4', () => {
    const r = evaluateVote(meet({ inOffice: 11, quorum: CA_QUORUM, presentAtStart: 7, present: 4, tally: T(3, 1) }));
    expect(r.requiredYes).toBe(4);
    expect(r.outcome).toBe('failed');
  });
  test('never had a quorum: departures don’t help', () => {
    expect(evaluateVote(meet({ presentAtStart: 4, present: 3, tally: T(3) })).outcome).toBe('no_quorum');
  });
  test('room record turns "left" into present-at-start but not present-at-vote', () => {
    expect(roomAttendance({ a: 'yes', b: 'no', c: 'left', d: 'absent', e: 'abstain' })).toEqual({ presentAtStart: 4, presentAtVote: 3 });
  });
});

describe('recusals and interested directors', () => {
  test('a recused director who stays counts as present: 3 yes, 2 no, 1 recused of 6 fails', () => {
    const r = evaluateVote(meet({ present: 6, tally: T(3, 2, 0, 1) }));
    expect(r.outcome).toBe('failed');
    expect(r.notes.join(' ')).toMatch(/recused director/i);
  });
  test('if the recused director leaves the room, the remaining 5 decide: 3 of 5 carries', () => {
    expect(evaluateVote(meet({ presentAtStart: 6, present: 5, tally: T(3, 2) })).outcome).toBe('carried');
  });
  test('self-dealing: majority of directors in office, interested vote not counted', () => {
    const r = evaluateVote(meet({ threshold: { kind: 'majority_in_office_excluding_interested' }, present: 8, tally: T(4, 2, 0, 1) }));
    expect(r.requiredYes).toBe(5);
    expect(r.outcome).toBe('failed');
  });
});

describe('special thresholds', () => {
  test('majority of directors in office: 9 in office needs 5 even with 6 present', () => {
    const r = evaluateVote(meet({ threshold: { kind: 'majority_in_office' }, present: 6, tally: T(4, 2) }));
    expect(r.requiredYes).toBe(5);
    expect(r.outcome).toBe('failed');
    expect(r.notes.join(' ')).toMatch(/absent directors and vacancies count against it/);
  });
  test('majority in office with a vacancy: 8 in office needs 5', () => {
    expect(requiredYes({ kind: 'majority_in_office' }, 8, 6, T(0))).toBe(5);
  });
  test('majority of the authorized number: 9 seats, 7 in office still needs 5', () => {
    expect(requiredYes({ kind: 'majority_authorized' }, 7, 7, T(0), 9)).toBe(5);
  });
  test('two-thirds of the entire board: 9 needs 6, regardless of who attends', () => {
    expect(evaluateVote(meet({ threshold: { kind: 'fraction_in_office', num: 2, den: 3 }, present: 7, tally: T(5, 2) })).outcome).toBe('failed');
    expect(evaluateVote(meet({ threshold: { kind: 'fraction_in_office', num: 2, den: 3 }, present: 6, tally: T(6) })).outcome).toBe('carried');
  });
  test('two-thirds rounds up: 10 needs 7, 8 needs 6, 12 needs 8', () => {
    const t: Threshold = { kind: 'fraction_in_office', num: 2, den: 3 };
    expect(requiredYes(t, 10, null, T(0))).toBe(7);
    expect(requiredYes(t, 8, null, T(0))).toBe(6);
    expect(requiredYes(t, 12, null, T(0))).toBe(8);
  });
  test('two-thirds of the authorized number counts vacant seats', () => {
    expect(requiredYes({ kind: 'fraction_authorized', num: 2, den: 3 }, 7, 7, T(0), 9)).toBe(6);
  });
  test('two-thirds of those present: 6 present needs 4', () => {
    expect(evaluateVote(meet({ threshold: { kind: 'fraction_present', num: 2, den: 3 }, present: 6, tally: T(4, 2) })).outcome).toBe('carried');
  });
  test('majority of votes cast ignores abstentions (only where the bylaws say so)', () => {
    expect(evaluateVote(meet({ threshold: { kind: 'majority_cast' }, present: 6, tally: T(3, 2, 1) })).outcome).toBe('carried');
  });
  test('a 2/3-of-board motion can’t pass if too few attend', () => {
    const r = evaluateVote(meet({ threshold: { kind: 'fraction_in_office', num: 2, den: 3 }, present: 5, tally: T(5), closed: false }));
    expect(r.outcome).toBe('failed');
    expect(r.canStillPass).toBe(false);
  });
});

describe('unanimous written consent (§7211(b))', () => {
  const wc = (over: Partial<VoteInput>): VoteInput => ({ method: 'written_consent', threshold: { kind: 'unanimous_in_office' }, quorum: { kind: 'none' }, inOffice: 9, present: null, tally: T(0), closed: false, ...over });
  test('6 of 9 consented is PENDING, not carried', () => {
    const r = evaluateVote(wc({ tally: T(6) }));
    expect(r.outcome).toBe('pending');
    expect(r.outstanding).toBe(3);
    expect(r.notes.join(' ')).toMatch(/6 of 9/);
  });
  test('8 of 9 is still pending; 9 of 9 carries', () => {
    expect(evaluateVote(wc({ tally: T(8) })).outcome).toBe('pending');
    expect(evaluateVote(wc({ tally: T(9) })).outcome).toBe('carried');
  });
  test('silence is not consent: closing at 8 of 9 fails', () => {
    expect(evaluateVote(wc({ tally: T(8), closed: true })).outcome).toBe('failed');
  });
  test('one director declining fails it at once', () => {
    expect(evaluateVote(wc({ tally: T(8, 1) })).outcome).toBe('failed');
  });
  test('an abstention is not consent', () => {
    expect(evaluateVote(wc({ tally: T(8, 0, 1) })).outcome).toBe('failed');
  });
  test('interested-director exception goes to counsel, never computed', () => {
    const r = evaluateVote(wc({ tally: T(8, 0, 0, 1) }));
    expect(r.outcome).toBe('review_required');
    expect(r.notes.join(' ')).toMatch(/counsel/);
  });
  test('a vacancy shrinks "every director in office": 8 of 8 carries', () => {
    expect(evaluateVote(wc({ inOffice: 8, tally: T(8) })).outcome).toBe('carried');
  });
});

describe('advance indications vs binding votes', () => {
  const now = Date.parse('2026-12-11T20:00:00Z');
  const future = { starts_at: '2026-12-16T03:00:00Z' };
  const past = { starts_at: '2026-12-11T19:00:00Z' };
  test('a meeting four days away has not started', () => {
    expect(meetingStarted(future, now)).toBe(false);
    expect(meetingStarted(past, now)).toBe(true);
    expect(meetingStarted({ ...past, status: 'cancelled' }, now)).toBe(false);
  });
  test('early close: a meeting motion can’t be decided before its meeting starts', () => {
    const r = canRecordOutcome({ method: 'roll_call', meeting_id: 'm1', status: 'open' }, future, now);
    expect(r.ok).toBe(false);
    expect(r.reason).toMatch(/after the meeting has started/);
  });
  test('after the meeting starts the result can be recorded', () => {
    expect(canRecordOutcome({ method: 'roll_call', meeting_id: 'm1', status: 'open' }, past, now).ok).toBe(true);
  });
  test('written consent can be closed any time (closing early means not adopted)', () => {
    expect(canRecordOutcome({ method: 'written_consent', meeting_id: null, status: 'open' }, null, now).ok).toBe(true);
  });
  test('withdrawn or decided motions can’t be recorded again', () => {
    expect(canRecordOutcome({ method: 'roll_call', meeting_id: 'm1', status: 'withdrawn' }, past, now).ok).toBe(false);
    expect(canRecordOutcome({ method: 'roll_call', meeting_id: 'm1', status: 'carried' }, past, now).ok).toBe(false);
  });
  test('roll call: every director must be marked and every vote confirmed', () => {
    const ids = ['a', 'b', 'c'];
    expect(validateRoomRecord({ voterIds: ids, choices: { a: 'yes', b: 'no' }, confirmed: ['a', 'b'], version: 1, currentVersion: 1 }).join(' ')).toMatch(/1 has no entry/);
    expect(validateRoomRecord({ voterIds: ids, choices: { a: 'yes', b: 'no', c: 'absent' }, confirmed: ['a'], version: 1, currentVersion: 1 }).join(' ')).toMatch(/1 not confirmed/);
    expect(validateRoomRecord({ voterIds: ids, choices: { a: 'yes', b: 'no', c: 'left' }, confirmed: ['a', 'b'], version: 1, currentVersion: 1 })).toEqual([]);
  });
  test('prefilled advance indications are not confirmations', () => {
    const errs = validateRoomRecord({ voterIds: ['a', 'b'], choices: { a: 'yes', b: 'yes' }, confirmed: [], version: 1, currentVersion: 1 });
    expect(errs.join(' ')).toMatch(/2 not confirmed/);
  });
  test('amendment resets: recording against an earlier version is refused', () => {
    expect(validateRoomRecord({ voterIds: ['a'], choices: { a: 'yes' }, confirmed: ['a'], version: 1, currentVersion: 2 }).join(' ')).toMatch(/version 2/);
  });
  test('votes for someone not in office are refused', () => {
    expect(validateRoomRecord({ voterIds: ['a'], choices: { a: 'yes', z: 'yes' }, confirmed: ['a', 'z'], version: 1, currentVersion: 1 }).join(' ')).toMatch(/isn’t for a voting director/);
  });
  test('everyone absent is not a vote', () => {
    expect(validateRoomRecord({ voterIds: ['a', 'b'], choices: { a: 'absent', b: 'absent' }, confirmed: [], version: 1, currentVersion: 1 }).join(' ')).toMatch(/at least one/);
  });
});

describe('who sees named choices', () => {
  const gm = { roles: ['gm'], voting: false };
  const director = { roles: ['director'], voting: true };
  const president = { roles: ['president'], voting: true };
  const secretary = { roles: ['secretary'], voting: true };
  test('default is conservative: only the president and secretary see named advance indications', () => {
    expect(voteVisibility({})).toEqual(DEFAULT_VISIBILITY);
    expect(canSeeNamedChoices('advance', DEFAULT_VISIBILITY, gm)).toBe(false);
    expect(canSeeNamedChoices('advance', DEFAULT_VISIBILITY, director)).toBe(false);
    expect(canSeeNamedChoices('advance', DEFAULT_VISIBILITY, president)).toBe(true);
    expect(canSeeNamedChoices('advance', DEFAULT_VISIBILITY, secretary)).toBe(true);
  });
  test('"directors" lets voting directors see names, never the GM', () => {
    const v = voteVisibility({ vote_visibility: { advance: 'directors' } });
    expect(canSeeNamedChoices('advance', v, director)).toBe(true);
    expect(canSeeNamedChoices('advance', v, gm)).toBe(false);
  });
  test('"self" hides names even from officers', () => {
    const v = voteVisibility({ vote_visibility: { advance: 'self' } });
    expect(canSeeNamedChoices('advance', v, president)).toBe(false);
  });
  test('recorded roll call: everyone by default; directors-only when the club chooses', () => {
    expect(canSeeNamedChoices('final', DEFAULT_VISIBILITY, gm)).toBe(true);
    const v = voteVisibility({ vote_visibility: { final: 'directors' } });
    expect(canSeeNamedChoices('final', v, gm)).toBe(false);
    expect(canSeeNamedChoices('final', v, director)).toBe(true);
  });
  test('unknown settings fall back to the conservative default', () => {
    expect(voteVisibility({ vote_visibility: { advance: 'everyone', final: 'public' } })).toEqual(DEFAULT_VISIBILITY);
  });
});

describe('paper secret ballot attestation', () => {
  const ok = { counted_by: 'Casey Brooks and Morgan Ellis', total_ballots: 7, attested: true };
  test('complete attestation passes', () => {
    expect(validatePaperAttestation({ yes: 4, no: 2, abstain: 1 }, ok, 7)).toEqual([]);
  });
  test('who counted, total and attestation are all required', () => {
    const e = validatePaperAttestation({ yes: 4, no: 2, abstain: 1 }, {}, 7).join(' ');
    expect(e).toMatch(/who counted/);
    expect(e).toMatch(/total number/);
    expect(e).toMatch(/attestation/);
  });
  test('totals must add up', () => {
    expect(validatePaperAttestation({ yes: 4, no: 2, abstain: 0 }, ok, 7).join(' ')).toMatch(/add up to 6/);
  });
  test('more ballots than directors present is refused', () => {
    expect(validatePaperAttestation({ yes: 5, no: 2, abstain: 0 }, ok, 6).join(' ')).toMatch(/only 6 directors present/);
  });
});

/* A California club's rules for preflight tests, independent of the demo seed. */
const RULES: RuleRow[] = [
  { key: 'board_quorum', label: 'Board quorum', route: 'board_meeting', status: 'verified', params: { quorum: { kind: 'fraction_in_office', num: 1, den: 2, min: 2 } }, section_ref: 'Art. 6 › 6.10', quote: 'Q' },
  { key: 'board_action', label: 'Ordinary board action', route: 'board_meeting', status: 'verified', params: { threshold: { kind: 'majority_present' } }, section_ref: 'Art. 6 › 6.11', quote: 'A' },
  { key: 'written_consent', label: 'Action without a meeting', route: 'written_consent', status: 'verified', params: {}, section_ref: 'Art. 6 › 6.12', quote: 'W' },
  { key: 'discipline', label: 'Suspension or expulsion', route: 'board_meeting', status: 'verified', params: { steps: ['10 days notice', 'written response 3 days before'] }, section_ref: 'Art. 4 › 4.2', quote: "The Board shall give the member at least ten (10) days' prior written notice of the proposed suspension or expulsion and the reasons for it." },
  { key: 'bylaw_amendment_board', label: 'Bylaw amendment by the board', route: 'board_meeting', status: 'verified', params: { threshold: { kind: 'fraction_in_office', num: 2, den: 3 }, conflicts_with: 'bylaw_amendment_alt' }, section_ref: 'Art. 13 › 13.2', quote: 'two-thirds of the entire Board' },
  { key: 'bylaw_amendment_alt', label: 'Bylaw amendment (Amendments article)', route: 'board_meeting', status: 'verified', params: { threshold: { kind: 'majority_in_office' } }, section_ref: 'Art. 12 › 12.1', quote: 'a majority of the directors then in office' },
  { key: 'contracts', label: 'Contracts', route: 'board_meeting', status: 'verified', params: {}, section_ref: 'Art. 13 › 13.5', quote: 'C' },
  { key: 'delegated_spend', label: 'GM spending authority', route: 'delegated', status: 'verified', params: { limit_cents: 750_000 }, section_ref: 'Board resolution', quote: 'up to $7,500' },
];

describe('discipline: restricted, compared with §7341, never a green light', () => {
  const p = runPreflight({ category: 'discipline', method: 'roll_call', inOffice: 9, state: 'CA' }, RULES);
  test('discipline is always executive session', () => {
    expect(mustBeRestricted('discipline')).toBe(true);
    expect(mustBeRestricted('spend')).toBe(false);
    expect(p.restricted).toBe(true);
  });
  test('status is not "eligible"', () => {
    expect(p.status).not.toBe('eligible');
    expect(p.status).toBe('review_required');
  });
  test('reads 10 days’ notice and a 3-day response window from the bylaws', () => {
    expect(disciplineProcedure(RULES.find((r) => r.key === 'discipline'))).toEqual({ noticeDays: 10, responseDaysBefore: 3 });
  });
  test('flags the difference from the safe harbor (15 days, heard 5 days before) and says confirm with counsel', () => {
    const c = p.counsel!.join(' ');
    expect(c).toMatch(/differs from the statute’s safe harbor/);
    expect(c).toMatch(/§7341/);
    expect(c).toMatch(/15 days/);
    expect(c).toMatch(/5 days before/);
    expect(c).toMatch(/[Cc]onfirm with counsel/);
    expect(c).not.toMatch(/(?<!mean )your bylaws are invalid/); // never calls the bylaws invalid
    expect(c).toMatch(/doesn’t mean your bylaws are invalid/);
  });
  test('a procedure at or above the safe harbor isn’t flagged as different', () => {
    expect(compareDisciplineToStatute({ noticeDays: 15, responseDaysBefore: 5 }).matches).toBe(true);
    expect(compareDisciplineToStatute({ noticeDays: 20, responseDaysBefore: 7 }).flags).toEqual([]);
  });
  test('an unknown procedure is flagged, not assumed', () => {
    expect(compareDisciplineToStatute({ noticeDays: null, responseDaysBefore: null }).matches).toBe(false);
  });
  test('a legal review must be recorded before a binding outcome', () => {
    expect(p.legalReview?.kind).toBe('discipline');
    expect(legalReviewMissing(p, {})).toMatch(/legal review/);
    expect(legalReviewMissing(p, { legal_review: { by: 'Casey', at: 'x', notes: { procedure: 'ok' } } })).toMatch(/incomplete/);
    expect(legalReviewMissing(p, { legal_review: { by: 'Casey', at: 'x', notes: { procedure: 'Reviewed with counsel', notice: 'Mailed Nov 1', heard: 'Heard Nov 20' } } })).toBeNull();
  });
  test('the demo club’s discipline rule is also flagged', () => {
    const d = runPreflight({ category: 'discipline', method: 'roll_call', inOffice: 9, state: 'CA' }, DEMO_RULES);
    expect(d.status).not.toBe('eligible');
    expect(d.counsel!.join(' ')).toMatch(/differs from the statute’s safe harbor/);
  });
});

describe('bylaw amendment with competing provisions', () => {
  const p = runPreflight({ category: 'bylaw_amendment', method: 'roll_call', inOffice: 9, state: 'CA' }, RULES);
  test('shows both provisions and picks neither', () => {
    expect(p.status).toBe('conflicting_rules');
    expect(p.thresholdRule).toBeNull();
    expect(p.competing?.map((c) => c.thresholdText)).toEqual(['2/3 of the entire board', 'a majority of the directors in office']);
    expect(p.threshold).toMatch(/Not settled/);
  });
  test('requires a review of authority, subject matter and notice, citing §7150', () => {
    expect(p.legalReview?.checklist.map((c) => c.key)).toEqual(['authority', 'subject', 'notice']);
    expect(p.legalReview?.checklist.find((c) => c.key === 'subject')?.label).toMatch(/§7150/);
  });
  test('the review must name the governing provision', () => {
    const notes = { authority: 'Art. 13.2 governs', subject: 'No member rights affected', notice: 'Sent Dec 1' };
    expect(legalReviewMissing(p, { legal_review: { by: 'C', at: 'x', notes } })).toMatch(/which provision/);
    expect(legalReviewMissing(p, { legal_review: { by: 'C', at: 'x', notes, provision_key: 'bylaw_amendment_board' } })).toBeNull();
  });
  test('who decides says it is not settled', () => {
    const a = authoritySummary(p, 9);
    expect(a.settled).toBe(false);
    expect(a.votesNeeded).toMatch(/Not settled/);
  });
});

describe('who decides vs ready to decide (courts motion)', () => {
  const courts = { title: 'Resurface Courts 1–8', body: 'Authorize the General Manager to contract for acrylic resurfacing of Courts 1–8 at a cost not to exceed $121,200, funded from the capital reserve, with work scheduled for March 2027.', category: 'spend', amount_cents: 12_120_000 };
  const decisions: ReadinessDecision[] = [
    { id: 'bids', title: 'Get three bids for resurfacing Courts 1–8', resolution: 'The General Manager obtains three bids for acrylic resurfacing of Courts 1–8 and brings a recommendation to the board before the contract is awarded.', decided_on: '2026-05-14', status: 'adopted', tally: { yes: 7, no: 2 }, source_excerpt: 'The motion carried, 7 in favor, 2 opposed. No contract was approved; the contract will come back to the board for a separate vote.' },
    { id: 'floor', title: 'Capital reserve floor of $150,000', resolution: 'The club maintains a minimum capital reserve balance of $150,000 at all times; no capital project is approved that would take reserves below that floor without a funding plan.', decided_on: '2023-09-19', status: 'adopted' },
    { id: 'pickle', title: 'Convert Court 8 to permanent pickleball', resolution: 'x', decided_on: '2022-06-14', status: 'defeated' },
  ];
  const reserve = { reserve_cents: 31_000_000, committed_cents: 4_000_000, floor_cents: 15_000_000 };
  const people = { gm: 'Chris Walker', treasurer: 'Morgan Ellis' };

  test('authority: a board vote at a meeting, with quorum and votes needed', () => {
    const pf = runPreflight({ category: 'spend', amount_cents: courts.amount_cents, method: 'roll_call', inOffice: 9 }, RULES);
    expect(pf.route).toBe('board_meeting');
    const a = authoritySummary(pf, 9);
    expect(a.decider).toBe('Board vote at a meeting');
    expect(a.quorum).toBe('5 of 9 directors in office must be present');
    expect(a.votesNeeded).toMatch(/5 yes if all 9 attend, 3 with only 5 present/);
  });
  test('readiness: no contract approved yet; the May 14 vote only approved getting bids', () => {
    const r = motionReadiness({ motion: courts, decisions, evidence: null, reserve, people });
    const prior = r.items.find((i) => i.key === 'prior_bids')!;
    expect(prior.detail).toMatch(/May 14, 2026/);
    expect(prior.detail).toMatch(/only to get bids/);
    expect(prior.detail).toMatch(/No contract has been approved/);
  });
  test('readiness: missing bid comparison and GM recommendation are "not confirmed", owned by the GM', () => {
    const r = motionReadiness({ motion: courts, decisions, evidence: null, reserve, people });
    expect(r.items.find((i) => i.key === 'bid_comparison')!.state).toBe('not_confirmed');
    expect(r.items.find((i) => i.key === 'gm_recommendation')!.state).toBe('not_confirmed');
    expect(r.nextOwner).toBe('Chris Walker (GM)');
    expect(r.status).toBe('not_confirmed');
  });
  test('readiness: paying from reserves breaks the $150,000 floor, so a funding plan is needed', () => {
    const r = motionReadiness({ motion: courts, decisions, evidence: [], reserve, people });
    const f = r.items.find((i) => i.key === 'funding_plan')!;
    expect(f.state).toBe('not_confirmed');
    expect(f.detail).toMatch(/\$148,800/);
    expect(f.detail).toMatch(/\$1,200 below the \$150,000 floor/);
    expect(f.owner).toBe('Morgan Ellis (treasurer)');
  });
  test('readiness: with bids, recommendation and funding plan attached, nothing is open', () => {
    const r = motionReadiness({ motion: courts, decisions, reserve, people, evidence: [{ title: 'Bid comparison: three resurfacing bids', kind: 'bid' }, { title: 'GM recommendation', kind: 'recommendation' }, { title: 'Treasurer funding plan', kind: 'funding_plan' }] });
    expect(r.status).toBe('ready');
    expect(r.nextOwner).toBeNull();
  });
  test('readiness: reserve balance unknown is not confirmed, not assumed fine', () => {
    const r = motionReadiness({ motion: courts, decisions, evidence: null, reserve: null, people });
    expect(r.items.find((i) => i.key === 'funding')!.state).toBe('not_confirmed');
  });
  test('readiness: an unrelated or defeated decision is not treated as the prior step', () => {
    const r = motionReadiness({ motion: { ...courts, title: 'Replace pool heater', body: 'Replace the pool heater for $6,000.', amount_cents: 600_000 }, decisions, evidence: null, reserve, people });
    expect(r.items).toEqual([]);
    expect(r.status).toBe('ready');
  });
});

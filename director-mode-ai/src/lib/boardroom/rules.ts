/**
 * The voting engine. Pure arithmetic, no AI: the AI drafts and explains, this decides
 * whether a quorum exists and how many yes votes carry a motion.
 *
 * Traps it exists to avoid:
 *  - "percent of votes cast". Under the California default (Corp. Code §7211(a)(8)) and
 *    the demo club's bylaws, a board act needs a majority of the directors PRESENT at a
 *    meeting with a quorum, so an abstention counts against you: 3 yes / 2 no / 1 abstain
 *    with six present fails (needs 4).
 *  - Treating an email poll as a decision. Action without a meeting needs every director in
 *    office to consent in writing (§7211(b)). Six of nine, or silence, is not consent.
 *  - Losing track of departures. A meeting that started with a quorum may keep acting after
 *    directors leave, but only if the action gets at least a majority of the required quorum
 *    (§7211(a)(8)).
 *  - Computing the narrow statutory exceptions. Where a written consent depends on the
 *    interested-director exception, this returns review_required and the secretary takes it
 *    to counsel; it never decides that question itself.
 */

export type Quorum =
  | { kind: 'fraction_in_office'; num: number; den: number; min?: number }
  | { kind: 'fraction_authorized'; num: number; den: number; min?: number } // CA default: majority of the authorized number
  | { kind: 'majority_authorized' }
  | { kind: 'none' };

export type Threshold =
  | { kind: 'majority_present' }
  | { kind: 'majority_in_office' }
  | { kind: 'majority_authorized' }
  | { kind: 'fraction_present'; num: number; den: number }
  | { kind: 'fraction_in_office'; num: number; den: number }
  | { kind: 'fraction_authorized'; num: number; den: number }
  | { kind: 'unanimous_in_office' }
  | { kind: 'majority_in_office_excluding_interested' }
  | { kind: 'majority_cast' };

export type Method = 'roll_call' | 'counted' | 'voice' | 'unanimous_consent' | 'written_consent' | 'secret_ballot';

export type Tally = { yes: number; no: number; abstain: number; recuse: number };

export type VoteInput = {
  method: Method;
  threshold: Threshold;
  quorum: Quorum;
  inOffice: number;          // voting directors currently in office (vacancies excluded)
  authorized?: number;       // authorized number of directors (bylaws/articles); defaults to inOffice
  present: number | null;    // directors present when the vote is taken (null for written consent)
  presentAtStart?: number | null; // directors present when the quorum was established (defaults to present)
  tally: Tally;
  closed: boolean;           // voting over: undecided becomes final
};

export type Outcome = 'carried' | 'failed' | 'pending' | 'no_quorum' | 'review_required';

export type VoteResult = {
  outcome: Outcome;
  quorum: { required: number; present: number | null; met: boolean | null; lostAfterStart?: boolean };
  requiredYes: number;
  outstanding: number;       // eligible people who have not responded
  canStillPass: boolean;
  notes: string[];
};

const majority = (n: number) => Math.floor(n / 2) + 1;
const fraction = (n: number, num: number, den: number) => Math.ceil((n * num) / den - 1e-9);

export const thresholdLabel = (t: Threshold): string => {
  switch (t.kind) {
    case 'majority_present': return 'a majority of the directors present';
    case 'majority_in_office': return 'a majority of the directors in office';
    case 'majority_authorized': return 'a majority of the authorized number of directors';
    case 'fraction_present': return `${t.num}/${t.den} of the directors present`;
    case 'fraction_in_office': return `${t.num}/${t.den} of the entire board`;
    case 'fraction_authorized': return `${t.num}/${t.den} of the authorized number of directors`;
    case 'unanimous_in_office': return 'written consent of every director in office';
    case 'majority_in_office_excluding_interested': return 'a majority of the directors in office, not counting interested directors';
    case 'majority_cast': return 'a majority of the votes cast';
  }
};

export function quorumRequired(q: Quorum, inOffice: number, authorized = inOffice): number {
  switch (q.kind) {
    case 'none': return 0;
    case 'fraction_in_office': return Math.max(q.min ?? 0, fraction(inOffice, q.num, q.den));
    case 'fraction_authorized': return Math.max(q.min ?? 0, fraction(authorized, q.num, q.den));
    case 'majority_authorized': return majority(authorized);
  }
}

export function requiredYes(t: Threshold, inOffice: number, present: number | null, tally: Tally, authorized = inOffice): number {
  const p = present ?? inOffice;
  switch (t.kind) {
    case 'majority_present': return majority(p);
    case 'majority_in_office': return majority(inOffice);
    case 'majority_authorized': return majority(authorized);
    case 'fraction_present': return fraction(p, t.num, t.den);
    case 'fraction_in_office': return fraction(inOffice, t.num, t.den);
    case 'fraction_authorized': return fraction(authorized, t.num, t.den);
    case 'unanimous_in_office': return inOffice;
    // Interested directors don't count toward the yes votes, but they stay in the denominator
    // the bylaws name ("a majority of the directors then in office").
    case 'majority_in_office_excluding_interested': return majority(inOffice);
    case 'majority_cast': return majority(tally.yes + tally.no);
  }
}

const isPresentBased = (t: Threshold) => t.kind === 'majority_present' || t.kind === 'fraction_present';

export function evaluateVote(v: VoteInput): VoteResult {
  const notes: string[] = [];
  const { tally } = v;
  const authorized = v.authorized ?? v.inOffice;
  const responded = tally.yes + tally.no + tally.abstain + tally.recuse;

  // Written consent: unanimity of everyone in office (§7211(b)).
  if (v.method === 'written_consent' || v.threshold.kind === 'unanimous_in_office') {
    const outstanding = Math.max(0, v.inOffice - responded);
    const q = { required: 0, present: null, met: null };
    if (tally.no > 0 || tally.abstain > 0) {
      notes.push('Written consent needs every director in office. Anything other than consent means the action goes to a meeting.');
      return { outcome: 'failed', quorum: q, requiredYes: v.inOffice, outstanding, canStillPass: false, notes };
    }
    if (tally.recuse > 0) {
      // §7211(b) has a narrow exception for an interested director (§7233). ClubMode doesn't compute it.
      notes.push('A director has a conflict on this written consent. California has a narrow exception for interested directors (Corp. Code §7211(b), §7233), with conditions. ClubMode doesn’t apply it: the secretary should take this to counsel before treating the consent as complete.');
      return { outcome: 'review_required', quorum: q, requiredYes: v.inOffice, outstanding, canStillPass: true, notes };
    }
    if (tally.yes >= v.inOffice) return { outcome: 'carried', quorum: q, requiredYes: v.inOffice, outstanding: 0, canStillPass: true, notes };
    if (v.closed) {
      notes.push(`${outstanding} director${outstanding === 1 ? '' : 's'} never consented. Silence is not consent, so this did not pass.`);
      return { outcome: 'failed', quorum: q, requiredYes: v.inOffice, outstanding, canStillPass: false, notes };
    }
    notes.push(`${tally.yes} of ${v.inOffice} directors have consented. Action without a meeting needs all ${v.inOffice} (Corp. Code §7211(b)), so this is still pending.`);
    return { outcome: 'pending', quorum: q, requiredYes: v.inOffice, outstanding, canStillPass: true, notes };
  }

  const qReq = quorumRequired(v.quorum, v.inOffice, authorized);
  const present = v.present ?? 0;
  const atStart = Math.max(v.presentAtStart ?? present, present);
  const qMetAtStart = v.quorum.kind === 'none' ? true : atStart >= qReq && atStart > 0;
  const lostAfterStart = qMetAtStart && v.quorum.kind !== 'none' && present < qReq;

  let need = requiredYes(v.threshold, v.inOffice, v.present, tally, authorized);
  if (lostAfterStart) {
    // §7211(a)(8): a meeting that began with a quorum may keep acting after directors leave,
    // if the action is approved by at least a majority of the required quorum.
    need = Math.max(need, majority(qReq));
    notes.push(`Directors left after the meeting began with a quorum. Only ${present} remain, fewer than the quorum of ${qReq}. Under Corp. Code §7211(a)(8) the board can still act if at least ${majority(qReq)} (a majority of the required quorum) vote yes. Confirm with counsel if your bylaws say otherwise.`);
  }
  const eligible = v.present != null ? present : v.inOffice; // only directors in the room can vote at a meeting
  const outstanding = Math.max(0, eligible - responded);
  const canStillPass = tally.yes + outstanding >= need;

  if (!qMetAtStart) {
    notes.push(`Quorum needs ${qReq} director${qReq === 1 ? '' : 's'} present; ${atStart} recorded.`);
    return { outcome: 'no_quorum', quorum: { required: qReq, present, met: false }, requiredYes: need, outstanding, canStillPass, notes };
  }
  if (responded > eligible) {
    notes.push('More votes are recorded than directors who could vote. Check attendance before relying on this result.');
    return { outcome: 'review_required', quorum: { required: qReq, present, met: true, lostAfterStart }, requiredYes: need, outstanding: 0, canStillPass, notes };
  }
  if (isPresentBased(v.threshold) && tally.abstain > 0) {
    notes.push('Abstentions count against the motion here, because it needs a majority of the directors present, not of the votes cast.');
  }
  if (isPresentBased(v.threshold) && tally.recuse > 0) {
    notes.push('A recused director who stays in the room still counts as present, so a recusal works like an abstention here. If they left the room, record them as having left. Confirm with counsel.');
  }
  if (v.present != null && present < v.inOffice && !isPresentBased(v.threshold) && v.threshold.kind !== 'majority_cast') {
    notes.push(`This needs ${thresholdLabel(v.threshold)}, so absent directors and vacancies count against it.`);
  }
  if (tally.yes === tally.no && tally.yes > 0 && tally.yes < need) notes.push('A tie vote does not carry the motion.');
  const q = { required: qReq, present, met: true, lostAfterStart };
  if (tally.yes >= need) return { outcome: 'carried', quorum: q, requiredYes: need, outstanding, canStillPass: true, notes };
  if (!canStillPass || v.closed) return { outcome: 'failed', quorum: q, requiredYes: need, outstanding, canStillPass: false, notes };
  return { outcome: 'pending', quorum: q, requiredYes: need, outstanding, canStillPass, notes };
}

/* ---------- saying a threshold out loud ---------- */

/**
 * Every place a threshold is shown (preflight, motion page, packet, Ask, MCP, emails) says the same
 * five things, derived from the rule, never paraphrased: who is eligible, what makes a quorum, what
 * the count is taken against (votes cast, directors present, the entire board), how abstentions
 * work, and how many yes votes that means once attendance or turnout is known.
 */
export type ThresholdExplain = { eligible: string; quorum: string; counts: string; abstentions: string; needed: string };

const DENOMINATOR: Record<Threshold['kind'], 'present' | 'in_office' | 'authorized' | 'cast' | 'unanimous'> = {
  majority_present: 'present', fraction_present: 'present',
  majority_in_office: 'in_office', fraction_in_office: 'in_office', majority_in_office_excluding_interested: 'in_office',
  majority_authorized: 'authorized', fraction_authorized: 'authorized',
  unanimous_in_office: 'unanimous', majority_cast: 'cast',
};
export const thresholdDenominator = (t: Threshold) => DENOMINATOR[t.kind];

const NONE: Tally = { yes: 0, no: 0, abstain: 0, recuse: 0 };

/**
 * "5 yes votes", or, where interested directors' votes don't count (a director's own transaction, §6.15-style),
 * "5 yes votes from directors without a material financial interest": the votes that count are named, so the
 * number can't be read as 5 of whoever happens to vote.
 */
export function yesVotesText(t: Threshold | null | undefined, n: number): string {
  const base = `${n} yes ${n === 1 ? 'vote' : 'votes'}`;
  return t?.kind === 'majority_in_office_excluding_interested' ? `${base} from directors without a material financial interest` : base;
}

export function explainBoardThreshold(t: Threshold, q: Quorum | null, inOffice: number, authorized = inOffice): ThresholdExplain {
  const den = DENOMINATOR[t.kind];
  const qn = q ? quorumRequired(q, inOffice, authorized) : null;
  const interested = t.kind === 'majority_in_office_excluding_interested';
  const eligible = `The voting directors in office (${inOffice}).${interested ? ' Directors with a material financial interest in the transaction don’t vote, and their votes never count toward approval.' : ''}`;
  const quorum = den === 'unanimous' ? 'No meeting, so no quorum: every director in office must consent in writing.'
    : qn ? `${qn} of ${inOffice} directors present.` : 'No quorum rule on file.';
  let counts: string, abstentions: string, needed: string;
  if (den === 'present') {
    const all = requiredYes(t, inOffice, inOffice, NONE, authorized);
    const bare = qn ? requiredYes(t, inOffice, qn, NONE, authorized) : null;
    counts = 'Counted against the directors present when the vote is taken, not just the votes cast.';
    abstentions = 'An abstention, or a recused director who stays in the room, counts the same as a no.';
    needed = `${all} yes if all ${inOffice} attend${bare != null && qn !== inOffice ? `; ${bare} if only the quorum of ${qn} is present` : ''}.`;
  } else if (den === 'in_office' || den === 'authorized') {
    const n = requiredYes(t, inOffice, null, NONE, authorized);
    counts = den === 'in_office' ? `Counted against the entire board (all ${inOffice} directors in office), present or not${interested ? ': interested directors stay in that count of the board, but their votes never count as yes votes' : ''}.` : `Counted against the authorized number of directors (${authorized}), including vacancies.`;
    abstentions = 'Abstentions, absences and vacancies all count the same as a no.';
    needed = interested ? `${yesVotesText(t, n)} (a majority of all ${inOffice} directors in office), however many attend.` : `${n} yes, however many attend.`;
  } else if (den === 'unanimous') {
    counts = `Counted against every director in office (${inOffice}).`;
    abstentions = 'Anything short of every director consenting, including silence, means it does not pass.';
    needed = `All ${inOffice} must consent in writing.`;
  } else {
    counts = 'Counted against the votes cast (yes and no).';
    abstentions = 'Abstentions are not votes cast, so they count neither way.';
    needed = 'More yes votes than no votes.';
  }
  return { eligible, quorum, counts, abstentions, needed };
}

/* ---------- member votes ---------- */

/** What the members' approval is counted against. Never collapse one into another: they differ by a lot. */
export type MemberThreshold =
  | { kind: 'majority_votes_cast' }                       // more yes than no among the votes cast
  | { kind: 'fraction_votes_cast'; num: number; den: number }
  | { kind: 'majority_all_members' };                     // a majority of every eligible membership, voting or not

export type MemberVote = {
  voters: string;            // who votes, e.g. 'Regular Members in good standing, one vote per Regular Membership'
  voters_short: string;      // 'Regular Members'
  max_memberships?: number;  // the bylaws' cap, so quorum can be shown in numbers
  quorum_pct?: number;       // share of the voting power that makes a quorum (attending, or ballots returned)
  min_turnout_pct?: number;  // a separate turnout floor (e.g. votes cast at least 40% of memberships)
  threshold: MemberThreshold;
  how?: string;              // 'at a meeting of members or by written ballot'
};

export const memberThresholdLabel = (mv: MemberVote): string => {
  const t = mv.threshold;
  const base = t.kind === 'majority_votes_cast' ? `a majority of the votes cast by the ${mv.voters_short}`
    : t.kind === 'fraction_votes_cast' ? `${t.num}/${t.den} of the votes cast by the ${mv.voters_short}`
    : `a majority of all ${mv.voters_short}, whether or not they vote`;
  return mv.min_turnout_pct ? `${base}, with votes cast equal to at least ${mv.min_turnout_pct}% of the memberships` : base;
};

/** Yes votes needed among `cast` yes/no votes (abstentions excluded). For all-member thresholds, `eligible` is required. */
export function memberRequiredYes(t: MemberThreshold, cast: number, eligible?: number | null): number | null {
  if (t.kind === 'majority_votes_cast') return majority(cast);
  if (t.kind === 'fraction_votes_cast') return Math.max(1, fraction(cast, t.num, t.den));
  return eligible ? majority(eligible) : null;
}

/**
 * The fewest memberships that must take part before the yes votes can matter: the quorum (present or
 * ballots returned) and any separate turnout floor on the votes cast, whichever is larger. Null when
 * the bylaws' numbers aren't on file.
 */
export function memberParticipationFloor(mv: MemberVote): { count: number; of: number; kind: 'turnout' | 'quorum' } | null {
  const max = mv.max_memberships;
  if (!max) return null;
  const qn = mv.quorum_pct != null ? Math.ceil((max * mv.quorum_pct) / 100 - 1e-9) : 0;
  const tn = mv.min_turnout_pct != null ? Math.ceil((max * mv.min_turnout_pct) / 100 - 1e-9) : 0;
  if (!qn && !tn) return null;
  return tn >= qn ? { count: tn, of: max, kind: 'turnout' } : { count: qn, of: max, kind: 'quorum' };
}

/**
 * "Votes needed", generated from the motion's own rule: never an example turnout the rule wouldn't allow.
 * With a turnout floor of 144 of 360: "At least 144 of 360 memberships must vote. If exactly 144 vote,
 * 73 yes votes are needed; if 200 vote, 101."
 */
export function memberNeededText(mv: MemberVote): string {
  const t = mv.threshold;
  const floor = memberParticipationFloor(mv);
  if (t.kind === 'majority_all_members') return '';
  const yes = (n: number) => memberRequiredYes(t, n)!;
  if (!floor) {
    return `Once the quorum is met: if 100 ${mv.voters_short} vote, ${yes(100)} yes votes are needed. Check the bylaws’ quorum before relying on a turnout.`;
  }
  const lo = floor.count;
  const hi = lo < 200 ? 200 : Math.min(floor.of, Math.ceil((lo + 1) / 100) * 100 + 100);
  const first = floor.kind === 'turnout'
    ? `At least ${lo} of ${floor.of} memberships must vote (yes or no), or the vote fails however it goes.`
    : `At least ${lo} of ${floor.of} memberships must take part (present at the meeting or returning ballots) for a quorum.`;
  const ex = hi > lo && hi <= floor.of ? `If exactly ${lo} vote, ${yes(lo)} yes votes are needed; if ${hi} vote, ${yes(hi)}.` : `If exactly ${lo} vote, ${yes(lo)} yes votes are needed.`;
  return `${first} ${ex}`;
}

export function explainMemberVote(mv: MemberVote): ThresholdExplain {
  const max = mv.max_memberships;
  const qn = mv.quorum_pct != null && max ? Math.ceil((max * mv.quorum_pct) / 100 - 1e-9) : null;
  const eligible = `${mv.voters.charAt(0).toUpperCase()}${mv.voters.slice(1)}${max ? ` (up to ${max})` : ''}.`;
  const turnout = mv.min_turnout_pct && max ? ` Votes cast must also reach ${mv.min_turnout_pct}% of the memberships (${Math.ceil((max * mv.min_turnout_pct) / 100 - 1e-9)} of ${max}).` : mv.min_turnout_pct ? ` Votes cast must also reach ${mv.min_turnout_pct}% of the memberships.` : '';
  const quorum = (mv.quorum_pct != null
    ? `${mv.quorum_pct}% of the voting power${qn ? ` (${qn} of ${max} memberships if all are in good standing)` : ''}, present at the members’ meeting or returning ballots${mv.how ? ` (${mv.how})` : ''}.`
    : 'The members’ quorum isn’t on file. Check the bylaws before the vote.') + turnout;
  const t = mv.threshold;
  if (t.kind === 'majority_all_members') {
    const n = max ? majority(max) : null;
    return { eligible, quorum, counts: `Counted against every eligible membership, whether or not it votes.`, abstentions: 'Abstaining or not voting counts the same as a no.', needed: n ? `${n} yes if there are ${max} memberships, however many vote.` : 'A majority of every eligible membership, however many vote.' };
  }
  const vsAll = max ? ` (A majority of all ${max} memberships would be ${majority(max)}; that is not the rule here.)` : '';
  return {
    eligible, quorum,
    counts: `Counted against the votes cast (yes and no) by the ${mv.voters_short}, not against all memberships.`,
    abstentions: `Abstentions and blank ballots are not votes cast, so they count neither for nor against. Members who attend and abstain still count toward the quorum${mv.min_turnout_pct ? ', but not toward the votes-cast minimum' : ''}.`,
    needed: `${memberNeededText(mv)}${vsAll}`,
  };
}

/** A member-vote rule from a rule's params: the structured form if present, otherwise read from the quoted words. */
export function memberVoteFromParams(p: { member_vote?: MemberVote; member_threshold?: string } | null | undefined): MemberVote | null {
  if (p?.member_vote) return p.member_vote;
  const s = p?.member_threshold;
  if (!s) return null;
  const who = /regular members/i.test(s) ? 'Regular Members' : 'members';
  const turnout = /at least (\d+)%/i.exec(s);
  const kind: MemberThreshold = /votes cast/i.test(s) ? { kind: 'majority_votes_cast' } : { kind: 'majority_all_members' };
  return { voters: `${who} entitled to vote`, voters_short: who, threshold: kind, ...(turnout ? { min_turnout_pct: Number(turnout[1]) } : {}) };
}

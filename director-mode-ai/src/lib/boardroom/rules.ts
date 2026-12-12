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

/**
 * The voting engine. Pure arithmetic, no AI: the AI drafts and explains, this decides
 * whether a quorum exists and how many yes votes carry a motion.
 *
 * Two traps it exists to avoid:
 *  - "percent of votes cast". Under the usual California default (and Sleepy Hollow's
 *    bylaws) a board act needs a majority of the directors PRESENT, so an abstention
 *    counts against you: 3 yes / 2 no / 1 abstain with six present fails (needs 4).
 *  - Treating an email poll as a decision. Action without a meeting needs every
 *    director in office to consent in writing. Eight of nine, or silence, is not consent.
 */

export type Quorum =
  | { kind: 'fraction_in_office'; num: number; den: number; min?: number }
  | { kind: 'none' };

export type Threshold =
  | { kind: 'majority_present' }
  | { kind: 'majority_in_office' }
  | { kind: 'fraction_present'; num: number; den: number }
  | { kind: 'fraction_in_office'; num: number; den: number }
  | { kind: 'unanimous_in_office' }
  | { kind: 'majority_in_office_excluding_interested' }
  | { kind: 'majority_cast' };

export type Method = 'roll_call' | 'counted' | 'voice' | 'unanimous_consent' | 'written_consent' | 'secret_ballot';

export type Tally = { yes: number; no: number; abstain: number; recuse: number };

export type VoteInput = {
  method: Method;
  threshold: Threshold;
  quorum: Quorum;
  inOffice: number;          // voting directors currently in office
  present: number | null;    // directors present at the meeting (null for written consent)
  tally: Tally;
  closed: boolean;           // voting window over: undecided becomes final
};

export type VoteResult = {
  outcome: 'carried' | 'failed' | 'pending' | 'no_quorum';
  quorum: { required: number; present: number | null; met: boolean | null };
  requiredYes: number;
  outstanding: number;       // eligible people who have not responded
  canStillPass: boolean;
  notes: string[];
};

export const thresholdLabel = (t: Threshold): string => {
  switch (t.kind) {
    case 'majority_present': return 'a majority of the directors present';
    case 'majority_in_office': return 'a majority of the directors in office';
    case 'fraction_present': return `${t.num}/${t.den} of the directors present`;
    case 'fraction_in_office': return `${t.num}/${t.den} of the entire board`;
    case 'unanimous_in_office': return 'written consent of every director in office';
    case 'majority_in_office_excluding_interested': return 'a majority of the directors in office, not counting interested directors';
    case 'majority_cast': return 'a majority of the votes cast';
  }
};

export function quorumRequired(q: Quorum, inOffice: number): number {
  if (q.kind === 'none') return 0;
  return Math.max(q.min ?? 0, Math.ceil((inOffice * q.num) / q.den));
}

export function requiredYes(t: Threshold, inOffice: number, present: number | null, tally: Tally): number {
  const p = present ?? inOffice;
  switch (t.kind) {
    case 'majority_present': return Math.floor(p / 2) + 1;
    case 'majority_in_office': return Math.floor(inOffice / 2) + 1;
    case 'fraction_present': return Math.ceil((p * t.num) / t.den);
    case 'fraction_in_office': return Math.ceil((inOffice * t.num) / t.den);
    case 'unanimous_in_office': return inOffice;
    // Interested directors don't count toward the yes votes, but they stay in the denominator
    // the bylaws name ("a majority of the directors then in office").
    case 'majority_in_office_excluding_interested': return Math.floor(inOffice / 2) + 1;
    case 'majority_cast': return Math.floor((tally.yes + tally.no) / 2) + 1;
  }
}

export function evaluateVote(v: VoteInput): VoteResult {
  const notes: string[] = [];
  const { tally } = v;
  const responded = tally.yes + tally.no + tally.abstain + tally.recuse;

  // Written consent: unanimity of everyone in office, full stop.
  if (v.method === 'written_consent' || v.threshold.kind === 'unanimous_in_office') {
    const outstanding = Math.max(0, v.inOffice - responded);
    if (tally.recuse > 0) notes.push('A director recused. Unanimous written consent may still need that director’s signature; the narrow statutory exceptions need the secretary or counsel to confirm.');
    if (tally.no > 0 || tally.abstain > 0 || tally.recuse > 0) {
      notes.push('Written consent needs every director in office. Anything other than yes means it goes to a meeting.');
      return { outcome: 'failed', quorum: { required: 0, present: null, met: null }, requiredYes: v.inOffice, outstanding, canStillPass: false, notes };
    }
    if (tally.yes >= v.inOffice) return { outcome: 'carried', quorum: { required: 0, present: null, met: null }, requiredYes: v.inOffice, outstanding: 0, canStillPass: true, notes };
    if (v.closed) {
      notes.push(`${outstanding} director${outstanding === 1 ? '' : 's'} never consented. Silence is not consent, so this did not pass.`);
      return { outcome: 'failed', quorum: { required: 0, present: null, met: null }, requiredYes: v.inOffice, outstanding, canStillPass: false, notes };
    }
    return { outcome: 'pending', quorum: { required: 0, present: null, met: null }, requiredYes: v.inOffice, outstanding, canStillPass: true, notes };
  }

  const qReq = quorumRequired(v.quorum, v.inOffice);
  const present = v.present ?? 0;
  const qMet = v.quorum.kind === 'none' ? true : present >= qReq;
  const need = requiredYes(v.threshold, v.inOffice, v.present, tally);
  const eligible = v.threshold.kind.endsWith('present') ? present : v.inOffice;
  const outstanding = Math.max(0, eligible - responded);
  const canStillPass = tally.yes + outstanding >= need;

  if (!qMet) {
    notes.push(`Quorum needs ${qReq} director${qReq === 1 ? '' : 's'} present; ${present} recorded.`);
    return { outcome: 'no_quorum', quorum: { required: qReq, present, met: false }, requiredYes: need, outstanding, canStillPass, notes };
  }
  if (v.threshold.kind === 'majority_present' && tally.abstain > 0) {
    notes.push('Abstentions count against the motion here, because it needs a majority of the directors present, not of the votes cast.');
  }
  if (tally.yes >= need) return { outcome: 'carried', quorum: { required: qReq, present, met: true }, requiredYes: need, outstanding, canStillPass: true, notes };
  if (!canStillPass || v.closed) return { outcome: 'failed', quorum: { required: qReq, present, met: true }, requiredYes: need, outstanding, canStillPass: false, notes };
  return { outcome: 'pending', quorum: { required: qReq, present, met: true }, requiredYes: need, outstanding, canStillPass, notes };
}

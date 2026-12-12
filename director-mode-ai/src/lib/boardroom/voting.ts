/**
 * Meeting-vote workflow rules, kept pure so they can be tested without a database.
 *
 * Three different things, never mixed:
 *  - RSVP: "plans to attend". Says nothing about quorum.
 *  - Advance indication: a director's non-binding preference on a meeting motion, given before
 *    the meeting. It can prefill the secretary's roll call but is never counted as a vote.
 *  - Binding vote: confirmed at the meeting, on the final version of the motion, by directors
 *    actually present (the secretary records it), or a signed written consent.
 */

export type MeetingLike = { starts_at: string; status?: string | null };

/** Has the meeting started? Attendance is taken and votes confirmed only from then on. */
export const meetingStarted = (m: MeetingLike | null | undefined, now = Date.now()) => !!m && m.status !== 'cancelled' && new Date(m.starts_at).getTime() <= now;

/** A motion decided at a meeting (as opposed to written consent). */
export const isMeetingMotion = (m: { method: string; meeting_id?: string | null }) => m.method !== 'written_consent' && !!m.meeting_id;

/**
 * Where a motion stands, for display. Attendance, a tally and a pass/fail result exist only once
 * voting has actually begun: a draft, or a meeting motion before its meeting, has no result at all.
 *  - draft: not yet put to a vote (unless its meeting has started, when the secretary can record the room's vote)
 *  - awaiting_meeting: open, decided at a meeting that hasn't started
 *  - unscheduled: open, not written consent, and not linked to a meeting, so it can't be voted on yet
 *  - in_meeting: its meeting has started; attendance and votes come from the room
 *  - consent_open: written consent collecting signatures
 *  - decided / withdrawn
 */
export type VoteStage = 'draft' | 'awaiting_meeting' | 'unscheduled' | 'in_meeting' | 'consent_open' | 'decided' | 'withdrawn';

export function voteStage(m: { status: string; method: string; meeting_id?: string | null }, meeting: MeetingLike | null | undefined, now = Date.now()): VoteStage {
  if (m.status === 'withdrawn') return 'withdrawn';
  if (!['draft', 'open'].includes(m.status)) return 'decided';
  if (m.method === 'written_consent') return m.status === 'draft' ? 'draft' : 'consent_open';
  if (m.meeting_id && meeting && meetingStarted(meeting, now)) return 'in_meeting';
  if (m.status === 'draft') return 'draft';
  return m.meeting_id ? 'awaiting_meeting' : 'unscheduled';
}

/** Show attendance, the tally and a result? Only once voting has begun (or it's decided). */
export const showsResult = (stage: VoteStage) => stage === 'in_meeting' || stage === 'consent_open' || stage === 'decided';

/** The plain line shown instead of a result before voting begins. */
export function stageNotice(stage: VoteStage, meetingWhen?: string | null, method?: string | null): { title: string; body: string } | null {
  switch (stage) {
    case 'draft': return { title: 'Draft · No vote taken', body: 'This motion hasn’t been put to a vote. There is no attendance, tally or result until it is.' };
    case 'awaiting_meeting': return { title: 'Not decided · No vote taken', body: `${method === 'secret_ballot' ? '' : 'Directors can indicate their preferences now; those advance indications aren’t votes. '}The board will vote at the meeting${meetingWhen ? `, ${meetingWhen}` : ''}. Attendance is taken once it starts; quorum and the result are worked out from the directors actually present.` };
    case 'unscheduled': return { title: 'No vote taken', body: 'This motion isn’t linked to a meeting. Link it to the meeting where the board will vote, or use written consent.' };
    default: return null;
  }
}

/**
 * Where a motion stands, in the same plain words everywhere (review 9): Ask's sources, the board packet and the
 * motion page. Never "open for voting" for a meeting motion before its meeting: only advance indications are open
 * then, and they aren't votes (secret ballots take none). Nothing undecided is described as approved.
 *   "Not decided. Directors can indicate their preferences now (advance indications, not votes). The board will vote on December 15."
 */
export function motionStateText(m: { status: string; method: string; meeting_id?: string | null }, meeting: MeetingLike | null | undefined, now = Date.now()): string {
  const day = meeting ? new Date(meeting.starts_at).toLocaleDateString('en-US', { month: 'long', day: 'numeric', timeZone: 'America/Los_Angeles' }) : null;
  switch (voteStage(m, meeting, now)) {
    case 'withdrawn': return 'Withdrawn. Nothing was decided.';
    case 'decided': return `Decided (${m.status.replace(/_/g, ' ')}).`;
    case 'draft': return 'Not decided. This is a draft and hasn’t been put to a vote.';
    case 'consent_open': return 'Not decided. Directors are being asked for written consent now; it passes only if every director in office consents.';
    case 'in_meeting': return `Not decided yet. The board is taking the vote at its meeting${day ? ` on ${day}` : ''}.`;
    case 'unscheduled': return 'Not decided. It isn’t linked to the meeting where the board will vote yet, so no vote can be taken.';
    case 'awaiting_meeting':
      return m.method === 'secret_ballot'
        ? `Not decided. The board will vote by secret ballot${day ? ` on ${day}` : ' at its meeting'}.`
        : `Not decided. Directors can indicate their preferences now (advance indications, not votes). The board will vote${day ? ` on ${day}` : ' at its meeting'}.`;
  }
}

/**
 * May the chair record a binding outcome now? Server and UI both use this.
 * Meeting motions: only once the meeting has started. Written consent: any time (closing early
 * without every consent means it did not pass).
 */
export function canRecordOutcome(m: { method: string; meeting_id?: string | null; status: string }, meeting: MeetingLike | null | undefined, now = Date.now()): { ok: boolean; reason: string | null } {
  if (!['draft', 'open'].includes(m.status)) return { ok: false, reason: 'This motion is already decided or withdrawn.' };
  if (m.method === 'written_consent') return { ok: true, reason: null };
  if (!m.meeting_id || !meeting) return { ok: false, reason: 'Link this motion to the meeting it is voted at first.' };
  if (!meetingStarted(meeting, now)) return { ok: false, reason: 'This motion is decided at its meeting. The result can be recorded only after the meeting has started, attendance is taken and the vote is confirmed on the final text.' };
  return { ok: true, reason: null };
}

/* ---------- who sees named choices ---------- */

/**
 * advance: who sees each director's named advance indication before the meeting.
 *   'officers' (default): the director themself, the president and the secretary. Everyone else sees counts.
 *   'directors': every voting director. Non-voting roles (GM, committee members) see counts.
 *   'self': only the director themself. Everyone else, officers included, sees counts.
 * final: who sees the recorded roll call once the motion is decided.
 *   'everyone' (default): anyone with access to the motion, as in the minutes.
 *   'directors': voting directors, president and secretary. Others see totals.
 */
export type VoteVisibility = { advance: 'officers' | 'directors' | 'self'; final: 'everyone' | 'directors' };
export const DEFAULT_VISIBILITY: VoteVisibility = { advance: 'officers', final: 'everyone' };

export function voteVisibility(settings: Record<string, any> | null | undefined): VoteVisibility {
  const v = (settings?.vote_visibility ?? {}) as Partial<VoteVisibility>;
  return {
    advance: v.advance === 'directors' || v.advance === 'self' ? v.advance : 'officers',
    final: v.final === 'directors' ? 'directors' : 'everyone',
  };
}

export type Viewer = { roles: string[]; voting: boolean; owner?: boolean };
const isOfficer = (v: Viewer) => v.roles.some((r) => r === 'president' || r === 'secretary');

/** May this viewer see named choices (other than their own) at this stage? */
export function canSeeNamedChoices(stage: 'advance' | 'final', vis: VoteVisibility, viewer: Viewer): boolean {
  if (stage === 'advance') {
    if (vis.advance === 'self') return false;
    if (vis.advance === 'officers') return isOfficer(viewer);
    return viewer.voting || isOfficer(viewer);
  }
  if (vis.final === 'everyone') return true;
  return viewer.voting || isOfficer(viewer);
}

/* ---------- recording the vote taken at the meeting ---------- */

export type RoomChoice = 'yes' | 'no' | 'abstain' | 'recuse' | 'absent' | 'left';
export const ROOM_CHOICES: RoomChoice[] = ['yes', 'no', 'abstain', 'recuse', 'absent', 'left'];

/**
 * Check a roll call before it's recorded. Every director in office needs an entry (a vote, absent,
 * or left before the vote), and every vote must be explicitly confirmed by the secretary: advance
 * indications only prefill.
 */
export function validateRoomRecord(input: { voterIds: string[]; choices: Record<string, string>; confirmed: string[] | null | undefined; version: number | null | undefined; currentVersion: number }): string[] {
  const errs: string[] = [];
  const ids = new Set(input.voterIds);
  if (input.version != null && Number(input.version) !== input.currentVersion) errs.push(`The motion text changed to version ${input.currentVersion}. Record the vote on the final version.`);
  for (const [pid, c] of Object.entries(input.choices)) {
    if (!ids.has(pid)) errs.push('One of the votes isn’t for a voting director in office.');
    else if (!ROOM_CHOICES.includes(c as RoomChoice)) errs.push('One of the entries isn’t a valid choice.');
  }
  const missing = input.voterIds.filter((id) => !input.choices[id]);
  if (missing.length) errs.push(`Mark every director: ${missing.length} ${missing.length === 1 ? 'has' : 'have'} no entry (vote, absent, or left before the vote).`);
  const conf = new Set(input.confirmed ?? []);
  const voting = input.voterIds.filter((id) => ['yes', 'no', 'abstain', 'recuse'].includes(input.choices[id]));
  const unconfirmed = voting.filter((id) => !conf.has(id));
  if (unconfirmed.length) errs.push(`Confirm each vote as it was given in the room: ${unconfirmed.length} not confirmed yet.`);
  if (voting.length === 0 && !missing.length) errs.push('Record at least one director’s vote.');
  return Array.from(new Set(errs));
}

/** Attendance implied by a room record: present at the start, and present when the vote was taken. */
export function roomAttendance(choices: Record<string, string>): { presentAtStart: number; presentAtVote: number } {
  const vals = Object.values(choices);
  const atVote = vals.filter((c) => ['yes', 'no', 'abstain', 'recuse'].includes(c)).length;
  return { presentAtStart: atVote + vals.filter((c) => c === 'left').length, presentAtVote: atVote };
}

/* ---------- paper secret ballots ---------- */

export type PaperAttestation = { counted_by: string; total_ballots: number; attested: boolean };

/**
 * Paper ballots are counted in the room and only the totals reach ClubMode, so the record needs
 * an attestation: who counted, how many ballots, and that the totals are correct. (A digital
 * anonymous vote is different: each director casts it in ClubMode during the meeting.)
 */
export function validatePaperAttestation(counts: { yes: number; no: number; abstain: number }, att: Partial<PaperAttestation> | null | undefined, presentAtVote: number | null): string[] {
  const errs: string[] = [];
  const sum = counts.yes + counts.no + counts.abstain;
  if (!sum) errs.push('Enter the ballot counts.');
  if (!att || !String(att.counted_by ?? '').trim()) errs.push('Say who counted the ballots.');
  const total = Number(att?.total_ballots);
  if (!Number.isFinite(total) || total <= 0) errs.push('Enter the total number of ballots.');
  else if (total !== sum) errs.push(`The counts add up to ${sum}, but ${total} ballots were recorded. Recount before recording.`);
  if (presentAtVote != null && sum > presentAtVote) errs.push(`There are ${sum} ballots but only ${presentAtVote} directors present.`);
  if (!att?.attested) errs.push('Confirm the totals are correct (attestation).');
  return errs;
}

/* ---------- legal review before a binding outcome ---------- */

export type LegalReview = { by: string; at: string; notes: Record<string, string>; provision_key?: string | null; counsel?: string | null };

/** Is a recorded legal review still missing? Returns the reason, or null if none is needed or it's recorded. */
export function legalReviewMissing(pf: { legalReview?: { kind: string; checklist: { key: string }[] } | null } | null | undefined, params: Record<string, any> | null | undefined): string | null {
  const need = pf?.legalReview;
  if (!need) return null;
  const r = params?.legal_review as LegalReview | undefined;
  if (!r) return need.kind === 'discipline'
    ? 'Record the legal review of the discipline procedure before recording a binding result.'
    : 'Record the review of which amendment provision governs (authority, subject matter, notice) before recording a binding result.';
  const missing = need.checklist.filter((c) => !String(r.notes?.[c.key] ?? '').trim());
  if (missing.length) return 'The legal review is incomplete. Fill in every item.';
  if (need.kind === 'bylaw_amendment' && !r.provision_key) return 'The review must say which provision governs.';
  return null;
}

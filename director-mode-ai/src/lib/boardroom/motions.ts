import 'server-only';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { sendBilledEmail } from '@/lib/email';
import { APP_URL } from '@/lib/appUrl';
import { evaluateVote, type Tally, type Threshold, type Quorum, type Method, type VoteResult } from './rules';
import { decisionOf, motionReadiness, readinessLine, mustBeRestricted, planReadinessAssignments, runPreflight, type Category, type OwnerRole, type Preflight, type Readiness, type ReadinessEvidence, type RuleRow } from './preflight';
import { canRecordOutcome, isMeetingMotion, legalReviewMissing, meetingStarted, roomAttendance, validatePaperAttestation, validateRoomRecord, type LegalReview } from './voting';
import { activeRole, votingDirectors, type Session } from './access';
import { currentDemoVisitor } from './demo/visitor';
import { visibleToVisitor } from './demo/visible';
import { capitalSnapshot } from './brief';
import { motionTiming } from './reserveTiming';
import { contributionOrderText, MONTHS as MONTH_NAMES } from './reserve';
import { disciplineInText, motionSubject } from './elements';
import { gateTransition, preflightInputFromMotion, type Transition } from './gate';

/**
 * Motions and votes. The rules engine decides; this file moves the records:
 *  - a motion's text is versioned; changing it after anyone has voted starts a new version
 *    and earlier votes/consents stay only as history (acceptance case 18);
 *  - on a meeting motion, a director's vote before the meeting is an ADVANCE INDICATION: it is
 *    non-binding and never counted. The binding vote is confirmed at the meeting, on the final
 *    version, by directors actually present; the secretary records it (br_votes.confirmed_at);
 *  - written consent is its own workflow: each consent keeps the exact text signed, it is
 *    pending until every director in office consents, and it is filed with the minutes;
 *  - secret ballots store turnout and choices in tables with no link between them;
 *  - a vote is cast only by an authenticated POST from the portal, never by opening a link (case 17).
 */

export async function orgRules(orgId: string): Promise<RuleRow[]> {
  const { data } = await getSupabaseAdmin().from('br_rules').select('key, label, route, params, section_ref, quote, status').eq('org_id', orgId);
  return (data ?? []) as RuleRow[];
}

async function orgInfo(orgId: string): Promise<{ state: string; entity_form: string | null; settings: Record<string, any> }> {
  const { data } = await getSupabaseAdmin().from('br_orgs').select('state, entity_form, settings').eq('id', orgId).maybeSingle();
  return { state: data?.state ?? 'CA', entity_form: data?.entity_form ?? null, settings: (data?.settings ?? {}) as Record<string, any> };
}

/** Round 10: who holds each office today (president, vice president, secretary, treasurer), by name. */
async function orgOfficers(orgId: string): Promise<Record<string, string>> {
  const { data } = await getSupabaseAdmin().from('br_roles').select('role, term_start, term_end, br_people!inner(name)').eq('org_id', orgId).in('role', ['president', 'vice_president', 'secretary', 'treasurer']);
  const out: Record<string, string> = {};
  for (const r of (data ?? []) as any[]) if (activeRole(r) && r.br_people?.name && !out[r.role]) out[r.role] = r.br_people.name;
  return out;
}

export async function preflightFor(orgId: string, m: { id?: string; category: string; amount_cents: number | null; params: any; method: string; title?: string | null; body?: string | null }): Promise<Preflight> {
  const [rules, voters, org, officers] = await Promise.all([orgRules(orgId), votingDirectors(orgId), orgInfo(orgId), orgOfficers(orgId)]);
  const motionId = m.id ?? m.params?.motion_id;
  const { data: rec } = motionId ? await getSupabaseAdmin().from('br_recusals').select('person_id').eq('motion_id', motionId) : { data: [] as any[] };
  // The motion as stored (gate.ts): the AI's suggestions only for this exact wording, confirmations only for the wording they were made on.
  return runPreflight(preflightInputFromMotion(m, { inOffice: voters.length, interested: rec?.length ?? 0, state: org.state, entity_form: org.entity_form, directorNames: voters.map((v: any) => v.name).filter(Boolean), officers }), rules);
}

/** Unresolved facts that stop a transition, with each one kept for the caller. */
export class UnresolvedError extends Error {
  constructor(message: string, public blockers: string[]) { super(message); }
}
/**
 * The gate every transition goes through (open voting, a vote recorded at a meeting, a written consent
 * completing, an outcome recorded): a fresh server-side preflight of the motion as stored, never the
 * browser's copy. Throws with every unresolved fact, in plain words, when anything is still open.
 */
export function assertResolved(t: Transition, pf: Preflight, motion: { status?: string | null; restricted?: boolean | null }) {
  const g = gateTransition(t, pf, motion);
  if (!g.ok) throw new UnresolvedError(g.message!, g.blockers);
  return g;
}

type Side = { tally: Tally; voted: Set<string>; choices: Map<string, string> };
const emptySide = (): Side => ({ tally: { yes: 0, no: 0, abstain: 0, recuse: 0 }, voted: new Set(), choices: new Map() });
const add = (s: Side, pid: string | null, choice: string) => { if ((s.tally as any)[choice] == null) return; (s.tally as any)[choice]++; if (pid) { s.voted.add(pid); s.choices.set(pid, choice); } };

/**
 * Responses on one version. `tally/voted/choices` cover every response (for "x of 9 responded");
 * `binding` counts only votes that can decide the motion; `advance` holds non-binding indications.
 */
export async function tallyFor(motionId: string, version: number, method: string): Promise<Side & { binding: Side; advance: Side }> {
  const db = getSupabaseAdmin();
  const all = emptySide(), binding = emptySide(), advance = emptySide();
  if (method === 'secret_ballot') {
    const [{ data: turnout }, { data: ballots }] = await Promise.all([
      db.from('br_ballot_turnout').select('person_id').eq('motion_id', motionId).eq('motion_version', version),
      db.from('br_ballots').select('choice').eq('motion_id', motionId).eq('motion_version', version),
    ]);
    for (const t of turnout ?? []) { all.voted.add(t.person_id); binding.voted.add(t.person_id); }
    for (const b of ballots ?? []) { add(all, null, b.choice); add(binding, null, b.choice); }
  } else {
    const { data } = await db.from('br_votes').select('person_id, choice, advance_choice, confirmed_at, recorded_by').eq('motion_id', motionId).eq('motion_version', version);
    for (const v of data ?? []) {
      // Written consents are binding as signed; meeting votes only once confirmed at the meeting.
      // An unconfirmed row is an advance indication: its value lives in advance_choice (choice stays empty).
      const isBinding = method === 'written_consent' || !!v.confirmed_at || !!v.recorded_by;
      const c = isBinding ? v.choice : v.advance_choice ?? v.choice;
      if (!c) continue;
      add(all, v.person_id, c);
      add(isBinding ? binding : advance, v.person_id, c);
    }
  }
  return { ...all, binding, advance };
}

export type MotionEvaluation = {
  result: VoteResult;
  tally: Tally;                 // the binding tally (what decides the motion)
  advance: Side;                // non-binding advance indications on the current version
  voters: Awaited<ReturnType<typeof votingDirectors>>;
  voted: Set<string>;
  choices: Map<string, string>; // binding choices by person
  threshold: Threshold | null;
  quorum: Quorum;
  present: number | null;       // present when the vote is taken
  presentAtStart: number | null;
  phase: 'before_meeting' | 'in_meeting' | 'no_meeting';
  meeting: { id: string; starts_at: string; status: string | null } | null;
  pf: Preflight;
};

export async function evaluateMotion(motion: any, closed = false): Promise<MotionEvaluation> {
  const db = getSupabaseAdmin();
  const [voters, org, t] = await Promise.all([votingDirectors(motion.org_id), orgInfo(motion.org_id), tallyFor(motion.id, motion.version, motion.method)]);
  const pf: Preflight = ['draft', 'open'].includes(motion.status) || !motion.preflight ? await preflightFor(motion.org_id, motion) : motion.preflight;
  const authorized = Number(org.settings?.authorized_directors) || undefined;
  const quorum: Quorum = pf.quorumRule ?? { kind: 'fraction_in_office', num: 1, den: 2, min: 2 };
  const meetingMotion = isMeetingMotion(motion);
  let meeting: MotionEvaluation['meeting'] = null;
  let present: number | null = null, presentAtStart: number | null = null;
  let phase: MotionEvaluation['phase'] = 'no_meeting';

  if (motion.method !== 'written_consent') {
    if (motion.meeting_id) {
      const { data: mt } = await db.from('br_meetings').select('id, starts_at, status').eq('id', motion.meeting_id).maybeSingle();
      meeting = mt ?? null;
      phase = meetingStarted(meeting) ? 'in_meeting' : 'before_meeting';
      if (phase === 'in_meeting') {
        const { data: att } = await db.from('br_attendance').select('person_id, present, left_at').eq('meeting_id', motion.meeting_id).eq('present', true);
        const vset = new Set(voters.map((v) => v.id));
        const rows = (att ?? []).filter((a: any) => vset.has(a.person_id));
        presentAtStart = rows.length;
        present = rows.filter((a: any) => !a.left_at).length;
      }
    }
    // No meeting, no attendance: nobody is "present" for a vote that hasn't been taken anywhere.
  }

  const side = t.binding; // advance indications never decide anything
  const evalWith = (threshold: Threshold) => evaluateVote({ method: motion.method, threshold, quorum, inOffice: voters.length, authorized, present, presentAtStart, tally: side.tally, closed });

  let threshold: Threshold | null = motion.method === 'written_consent' ? { kind: 'unanimous_in_office' } : pf.thresholdRule;
  let result: VoteResult;
  const chosen = (motion.params?.legal_review as LegalReview | undefined)?.provision_key;
  if (!threshold && pf.competing?.length) {
    const pick = pf.competing.find((c) => c.key === chosen && c.threshold);
    if (pick?.threshold) { threshold = pick.threshold; result = evalWith(threshold); result.notes.unshift(`Using ${pick.ref ?? pick.label} (${pick.thresholdText}), as recorded in the review.`); }
    else {
      const rs = pf.competing.filter((c) => c.threshold).map((c) => ({ c, r: evalWith(c.threshold!) }));
      const same = rs.length > 0 && rs.every((x) => x.r.outcome === rs[0].r.outcome);
      result = rs.length ? { ...rs[0].r, requiredYes: Math.max(...rs.map((x) => x.r.requiredYes)) } : evalWith({ kind: 'majority_present' });
      result.notes = [`Two provisions disagree: ${rs.map((x) => `${x.c.ref ?? x.c.label} needs ${x.r.requiredYes} yes`).join('; ')}.${same ? ' The result is the same under both.' : ' The result depends on which applies, so it needs the recorded review.'}`];
      if (!same) result.outcome = 'review_required';
    }
  } else result = evalWith(threshold ?? { kind: 'majority_present' });

  if (meetingMotion && phase === 'before_meeting') {
    // Nothing is decided before the meeting. Advance indications never count.
    result = { ...result, outcome: 'pending', quorum: { required: result.quorum.required, present: null, met: null }, canStillPass: true, notes: ['Not decided yet. The board decides this at the meeting; attendance is taken and votes are confirmed there on the final text.'] };
  }
  return { result, tally: side.tally, advance: t.advance, voters, voted: t.voted, choices: side.choices, threshold, quorum, present, presentAtStart, phase, meeting, pf };
}

/**
 * A director responds from the portal.
 *  - Meeting motion (roll call / counted): an advance indication. Non-binding; it can prefill the
 *    secretary's roll call. Same choice again is a no-op.
 *  - Meeting motion, secret ballot: a digital anonymous vote, only during the meeting, by a
 *    director marked present. A second submission is ignored.
 *  - Written consent: a signed consent to the exact current text.
 */
export async function castVote(s: Session, motionId: string, choice: string, version: number) {
  if (!['yes', 'no', 'abstain', 'recuse'].includes(choice)) throw new Error('Invalid choice.');
  const db = getSupabaseAdmin();
  const { data: m } = await db.from('br_motions').select('*').eq('id', motionId).eq('org_id', s.org.id).maybeSingle();
  if (!m) throw new Error('Not available.');
  if (m.restricted && !s.can.restricted) throw new Error('Not available.');
  if (m.status !== 'open') throw new Error('Voting on this motion is closed.');
  if (m.version !== version) throw new Error('The motion text changed since you opened it. Read the current version and respond again.');
  if (m.closes_at && new Date(m.closes_at) < new Date() && !isMeetingMotion(m)) throw new Error('The voting window has ended.');
  const voters = await votingDirectors(s.org.id);
  if (!voters.some((v) => v.id === s.person.id)) throw new Error('Only voting directors in office can vote.');
  // A signed consent or a ballot is binding: only on an interpretation that is resolved now (recomputed here).
  if (m.method === 'written_consent' || m.method === 'secret_ballot') assertResolved(m.method === 'written_consent' ? 'consent' : 'ballot', await preflightFor(s.org.id, m), m);
  const now = new Date().toISOString();
  let duplicate = false;

  if (m.method === 'secret_ballot') {
    if (choice === 'recuse') throw new Error('Recusals are recorded openly, not by secret ballot.');
    if (isMeetingMotion(m)) {
      const { data: mt } = await db.from('br_meetings').select('starts_at, status').eq('id', m.meeting_id).maybeSingle();
      if (!meetingStarted(mt)) throw new Error('The secret ballot opens when the meeting starts. Directors vote during the meeting.');
      const { data: a } = await db.from('br_attendance').select('present, left_at').eq('meeting_id', m.meeting_id).eq('person_id', s.person.id).maybeSingle();
      if (!a?.present || a.left_at) throw new Error('Only directors marked present can vote in the meeting’s secret ballot. Ask the secretary to mark you present.');
    }
    const { error } = await db.from('br_ballot_turnout').insert({ motion_id: m.id, motion_version: m.version, person_id: s.person.id });
    if (error) duplicate = true; // already voted: ignore the repeat, never count it twice
    else await db.from('br_ballots').insert({ motion_id: m.id, motion_version: m.version, choice });
  } else {
    const { data: prev } = await db.from('br_votes').select('choice, advance_choice, confirmed_at').eq('motion_id', m.id).eq('motion_version', m.version).eq('person_id', s.person.id).maybeSingle();
    if (prev?.confirmed_at && m.method !== 'written_consent') throw new Error('Your vote was already confirmed at the meeting.');
    if ((m.method === 'written_consent' ? prev?.choice : prev?.advance_choice ?? prev?.choice) === choice) duplicate = true;
    else if (m.method === 'written_consent') {
      await db.from('br_votes').upsert({ motion_id: m.id, motion_version: m.version, person_id: s.person.id, choice, cast_at: now, confirmed_at: now, signed_text: m.body }, { onConflict: 'motion_id,motion_version,person_id' });
    } else {
      // An advance indication is not a vote: only advance_choice is set; choice stays empty until the room's vote is confirmed.
      await db.from('br_votes').upsert({ motion_id: m.id, motion_version: m.version, person_id: s.person.id, choice: null, cast_at: now, advance_choice: choice, advance_at: now, confirmed_at: null }, { onConflict: 'motion_id,motion_version,person_id' });
    }
    if (choice === 'recuse') await db.from('br_recusals').upsert({ motion_id: m.id, person_id: s.person.id, reason: 'Recused when responding' });
  }
  const ev = await evaluateMotion(m, false);
  // Only written consent closes itself (the moment it is unanimous, or once anyone declines).
  // A vote tied to a meeting is decided at the meeting: the secretary records the result there.
  if (m.method === 'written_consent' && !legalReviewMissing(ev.pf, m.params) && gateTransition('close', ev.pf, m).ok && (ev.result.outcome === 'carried' || (ev.result.outcome === 'failed' && !ev.result.canStillPass))) await closeMotion(s, m.id, false);
  return { ...ev, duplicate, advance: isMeetingMotion(m) && m.method !== 'secret_ballot' };
}

/**
 * Record the outcome. Meeting motions: only after the meeting starts, and roll-call outcomes
 * only through recordRoomVote (each vote confirmed on the final text). A recorded legal review is
 * required first where preflight asks for one (discipline, competing amendment provisions).
 */
export async function closeMotion(s: Session, motionId: string, force = true, opts: { fromRoom?: boolean } = {}) {
  const db = getSupabaseAdmin();
  const { data: m } = await db.from('br_motions').select('*').eq('id', motionId).eq('org_id', s.org.id).maybeSingle();
  if (!m || m.status !== 'open') return null;
  const { data: mt } = m.meeting_id ? await db.from('br_meetings').select('starts_at, status').eq('id', m.meeting_id).maybeSingle() : { data: null };
  const gate = canRecordOutcome(m, mt);
  if (!gate.ok && (isMeetingMotion(m) || m.method !== 'written_consent')) throw new Error(gate.reason!);
  if (isMeetingMotion(m) && m.method !== 'secret_ballot' && !opts.fromRoom) {
    throw new Error('Record the vote taken at the meeting: confirm each present director’s vote on the final text. Advance indications don’t decide the motion.');
  }
  const ev = await evaluateMotion(m, true);
  // The interpretation the result rests on is recomputed now, from the stored motion: never the browser's copy.
  assertResolved('close', ev.pf, m);
  const lr = legalReviewMissing(ev.pf, m.params);
  if (lr) throw new Error(lr);
  if (ev.result.outcome === 'review_required') throw new Error(`This needs review before a binding result can be recorded. ${ev.result.notes.join(' ')}`);
  const status = ev.result.outcome === 'carried' ? 'carried' : ev.result.outcome === 'no_quorum' ? 'disputed' : 'failed';
  const nameOf = new Map(ev.voters.map((v) => [v.id, v.name]));
  const result: Record<string, any> = {
    outcome: ev.result.outcome, tally: ev.tally, requiredYes: ev.result.requiredYes, inOffice: ev.voters.length, present: ev.present, presentAtStart: ev.presentAtStart,
    notes: ev.result.notes, closedBy: force ? s.person.name : 'ClubMode, automatically, when the written consent was complete', version: m.version,
    names: m.method === 'secret_ballot' ? null : Object.fromEntries(ev.voters.map((v) => [v.name, ev.choices.get(v.id) ?? (m.method === 'written_consent' ? 'no consent' : 'no response')])),
    legal_review: m.params?.legal_review ?? null,
  };
  const decidedAt = new Date().toISOString();
  await db.from('br_motions').update({ status, result, decided_at: decidedAt }).eq('id', m.id);
  // The papers the board was waiting for no longer block anything once it has decided.
  await closeReadinessAssignments(m.id, `Closed when the motion was decided (${status}).`);

  // Written consent: file the consents, with the exact text each director signed, with the minutes.
  let minutesId: string | null = null;
  if (m.method === 'written_consent' && status === 'carried' && !m.restricted) {
    const { data: sigs } = await db.from('br_votes').select('person_id, choice, cast_at, signed_text').eq('motion_id', m.id).eq('motion_version', m.version);
    const lines = (sigs ?? []).map((g: any) => `- ${nameOf.get(g.person_id) ?? 'Director'}: consented ${new Date(g.cast_at).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Los_Angeles' })} to version ${m.version}${g.signed_text && g.signed_text !== m.body ? ' (text differs from the final version; review)' : ''}`);
    const body = `Action by unanimous written consent of the Board of Directors, without a meeting.\n\nResolution (version ${m.version}):\n${m.body}\n\nEvery director in office (${ev.voters.length}) consented in writing:\n${lines.join('\n')}\n\nThe written consents are filed with the minutes of the proceedings of the Board.`;
    const { data: mins } = await db.from('br_minutes').insert({ org_id: m.org_id, meeting_id: null, meeting_date: decidedAt.slice(0, 10), title: `Action by written consent: ${m.title}`, body, status: 'approved', approved_at: decidedAt, ai_excluded: !!m.ai_excluded }).select('id').single();
    minutesId = mins?.id ?? null;
    if (minutesId) await db.from('br_motions').update({ result: { ...result, minutes_id: minutesId } }).eq('id', m.id);
  }

  if (status === 'carried' || status === 'failed') {
    const { data: dec } = await db.from('br_decisions').insert({
      org_id: m.org_id, title: m.title, resolution: m.body, decided_on: decidedAt.slice(0, 10),
      status: status === 'carried' ? 'adopted' : 'defeated', motion_id: m.id, tally: ev.tally, amount_cents: m.amount_cents,
      tags: [m.category], restricted: m.restricted || mustBeRestricted(m.category), review_status: 'approved', minutes_id: minutesId,
      rationale: m.params?.rationale ?? null,
      // A motion kept out of AI keeps its decision out too.
      ai_excluded: !!m.ai_excluded,
    }).select('id').single();
    if (status === 'carried' && dec && m.params?.creates_action !== false) {
      await db.from('br_action_items').insert({ org_id: m.org_id, decision_id: dec.id, title: `Carry out: ${m.title}`, owner_id: m.params?.owner_id ?? null, budget_cents: m.amount_cents, due_date: m.params?.due_date ?? null });
    }
  }
  return { status, result };
}

/**
 * A vote taken in the room, entered by the president or secretary once the meeting has started.
 * Works for a motion already in Boardroom or one made from the floor (created here).
 *  - Roll call / hands: every director is marked (vote, absent, or left before the vote) and each
 *    vote is confirmed explicitly; advance indications only prefill the form.
 *  - Paper secret ballot: totals only, with an attestation of who counted and how many ballots.
 * Repeating the same submission (same request_id) returns the recorded result instead of failing.
 */
export async function recordRoomVote(s: Session, b: any) {
  const db = getSupabaseAdmin();
  const voters = await votingDirectors(s.org.id);
  const ids = voters.map((v) => v.id);
  const idSet = new Set(ids);
  let m: any;
  if (b.id) {
    ({ data: m } = await db.from('br_motions').select('*').eq('id', b.id).eq('org_id', s.org.id).maybeSingle());
    if (!m) throw new Error('Not available.');
    if (m.restricted && !s.can.restricted) throw new Error('Not available.');
    if (b.request_id && m.result?.request_id === b.request_id) return { id: m.id, status: m.status, result: m.result, duplicate: true };
    if (!['draft', 'open'].includes(m.status)) throw new Error(m.status === 'withdrawn' ? 'This motion was withdrawn.' : 'This motion is already decided.');
    if (m.method === 'written_consent') throw new Error('Written consents are signed by each director in Boardroom, not recorded from a meeting.');
    if (!m.meeting_id) throw new Error('Link this motion to the meeting it was voted at first.');
  } else {
    if (!b.meeting_id) throw new Error('Pick the meeting where the vote was taken.');
    if (!String(b.title ?? '').trim() || !String(b.body ?? '').trim()) throw new Error('Give the motion a short name and the resolution as it was read.');
    const category = b.category || 'general';
    // Discipline by kind or by wording ("Suspend member John Doe" from the floor) needs its restricted workflow first.
    if (mustBeRestricted(category) || category === 'bylaw_amendment' || disciplineInText(motionSubject(b.title, b.body))) throw new Error('Create this motion first (Propose a motion) and record the required legal review, then record the vote on it.');
    const { data: prior } = b.request_id ? await db.from('br_motions').select('id, status, result').eq('org_id', s.org.id).eq('result->>request_id', String(b.request_id)).maybeSingle() : { data: null };
    if (prior) return { id: prior.id, status: prior.status, result: prior.result, duplicate: true };
    const method = b.method === 'secret_ballot' ? 'secret_ballot' : 'roll_call';
    const amount = b.amount === '' || b.amount == null ? null : Math.round(Number(String(b.amount).replace(/[$,]/g, '')) * 100);
    // The motion as read in the room, title and wording included: the same preflight as a proposed motion.
    const pf = await preflightFor(s.org.id, { category, amount_cents: amount, params: {}, method, title: String(b.title).slice(0, 200), body: String(b.body).slice(0, 5000) });
    assertResolved('record_floor', pf, { restricted: !!b.restricted && s.can.restricted });
    const { data, error } = await db.from('br_motions').insert({
      org_id: s.org.id, meeting_id: b.meeting_id, title: String(b.title).slice(0, 200), body: String(b.body).slice(0, 5000), category,
      amount_cents: amount, method, status: 'draft', preflight: pf, params: { from_floor: true }, restricted: !!b.restricted && s.can.restricted,
      created_by: s.realPerson?.id ?? null, moved_by: idSet.has(b.moved_by) ? b.moved_by : null, seconded_by: idSet.has(b.seconded_by) ? b.seconded_by : null,
    }).select('*').single();
    if (error) throw error;
    await db.from('br_motion_versions').insert({ motion_id: data.id, version: 1, title: data.title, body: data.body, amount_cents: amount, created_by: s.realPerson?.id ?? null });
    m = data;
  }
  const { data: mt } = await db.from('br_meetings').select('id, starts_at, status').eq('id', m.meeting_id).eq('org_id', s.org.id).maybeSingle();
  if (!mt) throw new Error('That meeting isn’t on this board’s calendar.');
  const gate = canRecordOutcome(m, mt);
  if (!gate.ok) throw new Error(gate.reason!);
  // Before anything is written: the interpretation must be resolved now, recomputed from the stored motion.
  const pfNow = await preflightFor(s.org.id, m);
  assertResolved('record_room', pfNow, m);
  const lr = legalReviewMissing(pfNow, m.params);
  if (lr) throw new Error(lr);

  const choices: Record<string, string> = b.choices ?? {};
  const secret = m.method === 'secret_ballot';
  if (secret) {
    // Paper ballot: attendance per director (present / absent / left) plus attested totals.
    const att: Record<string, string> = b.attendance ?? {};
    const missing = ids.filter((id) => !['present', 'absent', 'left'].includes(att[id]));
    if (missing.length) throw new Error('Mark every director present, absent or left before the vote.');
    const n = (k: string) => Math.max(0, Math.min(500, Math.round(Number(b.counts?.[k]) || 0)));
    const counts = { yes: n('yes'), no: n('no'), abstain: n('abstain') };
    const atVote = ids.filter((id) => att[id] === 'present').length;
    const errs = validatePaperAttestation(counts, b.attestation, atVote);
    if (errs.length) throw new Error(errs.join(' '));
    await saveAttendance(s, mt.id, Object.fromEntries(ids.map((id) => [id, att[id] === 'present' ? 'yes' : att[id]])));
    if (m.status === 'draft') await db.from('br_motions').update({ status: 'open', opens_at: mt.starts_at }).eq('id', m.id);
    const rows = [...Array(counts.yes).fill('yes'), ...Array(counts.no).fill('no'), ...Array(counts.abstain).fill('abstain')].map((choice) => ({ motion_id: m.id, motion_version: m.version, choice }));
    await db.from('br_ballots').delete().eq('motion_id', m.id).eq('motion_version', m.version);
    await db.from('br_ballot_turnout').delete().eq('motion_id', m.id).eq('motion_version', m.version);
    await db.from('br_ballots').insert(rows);
  } else {
    const errs = validateRoomRecord({ voterIds: ids, choices, confirmed: b.confirmed, version: b.id ? b.version : null, currentVersion: m.version });
    if (errs.length) throw new Error(errs.join(' '));
    await saveAttendance(s, mt.id, choices);
    if (m.status === 'draft') await db.from('br_motions').update({ status: 'open', opens_at: mt.starts_at }).eq('id', m.id);
    // Keep each director's advance indication as history next to the confirmed vote.
    const { data: prev } = await db.from('br_votes').select('person_id, advance_choice, advance_at, choice, confirmed_at').eq('motion_id', m.id).eq('motion_version', m.version);
    const prevBy = new Map((prev ?? []).map((p: any) => [p.person_id, p]));
    const now = new Date().toISOString();
    const rows = Object.entries(choices).filter(([, c]) => ['yes', 'no', 'abstain', 'recuse'].includes(c)).map(([pid, choice]) => {
      const p: any = prevBy.get(pid);
      return { motion_id: m.id, motion_version: m.version, person_id: pid, choice, cast_at: now, recorded_by: s.realPerson?.id ?? null, confirmed_at: now, confirmed_by: s.realPerson?.id ?? null, advance_choice: p?.advance_choice ?? (p && !p.confirmed_at ? p.choice : null), advance_at: p?.advance_at ?? null };
    });
    // The room's vote is the vote: it replaces anything clicked online for this version.
    await db.from('br_votes').delete().eq('motion_id', m.id).eq('motion_version', m.version);
    await db.from('br_votes').insert(rows);
    for (const r of rows.filter((r) => r.choice === 'recuse')) await db.from('br_recusals').upsert({ motion_id: m.id, person_id: r.person_id, reason: 'Recused at the meeting' });
  }
  const r = await closeMotion(s, m.id, true, { fromRoom: true });
  const extra: Record<string, any> = { closedBy: `${s.person.name}, from the vote taken at the meeting`, recordedFromMeeting: true, request_id: b.request_id ?? null };
  if (secret) extra.paper = { counted_by: String(b.attestation.counted_by).slice(0, 200), total_ballots: Number(b.attestation.total_ballots), attested_by: s.person.name, attested_at: new Date().toISOString() };
  else extra.attendance = roomAttendance(choices);
  if (r) await db.from('br_motions').update({ result: { ...r.result, ...extra } }).eq('id', m.id);
  return { id: m.id, ...(r ?? {}), result: r ? { ...r.result, ...extra } : undefined };
}

/** Attendance from a room record: yes/no/abstain/recuse = present; left = present at the start, left before the vote. */
async function saveAttendance(s: Session, meetingId: string, choices: Record<string, string>) {
  const now = new Date().toISOString();
  const rows = Object.entries(choices).map(([pid, c]) => ({ meeting_id: meetingId, person_id: pid, present: c !== 'absent', left_at: c === 'left' ? now : null, marked_at: now, marked_by: s.realPerson?.id ?? null }));
  if (rows.length) await getSupabaseAdmin().from('br_attendance').upsert(rows, { onConflict: 'meeting_id,person_id' });
}

/**
 * Record the review a binding outcome needs (discipline procedure; competing amendment provisions).
 * Stored on the motion, audited, and copied into the recorded result.
 */
export async function recordLegalReview(s: Session, b: any) {
  const db = getSupabaseAdmin();
  const { data: m } = await db.from('br_motions').select('*').eq('id', b.id).eq('org_id', s.org.id).maybeSingle();
  if (!m || (m.restricted && !s.can.restricted)) throw new Error('Not available.');
  if (!['draft', 'open'].includes(m.status)) throw new Error('This motion is already decided.');
  const pf = await preflightFor(s.org.id, m);
  if (!pf.legalReview) throw new Error('This motion doesn’t need a legal review.');
  const notes: Record<string, string> = {};
  for (const c of pf.legalReview.checklist) notes[c.key] = String(b.notes?.[c.key] ?? '').trim().slice(0, 2000);
  const missing = pf.legalReview.checklist.filter((c) => !notes[c.key]);
  if (missing.length) throw new Error(`Fill in: ${missing.map((c) => c.label.split(':')[0]).join(', ')}.`);
  let provision_key: string | null = null;
  if (pf.legalReview.kind === 'bylaw_amendment') {
    provision_key = String(b.provision_key ?? '');
    if (!pf.competing?.some((c) => c.key === provision_key)) throw new Error('Pick the provision that governs this amendment.');
  }
  const review: LegalReview = { by: s.person.name, at: new Date().toISOString(), notes, provision_key, counsel: String(b.counsel ?? '').trim().slice(0, 200) || null };
  await db.from('br_motions').update({ params: { ...(m.params ?? {}), legal_review: review } }).eq('id', m.id);
  return review;
}

/**
 * "Ready to decide?" for a motion, from the record. The motion page and the board packet both call
 * this (one readiness, so they can't disagree). Papers count whether they're attached to the motion
 * or to the agenda item that takes it up; `evidence` adds papers only the caller can see.
 * With `sync`, open items that name an owner become assignments (and close once the paper is attached).
 */
export async function readinessFor(orgId: string, motion: { id?: string; title: string; body: string; category: string; amount_cents: number | null; params?: any; status?: string | null; method?: string; meeting_id?: string | null; restricted?: boolean }, opts: { evidence?: ReadinessEvidence[] | null; preflight?: Preflight | null; sync?: boolean; /** For an AI (Ask's packet): records marked Keep out of AI are left out or named only by kind. */ forAi?: boolean } = {}): Promise<Readiness> {
  const db = getSupabaseAdmin();
  const [{ data: decisions }, { data: reserve }, { data: roles }, papers, pf] = await Promise.all([
    (opts.forAi ? db.from('br_decisions').select('id, title, resolution, decided_on, status, tally, source_excerpt, tags, amount_cents').eq('ai_excluded', false) : db.from('br_decisions').select('id, title, resolution, decided_on, status, tally, source_excerpt, tags, amount_cents')).eq('org_id', orgId).eq('review_status', 'approved').eq('restricted', false).order('decided_on', { ascending: false }).limit(200),
    db.from('br_reserve_settings').select('reserve_cents, committed_cents, floor_cents').eq('org_id', orgId).maybeSingle(),
    db.from('br_roles').select('role, person_id, term_start, term_end, br_people(name)').eq('org_id', orgId).in('role', ['gm', 'treasurer', 'secretary']),
    motion.id ? motionPapers(orgId, motion.id, !!opts.forAi) : Promise.resolve(null),
    opts.preflight !== undefined ? Promise.resolve(opts.preflight) : motion.method ? preflightFor(orgId, motion as any).catch(() => null) : Promise.resolve(null),
  ]);
  // Owner + due date for each open item come from its linked assignment; deadlines come from the rules.
  const [{ data: tasks }, rules, { data: upcoming }] = await Promise.all([
    motion.id ? db.from('br_action_items').select('source_key, due_date, status, br_people(name)').eq('motion_id', motion.id).like('source_key', 'readiness:%') : Promise.resolve({ data: [] as any[] }),
    orgRules(orgId),
    db.from('br_meetings').select('kind, starts_at, title').eq('org_id', orgId).gte('starts_at', new Date(Date.now() - 86400000).toISOString()).order('starts_at').limit(24),
  ]);
  const assignments: Record<string, { owner: string | null; due: string | null }> = {};
  for (const t of (tasks ?? []) as any[]) if (t.status !== 'completed') assignments[String(t.source_key).replace(/^readiness:/, '')] = { owner: t.br_people?.name ?? null, due: t.due_date ?? null };
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' });
  const holder = (role: string) => ((roles ?? []) as any[]).find((r) => r.role === role && r.term_start <= today && (!r.term_end || r.term_end >= today)) ?? null;
  const nameFor = (role: string) => holder(role)?.br_people?.name ?? null;
  const fromTable = (papers as any[] | null)?.map((p) => ({ title: p.title, kind: p.kind, href: p.url })) ?? null;
  const fromParams = (motion.params?.attachments as ReadinessEvidence[] | undefined) ?? null;
  const attached = fromTable || fromParams ? [...(fromTable ?? []), ...(fromParams ?? [])] : null;
  const evidence = opts.evidence !== undefined ? (opts.evidence == null && attached == null ? null : [...(opts.evidence ?? []), ...(attached ?? [])]) : attached;
  const r = motionReadiness({
    motion, decisions: (decisions ?? []) as any, evidence,
    rules: pf ? { unresolved: pf.unresolved ?? [], status: pf.status } : null,
    reserve: reserve ? { reserve_cents: Number(reserve.reserve_cents), committed_cents: Number(reserve.committed_cents), floor_cents: Number(reserve.floor_cents), onSchedule: await reserveScheduleFor(orgId, motion) } : null,
    people: { gm: nameFor('gm'), treasurer: nameFor('treasurer'), secretary: nameFor('secretary') },
    assignments,
    schedule: { today, rules, meetings: (upcoming ?? []) as any[], memberStep: !!pf && ((pf.votes ?? []).some((v) => v.body === 'members') || decisionOf(pf).decider === 'members'), duesPct: motion.params?.dues_pct ?? null, kinds: (pf?.elements ?? []).some((e) => e.key === 'dues_increase' && e.state !== 'rejected') ? ['dues_change'] : [] },
  });
  // A demo visitor's own sample paper never closes the shared assignment: other visitors still see it open.
  const visitorRows = ((papers as any[] | null) ?? []).some((p) => p.demo_visitor);
  if (opts.sync && !visitorRows && motion.id && !motion.restricted && ['draft', 'open'].includes(String(motion.status ?? ''))) {
    await syncReadinessAssignments(orgId, { id: motion.id, title: motion.title, meeting_id: motion.meeting_id ?? null }, r, { gm: holder('gm')?.person_id ?? null, treasurer: holder('treasurer')?.person_id ?? null, secretary: holder('secretary')?.person_id ?? null }).catch((e) => console.error('[boardroom] readiness assignments', e?.message ?? e));
  }
  return r;
}

/**
 * Non-restricted papers for a motion: attached to it, or to an agenda item that takes it up. null if the table isn't there.
 * On the sample board, a visitor's own sample papers count only for that visitor (demo_visitor).
 */
async function motionPapers(orgId: string, motionId: string, forAi = false): Promise<any[] | null> {
  const db = getSupabaseAdmin();
  const { data: items } = await db.from('br_agenda_items').select('id').eq('motion_id', motionId);
  const ids = (items ?? []).map((i: any) => i.id);
  let q = db.from('br_attachments').select('id, kind, title, url, demo_visitor, ai_excluded').eq('org_id', orgId).eq('restricted', false);
  q = ids.length ? q.or(`motion_id.eq.${motionId},agenda_item_id.in.(${ids.join(',')})`) : q.eq('motion_id', motionId);
  const r = await q;
  if (r.error) return null;
  const rows = visibleToVisitor(r.data ?? [], await currentDemoVisitor()) as any[];
  // For an AI, a paper marked Keep out of AI still counts as attached, but only its kind is said, never its title or link.
  return forAi ? rows.map((a) => (a.ai_excluded ? { ...a, title: 'A paper kept out of AI', url: null } : a)) : rows;
}

/**
 * Readiness → assignments. A missing paper with a named owner (the GM's written recommendation, the
 * treasurer's funding plan) becomes an open assignment linked to the motion, created once; it closes
 * by itself when the paper is attached, and reopens if the paper is taken off again.
 */
export async function syncReadinessAssignments(orgId: string, motion: { id: string; title: string; meeting_id: string | null }, r: Readiness, owners: Record<OwnerRole, string | null>) {
  const db = getSupabaseAdmin();
  const { data: existing, error } = await db.from('br_action_items').select('id, source_key, status').eq('motion_id', motion.id);
  if (error) return; // column not migrated yet: readiness still shows the owner, there's just no assignment
  const plan = planReadinessAssignments(motion.title, r.items, (existing ?? []) as any);
  if (!plan.create.length && !plan.close.length && !plan.reopen.length) return;
  const now = new Date().toISOString();
  let due: string | null = null;
  if (plan.create.length && motion.meeting_id) {
    const { data: mt } = await db.from('br_meetings').select('starts_at').eq('id', motion.meeting_id).maybeSingle();
    if (mt?.starts_at) due = new Date(new Date(mt.starts_at).getTime() - 3 * 86400000).toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' }); // in the packet a few days ahead
  }
  if (plan.create.length) {
    await db.from('br_action_items').upsert(plan.create.map((c) => ({ org_id: orgId, motion_id: motion.id, source_key: c.source_key, title: c.title.slice(0, 200), owner_id: owners[c.ownerRole], due_date: due, status: 'open', notes: c.notes })), { onConflict: 'motion_id,source_key', ignoreDuplicates: true });
  }
  if (plan.close.length) await db.from('br_action_items').update({ status: 'completed', completed_at: now, notes: 'Closed automatically: the paper is attached to the motion.' }).in('id', plan.close);
  if (plan.reopen.length) await db.from('br_action_items').update({ status: 'open', completed_at: null, notes: 'Reopened automatically: the paper was taken off the motion.' }).in('id', plan.reopen);
}

export async function closeReadinessAssignments(motionId: string, note: string) {
  const { error } = await getSupabaseAdmin().from('br_action_items').update({ status: 'completed', completed_at: new Date().toISOString(), notes: note }).eq('motion_id', motionId).like('source_key', 'readiness:%').neq('status', 'completed');
  if (error && !/column/i.test(error.message)) console.error('[boardroom] close readiness assignments', error.message);
}

/** Email the directors who haven't responded. Demo personas are never emailed. */
export async function nudgeNonVoters(s: Session, motionId: string) {
  const db = getSupabaseAdmin();
  const { data: m } = await db.from('br_motions').select('*').eq('id', motionId).eq('org_id', s.org.id).maybeSingle();
  if (!m || m.status !== 'open') throw new Error('Only open motions can be nudged.');
  const ev = await evaluateMotion(m);
  const t = await tallyFor(m.id, m.version, m.method);
  const waiting = ev.voters.filter((v) => !t.voted.has(v.id));
  const consent = m.method === 'written_consent';
  // Before a meeting vote, the email says what's still missing, in the same words as the motion page.
  const missing = !consent && !m.restricted ? ((await readinessFor(s.org.id, m).catch(() => null))?.items ?? []).filter((i) => i.state === 'missing' || i.state === 'not_confirmed').map(readinessLine) : [];
  const missingHtml = missing.length ? `<p><b>Still missing before the board can decide:</b></p><ul>${missing.map((x) => `<li style="color:#8E3A28">${escapeHtml(x)}</li>`).join('')}</ul>` : '';
  const missingText = missing.length ? `\nStill missing before the board can decide:\n${missing.map((x) => `- ${x}`).join('\n')}\n` : '';
  let sent = 0, skipped = 0;
  for (const p of waiting) {
    const demo = p.is_demo_persona || /@example\.(com|org)$/.test(p.email);
    let ok = false;
    if (!demo) {
      const link = `${APP_URL}/boardroom/app/motions/${m.id}`;
      const ask = consent ? 'Your written consent is needed' : 'Your advance indication is requested';
      const what = consent ? 'is acting by written consent on' : 'will decide at its meeting';
      const r = await sendBilledEmail(null, {
        to: p.email, platformPaid: true, operational: true, fromName: `${s.org.name} Board`,
        subject: `${ask}: ${m.title}`,
        html: `<div style="font-family:system-ui,sans-serif;font-size:15px;color:#111;line-height:1.5"><p>Hi ${p.name.split(' ')[0]},</p><p>The board ${what} <b>${escapeHtml(m.title)}</b>${consent && m.closes_at ? `, and consents are due ${new Date(m.closes_at).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Los_Angeles' })}` : ''}. You haven't responded yet.${consent ? '' : ' An advance indication isn’t a vote: the vote is taken at the meeting.'}</p>${missingHtml}<p><a href="${link}" style="background:#0f172a;color:#fff;padding:10px 16px;border-radius:8px;text-decoration:none">Read the motion</a></p><p style="color:#666;font-size:13px">Opening this link doesn't record anything. You'll sign in and confirm on the motion page.</p></div>`,
        text: `The board ${what} "${m.title}". You haven't responded yet.${consent ? '' : ' An advance indication isn’t a vote: the vote is taken at the meeting.'}${missingText} Read the motion: ${link}\nOpening the link doesn't record anything.`,
      });
      ok = r.sent;
    }
    demo ? skipped++ : ok ? sent++ : skipped++;
    await db.from('br_nudges').insert({ motion_id: m.id, person_id: p.id, channel: 'email', sent: ok });
  }
  return { waiting: waiting.length, sent, skipped };
}

const escapeHtml = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

/**
 * A spending motion's payment on its scheduled date, from the month-by-month reserve forecast: the
 * month (from the motion's text or the component's cost note) and the cash low right after the
 * payment. The same projection as the Capital & Reserves page and Ask (reserveTiming.ts).
 */
export async function reserveScheduleFor(orgId: string, motion: { title: string; body: string; category: string; amount_cents: number | null }): Promise<{ label: string; low: number; known: boolean; order: string } | null> {
  if (!motion.amount_cents || !/reserve/i.test(`${motion.title} ${motion.body}`)) return null;
  try {
    const t = motionTiming(await capitalSnapshot(orgId) as any, { title: motion.title, body: motion.body, category: motion.category, amount_cents: motion.amount_cents });
    const sc = t?.project?.scheduled;
    if (!sc || !t) return null;
    const [mName, y] = sc.label.split(' ');
    const month = MONTH_NAMES.indexOf(mName) + 1;
    // Which contributions arrive before the payment and which after, in the same words Ask uses.
    return { label: sc.label, low: sc.low, known: sc.known, order: month > 0 ? contributionOrderText(t.planYear, { year: Number(y), month }) : '' };
  } catch {
    return null;
  }
}

/**
 * Chronology invariant for a board's records: nothing can happen before the thing it belongs to.
 * Pure, so a unit test pins the rules and scripts/boardroom-chronology.ts runs it against the
 * sample board after every reseed. Each problem is one plain sentence.
 *
 *  - Votes, consents and advance indications fall after their motion opened, and before it was
 *    decided, its consent window closed, or now. Votes confirmed at a meeting fall after it started;
 *    advance indications fall before it.
 *  - A motion is created before it opens and opens before it is decided; versions fall in between.
 *  - Attendance is marked once the meeting has started. Minutes are approved after their meeting.
 *  - A decision made on a motion carries the day the motion was decided; a replacement decision
 *    comes after the one it replaced. Assignments are completed after they were created.
 *  - Terms end after they start.
 *  - Everyone who acts holds a role that day: whoever creates, moves or seconds a motion, votes, gives an
 *    advance indication, consents, confirms or records a vote, marks attendance or is given an assignment.
 *    Voting acts (moving, seconding, votes, indications, consents) need a voting seat; the rest any role.
 *  - The same for people the minutes name: directors listed present or absent, and whoever moved or
 *    seconded a motion, held a director seat on the meeting date; anyone else listed ("Also present:
 *    Chris Walker (GM)") held some role. A name in the minutes that isn't on the roster at all is a gap
 *    in the roster history, reported as such.
 */

type T = string | null | undefined;
export type ChronoData = {
  now?: string;
  meetings: { id: string; starts_at: string; title?: string | null; created_at?: T }[];
  attendance: { meeting_id: string; person_id: string; marked_at: T; marked_by?: T }[];
  motions: { id: string; title: string; method: string; meeting_id?: T; status: string; created_at?: T; opens_at?: T; closes_at?: T; decided_at?: T; result?: any; created_by?: T; moved_by?: T; seconded_by?: T }[];
  motion_versions: { motion_id: string; version: number; created_at?: T }[];
  votes: { motion_id: string; person_id: string; cast_at?: T; advance_at?: T; confirmed_at?: T; choice?: T; confirmed_by?: T; recorded_by?: T }[];
  minutes: { id: string; meeting_id?: T; meeting_date: string; status: string; approved_at?: T; title: string; body?: T }[];
  decisions: { id: string; title: string; decided_on: string; motion_id?: T; minutes_id?: T; superseded_by?: T }[];
  action_items: { id: string; title: string; created_at?: T; completed_at?: T; owner_id?: T }[];
  roles: { person_id: string; role: string; term_start: string; term_end?: T; voting?: boolean | null }[];
  people?: { id: string; name: string }[];
  /** The audit trail. When supplied, every creation and approval on record must have its audit entry, in order. */
  audit?: { action: string; target?: T; created_at: string; seq?: number | string | null; person_id?: T; detail?: any }[];
  rules?: { id: string; key: string; status: string }[];
  briefs?: { id: string; status: string; created_at?: T; approved_at?: T; approved_by?: T }[];
};

/** The audit trail in its deterministic order: by time, then by seq for entries written in the same instant. */
export function auditOrder<A extends { created_at: string; seq?: number | string | null }>(rows: A[]): A[] {
  return [...rows].sort((a, b) => (ms(a.created_at)! - ms(b.created_at)!) || (Number(a.seq ?? 0) - Number(b.seq ?? 0)));
}

/**
 * Every record that says something was created or approved has the audit entry that records it, and the
 * entries tell the story in order: a motion is created before it is opened, opened before anyone responds,
 * and decided last. Approvals (minutes, verified rules, the Treasurer's Brief) each have their entry, by the
 * person the record names, no earlier than the thing approved.
 */
export function auditProblems(d: ChronoData): string[] {
  if (!d.audit) return [];
  const out: string[] = [];
  const rows = auditOrder(d.audit);
  const seqs = rows.map((r) => r.seq).filter((x) => x != null).map(Number);
  if (seqs.length && new Set(seqs).size !== seqs.length) out.push('Two audit entries share a sequence number, so their order isn’t determined.');
  if (seqs.length && seqs.length !== rows.length) out.push('Some audit entries have no sequence number, so ties in time can’t be ordered.');
  const pos = (action: string | string[], target: string, ok?: (r: any) => boolean) => {
    const acts = Array.isArray(action) ? action : [action];
    return rows.findIndex((r) => acts.includes(r.action) && r.target === target && (!ok || ok(r)));
  };
  const name = new Map((d.people ?? []).map((p) => [p.id, p.name]));
  for (const m of d.motions) {
    const c = pos('motion_created', m.id);
    if (c < 0) { out.push(`“${m.title}” has no audit entry for its creation.`); continue; }
    if (m.opens_at) {
      const o = pos('motion_opened', m.id);
      if (o < 0) out.push(`“${m.title}” opened but has no audit entry for it.`);
      else if (o < c) out.push(`The audit trail shows “${m.title}” opened before it was created.`);
      const firstResponse = rows.findIndex((r) => r.target === m.id && ['advance_indication', 'vote_cast', 'vote_confirmed'].includes(r.action));
      if (o >= 0 && firstResponse >= 0 && firstResponse < o) out.push(`The audit trail shows a response to “${m.title}” before it opened.`);
    }
    if (m.decided_at) {
      const dcd = pos(['room_vote_recorded', 'motion_closed'], m.id);
      if (dcd < 0) out.push(`“${m.title}” was decided but has no audit entry recording the result.`);
      else if (dcd < c) out.push(`The audit trail shows “${m.title}” decided before it was created.`);
    }
  }
  for (const mn of d.minutes) {
    if (mn.status !== 'approved') continue;
    const i = pos(['minutes_approved', 'minutes_added'], mn.id, (r) => r.action === 'minutes_approved' || r.detail?.status === 'approved');
    if (i < 0) out.push(`“${mn.title}” are approved but the audit trail has no entry approving or importing them as approved.`);
  }
  for (const r of d.rules ?? []) {
    if (r.status === 'verified' && pos('rule_verified', r.id) < 0) out.push(`The rule “${r.key}” is verified but the audit trail has no entry verifying it.`);
  }
  for (const b of d.briefs ?? []) {
    if (b.status !== 'approved') continue;
    const i = pos('brief_approved', b.id);
    if (i < 0) { out.push(`The Treasurer’s Brief ${b.id.slice(0, 8)} is approved but the audit trail has no brief_approved entry.`); continue; }
    const e = rows[i];
    if (b.approved_by && e.person_id && e.person_id !== b.approved_by) out.push(`The Treasurer’s Brief was approved by ${name.get(b.approved_by) ?? b.approved_by}, but its audit entry names ${name.get(e.person_id) ?? e.person_id}.`);
    if (b.approved_at && Math.abs(ms(e.created_at)! - ms(b.approved_at)!) > 60_000) out.push('The Treasurer’s Brief audit entry is not at the time the brief records its approval.');
    if (b.created_at && b.approved_at && ms(b.approved_at)! < ms(b.created_at)!) out.push('The Treasurer’s Brief is approved before it was built.');
  }
  return out;
}

const ms = (x: T) => (x ? new Date(x).getTime() : null);
const laDay = (x: string) => new Date(x).toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' });

export function chronologyProblems(d: ChronoData): string[] {
  const out: string[] = [];
  const now = ms(d.now ?? new Date().toISOString())!;
  const meeting = new Map(d.meetings.map((m) => [m.id, m]));
  const motion = new Map(d.motions.map((m) => [m.id, m]));
  const minutes = new Map(d.minutes.map((m) => [m.id, m]));
  const decision = new Map(d.decisions.map((x) => [x.id, x]));
  const name = new Map((d.people ?? []).map((p) => [p.id, p.name]));
  const who = (id: string) => name.get(id) ?? id.slice(0, 8);

  for (const m of d.motions) {
    const created = ms(m.created_at), opens = ms(m.opens_at), decided = ms(m.decided_at);
    if (created != null && opens != null && opens < created) out.push(`“${m.title}” opened before it was created.`);
    if (opens != null && decided != null && decided < opens) out.push(`“${m.title}” was decided before it opened.`);
    if (decided != null && decided > now) out.push(`“${m.title}” is decided in the future.`);
    const mt = m.meeting_id ? meeting.get(m.meeting_id) : null;
    if (mt && decided != null && m.method !== 'written_consent' && decided < ms(mt.starts_at)!) out.push(`“${m.title}” was decided before its meeting started.`);
    if (m.result?.minutes_id && !minutes.has(m.result.minutes_id)) out.push(`“${m.title}” points to minutes that aren’t on file.`);
  }
  for (const v of d.motion_versions) {
    const m = motion.get(v.motion_id);
    const at = ms(v.created_at);
    if (!m || at == null) continue;
    const created = ms(m.created_at), decided = ms(m.decided_at);
    if (created != null && at < created - 1000) out.push(`Version ${v.version} of “${m.title}” is dated before the motion was created.`);
    if (decided != null && at > decided) out.push(`Version ${v.version} of “${m.title}” is dated after the motion was decided.`);
  }
  for (const v of d.votes) {
    const m = motion.get(v.motion_id);
    if (!m) continue;
    const opens = ms(m.opens_at), decided = ms(m.decided_at), closes = m.method === 'written_consent' ? ms(m.closes_at) : null;
    const mt = m.meeting_id && m.method !== 'written_consent' ? meeting.get(m.meeting_id) : null;
    const start = mt ? ms(mt.starts_at)! : null;
    const what = m.method === 'written_consent' ? 'consent' : 'vote';
    for (const [label, x] of [['cast', v.cast_at], ['advance indication', v.advance_at], ['confirmation', v.confirmed_at]] as const) {
      const t = ms(x);
      if (t == null) continue;
      const tag = `${who(v.person_id)}’s ${label === 'cast' ? what : label} on “${m.title}”`;
      if (opens != null && t < opens) out.push(`${tag} is timestamped before the motion opened.`);
      if (decided != null && t > decided) out.push(`${tag} is timestamped after the motion was decided.`);
      if (closes != null && t > closes) out.push(`${tag} is timestamped after the consent window closed.`);
      if (t > now) out.push(`${tag} is timestamped in the future.`);
    }
    if (start != null) {
      const conf = ms(v.confirmed_at), adv = ms(v.advance_at);
      if (conf != null && conf < start) out.push(`${who(v.person_id)}’s vote on “${m.title}” was confirmed before the meeting started.`);
      if (adv != null && adv > start) out.push(`${who(v.person_id)}’s advance indication on “${m.title}” is timestamped after the meeting started.`);
    }
  }
  for (const a of d.attendance) {
    const mt = meeting.get(a.meeting_id);
    const t = ms(a.marked_at);
    if (!mt || t == null) continue;
    if (t < ms(mt.starts_at)!) out.push(`Attendance for ${who(a.person_id)} at ${mt.title ?? 'a meeting'} was marked before the meeting started.`);
    if (t > now) out.push(`Attendance for ${who(a.person_id)} is marked in the future.`);
  }
  for (const m of d.minutes) {
    const t = ms(m.approved_at);
    if (m.status !== 'approved' || t == null) continue;
    if (laDay(m.approved_at!) < m.meeting_date) out.push(`“${m.title}” were approved before the meeting they record.`);
    const mt = m.meeting_id ? meeting.get(m.meeting_id) : null;
    if (mt && t < ms(mt.starts_at)!) out.push(`“${m.title}” were approved before the meeting started.`);
    if (t > now) out.push(`“${m.title}” are approved in the future.`);
  }
  for (const x of d.decisions) {
    const m = x.motion_id ? motion.get(x.motion_id) : null;
    if (m?.decided_at && laDay(m.decided_at) !== x.decided_on) out.push(`The decision “${x.title}” is dated ${x.decided_on}, but its motion was decided on ${laDay(m.decided_at)}.`);
    const mn = x.minutes_id ? minutes.get(x.minutes_id) : null;
    if (mn && mn.meeting_date > x.decided_on) out.push(`The decision “${x.title}” is recorded in minutes of a later meeting (${mn.meeting_date}).`);
    const rep = x.superseded_by ? decision.get(x.superseded_by) : null;
    if (rep && rep.decided_on < x.decided_on) out.push(`“${x.title}” was replaced by a decision made before it.`);
  }
  for (const a of d.action_items) {
    const c = ms(a.created_at), done = ms(a.completed_at);
    if (c != null && done != null && done < c) out.push(`The assignment “${a.title}” was completed before it was created.`);
  }
  for (const r of d.roles) {
    if (r.term_end && r.term_end < r.term_start) out.push(`${who(r.person_id)}’s ${r.role} term ends before it starts.`);
  }

  // Everyone who acts holds a role that day (checked only when the roster is supplied).
  if (d.roles.length) {
    const SEAT = new Set(['director', 'president', 'vice_president', 'secretary', 'treasurer']);
    const holds = (pid: string, at: string, seat: boolean) => {
      const day = laDay(at);
      return d.roles.some((r) => r.person_id === pid && r.term_start <= day && (!r.term_end || r.term_end >= day) && (!seat || r.voting === true || (r.voting == null && SEAT.has(r.role))));
    };
    const check = (pid: T, at: T, seat: boolean, what: string) => {
      if (!pid || !at) return;
      if (!holds(pid, at, seat)) out.push(`${who(pid)} ${what} on ${laDay(at)} without ${seat ? 'a director seat' : 'any role on the board or staff'} that day.`);
    };
    for (const m of d.motions) {
      const at = m.created_at ?? m.opens_at;
      check(m.created_by, at, false, `created “${m.title}”`);
      check(m.moved_by, at, true, `moved “${m.title}”`);
      check(m.seconded_by, at, true, `seconded “${m.title}”`);
    }
    for (const v of d.votes) {
      const m = motion.get(v.motion_id);
      if (!m) continue;
      const consent = m.method === 'written_consent';
      check(v.person_id, v.advance_at, true, `gave an advance indication on “${m.title}”`);
      check(v.person_id, v.confirmed_at ?? v.cast_at, true, `${consent ? 'consented to' : 'voted on'} “${m.title}”`);
      check(v.confirmed_by, v.confirmed_at, false, `confirmed a vote on “${m.title}”`);
      check(v.recorded_by, v.confirmed_at ?? v.cast_at, false, `recorded a vote on “${m.title}”`);
    }
    for (const a of d.attendance) {
      const mt = meeting.get(a.meeting_id);
      check(a.person_id, a.marked_at, false, `is on the attendance list for ${mt?.title ?? 'a meeting'}`);
      check(a.marked_by, a.marked_at, false, `marked attendance for ${mt?.title ?? 'a meeting'}`);
    }
    for (const a of d.action_items) check(a.owner_id, a.created_at, false, `was given the assignment “${a.title}”`);

    // People named in the minutes (needs the people list to match names).
    if (d.people?.length) {
      const byName = new Map(d.people.map((p) => [p.name, p.id]));
      for (const m of d.minutes) {
        const named = minutesNames(m.body ?? '');
        const at = `${m.meeting_date}T20:00:00Z`; // midday in club time, so the day can't shift
        for (const n of named) {
          const pid = byName.get(n.name);
          if (!pid) { out.push(`${n.name} is named in “${m.title}” but isn’t on the roster, so the roster history doesn’t cover that meeting.`); continue; }
          if (!holds(pid, at, n.seat)) out.push(`${n.name} ${n.what} in “${m.title}” (${m.meeting_date}) without ${n.seat ? 'a director seat' : 'any role on the board or staff'} that day.`);
        }
      }
    }
  }
  out.push(...auditProblems(d));
  return out;
}

const NAME = '[A-Z][a-z]+(?:[ -][A-Z][a-z]+)+';

/**
 * Who the minutes say took part: the "Present:" and "Absent:" lists (directors), "Also present:" (staff
 * or guests, any role), and whoever "moved" or "seconded". "Present: all nine directors" names no one.
 */
export function minutesNames(body: string): { name: string; seat: boolean; what: string }[] {
  const out: { name: string; seat: boolean; what: string }[] = [];
  const seen = new Set<string>();
  const add = (name: string, seat: boolean, what: string) => { const k = `${name}|${what}`; if (!seen.has(k)) { seen.add(k); out.push({ name, seat, what }); } };
  const list = (text: string) => text.replace(/\([^)]*\)/g, '').split(/,\s*|\s+and\s+/).map((x) => x.trim()).filter((x) => new RegExp(`^${NAME}$`).test(x));
  const first = body.split('\n')[0] ?? '';
  const grab = (label: string) => new RegExp(`(?:^|\\.\\s)${label}:\\s*([^.]*)`, 'i').exec(first)?.[1] ?? '';
  for (const n of list(grab('Present'))) add(n, true, 'is listed present');
  for (const n of list(grab('Absent'))) add(n, true, 'is listed absent');
  for (const n of list(grab('Also present'))) add(n, false, 'is listed as also present');
  for (const m of Array.from(body.matchAll(new RegExp(`(${NAME}) (moved|seconded)\\b`, 'g')))) add(m[1], true, m[2]);
  return out;
}

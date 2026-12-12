/**
 * The export's record-keeping rules, kept pure so a test can prove a successor can rebuild the
 * board's record from the file alone, without ClubMode.
 *
 *  - Votes are labeled so nobody can mistake an advance indication for a vote: `binding_vote` is set
 *    only for a vote confirmed at the meeting or a signed written consent; `advance_indication` is
 *    the non-binding preference given before a meeting; `choice` is never filled from an indication.
 *  - Every decided motion gets a reconstructed record: the final text it was decided on, the result,
 *    and who confirmed or consented to what (with the exact text each consent was signed to).
 *  - A manifest lists every collection with its row count, the schema version and when it was made.
 *  - The roster is historical: everyone who has ever held a role is in people and roles, with every expired
 *    term, so a successor can establish who served on any past date. Former directors are flagged
 *    (former: true, access: 'none'): being in the record grants nothing.
 */

export const EXPORT_SCHEMA_VERSION = '2026-12-11.3';

export type RawVote = {
  motion_id: string; motion_version: number; person_id: string; choice: string | null; cast_at?: string | null;
  advance_choice?: string | null; advance_at?: string | null; confirmed_at?: string | null; confirmed_by?: string | null;
  recorded_by?: string | null; signed_text?: string | null; [k: string]: unknown;
};
export type ExportVote = RawVote & {
  record_kind: 'binding_vote' | 'written_consent' | 'advance_indication' | 'unconfirmed';
  binding_vote: string | null;       // the vote that counts, or null
  advance_indication: string | null; // a non-binding preference given before the meeting, or null
};

type MotionLite = { id: string; method: string; meeting_id?: string | null };

/** Label each vote row explicitly. `choice` is cleared on anything that isn't binding. */
export function classifyVotes(votes: RawVote[], motions: MotionLite[]): ExportVote[] {
  const method = new Map(motions.map((m) => [m.id, m.method]));
  return votes.map((v) => {
    const consent = method.get(v.motion_id) === 'written_consent';
    const confirmed = !!v.confirmed_at || !!v.recorded_by;
    const binding = consent ? !!v.choice : confirmed && !!v.choice;
    const advance = v.advance_choice ?? (!consent && !confirmed ? v.choice : null) ?? null;
    return {
      ...v,
      choice: binding ? v.choice : null,
      record_kind: binding ? (consent ? 'written_consent' : 'binding_vote') : advance ? 'advance_indication' : 'unconfirmed',
      binding_vote: binding ? v.choice : null,
      advance_indication: advance,
    };
  });
}

export type MotionRecord = {
  motion_id: string; title: string; status: string; method: string; decided_at: string | null;
  final_version: number; final_text: string | null; final_title: string | null;
  result: { outcome: string | null; tally: unknown; required_yes: number | null; present: number | null; in_office: number | null; recorded_by: string | null; legal_review: unknown } | null;
  /** The binding record: each director's confirmed vote, or signed consent with the exact text signed. */
  confirmations: { person_id: string; person: string | null; vote: string; confirmed_at: string | null; confirmed_by: string | null; signed_text: string | null; signed_text_matches_final: boolean | null }[];
  /**
   * Advance indications on the final version that were never followed by a confirmed vote (the director
   * gave a preference before the meeting, then did not vote in the room). Never counted in the tally.
   */
  outstanding_unconfirmed_indications: number;
  /**
   * Advance indications on the final version from directors who then cast a confirmed vote. Kept as
   * history only: the confirmed vote replaced the indication, and only the confirmed vote is in the tally.
   */
  historical_indications_superseded_by_confirmed_votes: number;
  minutes_id: string | null;
};

/** Rebuild each decided motion's record from the exported collections alone. */
export function motionRecords(ex: { motions: any[]; motion_versions: any[]; votes: ExportVote[]; people: { id: string; name: string }[] }): MotionRecord[] {
  const name = new Map(ex.people.map((p) => [p.id, p.name]));
  return ex.motions.filter((m) => !['draft', 'open'].includes(m.status)).map((m) => {
    const finalVersion = Number(m.result?.version ?? m.version ?? 1);
    const v = ex.motion_versions.find((x) => x.motion_id === m.id && Number(x.version) === finalVersion) ?? null;
    const finalText = v?.body ?? (Number(m.version) === finalVersion ? m.body : null);
    const rows = ex.votes.filter((x) => x.motion_id === m.id && Number(x.motion_version) === finalVersion);
    return {
      motion_id: m.id, title: m.title, status: m.status, method: m.method, decided_at: m.decided_at ?? null,
      final_version: finalVersion, final_text: finalText, final_title: v?.title ?? m.title,
      result: m.result ? { outcome: m.result.outcome ?? null, tally: m.result.tally ?? null, required_yes: m.result.requiredYes ?? null, present: m.result.present ?? null, in_office: m.result.inOffice ?? null, recorded_by: m.result.closedBy ?? null, legal_review: m.result.legal_review ?? null } : null,
      confirmations: rows.filter((x) => x.binding_vote).map((x) => ({
        person_id: x.person_id, person: name.get(x.person_id) ?? null, vote: x.binding_vote!, confirmed_at: x.confirmed_at ?? x.cast_at ?? null,
        confirmed_by: x.confirmed_by ? name.get(x.confirmed_by) ?? x.confirmed_by : null, signed_text: x.signed_text ?? null,
        signed_text_matches_final: x.signed_text == null ? null : finalText != null && x.signed_text === finalText,
      })),
      outstanding_unconfirmed_indications: rows.filter((x) => x.record_kind === 'advance_indication').length,
      historical_indications_superseded_by_confirmed_votes: rows.filter((x) => !!x.binding_vote && !!x.advance_indication).length,
      minutes_id: m.result?.minutes_id ?? null,
    };
  });
}

const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
/** Replace any email that isn't a sample persona's with a marker, anywhere in a value. */
export function redactEmails<T>(value: T, keep: (email: string) => boolean): T {
  if (typeof value === 'string') return value.replace(EMAIL, (e) => (keep(e) ? e : '[visitor email removed]')) as T;
  if (Array.isArray(value)) return value.map((x) => redactEmails(x, keep)) as T;
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, x]) => [k, redactEmails(x, keep)])) as T;
  return value;
}

/** Sample board: keep the audit trail, but nothing that identifies a guest visitor. */
export function redactSampleAudit(rows: any[], personaIds: Set<string>): any[] {
  const keep = (e: string) => /@example\.(com|org)$/i.test(e);
  return rows.map((r) => {
    const visitor = r.person_id && !personaIds.has(r.person_id);
    return { ...redactEmails(r, keep), person_id: visitor ? null : r.person_id, ...(visitor ? { actor: 'demo visitor (removed)' } : {}) };
  });
}

export type Manifest = { schema_version: string; generated_at: string; sample: boolean; club: string; collections: { name: string; rows: number; about: string | null }[]; notes: string[] };

export function buildManifest(out: Record<string, unknown>, guide: Record<string, string>, opts: { generatedAt: string; sample: boolean; club: string; notes?: string[] }): Manifest {
  const collections = Object.entries(out).filter(([, v]) => Array.isArray(v)).map(([k, v]) => ({ name: k, rows: (v as unknown[]).length, about: guide[k] ?? null }));
  return { schema_version: EXPORT_SCHEMA_VERSION, generated_at: opts.generatedAt, sample: opts.sample, club: opts.club, collections, notes: opts.notes ?? [] };
}

/* ---------------- the historical roster ---------------- */

export type ExportRole = { id?: string; person_id: string; role: string; voting?: boolean | null; committee?: string | null; term_start: string | null; term_end: string | null; [k: string]: unknown };
export type ExportPerson = { id: string; name: string; email?: string | null; is_demo_persona?: boolean | null; [k: string]: unknown };

/** A role held on a date (YYYY-MM-DD): started on or before it and not yet ended. */
export const heldOn = (r: Pick<ExportRole, 'term_start' | 'term_end'>, date: string) => (!r.term_start || r.term_start <= date) && (!r.term_end || r.term_end >= date);

/**
 * Who to keep in a SAMPLE board's export: the demo personas and the seeded former directors (people who
 * only ever held roles that have ended, on sample addresses). Guest visitors are never kept.
 */
export function samplePeopleToKeep(people: ExportPerson[], roles: ExportRole[], today: string): Set<string> {
  const keep = new Set<string>();
  for (const p of people) {
    if (p.is_demo_persona) { keep.add(p.id); continue; }
    const mine = roles.filter((r) => r.person_id === p.id);
    const sample = /@example\.(com|org)$/i.test(String(p.email ?? ''));
    if (sample && mine.length && mine.every((r) => r.term_end && r.term_end < today)) keep.add(p.id);
  }
  return keep;
}

/** Each person flagged current or former. Former people keep their record and have no access (access: 'none'). */
export function annotatePeople<P extends ExportPerson>(people: P[], roles: ExportRole[], today: string): (P & { former: boolean; access: 'current' | 'none'; current_roles: string[]; terms_held: number; first_term_start: string | null; last_term_end: string | null })[] {
  return people.map((p) => {
    const mine = roles.filter((r) => r.person_id === p.id);
    const current = mine.filter((r) => heldOn(r, today));
    const starts = mine.map((r) => r.term_start).filter(Boolean).sort() as string[];
    const ends = mine.map((r) => r.term_end);
    const former = mine.length > 0 && current.length === 0 && mine.every((r) => r.term_end && r.term_end < today);
    return {
      ...p, former, access: current.length ? 'current' : 'none', current_roles: Array.from(new Set(current.map((r) => r.role))),
      terms_held: mine.length, first_term_start: starts[0] ?? null,
      last_term_end: ends.some((e) => !e) ? null : ((ends.filter(Boolean).sort() as string[]).pop() ?? null),
    };
  });
}

export type RosterRow = { person_id: string; person: string | null; role: string; voting: boolean; committee: string | null; term_start: string | null; term_end: string | null; status: 'current' | 'ended' | 'future'; former_person: boolean };
/** Derived, for successors: every term anyone has held, oldest first, each marked current, ended or future. */
export function rosterHistory(people: ExportPerson[], roles: ExportRole[], today: string): RosterRow[] {
  const ann = new Map(annotatePeople(people, roles, today).map((p) => [p.id, p]));
  return roles
    .filter((r) => ann.has(r.person_id))
    .map((r) => ({
      person_id: r.person_id, person: ann.get(r.person_id)?.name ?? null, role: r.role, voting: !!r.voting, committee: r.committee ?? null,
      term_start: r.term_start, term_end: r.term_end,
      status: (heldOn(r, today) ? 'current' : r.term_start && r.term_start > today ? 'future' : 'ended') as RosterRow['status'],
      former_person: !!ann.get(r.person_id)?.former,
    }))
    .sort((a, b) => String(a.term_start).localeCompare(String(b.term_start)) || String(a.person).localeCompare(String(b.person)) || a.role.localeCompare(b.role));
}

/** From the export alone: who held a role on a date ("who was on the board at the June 14, 2022 meeting?"). */
export function servedOn(ex: { people: ExportPerson[]; roles: ExportRole[] }, date: string, opts: { role?: string } = {}): { person_id: string; name: string; role: string }[] {
  const name = new Map(ex.people.map((p) => [p.id, p.name]));
  return ex.roles
    .filter((r) => (!opts.role || r.role === opts.role) && heldOn(r, date) && name.has(r.person_id))
    .map((r) => ({ person_id: r.person_id, name: name.get(r.person_id)!, role: r.role }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

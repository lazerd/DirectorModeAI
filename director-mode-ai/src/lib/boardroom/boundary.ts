/**
 * The AI boundary. Pure functions only (no database, no server-only), so the same rules run in
 * the in-app Ask, the AI connector (MCP) and the unit tests.
 *
 * Three separate permissions, never collapsed into one:
 *   1. View in Boardroom:        a person, by role (capabilities()). Executive session = voting directors.
 *   2. Boardroom's own AI:        the in-app Ask. Sees only what the person may view AND what is AI-eligible.
 *   3. A personal AI connector:   Claude/ChatGPT through MCP. Same as (2), further limited by the club's
 *                                 connector setting (connectorMode()).
 *
 * Human-only, whatever the role or setting: executive-session (restricted) records, draft minutes,
 * unapproved financials and how any individual voted. They are filtered out BEFORE anything is
 * retrieved for an AI, so no title, date, snippet or citation can leak.
 */

/* ---------------- people and roles ---------------- */

export type RoleLike = { role: string; voting: boolean; committee?: string | null; term_start: string; term_end: string | null };
export type Caps = { vote: boolean; manage: boolean; finance: boolean; restricted: boolean; secretary: boolean; treasurer: boolean; gm: boolean; owner: boolean };

/** Today's date in club time (Pacific), not UTC: after 4 PM Pacific, UTC is already tomorrow. */
export const todayISO = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' });
export const activeRole = (r: { term_start: string; term_end: string | null }, day = todayISO()) => r.term_start <= day && (!r.term_end || r.term_end >= day);

export function capabilities(roles: RoleLike[], owner: boolean): Caps {
  const has = (...k: string[]) => roles.some((r) => k.includes(r.role));
  const vote = roles.some((r) => r.voting);
  return {
    vote,
    manage: owner || has('president', 'secretary', 'admin'),
    finance: owner || has('president', 'vice_president', 'treasurer', 'director', 'gm', 'secretary', 'admin'),
    restricted: owner || vote,                 // executive session: voting directors only
    secretary: owner || has('secretary', 'president', 'admin'),
    treasurer: owner || has('treasurer', 'admin'),
    gm: owner || has('gm', 'admin'),
    owner,
  };
}

/**
 * Which board seat does this email hold right now? Roles whose term has ended don't count, so a
 * former director's connector token stops returning anything the day their term ends: the MCP
 * route rebuilds this on every call, nothing is cached on the token.
 */
export function pickBoard<P extends { id: string; org_id: string }, O extends { id: string; slug: string; name: string }>(input: {
  people: P[]; roles: (RoleLike & { person_id: string })[]; orgs: O[]; hint?: string | null; day?: string;
}): { org: O; person: P; roles: RoleLike[] } | null {
  const day = input.day ?? todayISO();
  const seats = input.people
    .map((p) => ({ person: p, roles: input.roles.filter((r) => r.person_id === p.id && activeRole(r, day)) }))
    .filter((m) => m.roles.length > 0);
  const orgs = input.orgs.filter((o) => seats.some((m) => m.person.org_id === o.id));
  const hint = (input.hint ?? '').trim().toLowerCase();
  const org = (hint && orgs.find((o) => o.id === hint || o.slug === hint || o.name.toLowerCase().includes(hint))) || orgs[0];
  if (!org) return null;
  const seat = seats.find((m) => m.person.org_id === org.id)!;
  return { org, person: seat.person, roles: seat.roles.map(({ person_id, ...r }) => r) };
}

/* ---------------- channels and the club's connector setting ---------------- */

export type AiChannel = 'native' | 'connector';
export type ConnectorMode = 'boardroom_only' | 'governance' | 'governance_finance';

export const CONNECTOR_MODES: { key: ConnectorMode; title: string; detail: string }[] = [
  { key: 'boardroom_only', title: 'Boardroom AI only', detail: 'Directors use Ask the Club inside Boardroom. Personal Claude or ChatGPT accounts can’t connect.' },
  { key: 'governance', title: 'Personal AI: approved governance records', detail: 'Bylaws and policies, the decision log, approved minutes, the agenda, open votes (counts only) and assignments.' },
  { key: 'governance_finance', title: 'Personal AI: governance and approved financial summaries', detail: 'Everything above, plus the treasurer-approved Treasurer’s Brief, capital plan and peer benchmarks, for people whose role can see financials.' },
];

/** The club's choice. Real clubs start with governance records only; the demo club shows everything. */
export function connectorMode(org: { is_demo?: boolean; settings?: Record<string, any> | null }): ConnectorMode {
  const v = org.settings?.ai_connector;
  if (v === 'boardroom_only' || v === 'governance' || v === 'governance_finance') return v;
  return org.is_demo ? 'governance_finance' : 'governance';
}

export type AiViewer = { orgId: string; can: Pick<Caps, 'finance' | 'restricted'>; channel: AiChannel; mode: ConnectorMode };

export function aiViewer(s: { org: { id: string; is_demo?: boolean; settings?: Record<string, any> | null }; can: Pick<Caps, 'finance' | 'restricted'> }, channel: AiChannel): AiViewer {
  return { orgId: s.org.id, can: { finance: s.can.finance, restricted: s.can.restricted }, channel, mode: connectorMode(s.org) };
}

/** May this channel see anything at all? The in-app Ask always can; a connector only if the club allows it. */
export const channelOpen = (v: AiViewer) => v.channel === 'native' || v.mode !== 'boardroom_only';
/** Approved financial summaries: the person's role must allow financials, and for a connector the club must too. */
export const financeForAi = (v: AiViewer) => channelOpen(v) && v.can.finance && (v.channel === 'native' || v.mode === 'governance_finance');

/* ---------------- records ---------------- */

export type DecisionRow = { id: string; org_id?: string; title: string; resolution: string; rationale?: string | null; decided_on: string; status: string; review_status?: string; restricted?: boolean; tally?: any; tags?: string[] | null; amount_cents?: number | null; superseded_by?: string | null; [k: string]: any };
export type MinutesRow = { id: string; org_id?: string; title: string; meeting_date: string; body: string; status?: string };
export type AgendaRow = { title: string; restricted?: boolean; [k: string]: any };
export type MeetingRow = { id?: string; org_id?: string; kind?: string | null; [k: string]: any };
export type MotionRow = { id?: string; org_id?: string; title: string; status?: string; restricted?: boolean; [k: string]: any };

const sameOrg = (r: { org_id?: string }, v: AiViewer) => !r.org_id || r.org_id === v.orgId;

/** Can a person see this decision in Boardroom (no AI involved)? */
export const humanCanViewDecision = (d: DecisionRow, can: Pick<Caps, 'restricted'>) => (d.review_status ?? 'approved') === 'approved' && (!d.restricted || can.restricted);

/** Can an AI (in-app or connector) use this decision? Never a restricted one, whoever is asking. */
export const decisionForAi = (d: DecisionRow, v: AiViewer) => channelOpen(v) && sameOrg(d, v) && (d.review_status ?? 'approved') === 'approved' && !d.restricted;
export const minutesForAi = (m: MinutesRow, v: AiViewer) => channelOpen(v) && sameOrg(m, v) && (m.status ?? 'approved') === 'approved';
export const meetingForAi = (m: MeetingRow | null | undefined, v: AiViewer) => !!m && channelOpen(v) && sameOrg(m, v) && m.kind !== 'executive';
export const agendaForAi = (a: AgendaRow) => !a.restricted;
export const motionForAi = (m: MotionRow, v: AiViewer) => channelOpen(v) && sameOrg(m, v) && !m.restricted;

/**
 * A board-packet paper (bid, recommendation, funding plan, report). Metadata only reaches an AI when
 * the paper itself and everything it hangs off (meeting, agenda item, motion) are open-session.
 * Papers for an executive-session meeting, a restricted agenda item or a restricted motion never do.
 */
export type AttachmentRow = {
  org_id?: string; kind: string; title: string; restricted?: boolean | null;
  meeting?: { kind?: string | null } | null; agenda?: { restricted?: boolean | null } | null; motion?: { restricted?: boolean | null; status?: string | null } | null;
  [k: string]: any;
};
export const attachmentForAi = (a: AttachmentRow, v: AiViewer) =>
  channelOpen(v) && sameOrg(a, v) && !a.restricted && a.meeting?.kind !== 'executive' && !a.agenda?.restricted && !a.motion?.restricted;

const EXEC_START = /\b(executive|closed)\s+session\b|\bin camera\b/i;
const EXEC_END = /\b(open|regular|public)\s+session\b|\breconven|\badjourn/i;
export const EXEC_REDACTED = '[A confidential executive-session portion of these minutes is left out. Boardroom’s AI doesn’t read it.]';

/**
 * Approved minutes can still record an executive session. Drop from the first paragraph that goes
 * into executive session up to (not including) the paragraph where the board returns to open session.
 */
export function redactForAi(body: string): string {
  const paras = body.split(/\n+/);
  const out: string[] = [];
  let inExec = false;
  for (const p of paras) {
    if (!inExec && EXEC_START.test(p) && !EXEC_END.test(p)) { inExec = true; out.push(EXEC_REDACTED); continue; }
    if (!inExec && EXEC_START.test(p)) { out.push(EXEC_REDACTED); continue; } // one-line "went into and came out of executive session …"
    if (inExec) { if (EXEC_END.test(p) && !EXEC_START.test(p)) { inExec = false; out.push(p); } continue; }
    out.push(p);
  }
  return out.join('\n');
}

/* ---------------- search scoring (shared with knowledge.ts) ---------------- */

const STOP = new Set('the a an and or of to in on for is are was were be by with can we our do does did has have had what when who how why which this that it its from at as any all may shall should would could will about there their than then not no yes if into under over more less'.split(' '));

export function terms(q: string): string[] {
  return Array.from(new Set(q.toLowerCase().replace(/[^a-z0-9\s-]/g, ' ').split(/\s+/).filter((w) => w.length > 2 && !STOP.has(w)))).slice(0, 12);
}
export function score(text: string, ts: string[]): number {
  const t = text.toLowerCase();
  return ts.reduce((s, w) => s + (t.includes(w) ? 1 + (t.split(w).length - 2) * 0.1 : 0), 0);
}
const decisionText = (d: DecisionRow) => `${d.title} ${d.title} ${d.resolution} ${d.rationale ?? ''} ${(d.tags ?? []).join(' ')}`;

export function rankDecisions<T extends DecisionRow>(rows: T[], q: string, limit = 10): T[] {
  const ts = terms(q);
  if (!ts.length) return rows.slice(0, limit);
  return rows.map((d) => ({ d, sc: score(decisionText(d), ts) })).filter((x) => x.sc > 0).sort((a, b) => b.sc - a.sc).slice(0, limit).map((x) => x.d);
}
export function rankMinutes<T extends MinutesRow>(rows: T[], q: string, limit = 6): T[] {
  const ts = terms(q);
  return rows.map((m) => ({ m, sc: score(m.body, ts) })).filter((x) => !ts.length || x.sc > 0).sort((a, b) => b.sc - a.sc).slice(0, limit).map((x) => x.m);
}

/** The passage of a long text that best matches the query (for minutes excerpts). */
export function bestExcerpt(body: string, q: string, max = 800): string {
  // The opening paragraph (who was present or absent, whether there was a quorum) always comes
  // along; then the paragraphs that best match the question, kept in their original order.
  const paras = body.split(/\n+/).filter((p) => p.trim());
  if (!paras.length) return '';
  const ts = terms(q);
  const ranked = paras.slice(1).map((p, i) => ({ i: i + 1, s: score(p, ts) })).filter((x) => x.s > 0).sort((a, b) => b.s - a.s);
  const keep = new Set([0]);
  let len = paras[0].length;
  for (const r of ranked) { if (len + paras[r.i].length > max) break; keep.add(r.i); len += paras[r.i].length + 1; }
  const out = [...keep].sort((a, b) => a - b).map((i) => paras[i]).join('\n');
  return out.length > max ? out.slice(0, max - 1) + '…' : out;
}

/* ---------------- questions about restricted matters ---------------- */

const RESTRICTED_ASK = /\b(executive|closed)[\s-]+session\b|\bin camera\b|\bconfidential (matter|item|record|decision)s?\b|\brestricted (record|decision|item|matter)s?\b/i;

/** The question itself is about executive-session or confidential material. */
export const asksAboutRestricted = (q: string) => RESTRICTED_ASK.test(q);

/** The question lines up with a restricted record (used only for people allowed to view those records). */
export function touchesRestricted(q: string, restricted: DecisionRow[]): boolean {
  // Loose on purpose (word stems: "suspend" finds "suspension"): a false alarm only adds a note.
  const ts = terms(q).map((w) => w.slice(0, 6));
  if (!ts.length) return false;
  return restricted.some((d) => d.restricted && score(`${d.title} ${d.resolution} ${(d.tags ?? []).join(' ')}`, ts) >= 2);
}

export const RESTRICTED_REPLY = {
  headline: 'I can’t discuss that here.',
  why: 'It’s part of the board’s restricted records, such as executive session. Boardroom’s AI and personal AI connectors never read or discuss those records.',
  next_step: 'If your role allows it, read the record yourself in Boardroom, or ask the secretary.',
};
export const RESTRICTED_NOTICE = 'Some of the board’s records on this topic are restricted (executive session). The AI didn’t read them, so this answer leaves them out. If your role allows it, you can read them yourself in Boardroom.';

/* ---------------- one place that decides what an AI may retrieve ---------------- */

export type Snapshot = { decisions: DecisionRow[]; minutes: MinutesRow[]; meeting?: (MeetingRow & { agenda?: AgendaRow[] }) | null; motions?: MotionRow[] };
export type Retrieved = { blocked: boolean; notice: boolean; decisions: DecisionRow[]; minutes: MinutesRow[]; agenda: AgendaRow[]; motions: MotionRow[]; finance: boolean };

/**
 * What an AI gets for one question. Filtering happens first; ranking only ever sees allowed rows.
 * `notice` is true only for a person who may view restricted records themselves, so nobody else
 * learns from the AI that such a record exists.
 */
export function retrieveForAi(snap: Snapshot, v: AiViewer, q: string, limits: { decisions?: number; minutes?: number } = {}): Retrieved {
  const none: Retrieved = { blocked: true, notice: false, decisions: [], minutes: [], agenda: [], motions: [], finance: false };
  if (!channelOpen(v) || asksAboutRestricted(q)) return none;
  const decisions = rankDecisions(snap.decisions.filter((d) => decisionForAi(d, v)), q, limits.decisions ?? 12);
  const minutes = rankMinutes(snap.minutes.filter((m) => minutesForAi(m, v)).map((m) => ({ ...m, body: redactForAi(m.body) })), q, limits.minutes ?? 4);
  const meeting = meetingForAi(snap.meeting, v) ? snap.meeting! : null;
  const agenda = meeting ? (meeting.agenda ?? []).filter(agendaForAi) : [];
  const motions = (snap.motions ?? []).filter((m) => motionForAi(m, v));
  const notice = v.can.restricted && touchesRestricted(q, snap.decisions.filter((d) => d.restricted && sameOrg(d, v)));
  return { blocked: false, notice, decisions, minutes, agenda, motions, finance: financeForAi(v) };
}

/* ---------------- plain language ---------------- */

/** {"yes":7,"no":2,"abstain":1} → "7 in favor, 2 opposed, 1 abstaining". Aggregate counts only. */
export function plainTally(t: any): string {
  if (!t || typeof t !== 'object') return '';
  const n = (k: string) => (typeof t[k] === 'number' ? t[k] : null);
  const parts = [n('yes') != null ? `${n('yes')} in favor` : '', n('no') != null ? `${n('no')} opposed` : '', n('abstain') ? `${n('abstain')} abstaining` : '', n('recuse') ? `${n('recuse')} recused` : ''].filter(Boolean);
  return parts.join(', ');
}

/** "Bylaws" + "Membership › Voting" → "Bylaws, Membership, Voting". */
export const plainSectionLabel = (document: string, ref: string) => `${document}, ${ref.replace(/\s*›\s*/g, ', ')}`;

export function fmtDay(iso: string): string {
  const d = new Date(`${iso.slice(0, 10)}T12:00:00Z`);
  return isNaN(d.getTime()) ? iso : d.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
}

/**
 * Strip what a director should never see: source ids ("[S12]", "(S53)", "S59(b)") and raw vote JSON
 * ({"yes":7,"no":2} becomes "7 in favor, 2 opposed").
 */
export function scrubInternal(text: string): string {
  return String(text ?? '')
    .replace(/\{\s*"(?:yes|no|abstain|recuse)"\s*:[^{}]*\}/g, (m) => { try { return plainTally(JSON.parse(m)) || ''; } catch { return ''; } })
    .replace(/\s*[\[(](?:sources?\s*)?S\d+(?:\([a-z0-9]+\))?(?:\s*[,;–-]\s*S?\d+(?:\([a-z0-9]+\))?)*[\])]/gi, '')
    .replace(/\b(?:source\s+)?S\d+(?:\([a-z0-9]+\))?(?=[\s.,;:)]|$)/g, '')
    .replace(/\*\*/g, '')
    .replace(/[ \t]+([.,;:])/g, '$1')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

/** Does a stored Ask answer refer to a restricted record? Used to hide old history. */
export function answerReferencesRestricted(answer: unknown, restricted: { id?: string; title?: string; resolution?: string }[]): boolean {
  // Specific records only: an answer that quotes the bylaws on how executive session works is fine.
  const t = JSON.stringify(answer ?? '').toLowerCase();
  return restricted.some((r) => (r.id && t.includes(r.id.toLowerCase())) || (r.title && r.title.length > 6 && t.includes(r.title.toLowerCase())) || (r.resolution && t.includes(r.resolution.slice(0, 60).toLowerCase())));
}

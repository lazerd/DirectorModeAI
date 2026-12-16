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
 * retrieved for an AI, so no title, date, snippet or citation can leak. Individual votes written into
 * otherwise shareable text (approved minutes, decision excerpts, papers) are taken out by aiSafeText.
 */

import { legacyConnectorMode } from './aiPolicy';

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

/**
 * The club's choice, derived from its AI permissions (aiPolicy.ts). Real clubs start with personal assistants
 * OFF (12/12/26 security build); the demo club shows them working. "Records only" closes the connector too.
 */
export function connectorMode(org: { is_demo?: boolean; settings?: Record<string, any> | null }): ConnectorMode {
  return legacyConnectorMode(org);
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

export type DecisionRow = { id: string; org_id?: string; title: string; resolution: string; rationale?: string | null; decided_on: string; status: string; review_status?: string; restricted?: boolean; ai_excluded?: boolean | null; tally?: any; tags?: string[] | null; amount_cents?: number | null; superseded_by?: string | null; [k: string]: any };
export type MinutesRow = { id: string; org_id?: string; title: string; meeting_date: string; body: string; status?: string; ai_excluded?: boolean | null };
export type AgendaRow = { title: string; restricted?: boolean; ai_excluded?: boolean | null; [k: string]: any };
export type MeetingRow = { id?: string; org_id?: string; kind?: string | null; [k: string]: any };
export type MotionRow = { id?: string; org_id?: string; title: string; status?: string; restricted?: boolean; ai_excluded?: boolean | null; [k: string]: any };

const sameOrg = (r: { org_id?: string }, v: AiViewer) => !r.org_id || r.org_id === v.orgId;
/**
 * "Keep out of AI" (migration boardroom_023): anyone who may edit a record can mark it so no AI ever receives it,
 * on any channel, whatever the club's AI setting. Checked here and in the queries that feed an AI.
 */
export const keptOutOfAi = (r: { ai_excluded?: boolean | null } | null | undefined) => !!r?.ai_excluded;

/** Can a person see this decision in Boardroom (no AI involved)? */
export const humanCanViewDecision = (d: DecisionRow, can: Pick<Caps, 'restricted'>) => (d.review_status ?? 'approved') === 'approved' && (!d.restricted || can.restricted);

/** Can an AI (in-app or connector) use this decision? Never a restricted one, whoever is asking. */
export const decisionForAi = (d: DecisionRow, v: AiViewer) => channelOpen(v) && sameOrg(d, v) && (d.review_status ?? 'approved') === 'approved' && !d.restricted && !keptOutOfAi(d);
export const minutesForAi = (m: MinutesRow, v: AiViewer) => channelOpen(v) && sameOrg(m, v) && (m.status ?? 'approved') === 'approved' && !keptOutOfAi(m);
export const meetingForAi = (m: MeetingRow | null | undefined, v: AiViewer) => !!m && channelOpen(v) && sameOrg(m, v) && m.kind !== 'executive';
export const agendaForAi = (a: AgendaRow) => !a.restricted && !keptOutOfAi(a);
export const motionForAi = (m: MotionRow, v: AiViewer) => channelOpen(v) && sameOrg(m, v) && !m.restricted && !keptOutOfAi(m);

/**
 * A board-packet paper (bid, recommendation, funding plan, report). Metadata only reaches an AI when
 * the paper itself and everything it hangs off (meeting, agenda item, motion) are open-session.
 * Papers for an executive-session meeting, a restricted agenda item or a restricted motion never do.
 */
export type AttachmentRow = {
  org_id?: string; kind: string; title: string; restricted?: boolean | null; ai_excluded?: boolean | null;
  meeting?: { kind?: string | null } | null; agenda?: { restricted?: boolean | null; ai_excluded?: boolean | null } | null; motion?: { restricted?: boolean | null; status?: string | null; ai_excluded?: boolean | null } | null;
  [k: string]: any;
};
export const attachmentForAi = (a: AttachmentRow, v: AiViewer) =>
  channelOpen(v) && sameOrg(a, v) && !a.restricted && !keptOutOfAi(a) && a.meeting?.kind !== 'executive' && !a.agenda?.restricted && !keptOutOfAi(a.agenda) && !a.motion?.restricted && !keptOutOfAi(a.motion);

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

/* ---------------- individual votes never reach an AI ---------------- */

/**
 * Approved minutes, decision excerpts and papers can record how each director voted in ordinary prose
 * ("Riley Chen voted no", a roll call, "carried 7-1, Chen dissenting"). People with access read the
 * original; every text an AI receives goes through aiSafeText first. Tallies stay ("7 in favor,
 * 1 opposed", "7-1"); who voted which way, roll calls, identifiable dissent or abstention, and a named
 * voter's stated reasons do not. This is deterministic: it doesn't depend on the model behaving.
 */
export const VOTES_REDACTED = 'Individual voting choices are not available to Boardroom’s AI';
export const VOTES_PROMPT_RULE = 'Individual voting choices (who voted yes, no or abstained, roll calls, who dissented and why) are never in your sources and must never be stated or guessed. Give the recorded count only, for example "by a vote of 7–1". Only when the question asks who voted which way, how a named director voted, or why someone dissented, or when a passage you quote shows that individual votes were removed, also say: "Individual voting choices are unavailable to Ask." Otherwise leave that sentence out. Passages about individual votes were removed before you saw the record, so never say the minutes or records contain no reasons, names or details about a vote: say those details are unavailable to Ask.';

/** The sentence Ask adds when individual votes were withheld from it. */
export const VOTES_NOTE = 'Individual voting choices are unavailable to Ask.';
const VOTES_NOTE_RE = /\s*Individual voting choices are (?:unavailable|not available) (?:to Ask|through this connector|to Boardroom’s AI)\.?/g;
/** A question about who voted which way, or why: the restriction on individual votes is part of the answer. */
const ASKS_ABOUT_VOTERS_RE = /\b(?:who\s+(?:voted|opposed|dissented|abstained|objected|supported|was\s+(?:against|opposed|in\s+favou?r))|how\s+(?:did\s+)?(?:each|every|the\s+(?:directors|board\s+members)|(?!the\s+(?:board|club|members)\b|members\b)[A-Z][a-z]+(?:\s+[A-Z][a-z]+)?)\s+vote\b|which\s+directors?\b[^?]*\b(?:vot|oppos|dissent|abstain|support)|roll[\s-]?call|individual\s+vot|\bvot(?:e|ed|ing)\s+(?:no|yes|nay|aye|against|in\s+favou?r)\b|names?\s+of\s+(?:the\s+)?(?:directors|voters|dissenters)|dissent\w*|(?:why|reason\w*)\b[^?]*\b(?:voted|opposed|against|dissent\w*|abstain\w*|the\s+no\s+votes?))/i;

/**
 * Does withholding individual votes materially affect this answer? Yes when the question asks who voted
 * which way (or why), or when a quoted passage carries the redaction marker. A request to quote a passage
 * that never named anyone's vote doesn't need the explanation.
 */
export function votesNoteMaterial(question: string, quotes: string[] = []): boolean {
  return ASKS_ABOUT_VOTERS_RE.test(question) || quotes.some((q) => q.includes(VOTES_REDACTED));
}

/** Drops the "unavailable to Ask" sentence from a piece of an answer, tidying the spacing it leaves. */
export function dropVotesNote(text: string): string {
  return text.replace(VOTES_NOTE_RE, '').replace(/[ \t]{2,}/g, ' ').trim();
}

const NUMW = '(?:\\d{1,3}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|zero|no)';
const TALLY_WORD = '(?:in\\s+favou?r|opposed|against|abstaining|abstained|abstentions?|recused|recusals?|yes|no|ayes?|nays?|yeas?|for|votes?\\s+(?:for|against|in\\s+favou?r))';
/** "7 in favor, 1 opposed", "7-1", "7 to 1", "7-1-1", "unanimously": counts, never names. */
const TALLY_RE = new RegExp(
  `\\b${NUMW}\\s+${TALLY_WORD}(?:\\s*(?:,|;|and)\\s*(?:with\\s+)?${NUMW}\\s+${TALLY_WORD})*\\b` +
  `|(?<![\\d/–-])\\b\\d{1,2}\\s*(?:[-–—]|\\bto\\b)\\s*\\d{1,2}(?:\\s*(?:[-–—]|\\bto\\b)\\s*\\d{1,2})?\\b(?![\\d/–-]|\\s*(?:pm|am|p\\.m|a\\.m|years?|months?|weeks?|days?|%))` +
  `|\\bunanimous(?:ly)?\\b`, 'gi');
const OUTCOME_RE = /\b(carried|passed|failed|adopted|defeated|approved|rejected|was\s+approved|was\s+adopted|was\s+defeated|was\s+rejected)\b/i;

/** A vote choice or a vote-revealing act, after tallies have been taken out of the sentence. */
const VOTE_RE = new RegExp([
  '\\bvoted\\b',
  '\\bvot(?:es|ing)\\s+(?:yes|no|aye|nay|yea|for|against|in\\s+favou?r|in\\s+the\\s+(?:negative|affirmative)|to\\s+(?:approve|adopt|oppose|reject|deny|abstain))\\b',
  '\\bdissent\\w*',
  '\\bopposed\\b', '\\bopposing\\b', '\\bin\\s+opposition\\b',
  '\\bobject(?:ed|ing)\\b', '\\bobjections?\\s+(?:of|by|from)\\b',
  '\\babstain\\w*', '\\babstention\\w*',
  '\\brecus(?:ed|al|ing)\\b',
  '\\bcast\\s+(?:the\\s+|a\\s+|an\\s+)?(?:\\w+\\s+){0,2}(?:vote|ballot)\\b',
  '\\b(?:ayes?|nays?|yeas?)\\b',
  '\\bin\\s+favou?r\\b(?!\\s+of\\s+(?!the\\s+(?:motion|proposal|resolution|amendment|measure)|it\\b))',
  '\\bagainst(?=\\s*(?:[,;.)]|$|the\\s+(?:motion|proposal|resolution|amendment|measure)|it\\b))',
  '\\b(?:withheld|gave|signed)\\s+(?:his|her|their)?\\s*consent\\b', '\\bconsented\\b',
  '\\bin\\s+the\\s+(?:minority|majority|negative|affirmative)\\b',
  '\\b(?:the\\s+)?(?:lone|only|sole)\\s+(?:no|dissent\\w*|holdout|vote)\\b',
  '[:(|–—-]\\s*(?:yes|no|aye|nay|yea|y|n|abstain\\w*|recus\\w*)\\s*(?:[),;.|]|$)',
  '\\b(?:yes|no|ayes?|nays?|yeas?|for|against|opposed|abstain\\w*|abstentions?|in\\s+favou?r|recus\\w*)\\s*[:–—]',
].join('|'), 'i');

/** Stated positions or reasons: redacted when attached to a person identified as a voter. */
const OPINION_RE = /\b(?:preferred|prefers|would\s+have\s+preferred|favou?red|favou?rs|supported|supports|argued|urged|objected|disagreed|questioned|criticized|criticised|wanted|asked\s+to\s+delay|expressed\s+(?:concerns?|reservations|support|opposition|doubts?)|raised\s+(?:concerns?|objections?)|was\s+(?:against|in\s+favou?r|opposed|concerned|reluctant|skeptical)|spoke\s+(?:against|in\s+favou?r|in\s+support|in\s+opposition))\b/i;
const NEGATIVE_RE = /\b(?:no|nay|against|opposed|opposing|dissent\w*|abstain\w*|abstention\w*|recus\w*|negative|minority|objected|withheld|absent)\b/i;
const POSITIVE_RE = /\b(?:voted\s+(?:yes|aye|for|in\s+favou?r|to\s+approve|to\s+adopt)|in\s+favou?r|aye|yea|affirmative|consented)\b/i;
const PROCEDURAL_RE = /^\s*(?:present|absent|also\s+present|attendance|attending|directors\s+present|guests?)\s*:|\b(?:moved|seconded|elected|appointed|reported|presented|called\s+the\s+meeting|adjourned|introduced|nominated|thanked|welcomed|attended|chaired|presided|was\s+absent|were\s+absent)\b/i;

/** Office titles identify one person: "the Treasurer voted no" is a named vote. */
const TITLE_ID = '(?:the\\s+)?(?:president|vice[\\s-]president|treasurer|secretary|chair(?:man|woman|person)?|general\\s+manager|gm|commodore|club\\s+captain)';
/** Pronouns that point at one person named earlier. */
const PRONOUN_ID = '\\b(?:he|she|him|her|his)\\b';

const MONTHS = 'January February March April May June July August September October November December Monday Tuesday Wednesday Thursday Friday Saturday Sunday';
const NOT_A_NAME = new Set((`${MONTHS} The A An All Any Each Every Both Neither Either No None Nobody Noone Everyone Everybody Someone Some Many Most Several Others Other Remaining One Two Three Four Five Six Seven Eight Nine Ten ` +
  'Member Members Director Directors Board Boards Motion Motions Regular Associate Social Life Honorary Equity Proxy Proxies Owners Officers Officer Committee Committees Club Clubs Section Sections Article Articles Bylaws Policy Policies Rules ' +
  'It He She They We I You Who Whom Those These This That There Here Upon After Before On In At By With Following When Where While If Then Also However Therefore Thus Discussion Action Note Notes Resolved Resolution Whereas Result Results ' +
  'Vote Votes Voting Voted Yes Ayes Aye Nays Nay Yea Yeas Opposed Abstaining Abstentions Abstention Abstain Abstained Recused Absent Present Quorum Moved Seconded Carried Passed Failed Unanimous Unanimously Roll Call Minutes Meeting ' +
  'Treasurer Secretary President Vice Chair Chairman Chairwoman Chairperson General Manager GM Commodore Captain Courts Court Pool Tennis Golf State California Corporations Code Version Item Items Agenda').split(/\s+/));
const NAMEWORD = "[A-Z][a-z’'\\-]+";

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Every way a roster name can appear: "Riley Chen", "Chen", "Riley", "R. Chen", "Director Chen". */
export function nameVariants(names: string[]): string[] {
  const out = new Set<string>();
  const monthsDays = new Set(MONTHS.split(' '));
  for (const raw of names ?? []) {
    const n = String(raw ?? '').replace(/\s*\(.*?\)\s*/g, ' ').replace(/\s+/g, ' ').trim();
    if (n.length < 3) continue;
    out.add(n);
    const parts = n.split(' ').filter((p) => !/^(jr|sr|ii|iii|iv)\.?$/i.test(p));
    if (parts.length >= 2) {
      const first = parts[0], last = parts[parts.length - 1];
      for (const w of [first, last]) if (w.length >= 3 && !monthsDays.has(w)) out.add(w);
      out.add(`${first[0]}. ${last}`);
    }
  }
  return [...out].sort((a, b) => b.length - a.length);
}

type Ids = { roster: RegExp | null };
const rosterRe = (names: string[]) => {
  const v = nameVariants(names);
  return v.length ? new RegExp(`(?<![A-Za-z])(?:${v.map(esc).join('|')})(?![a-z])`, 'g') : null;
};

/** Roster names found in a piece of text. */
function rosterIn(text: string, ids: Ids): string[] {
  if (!ids.roster) return [];
  ids.roster.lastIndex = 0;
  return Array.from(text.matchAll(ids.roster), (m) => m[0]);
}

/** An office title or a pronoun counts as a person only right next to a vote: "the Treasurer voted no", "opposed by the Chair", "she abstained". */
const VOTE_VERB = '(?:voted|votes\\s+(?:yes|no|against)|dissent\\w*|abstain\\w*|objected|recused|cast|opposed|was\\s+opposed|was\\s+the\\s+(?:lone|only|sole))';
const TITLE_NEAR = new RegExp(`\\b${TITLE_ID}\\s+(?:[a-z]+\\s+){0,2}${VOTE_VERB}|\\b(?:opposed|dissent\\w*|objections?|abstentions?|no\\s+votes?)\\s+(?:of|by|from)\\s+${TITLE_ID}\\b|\\b${TITLE_ID}\\s*[:(–—]\\s*(?:yes|no|aye|nay|abstain\\w*)\\b`, 'i');
const PRONOUN_NEAR = new RegExp(`${PRONOUN_ID}\\s+(?:[a-z]+\\s+){0,2}${VOTE_VERB}|\\b(?:his|her)\\s+(?:lone\\s+|sole\\s+|dissenting\\s+|no\\s+)?(?:vote|dissent|abstention|objection)\\b`, 'i');

/**
 * Names not on the roster count only right beside a vote, so a company or a place in the same sentence
 * ("voted to award the contract to Briarwood Court Surfaces") isn't mistaken for a voter.
 */
const G_NAME = `(?:(?:Mr|Mrs|Ms|Mx|Dr|Director|Directors|Trustee|Trustees)\\.?\\s+)?${NAMEWORD}(?:\\s+(?:[A-Z]\\.|${NAMEWORD})){0,2}`;
const G_LIST = `${G_NAME}(?:\\s*,\\s*(?:and\\s+)?${G_NAME}|\\s+(?:and|&)\\s+${G_NAME})*`;
const GENERIC_NEAR = [
  `(${G_LIST})\\s*,?\\s+(?:also\\s+|both\\s+|each\\s+|then\\s+)?(?:voted|dissent\\w*|abstain\\w*|objected|recused|opposed\\b|cast\\b|consented|withheld\\s+(?:his\\s+|her\\s+|their\\s+)?consent|spoke\\s+(?:against|in\\s+favou?r|in\\s+opposition|in\\s+support)|(?:was|were)\\s+(?:opposed|against|the\\s+(?:lone|only|sole)))`,
  `(?:[Oo]pposed|[Dd]issent\\w*|[Oo]bjections?|[Aa]bstentions?|voted\\s+against|voting\\s+(?:no|against|yes)|no\\s+votes?)\\s+(?:of|by|from)\\s+(${G_LIST})`,
  `\\b(?:[Ww]ith|[Ii]ncluding|but|and)\\s+(${G_LIST})\\s+(?:opposed|dissenting|abstaining|voting|recused|recusing|objecting|against|in\\s+the\\s+minority)`,
  `\\b(?:[Ee]xcept(?:\\s+for)?|[Ss]ave(?:\\s+for)?|[Bb]ut\\s+for|[Oo]ther\\s+than)\\s+(${G_LIST})`,
  `\\b(?:[Yy]es|YES|[Nn]o|NO|[Aa]yes?|AYES?|[Nn]ays?|NAYS?|[Yy]eas?|[Ff]or|[Aa]gainst|[Oo]pposed|[Aa]bstain\\w*|[Aa]bstentions?|[Ii]n\\s+[Ff]avou?r|[Rr]ecus\\w*|[Vv]oting\\s+(?:yes|no|for|against))\\s*[:–—]\\s*(${G_LIST})`,
  `(${G_LIST})\\s*(?:[:(|–—]|\\s-\\s)\\s*(?:yes|no|aye|nay|yea|y|n|abstain\\w*|recus\\w*)\\b`,
].map((p) => new RegExp(p, 'g'));
function genericVoters(s: string): string[] {
  const out: string[] = [];
  for (const re of GENERIC_NEAR) {
    re.lastIndex = 0;
    for (const m of s.matchAll(re)) {
      const words = (m[1] ?? '').split(/\s*(?:,|\band\b|&)\s*|\s+/).filter((w) => w && /^[A-Z]/.test(w) && !NOT_A_NAME.has(w.replace(/[’'].*$/, '').replace(/\.$/, '')) && !/^(?:Mr|Mrs|Ms|Mx|Dr)\.?$/.test(w));
      if (words.length) out.push(...words);
    }
  }
  return out;
}
const hasIdentity = (s: string, ids: Ids) => rosterIn(s, ids).length > 0 || genericVoters(s).length > 0 || TITLE_NEAR.test(s) || PRONOUN_NEAR.test(s);

/** Split one line into sentences without breaking on "Mr.", "Dr.", "J. Smith", "No. 3", "v." */
function splitSentences(line: string): string[] {
  const protectedLine = line.replace(/\b(Mr|Mrs|Ms|Mx|Dr|St|Jr|Sr|No|vs|v|e\.g|i\.e|Inc|Co|Corp|approx|Sec|Art)\./g, '$1\u0000').replace(/\b([A-Z])\.(?=\s+[A-Z])/g, '$1\u0000');
  return protectedLine.split(/(?<=[.!?]["”’)]?)\s+(?=["“(\[]?[A-Z0-9])/).map((x) => x.replace(/\u0000/g, '.'));
}

const withoutTallies = (s: string) => s.replace(TALLY_RE, ' ');
const tallyOf = (s: string) => {
  TALLY_RE.lastIndex = 0;
  const t = s.match(TALLY_RE);
  return t ? t.map((x) => x.trim()).filter((x, i, a) => a.indexOf(x) === i).join(', ') : '';
};

/** Does this sentence say how an identifiable person voted? */
function revealsVote(s: string, ids: Ids): boolean {
  const core = withoutTallies(s);
  return VOTE_RE.test(core) && hasIdentity(core, ids);
}

/** People in a vote sentence whose clause isn't plainly a yes: treated as possible dissenters. */
function dissentersIn(s: string, ids: Ids): string[] {
  const out: string[] = [];
  for (const clause of s.split(/;|,(?=\s*(?:with|while|and\s+(?:director\s+)?[A-Z][a-z]+\s+(?:voted|dissent|abstain|object)))|\bwhile\b|\bbut\b|\bexcept\b/)) {
    if (!NEGATIVE_RE.test(withoutTallies(clause)) || POSITIVE_RE.test(clause)) continue;
    out.push(...rosterIn(clause, ids), ...genericVoters(clause));
  }
  if (/\bexcept\b/i.test(s)) { const after = s.split(/\bexcept\b/i).slice(1).join(' '); out.push(...rosterIn(after, ids), ...genericVoters(`except ${after}`)); }
  return out;
}

function marker(sentence: string): string {
  const t = tallyOf(sentence);
  const o = OUTCOME_RE.exec(sentence)?.[1];
  const head = sentence.includes(':') ? sentence.slice(0, sentence.indexOf(':')).trim() : '';
  const keepHead = head && head.split(/\s+/).length >= 3 && !/[A-Z][a-z]/.test(head.replace(/^\W*[A-Z][a-z]+/, '')) && !VOTE_RE.test(withoutTallies(head).replace(/\broll[\s-]call\s+vote\b|\bvote\s+was\s+taken\b/gi, '')) ? `${head.replace(/[.,;]+$/, '')}. ` : '';
  const result = t ? `Result: ${o ? `${o.replace(/^was\s+/i, '')}, ` : ''}${t}. ` : '';
  return `${keepHead}[${result}${VOTES_REDACTED}.]`;
}

/**
 * The AI-safe version of a text: named voting choices, roll calls, identifiable dissent or abstention
 * and a named voter's stated reasons removed; tallies kept. `people` is the club roster (any format of
 * name); generic patterns catch names not on it and office titles ("the Treasurer voted no").
 */
export function aiSafeText(text: string | null | undefined, people: string[] = []): string {
  const src = String(text ?? '');
  if (!src.trim()) return src;
  const ids: Ids = { roster: rosterRe(people) };
  const lines = src.split(/(\r?\n)/);
  // Pass 1: sentences that pair a person with a vote.
  const voters = new Set<string>();
  const dissenters = new Set<string>();
  const pass1 = lines.map((line) => {
    if (/^\r?\n$/.test(line) || !line.trim()) return line;
    return splitSentences(line).map((s) => {
      if (!revealsVote(s, ids)) return s;
      for (const n of [...rosterIn(s, ids), ...genericVoters(s)]) voters.add(n);
      for (const n of dissentersIn(s, ids)) dissenters.add(n);
      return marker(s);
    }).join(' ');
  });
  // Pass 2: a voter's stated position or reasons ("Riley Chen preferred closing after Labor Day"),
  // and anything said about a possible dissenter outside attendance and procedure.
  const named = (s: string, set: Set<string>) => [...set].some((n) => new RegExp(`(?<![A-Za-z])${esc(n)}(?![a-z])`).test(s));
  const pass2 = pass1.map((line) => {
    if (/^\r?\n$/.test(line) || !line.trim()) return line;
    return splitSentences(line).map((s) => {
      if (s.includes(VOTES_REDACTED)) return s;
      const ppl = rosterIn(s, ids).length > 0 || named(s, voters);
      if (ppl && OPINION_RE.test(s) && (named(s, voters) || named(s, dissenters) || VOTE_RE.test(withoutTallies(s)) || /\b(motion|proposal|resolution|vote)\b/i.test(s))) return `[${VOTES_REDACTED}.]`;
      if (dissenters.size && named(s, dissenters) && !PROCEDURAL_RE.test(s)) return `[${VOTES_REDACTED}.]`;
      return s;
    }).join(' ');
  });
  // One marker for a run of redacted sentences or lines.
  const m = esc(`[${VOTES_REDACTED}.]`);
  return pass2.join('')
    .replace(new RegExp(`(?:${m})(?:[ \\t]*(?:${m}))+`, 'g'), `[${VOTES_REDACTED}.]`)
    .replace(new RegExp(`(\\[${esc(VOTES_REDACTED)}\\.\\])(?:\\r?\\n(?:\\s*[-*•]\\s*)?\\[${esc(VOTES_REDACTED)}\\.\\])+`, 'g'), '$1');
}

/** A decision with every free-text field AI-safe (resolution, rationale, the minutes excerpt, title). */
export function aiSafeDecision<T extends { title?: string; resolution?: string; rationale?: string | null; source_excerpt?: string | null }>(d: T, people: string[]): T {
  return {
    ...d,
    ...(d.title != null ? { title: aiSafeText(d.title, people) } : {}),
    ...(d.resolution != null ? { resolution: aiSafeText(d.resolution, people) } : {}),
    ...(d.rationale != null ? { rationale: aiSafeText(d.rationale, people) } : {}),
    ...(d.source_excerpt != null ? { source_excerpt: aiSafeText(d.source_excerpt, people) } : {}),
  };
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

/**
 * Words that appear in almost any board record or any sum ("member", "days", "after", "total"): they
 * can add to a match but never make one on their own. Compared as 6-letter stems, like the terms.
 */
const GENERIC_STEMS = new Set('member board direct days day after before under notice writte respon matter rules regula decisi vote votes approv club date month year years total much many each per plus minus times divide percen cost costs amount dollar paid pay pays left remain split share fracti half third quarte number count sum'.split(' ').map((w) => w.slice(0, 6)));

/**
 * A self-contained calculation: every figure it needs is in the question ("What is 8 of 10 as a
 * percentage?", "$270,000 minus $121,200?"). Nothing in the club's records, restricted or not, bears on it.
 */
export function selfContainedArithmetic(q: string): boolean {
  const nums = q.match(/\d[\d,]*(?:\.\d+)?/g) ?? [];
  if (nums.length < 2) return false;
  const math = /[+\-−×*÷/=%]|\b(?:plus|minus|times|multipl\w*|divid\w*|sum|total|add(?:ed)?|subtract\w*|percent(?:age)?|average|difference|how much is|what is|what's|calculate|compute|left over|remain\w*)\b/i;
  if (!math.test(q)) return false;
  // Whatever is left after the numbers and the generic words must be (almost) nothing.
  const subject = terms(q).filter((w) => !/^\d/.test(w) && !GENERIC_STEMS.has(w.slice(0, 6)));
  return subject.length <= 1;
}

/**
 * The question lines up with a restricted record (used only for people allowed to view those records).
 * Round 7: the note appears only when a restricted record actually matched. Numbers never count toward
 * a match ("30 days" is not a match for a 30-day suspension), generic words count only alongside a
 * subject word, and a self-contained calculation never gets the note.
 */
export function touchesRestricted(q: string, restricted: DecisionRow[]): boolean {
  if (selfContainedArithmetic(q)) return false;
  // Loose on stems ("suspend" finds "suspension"), strict on what counts as a subject.
  const ts = terms(q).filter((w) => !/^\d/.test(w)).map((w) => w.slice(0, 6));
  const subject = ts.filter((w) => !GENERIC_STEMS.has(w));
  if (!subject.length) return false;
  return restricted.some((d) => {
    if (!d.restricted) return false;
    const text = `${d.title} ${d.resolution} ${(d.tags ?? []).join(' ')}`;
    return score(text, subject) >= 1 && score(text, ts) >= 2;
  });
}

export const RESTRICTED_REPLY = {
  headline: 'I can’t discuss that here.',
  why: 'It’s part of the board’s restricted records, such as executive session. Boardroom’s AI and personal AI connectors never read or discuss those records.',
  next_step: 'If your role allows it, read the record yourself in Boardroom, or ask the secretary.',
};
export const RESTRICTED_NOTICE = 'Some of the board’s records on this topic are restricted (executive session). The AI didn’t read them, so this answer leaves them out. If your role allows it, you can read them yourself in Boardroom.';

/* ---------------- one place that decides what an AI may retrieve ---------------- */

export type Snapshot = { decisions: DecisionRow[]; minutes: MinutesRow[]; meeting?: (MeetingRow & { agenda?: AgendaRow[] }) | null; motions?: MotionRow[]; /** The club roster's names, for aiSafeText. */ people?: string[] };
export type Retrieved = { blocked: boolean; notice: boolean; decisions: DecisionRow[]; minutes: MinutesRow[]; agenda: AgendaRow[]; motions: MotionRow[]; finance: boolean };

/**
 * What an AI gets for one question. Filtering happens first; ranking only ever sees allowed rows.
 * `notice` is true only for a person who may view restricted records themselves, so nobody else
 * learns from the AI that such a record exists.
 */
export function retrieveForAi(snap: Snapshot, v: AiViewer, q: string, limits: { decisions?: number; minutes?: number } = {}): Retrieved {
  const none: Retrieved = { blocked: true, notice: false, decisions: [], minutes: [], agenda: [], motions: [], finance: false };
  if (!channelOpen(v) || asksAboutRestricted(q)) return none;
  // Text fields are made AI-safe (no named votes) before ranking, so nothing downstream sees the original.
  const people = snap.people ?? [];
  const decisions = rankDecisions(snap.decisions.filter((d) => decisionForAi(d, v)).map((d) => aiSafeDecision(d, people)), q, limits.decisions ?? 12);
  const minutes = rankMinutes(snap.minutes.filter((m) => minutesForAi(m, v)).map((m) => ({ ...m, body: aiSafeText(redactForAi(m.body), people) })), q, limits.minutes ?? 4);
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

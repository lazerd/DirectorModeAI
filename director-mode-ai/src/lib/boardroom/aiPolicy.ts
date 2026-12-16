/**
 * Club AI permissions (12/12/26, security build). Pure functions only: no database, no server-only,
 * so the MCP connector, Ask, imports, the settings screen and the unit tests share one rule set.
 *
 * Stored per board in br_orgs.settings.ai_permissions:
 *   { mode, personal: { bylaws, decisions, minutes, agendas, fin_summaries, fin_detailed }, updated_at, updated_by }
 *
 * mode:
 *   records_only           No AI processing at all: Ask, Classify, AI drafting and AI-read imports are off,
 *                          and personal assistants can't connect.
 *   boardroom_ai           Boardroom's built-in AI (Anthropic's commercial API). Personal assistants can't connect.
 *   boardroom_ai_personal  Built-in AI plus directors' own ChatGPT or Claude, limited to the categories switched on.
 *
 * Personal-assistant connections start OFF for real clubs and ON for the sample club. Some records are never
 * available to any AI whatever the setting (NEVER_SHARED): that is enforced in boundary.ts before retrieval,
 * and this file adds nothing that could turn it back on.
 */

export type AiMode = 'records_only' | 'boardroom_ai' | 'boardroom_ai_personal';
export type PersonalCategory = 'bylaws' | 'decisions' | 'minutes' | 'agendas' | 'fin_summaries' | 'fin_detailed';
export type AiPolicy = { mode: AiMode; personal: Record<PersonalCategory, boolean>; explicit: boolean; updated_at?: string | null; updated_by?: string | null };

export const AI_MODES: { key: AiMode; title: string; detail: string }[] = [
  { key: 'records_only', title: 'Records only', detail: 'Documents, meetings, motions and voting with no AI processing. Ask the Club, AI drafting, AI classification and AI-read imports are turned off, and personal assistants can’t connect.' },
  { key: 'boardroom_ai', title: 'Boardroom AI', detail: 'Ask the Club and Boardroom’s drafting tools, which send the relevant text to Anthropic’s Claude API. Directors’ personal ChatGPT or Claude accounts can’t connect.' },
  { key: 'boardroom_ai_personal', title: 'Boardroom AI + personal assistants', detail: 'Everything above, plus directors may connect their own ChatGPT or Claude, limited to the kinds of records switched on below.' },
];

export const PERSONAL_CATEGORIES: { key: PersonalCategory; title: string; detail: string }[] = [
  { key: 'bylaws', title: 'Bylaws and approved rules', detail: 'Governing documents in force, the verified voting and approval rules, and approval checks built on them.' },
  { key: 'decisions', title: 'Approved decisions', detail: 'The decision log (approved entries only), with vote counts but never individual votes.' },
  { key: 'minutes', title: 'Approved minutes', detail: 'Board-approved minutes, with executive-session passages and named votes taken out.' },
  { key: 'agendas', title: 'Agendas and current board business', detail: 'The next meeting’s open-session agenda, open votes (counts only), assignments, the strategic plan and board-packet papers.' },
  { key: 'fin_summaries', title: 'Approved financial summaries', detail: 'The treasurer-approved Treasurer’s Brief, the capital plan and reserves, the uploaded reserve study, project modeling and peer benchmarks. Only for people whose role can see financials.' },
  { key: 'fin_detailed', title: 'Detailed financial statements', detail: 'Line-by-line income statement and balance sheet from approved periods. Only for people whose role can see financials.' },
];

/**
 * Never available to any AI, whatever the setting or the person’s role. Shown on the settings screen, not
 * toggleable. Each note says exactly how it is kept out (boundary.ts, preflight.ts), no more.
 */
export const NEVER_SHARED: { what: string; how: string }[] = [
  { what: 'Executive-session records', how: 'Records, agenda items, motions, decisions and papers marked executive session are filtered out before anything is retrieved for an AI.' },
  { what: 'Member discipline', how: 'A motion Boardroom recognizes as disciplining a member (for example from its wording, or because member discipline is chosen as the kind of action) is locked to executive session and filtered out with it. Mark any other confidential matter executive session yourself.' },
  { what: 'Individual voting choices', how: 'Only vote counts reach an AI. Named votes are taken out of minutes and decision text.' },
  { what: 'Draft minutes', how: 'Only board-approved minutes are ever retrieved.' },
  { what: 'Unapproved financials', how: 'Only treasurer-approved periods and briefs are retrieved.' },
  { what: 'Individual salaries', how: 'Boardroom has no salary records. Keep pay discussions in executive session so they stay out.' },
  { what: 'Anything marked “Keep out of AI”', how: 'Any document, set of minutes, decision, agenda item, motion, board paper or reference file can be kept out of AI by the people who can edit it. It is filtered out before anything is retrieved for an AI, and a file uploaded with that box ticked is read without AI. An AI may be told a board paper is attached, never its name or contents. Voting and approval rules pulled from a document before it was marked stay in use until the secretary replaces them.' },
  { what: 'Casting a vote', how: 'Assistants are read-only. A person votes on the Boardroom website.' },
];

/** Plain caution shown beside the never-shared list: the filters work on how records are marked, not on what people type. */
export const FREE_TEXT_CAUTION = 'These protections follow how records are marked. Confidential details typed into an ordinary (open-session) document, agenda item or note can’t be recognized automatically, so mark sensitive matters executive session, or mark the record “Keep out of AI”, before entering them.';

const ALL_OFF: Record<PersonalCategory, boolean> = { bylaws: false, decisions: false, minutes: false, agendas: false, fin_summaries: false, fin_detailed: false };
/** What a club gets when it first turns personal assistants on: governance records yes, financials no. */
export const DEFAULT_PERSONAL: Record<PersonalCategory, boolean> = { bylaws: true, decisions: true, minutes: true, agendas: true, fin_summaries: false, fin_detailed: false };
const SAMPLE_PERSONAL: Record<PersonalCategory, boolean> = { bylaws: true, decisions: true, minutes: true, agendas: true, fin_summaries: true, fin_detailed: false };

type OrgLike = { is_demo?: boolean | null; settings?: Record<string, any> | null };

const isMode = (v: unknown): v is AiMode => v === 'records_only' || v === 'boardroom_ai' || v === 'boardroom_ai_personal';

/** The club's AI permissions, from its stored setting, the older one-choice connector setting, or the defaults. */
export function aiPolicy(org: OrgLike): AiPolicy {
  const raw = org.settings?.ai_permissions;
  if (raw && typeof raw === 'object' && isMode(raw.mode)) {
    const p = raw.personal && typeof raw.personal === 'object' ? raw.personal : {};
    const personal = Object.fromEntries((Object.keys(ALL_OFF) as PersonalCategory[]).map((k) => [k, p[k] === true])) as Record<PersonalCategory, boolean>;
    return { mode: raw.mode, personal, explicit: true, updated_at: raw.updated_at ?? null, updated_by: raw.updated_by ?? null };
  }
  // A club that already chose under the older single setting keeps what it chose.
  const legacy = org.settings?.ai_connector;
  if (legacy === 'boardroom_only') return { mode: 'boardroom_ai', personal: { ...DEFAULT_PERSONAL }, explicit: true };
  if (legacy === 'governance') return { mode: 'boardroom_ai_personal', personal: { ...DEFAULT_PERSONAL }, explicit: true };
  if (legacy === 'governance_finance') return { mode: 'boardroom_ai_personal', personal: { ...DEFAULT_PERSONAL, fin_summaries: true, fin_detailed: true }, explicit: true };
  // Defaults: the sample club shows personal assistants working. A real club starts with NO AI at all ("Records only",
  // 12/15/26): nothing goes to an AI until the club turns it on in Security & Access.
  return org.is_demo ? { mode: 'boardroom_ai_personal', personal: { ...SAMPLE_PERSONAL }, explicit: false } : { mode: 'records_only', personal: { ...DEFAULT_PERSONAL }, explicit: false };
}

/** May Boardroom's own AI run for this club (Ask, Classify, drafting, AI-read imports)? */
export const builtInAiAllowed = (org: OrgLike) => aiPolicy(org).mode !== 'records_only';

export const RECORDS_ONLY_MESSAGE = 'Your club has chosen “Records only”, so Boardroom’s AI is turned off and nothing is sent to an AI provider. You can still read, record and vote on everything. The president, secretary or GM can change this under Security & Access.';

/** A "Keep out of AI" box value from a form or JSON body (boardroom_023). */
export const keepOutTicked = (v: unknown) => v === true || ['1', 'true', 'on'].includes(String(v ?? '').toLowerCase());

/** May AI read a file at upload? Never on Records only, never when the uploader ticked "Keep out of AI". */
export const uploadAiAllowed = (org: OrgLike, keepOut: unknown) => builtInAiAllowed(org) && !keepOutTicked(keepOut);

/** null when allowed, otherwise the plain message to show. */
export const builtInAiBlockedMessage = (org: OrgLike): string | null => (builtInAiAllowed(org) ? null : RECORDS_ONLY_MESSAGE);

/** May a personal assistant connect at all? */
export const personalAllowed = (org: OrgLike) => aiPolicy(org).mode === 'boardroom_ai_personal';

/** Is this category open to personal assistants for this club? */
export const personalCategoryAllowed = (org: OrgLike, c: PersonalCategory) => { const p = aiPolicy(org); return p.mode === 'boardroom_ai_personal' && p.personal[c]; };

/**
 * The older three-way connector setting boundary.ts reasons with (retrieval, financeForAi). Derived from the
 * policy so every existing check follows the club's new choice.
 */
export function legacyConnectorMode(org: OrgLike): 'boardroom_only' | 'governance' | 'governance_finance' {
  const p = aiPolicy(org);
  if (p.mode !== 'boardroom_ai_personal') return 'boardroom_only';
  return p.personal.fin_summaries || p.personal.fin_detailed ? 'governance_finance' : 'governance';
}

/* ---------------- the connector (MCP) ---------------- */

/** Which category each connector tool reads. get_context reads only the person's own seat. */
export const TOOL_CATEGORY: Record<string, PersonalCategory | null> = {
  get_context: null,
  ask_the_club: null, // mixed: filtered record by record (filterConnectorRecords)
  search_rules: 'bylaws', get_section: 'bylaws', list_sections: 'bylaws', check_authority: 'bylaws',
  search_decisions: 'decisions', get_decision: 'decisions',
  search_minutes: 'minutes',
  get_meeting: 'agendas', list_open_votes: 'agendas', list_my_actions: 'agendas', list_objectives: 'agendas',
  get_brief: 'fin_summaries', get_capital_plan: 'fin_summaries', model_project: 'fin_summaries', get_benchmarks: 'fin_summaries',
};

const CAT_TITLE = Object.fromEntries(PERSONAL_CATEGORIES.map((c) => [c.key, c.title])) as Record<PersonalCategory, string>;

/**
 * The connector's gate, checked server-side on every tool call. Returns null when allowed, or the message the
 * assistant gets. An unknown tool is refused (fail closed).
 */
export function connectorGate(org: OrgLike & { name?: string }, tool: string): string | null {
  const club = org.name ?? 'This club';
  const p = aiPolicy(org);
  if (p.mode === 'records_only') return `${club} has chosen “Records only”: no AI, including personal assistants, may read its board records. Use the Boardroom website.`;
  if (p.mode !== 'boardroom_ai_personal') return `${club} keeps its board records inside Boardroom: personal AI assistants are turned off for this club. Use Ask the Club on the Boardroom website instead.`;
  if (!(tool in TOOL_CATEGORY)) return 'That tool isn’t available.';
  const c = TOOL_CATEGORY[tool];
  if (c && !p.personal[c]) return `${club} doesn’t share “${CAT_TITLE[c]}” with personal AI assistants. It’s available on the Boardroom website.`;
  return null;
}

/** The category of one record returned by ask_the_club (recordsForConnector kinds and labels). */
export function recordCategory(r: { kind: string; title?: string }): PersonalCategory | 'statute' {
  switch (r.kind) {
    case 'governing document': return 'bylaws';
    case 'state law (maintained summary)': return 'statute';
    case 'decision': return 'decisions';
    case 'approved minutes': return 'minutes';
    case 'current board business': return (r.title ?? '').startsWith('Borrowing check') ? 'bylaws' : 'agendas';
    case 'board packet': return 'agendas';
    case 'approved financial summary': return /^(Income statement|Balance sheet)\b/.test(r.title ?? '') ? 'fin_detailed' : 'fin_summaries';
    case 'reserve study (uploaded report)': return 'fin_summaries'; // the outside reserve study, read with the capital plan
    default: return 'fin_detailed'; // anything unrecognized is treated as the most sensitive category (fail closed)
  }
}

/** Keep only the records this club lets personal assistants read. State-law summaries are public law, always allowed when connected. */
export function filterConnectorRecords<R extends { kind: string; title?: string }>(org: OrgLike, records: R[]): { records: R[]; withheld: number } {
  const p = aiPolicy(org);
  if (p.mode !== 'boardroom_ai_personal') return { records: [], withheld: records.length };
  const kept = records.filter((r) => { const c = recordCategory(r); return c === 'statute' || p.personal[c]; });
  return { records: kept, withheld: records.length - kept.length };
}

/* ---------------- saving ---------------- */

/** Clean what the settings screen sends. Throws on anything that isn't one of the choices. */
export function cleanPolicyInput(b: { mode?: unknown; personal?: unknown }): { mode: AiMode; personal: Record<PersonalCategory, boolean> } {
  if (!isMode(b.mode)) throw new Error('Pick one of the three options.');
  const src = b.personal && typeof b.personal === 'object' ? (b.personal as Record<string, unknown>) : {};
  const personal = Object.fromEntries((Object.keys(ALL_OFF) as PersonalCategory[]).map((k) => [k, src[k] === true])) as Record<PersonalCategory, boolean>;
  return { mode: b.mode, personal };
}

/**
 * What personal assistants may read of the club's financials, worded exactly (review 9): "Allowed" for summaries
 * alone overstated it. Both categories are also limited to people whose role can see financials.
 */
export function financialAccessLabel(p: AiPolicy): string {
  if (p.mode !== 'boardroom_ai_personal') return 'Off (personal assistants are off)';
  const sum = p.personal.fin_summaries, det = p.personal.fin_detailed;
  if (sum && det) return 'Financial summaries and detailed statements allowed';
  if (sum) return 'Financial summaries allowed; detailed statements off';
  if (det) return 'Detailed statements allowed; financial summaries off';
  return 'Off';
}

/**
 * What a director's own assistant may read here, for the Home card (review 9): the club's switched-on categories,
 * financial ones only when this person's role can see financials. Empty when personal assistants are off.
 */
export function personalReadsFor(p: AiPolicy, canFinance: boolean): string[] {
  if (p.mode !== 'boardroom_ai_personal') return [];
  const short: Record<PersonalCategory, string> = { bylaws: 'bylaws and rules', decisions: 'approved decisions', minutes: 'approved minutes', agendas: 'agendas and current business', fin_summaries: 'approved financial summaries', fin_detailed: 'detailed financial statements' };
  return PERSONAL_CATEGORIES.filter((c) => p.personal[c.key] && (canFinance || !c.key.startsWith('fin_'))).map((c) => short[c.key]);
}

/** A one-line summary for the Security & Access screen. */
export function describePolicy(p: AiPolicy): string {
  if (p.mode === 'records_only') return 'Records only: no AI processing';
  if (p.mode === 'boardroom_ai') return 'Boardroom AI on; personal assistants off';
  const on = PERSONAL_CATEGORIES.filter((c) => p.personal[c.key]).map((c) => c.title.toLowerCase());
  return `Boardroom AI on; personal assistants may read ${on.length ? on.join(', ') : 'nothing yet'}`;
}

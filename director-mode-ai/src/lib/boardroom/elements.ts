/**
 * Material elements of a motion: the facts that change WHO DECIDES, whatever the motion's kind or
 * wording. "Approve resurfacing for $121,200 and levy a $337 assessment" is a contract AND an
 * assessment, and the assessment needs the members; "add Weekday Members, each with one vote" creates
 * a membership class whether or not the words "new class" appear.
 *
 * Each element is a structured, confirmable fact on the motion:
 *  - the kind of action the proposer picked implies its own element (an assessment motion is an assessment);
 *  - deterministic detection from the wording SUGGESTS elements (broad patterns, not exact phrases);
 *  - the AI classifier may suggest more;
 *  - the proposer confirms each suggestion (yes or no).
 * Authority (preflight.ts) is computed from every element that is confirmed or still suggested, the most
 * restrictive winning, so pressing "Classify with AI" never changes the answer for wording the patterns
 * already catch, and nothing shows "Authority clear" while a suggestion is unconfirmed.
 *
 * A "no" is tied to the wording it rejected: if the wording changes so that different phrases now
 * suggest the element, the "no" lapses and the proposer is asked again. A "yes" always stands.
 *
 * Pure: no database, no AI. Preflight, the propose form, the motion page and the tests share it.
 */

export const ELEMENT_KEYS = [
  'new_membership_class', 'member_voting_rights', 'membership_count', 'bylaw_change',
  'assessment', 'borrowing', 'real_property', 'dues_increase', 'director_interest',
] as const;
export type ElementKey = (typeof ELEMENT_KEYS)[number];

export type ElementDef = {
  key: ElementKey;
  /** The question the proposer answers. */
  question: string;
  /** Short noun phrase for lists: "a member assessment". */
  label: string;
  /** The kind of action (preflight category) whose rules apply when this element is present. */
  implies: string | null;
};

export const ELEMENTS: ElementDef[] = [
  { key: 'new_membership_class', question: 'Does this create or change a class of membership?', label: 'a new or changed membership class', implies: 'bylaw_amendment' },
  { key: 'member_voting_rights', question: 'Does it change members’ voting rights (or their transfer, redemption or dissolution rights)?', label: 'a change to members’ voting rights', implies: null },
  { key: 'membership_count', question: 'Does it change how many memberships the club may have, or reclassify or cancel memberships?', label: 'a change to the number or classification of memberships', implies: null },
  { key: 'bylaw_change', question: 'Does it amend the bylaws?', label: 'a bylaw amendment', implies: 'bylaw_amendment' },
  { key: 'assessment', question: 'Does it charge members an assessment (any charge other than dues and fees for services)?', label: 'a member assessment', implies: 'assessment' },
  { key: 'borrowing', question: 'Does the club borrow money (a loan, line of credit or other financing)?', label: 'borrowing', implies: 'borrowing' },
  { key: 'real_property', question: 'Does it sell, mortgage, lease long-term or otherwise encumber club property?', label: 'selling or encumbering club property', implies: 'real_property' },
  { key: 'dues_increase', question: 'Does it change annual dues?', label: 'a dues change', implies: 'dues_change' },
  { key: 'director_interest', question: 'Does a director, or a director’s family or business, have a financial interest in it?', label: 'a director’s financial interest', implies: 'self_dealing' },
];
export const ELEMENT: Record<ElementKey, ElementDef> = Object.fromEntries(ELEMENTS.map((e) => [e.key, e])) as Record<ElementKey, ElementDef>;
export const isElementKey = (k: unknown): k is ElementKey => typeof k === 'string' && (ELEMENT_KEYS as readonly string[]).includes(k);

/** The element the proposer's chosen kind of action already is. */
const CATEGORY_ELEMENT: Record<string, ElementKey> = {
  bylaw_amendment: 'bylaw_change', assessment: 'assessment', borrowing: 'borrowing', real_property: 'real_property',
  dues_change: 'dues_increase', self_dealing: 'director_interest',
};
export const categoryElement = (category: string | null | undefined): ElementKey | null => CATEGORY_ELEMENT[String(category ?? '')] ?? null;

/* ---------------- detection ---------------- */

/** A pattern, optionally skipped when the sentence it matched in also matches `unless` (or lacks `needs`). */
type P = { re: RegExp; unless?: RegExp; needs?: RegExp; textNeeds?: RegExp };

const MEMBERISH = /\b(members?|memberships?|households?|families|family|accounts?)\b/i;
const NEW_WORD = /\b(new|another|additional|second|separate|creat\w*|add\w*|establish\w*|authoriz\w*|introduc\w*|launch\w*|offer\w*)\b/i;
const NEGATED_ASSESSMENT = /\b(no|without(\s+an?)?|not\s+(?:require|need|levy|impose)\w*(\s+an?)?|avoid\w*(\s+an?)?|instead of(\s+an?)?|rather than(\s+an?)?)\s+(special\s+)?(assess\w*|lev(y|ies|ying)|special charge)/i;
const PUT_TO_MEMBERS = /\b(put|submit\w*|send\w*|refer\w*|recommend\w*|ballot|members[’']? vote on)\b/i;

const PATTERNS: Record<ElementKey, P[]> = {
  new_membership_class: [
    { re: /\b(new|another|additional|second|separate|creat\w*|add\w*|establish\w*|authoriz\w*|introduc\w*|launch\w*|offer\w*)\b[^.?!]{0,60}\b(class|classes|category|categories|tier|tiers|type|types|kind|level)\b[^.?!]{0,40}\bmember/i },
    { re: /\b(class|category|tier|type|kind|level)\s+of\s+(membership|members?)\b/i, needs: NEW_WORD },
    { re: /\bmember(ship)?s?\s+(class|classes|category|categories|tier|tiers|type|types|level|levels)\b/i, needs: NEW_WORD },
    { re: /\bnon-?voting\b[^.?!]{0,40}\bmember/i, needs: NEW_WORD },
    // "add Weekday Members", "create a Junior Membership": a named group of members, capitalized as a class.
    { re: /\b(?:[Aa]dd(?:s|ed|ing)?|[Cc]reat(?:e|es|ed|ing)|[Ee]stablish(?:es|ed|ing)?|[Ii]ntroduc(?:e|es|ed|ing)|[Oo]ffer(?:s|ed|ing)?|[Ll]aunch(?:es|ed|ing)?|[Aa]uthoriz(?:e|es|ed|ing)|[Nn]ew)\s+(?:a\s+|an\s+|the\s+)?(?:new\s+)?(?!Regular\b)(?:[A-Z][\w’'-]+\s+){1,3}(?:Members|Memberships|Member|Membership)\b/,
      unless: /\b(admit\w*|admission|applicants?|wait(ing)?[- ]?list)\b/i,
      textNeeds: /\b(vote|votes|voting|elect\w*|category|class|tier|privileges|rights|dues|initiation|household|equity)\b/i },
    // "Corporate Members may join, with one vote per company": a named group given membership.
    { re: /\b(?!Regular\b)(?:[A-Z][\w’'-]+\s+){1,3}(?:Members|Memberships)\s+(?:may|will|shall|can|would)\s+(?:join|vote|be admitted|be offered|hold|elect)\b/,
      unless: /\b(admit\w*|admission|applicants?|wait(ing)?[- ]?list)\b/i,
      textNeeds: /\b(vote|votes|voting|elect\w*|category|class|tier|privileges|rights|dues|initiation|household|equity|join)\b/i },
    // "Each household in this category will have one vote": a class talked about as a class.
    { re: /\b(this|that|the new|a new|each such|the proposed)\s+(class|category|tier)\b/i, textNeeds: MEMBERISH },
  ],
  member_voting_rights: [
    { re: /\b(voting rights?|voting power|right to vote|vote by proxy|proxy voting|cumulative voting|votes? per (membership|member|household))\b/i },
    { re: /\b(?:will|shall|would|to|may|each)\s+(?:each\s+)?(?:have|carry|get|receive|hold|be given|be entitled to|be granted)\s+(?:one|a|an|two|three|\d+|half a|no|full)\s+votes?\b/i },
    { re: /\b(?:has|have|carries|carry|gets|holds)\s+(?:one|a|an|two|three|\d+|half a|no|full)\s+votes?\b/i, needs: MEMBERISH },
    { re: /\b(?:one|two|three|\d+|a|half a)\s+votes?\s+(?:per|for each|each)\b/i, needs: MEMBERISH },
    { re: /\bmay\s+(?:also\s+)?(?:vote\b|elect(?:\s+the)?\s+directors|stand for election|serve as directors?)/i, needs: MEMBERISH },
    { re: /\b(remov|eliminat|reduc|limit|restrict|chang|end|suspend|strip|deny|denie|withdraw|take away|takes away|grant|extend|give|gives)\w*\b[^.]{0,40}\b(vote|votes|voting)\b/i, needs: MEMBERISH, unless: PUT_TO_MEMBERS },
    { re: /\b(dissolution|redemption)\b/i, needs: MEMBERISH },
    { re: /\btransfer\w*\s+(?:of\s+)?(?:a\s+|their\s+)?memberships?\b|\bmemberships?\s+(?:may|can|shall)\s+(?:not\s+)?be\s+(?:sold|transferred|assigned)/i },
  ],
  membership_count: [
    { re: /\b(?:number of|cap on|limit on|maximum(?: number of)?|ceiling on)\s+(?:regular\s+|equity\s+|associate\s+|\w+\s+)?(?:members|memberships)\b/i },
    { re: /\bmembership\s+(?:cap|limit|ceiling|roster size)\b/i },
    { re: /\b(?:increas|rais|reduc|lower|expand|cap|limit)\w*\b[^.]{0,40}\b(?:to|from|at)\s+\d[\d,]*\s+(?:\w+\s+)?memberships?\b/i },
    { re: /\breclassif\w*\b/i },
    { re: /\b(?:convert|exchang|cancel)\w*\s+(?:the\s+|all\s+|existing\s+)?(?:\w+\s+)?memberships?\b/i },
  ],
  bylaw_change: [
    { re: /\bby-?laws?\b/i, needs: /\b(amend\w*|chang\w*|adopt\w*|repeal\w*|revis\w*|rewrit\w*|add\w*|modif\w*|delet\w*|insert\w*|replac\w*)\b/i },
    { re: /\b(?:amend|revise|repeal|replace|delete|rewrite|modify|add\s+(?:a\s+)?new)\w*\s+(?:the\s+)?(?:article|section|§)\s*[\dIVXLC]+/i },
    { re: /\b(?:article|section|§)\s*[\dIVXLC]+(?:\.\d+)*\b[^.]{0,30}\b(?:is|be|shall be)\s+(?:amended|revised|repealed|replaced|deleted)/i },
  ],
  assessment: [
    { re: /\b(?<!(?:risk|needs?|condition|engineering|environmental|structural|site|impact|self|performance|tax|credit|safety|energy|traffic|noise|court-condition)[\s-])assess(?:ment|ments|ed|ing)?\b/i, unless: NEGATED_ASSESSMENT },
    { re: /\blev(?:y|ies|ied|ying)\b/i, unless: /\b(fines?|penalt(y|ies))\b|\bno\s+lev/i },
    { re: /\bspecial\s+(?:charge|fee|levy|contribution|billing|dues|surcharge)\b/i, unless: NEGATED_ASSESSMENT },
    { re: /\bcapital\s+(?:charge|levy|contribution|call|surcharge|improvement\s+(?:fee|charge))\b/i },
    { re: /\b(?:one[- ]time|extra|additional|mandatory|special)\s+(?:\$?[\d,.]+\s+)?(?:charge|fee|payment|contribution|surcharge|levy|bill)\b/i, needs: MEMBERISH, unless: /\b(guest|initiation|transfer fee|late fee|lesson|program|court fee)\b/i },
    { re: /\b(?:charge|bill|invoice)\s+(?:each|every|all|the)\s+(?:\w+\s+)?(?:members?|memberships?|households?)\b/i, unless: /\bdues\b/i },
    { re: /\$\s?[\d,]+(?:\.\d\d)?\s+(?:per|from each|from every|on each|on every|to each|each|a)\s+(?:regular\s+|equity\s+)?(?:member|membership|household|family)\b/i, unless: /\b(dues|initiation|guest|lesson|program|monthly minimum|food)\b/i },
    { re: /\bsurcharge\b/i, needs: MEMBERISH },
    { re: /\b(?:members?|memberships?|households?)\s+(?:will|shall|must|would)\s+(?:each\s+)?(?:pay|contribute)\b/i, unless: /\b(dues|guest|lesson|program)\b/i },
  ],
  borrowing: [
    { re: /\bborrow(?:s|ed|ing)?\b/i },
    { re: /\bmortgag\w*\b/i },
    { re: /\bloans?\b/i },
    { re: /\b(?:lines? of credit|credit (?:line|facility)|revolving credit)\b/i },
    { re: /\b(?:refinanc\w*|financ(?:e|ed|ing)\b)/i, unless: /\bfinance committee\b|\bfinance director\b|\bchief financ/i },
    { re: /\b(?:promissory note|debt|bonds? (?:issue|offering)|lease[- ]purchase|capital lease|equipment lease)\b/i },
  ],
  real_property: [
    { re: /\b(?:sell|sale\s+of|selling|sold|convey\w*|dispose\s+of|mortgag\w*|encumb\w*|pledg\w*)\b[^.]{0,80}\b(?:land|property|parcel|lot|acre\w*|real estate|clubhouse|building|premises|grounds|frontage|courts?|pool|parking|site)\b/i },
    { re: /\b(?:mortgage|encumbrance|deed of trust|easement|lien on)\b/i },
    { re: /\b(?:\d+|six|seven|eight|nine|ten|twelve|fifteen|twenty|twenty-five|thirty|fifty|ninety-nine)[- ]year\s+(?:ground\s+)?lease\b/i },
    { re: /\blease\w*\b[^.]{0,80}\b(?:land|parcel|lot|clubhouse|building|premises|grounds|courts?|pool|parking)\b[^.]{0,60}\b(?:\d+|six|seven|eight|nine|ten|fifteen|twenty|thirty)\s+years?\b/i },
  ],
  dues_increase: [
    { re: /\bdues\b[^.]{0,50}\b(?:increas\w*|rais\w*|adjust\w*|chang\w*|go(?:es)?\s+up|reduc\w*|decreas\w*|cut|freez\w*)\b/i },
    { re: /\b(?:increas\w*|rais\w*|adjust\w*|chang\w*|reduc\w*|decreas\w*|set|freez\w*)\b[^.]{0,40}\bdues\b/i, unless: /\b(no|not|without)\b[^.]{0,15}\bdues\b/i },
  ],
  director_interest: [
    { re: /\b(?:conflicts?\s+of\s+interest|interested\s+directors?|self[- ]dealing|related[- ]party)\b/i },
    { re: /\b(?:director|board member|trustee|president|vice president|treasurer|secretary)(?:['’]s)?\s+(?:own\w*\s+)?(?:company|firm|business|employer|spouse|husband|wife|partner|brother|sister|son|daughter|relative|family|in-law|father|mother)\b/i },
    { re: /\b(?:owned|run|operated|managed|controlled)\s+by\s+(?:a\s+|the\s+|our\s+|one of our\s+)?(?:directors?|board members?|trustees?|president|vice president|treasurer|secretary)\b/i },
    { re: /\b(?:director|board member)s?\b[^.]{0,60}\b(?:has|have|holds|owns)\s+(?:an?\s+)?(?:financial\s+|ownership\s+|material\s+)?(?:interest|stake|share)\b/i },
  ],
};

const sentences = (text: string) => text.split(/(?<=[.!?;])\s+|\n+/).map((s) => s.trim()).filter(Boolean);

/** Names of directors: "a contract with Riley Chen’s company" or "a firm owned by Riley Chen". */
function namePatterns(names: string[]): P[] {
  const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return names.filter((n) => n.trim().length > 3).map((n) => {
    const nm = esc(n.trim());
    return { re: new RegExp(`\\b${nm}(?:['’]s)?\\s+(?:own\\w*\\s+)?(?:company|firm|business|employer|spouse|husband|wife|partner|brother|sister|son|daughter|relative|family)\\b|\\b(?:owned|run|operated|managed|controlled)\\s+by\\s+${nm}\\b|\\b${nm}\\b[^.]{0,40}\\b(?:has|holds|owns)\\s+(?:an?\\s+)?(?:financial\\s+|ownership\\s+)?(?:interest|stake|share)\\b`, 'i') };
  });
}

/** Phrases in the wording that suggest each element (empty when none). Deterministic. */
export function detectElements(text: string, opts: { directorNames?: string[] } = {}): Record<ElementKey, string[]> {
  const out = Object.fromEntries(ELEMENT_KEYS.map((k) => [k, [] as string[]])) as Record<ElementKey, string[]>;
  const t = String(text ?? '');
  if (!t.trim()) return out;
  const ss = sentences(t);
  for (const key of ELEMENT_KEYS) {
    const pats = key === 'director_interest' ? [...PATTERNS[key], ...namePatterns(opts.directorNames ?? [])] : PATTERNS[key];
    const found = new Set<string>();
    for (const p of pats) {
      if (p.textNeeds && !p.textNeeds.test(t)) continue;
      for (const s of ss) {
        const m = p.re.exec(s);
        if (!m) continue;
        if (p.unless && p.unless.test(s)) continue;
        if (p.needs && !p.needs.test(s)) continue;
        found.add(m[0].trim().replace(/\s+/g, ' '));
      }
    }
    out[key] = Array.from(found);
  }
  return out;
}

/** A dues percentage named in the wording ("increase dues by 6%"), if any. */
export function duesPctFromText(text: string): number | null {
  for (const s of sentences(String(text ?? ''))) {
    if (!/\bdues\b/i.test(s)) continue;
    const m = /(\d+(?:\.\d+)?)\s*(?:%|percent\b)/i.exec(s);
    if (m) return Number(m[1]);
  }
  return null;
}

/* ---------------- resolution ---------------- */

export type ElementAnswer = { answer: 'yes' | 'no'; evidence?: string | null };
export type ElementSource = 'kind' | 'wording' | 'ai' | 'proposer';
export type ElementState = {
  key: ElementKey;
  question: string;
  label: string;
  /** confirmed: counts, settled. suggested: counts (most restrictive wins) until the proposer answers. rejected: the proposer said no to this wording. */
  state: 'confirmed' | 'suggested' | 'rejected';
  sources: ElementSource[];
  /** The phrases in the wording that suggested it. */
  evidence: string[];
  /** What a "no" must carry to stay valid for this wording (see evidenceKey). */
  evidenceKey: string;
};

/** The fingerprint of what suggested an element. A "no" stays valid only while this is unchanged. */
export const evidenceKey = (phrases: string[], ai: boolean) => [...phrases.map((p) => p.toLowerCase()).sort(), ...(ai ? ['ai'] : [])].join(' | ');

/** A stable key for a motion's wording, so an AI classification can be dropped when the wording changes. */
export function wordingKey(title: string | null | undefined, body: string | null | undefined): string {
  const s = `${title ?? ''}\n${body ?? ''}`.replace(/\s+/g, ' ').trim().toLowerCase();
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return `w${(h >>> 0).toString(36)}${s.length.toString(36)}`;
}

export type ElementInput = {
  category: string;
  text: string;
  /** The proposer's answers, by element. A bare 'yes'/'no' (no evidence) is accepted: a bare 'no' only holds when nothing in the wording or AI suggests the element. */
  answers?: Record<string, ElementAnswer | 'yes' | 'no' | null | undefined> | null;
  /** Elements the AI classifier suggested for THIS wording (callers drop stale ones with wordingKey). */
  ai?: string[] | null;
  directorNames?: string[];
};

export function resolveElements(x: ElementInput): ElementState[] {
  const detected = detectElements(x.text, { directorNames: x.directorNames });
  const ai = new Set((x.ai ?? []).filter(isElementKey));
  const implied = categoryElement(x.category);
  const out: ElementState[] = [];
  for (const def of ELEMENTS) {
    const ev = detected[def.key];
    const fromAi = ai.has(def.key);
    const key = evidenceKey(ev, fromAi);
    const raw = x.answers?.[def.key];
    const ans: ElementAnswer | null = raw == null ? null : typeof raw === 'string' ? { answer: raw, evidence: raw === 'no' ? '' : null } : raw;
    const sources: ElementSource[] = [];
    if (implied === def.key) sources.push('kind');
    if (ev.length) sources.push('wording');
    if (fromAi) sources.push('ai');
    const base = { key: def.key, question: def.question, label: def.label, evidence: ev, evidenceKey: key };
    if (implied === def.key) { out.push({ ...base, state: 'confirmed', sources }); continue; }
    if (ans?.answer === 'yes') { out.push({ ...base, state: 'confirmed', sources: [...sources, 'proposer'] }); continue; }
    const suggested = ev.length > 0 || fromAi;
    if (ans?.answer === 'no' && (ans.evidence ?? '') === key) { if (suggested) out.push({ ...base, state: 'rejected', sources: [...sources, 'proposer'] }); continue; }
    if (suggested) out.push({ ...base, state: 'suggested', sources });
  }
  return out;
}

export const activeElementKeys = (els: ElementState[]) => new Set(els.filter((e) => e.state !== 'rejected').map((e) => e.key));
export const pendingElements = (els: ElementState[]) => els.filter((e) => e.state === 'suggested');

/** Normalize answers sent from a form or stored on a motion: only known keys, only yes/no. */
export function cleanAnswers(raw: unknown): Record<string, ElementAnswer> {
  const out: Record<string, ElementAnswer> = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [k, v] of Object.entries(raw as Record<string, any>)) {
    if (!isElementKey(k)) continue;
    const a = typeof v === 'string' ? v : v?.answer;
    if (a !== 'yes' && a !== 'no') continue;
    out[k] = { answer: a, evidence: typeof v === 'object' && v?.evidence != null ? String(v.evidence).slice(0, 2000) : a === 'no' ? '' : null };
  }
  return out;
}
export const cleanAi = (raw: unknown): ElementKey[] => (Array.isArray(raw) ? raw.filter(isElementKey) : []);

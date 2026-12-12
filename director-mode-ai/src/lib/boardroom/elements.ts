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
 * Every answer is tied to the wording it was given for. A "no" lapses when different phrases now suggest
 * the element; a "yes" lapses when the phrases it confirmed are gone (or, for a "yes" given with no phrase
 * in the wording, when the wording changes substantially). The proposer is then asked again.
 *
 * A "no" can't silently clear something the wording states outright ("levy a one-time $337 assessment"):
 * the element stays counted and is shown as a discrepancy until the wording is corrected or the proposer
 * records why it isn't one.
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
  { key: 'assessment', question: 'Does it make members pay a mandatory charge, whatever it’s called (fee, levy, contribution, surcharge), for a capital project, a deficit or another club cost? Dues, fees for services members choose to use, and food and merchandise don’t count.', label: 'a member assessment', implies: 'assessment' },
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

/**
 * A pattern, optionally skipped when the sentence it matched in also matches `unless` (or lacks `needs`).
 * `strong`: the wording states the element outright, so a plain "no" can't clear it (see resolveElements).
 */
type P = { re: RegExp; unless?: RegExp; needs?: RegExp; textNeeds?: RegExp; strong?: boolean };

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
    { re: /\bby-?laws?\b/i, needs: /\b(amend\w*|chang\w*|adopt\w*|repeal\w*|revis\w*|rewrit\w*|add\w*|modif\w*|delet\w*|insert\w*|replac\w*)\b/i, strong: true },
    { re: /\b(?:amend|revise|repeal|replace|delete|rewrite|modify|add\s+(?:a\s+)?new)\w*\s+(?:the\s+)?(?:article|section|§)\s*[\dIVXLC]+/i, strong: true },
    { re: /\b(?:article|section|§)\s*[\dIVXLC]+(?:\.\d+)*\b[^.]{0,30}\b(?:is|be|shall be)\s+(?:amended|revised|repealed|replaced|deleted)/i, strong: true },
  ],
  assessment: [
    { re: /\b(?<!(?:risk|needs?|condition|engineering|environmental|structural|site|impact|self|performance|tax|credit|safety|energy|traffic|noise|court-condition)[\s-])assess(?:ment|ments|ed|ing)?\b/i, unless: NEGATED_ASSESSMENT, strong: true },
    { re: /\blev(?:y|ies|ied|ying)\b/i, unless: /\b(fines?|penalt(y|ies))\b|\bno\s+lev/i, strong: true },
    { re: /\bspecial\s+(?:charge|fee|levy|contribution|billing|dues|surcharge)\b/i, unless: NEGATED_ASSESSMENT, strong: true },
    { re: /\bcapital\s+(?:charge|levy|contribution|call|surcharge|improvement\s+(?:fee|charge))\b/i, strong: true },
    // A charge named for what it pays for: "court improvement fee", "pool replacement charge", "building fund contribution".
    { re: /\b(?:improvement|replacement|renovation|construction|building|rebuild|reserve|resurfacing|facilit(?:y|ies))\s+(?:fund\s+)?(?:fee|charge|levy|contribution|surcharge)s?\b/i, needs: /\b(each|every|all|per|members?|memberships?|households?|families)\b/i, strong: true },
    { re: /\b(?:one[- ]time|extra|additional|mandatory|special|required)\s+(?:\$?[\d,.]+\s+)?(?:[\w-]+\s+){0,3}?(?:charge|fee|payment|contribution|surcharge|levy|bill)\b/i, needs: MEMBERISH, unless: /\b(guest|initiation|transfer fee|late fee|lesson|program|court fee|locker|cart|food|merchandise)\b/i, strong: true },
    // "charge every Regular Membership a $337 … fee": a mandatory per-membership charge, even next to a dues change.
    { re: /\b(?:charge|bill|invoice)\s+(?:each|every|all|the)\s+(?:[\w-]+\s+){0,2}?(?:members?|memberships?|households?|families|accounts?)\b(?![^.;]{0,12}\bdues\b)/i, strong: true },
    { re: /\$\s?[\d,]+(?:\.\d\d)?\s+(?:per|from each|from every|on each|on every|to each|each|a)\s+(?:regular\s+|equity\s+)?(?:member|membership|household|family)\b/i, unless: /\b(dues|initiation|guest|lesson|program|monthly minimum|food)\b/i, strong: true },
    { re: /\bsurcharge\b/i, needs: MEMBERISH, strong: true },
    { re: /\b(?:members?|memberships?|households?)\s+(?:will|shall|must|would)\s+(?:each\s+)?(?:pay|contribute)\b/i, unless: /\b(dues|guest|lesson|program)\b/i, strong: true },
  ],
  borrowing: [
    { re: /\bborrow(?:s|ed|ing)?\b/i, strong: true },
    { re: /\bmortgag\w*\b/i, strong: true },
    { re: /\bloans?\b/i, strong: true },
    { re: /\b(?:lines? of credit|credit (?:line|facility)|revolving credit)\b/i, strong: true },
    { re: /\b(?:refinanc\w*|financ(?:e|ed|ing)\b)/i, unless: /\bfinance committee\b|\bfinance director\b|\bchief financ/i, strong: true },
    { re: /\b(?:promissory note|debt|bonds? (?:issue|offering)|lease[- ]purchase|capital lease|equipment lease)\b/i, strong: true },
  ],
  real_property: [
    { re: /\b(?:sell|sale\s+of|selling|sold|convey\w*|dispose\s+of|mortgag\w*|encumb\w*|pledg\w*)\b[^.]{0,80}\b(?:land|property|parcel|lot|acre\w*|real estate|clubhouse|building|premises|grounds|frontage|courts?|pool|parking|site)\b/i, strong: true },
    { re: /\b(?:mortgage|encumbrance|deed of trust|easement|lien on)\b/i, strong: true },
    { re: /\b(?:\d+|six|seven|eight|nine|ten|twelve|fifteen|twenty|twenty-five|thirty|fifty|ninety-nine)[- ]year\s+(?:ground\s+)?lease\b/i, strong: true },
    { re: /\blease\w*\b[^.]{0,80}\b(?:land|parcel|lot|clubhouse|building|premises|grounds|courts?|pool|parking)\b[^.]{0,60}\b(?:\d+|six|seven|eight|nine|ten|fifteen|twenty|thirty)\s+years?\b/i, strong: true },
  ],
  dues_increase: [
    { re: /\bdues\b[^.]{0,50}\b(?:increas\w*|rais\w*|adjust\w*|chang\w*|go(?:es)?\s+up|reduc\w*|decreas\w*|cut|freez\w*)\b/i, strong: true },
    { re: /\b(?:increas\w*|rais\w*|adjust\w*|chang\w*|reduc\w*|decreas\w*|set|freez\w*)\b[^.]{0,40}\bdues\b/i, unless: /\b(no|not|without)\b[^.]{0,15}\bdues\b/i, strong: true },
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

/* Negation: "No assessment or borrowing is authorized" mentions both and suggests neither. */
const CLAUSE_BREAK = /[,;:(]|\b(?:but|however|while|whereas|then)\b/gi;
const NEG_BEFORE = /\b(?:no|not|without|nor|never|neither|rather than|instead of|avoid\w*|excluding|in lieu of)\b(?:\s+\S+){0,4}\s*$/i;
const NEG_AFTER = /^(?:\s+\S+){0,3}?\s+(?:is|are|will|shall|would|may|can)\s+(?:not|never)\s+(?:be\s+)?(?:authoriz|approv|permit|allow|levied|impos|requir|need|used|made|taken|sought|incurred)/i;
function negated(s: string, start: number, end: number): boolean {
  let before = s.slice(0, start);
  let cut = 0;
  for (const m of Array.from(before.matchAll(CLAUSE_BREAK))) cut = (m.index ?? 0) + m[0].length;
  before = before.slice(cut);
  if (NEG_BEFORE.test(before)) return true;
  const after = s.slice(end).split(/[,;:]|\bbut\b/i)[0];
  return NEG_AFTER.test(after);
}

/** What suggested one element: the phrases, the complete sentences they sit in, and whether any is stated outright. */
export type Detection = {
  phrases: string[];
  /** The complete triggering sentences, shown with the suggestion. */
  sentences: string[];
  /** The wording states it outright (a strong pattern matched): a plain "no" can't clear it. */
  strong: boolean;
  /** The words to quote back when a "no" contradicts the wording: "levy a one-time $337 assessment". */
  quote: string | null;
};
const emptyDetection = (): Detection => ({ phrases: [], sentences: [], strong: false, quote: null });
const trimEnd = (x: string) => x.trim().replace(/[.!?;:,]+$/, '');

/** Every element with what suggested it. Deterministic. */
export function detectElementsDetailed(text: string, opts: { directorNames?: string[] } = {}): Record<ElementKey, Detection> {
  const out = Object.fromEntries(ELEMENT_KEYS.map((k) => [k, emptyDetection()])) as Record<ElementKey, Detection>;
  const t = String(text ?? '');
  if (!t.trim()) return out;
  const ss = sentences(t);
  for (const key of ELEMENT_KEYS) {
    const pats = key === 'director_interest' ? [...PATTERNS[key], ...namePatterns(opts.directorNames ?? [])] : PATTERNS[key];
    const found = new Set<string>();
    const sents: string[] = [];
    // Per sentence, the span covered by strong matches: the quote.
    const spans = new Map<number, [number, number]>();
    let strong = false;
    for (const p of pats) {
      if (p.textNeeds && !p.textNeeds.test(t)) continue;
      const g = new RegExp(p.re.source, p.re.flags.includes('g') ? p.re.flags : `${p.re.flags}g`);
      ss.forEach((s, i) => {
        if (p.unless && p.unless.test(s)) return;
        if (p.needs && !p.needs.test(s)) return;
        for (const m of Array.from(s.matchAll(g))) {
          const start = m.index ?? 0, end = start + m[0].length;
          if (negated(s, start, end)) continue;
          found.add(m[0].trim().replace(/\s+/g, ' '));
          if (!sents.includes(s)) sents.push(s);
          if (p.strong) {
            strong = true;
            const cur = spans.get(i);
            spans.set(i, cur ? [Math.min(cur[0], start), Math.max(cur[1], end)] : [start, end]);
          }
          break;
        }
      });
    }
    let quote: string | null = null;
    const first = Array.from(spans.keys()).sort((a, b) => a - b)[0];
    if (first != null) {
      const [a, b] = spans.get(first)!;
      const span = trimEnd(ss[first].slice(a, b));
      quote = span.split(/\s+/).length >= 3 ? span : trimEnd(ss[first]);
    }
    out[key] = { phrases: Array.from(found), sentences: ss.filter((s) => sents.includes(s)), strong, quote };
  }
  return out;
}

/** Phrases in the wording that suggest each element (empty when none). Deterministic. */
export function detectElements(text: string, opts: { directorNames?: string[] } = {}): Record<ElementKey, string[]> {
  const d = detectElementsDetailed(text, opts);
  return Object.fromEntries(ELEMENT_KEYS.map((k) => [k, d[k].phrases])) as Record<ElementKey, string[]>;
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

/** The motion's wording as one string, the same way everywhere (preflight subject, answer basis). */
export const motionSubject = (title: string | null | undefined, body: string | null | undefined) => [title, body].filter((x) => x && String(x).trim()).join('. ');

/* ---------------- resolution ---------------- */

export type ElementAnswer = {
  answer: 'yes' | 'no';
  /** The fingerprint of what suggested the element when it was answered (evidenceKey). */
  evidence?: string | null;
  /** Why it isn't one, when the wording states it outright: required for such a "no" to hold. */
  reason?: string | null;
  /** The wording when it was answered: a "yes" given with nothing in the wording lapses when this changes substantially. */
  basis?: string | null;
};
export type ElementSource = 'kind' | 'wording' | 'ai' | 'proposer';
export type ElementState = {
  key: ElementKey;
  question: string;
  label: string;
  /**
   * confirmed: counts, settled. suggested: counts (most restrictive wins) until the proposer answers.
   * rejected: the proposer said no to this wording. disputed: the proposer said no, but the wording states
   * it outright; it still counts, and authority isn't clear until the wording is corrected or a reason recorded.
   */
  state: 'confirmed' | 'suggested' | 'rejected' | 'disputed';
  sources: ElementSource[];
  /** The phrases in the wording that suggested it. */
  evidence: string[];
  /** The complete sentences those phrases sit in. */
  sentences: string[];
  /** The wording states it outright. */
  strong: boolean;
  /** The words quoted back in a discrepancy. */
  quote: string | null;
  /** What an answer must carry to stay valid for this wording (see evidenceKey). */
  evidenceKey: string;
  /** The proposer's recorded reason for a "no" against explicit wording. */
  reason?: string | null;
  /** An earlier answer was for different wording and no longer applies. */
  lapsed?: boolean;
  /** Extra guidance for the question (e.g. an assessment is defined by purpose, not by name). */
  note?: string | null;
};

/** A "no" against explicit wording holds only with a reason at least this long. */
export const MIN_REASON = 12;

/** The fingerprint of what suggested an element. An answer stays valid only while this holds. */
export const evidenceKey = (phrases: string[], ai: boolean) => [...phrases.map((p) => p.toLowerCase()).sort(), ...(ai ? ['ai'] : [])].join(' | ');

/** A stable key for a motion's wording, so an AI classification can be dropped when the wording changes. */
export function wordingKey(title: string | null | undefined, body: string | null | undefined): string {
  const s = `${title ?? ''}\n${body ?? ''}`.replace(/\s+/g, ' ').trim().toLowerCase();
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return `w${(h >>> 0).toString(36)}${s.length.toString(36)}`;
}

const wordSet = (s: string) => new Set(String(s ?? '').toLowerCase().split(/[^a-z0-9$%]+/).filter((w) => w.length >= 3));
/** Two wordings are "the same motion" when most of their words are shared (a typo fix or a changed figure, not a new motion). */
export function sameWording(a: string, b: string): boolean {
  const A = wordSet(a), B = wordSet(b);
  if (!A.size && !B.size) return true;
  let shared = 0;
  for (const w of Array.from(A)) if (B.has(w)) shared++;
  return shared / (A.size + B.size - shared) >= 0.6;
}

/** Does a "yes" still apply to this wording? It confirmed particular phrases (or the AI's reading of particular wording). */
function yesHolds(ans: ElementAnswer, phrases: string[], fromAi: boolean, text: string): boolean {
  const stored = String(ans.evidence ?? '').split(' | ').map((x) => x.trim()).filter(Boolean);
  const tokens = stored.filter((x) => x !== 'ai');
  if (tokens.length) {
    const now = new Set(phrases.map((p) => p.toLowerCase()));
    return tokens.every((x) => now.has(x));
  }
  if (stored.includes('ai')) return fromAi || (ans.basis != null && sameWording(ans.basis, text));
  // Confirmed with nothing in the wording: holds while the wording is substantially the same.
  return ans.basis == null ? true : sameWording(ans.basis, text);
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

/** Assessment evidence that never uses the words "assessment" or "levy": a mandatory charge called something else. */
const NAMED_ASSESSMENT = /\b(assess\w*|lev(?:y|ies|ied|ying))\b/i;

export function resolveElements(x: ElementInput): ElementState[] {
  const detected = detectElementsDetailed(x.text, { directorNames: x.directorNames });
  const ai = new Set((x.ai ?? []).filter(isElementKey));
  const implied = categoryElement(x.category);
  const out: ElementState[] = [];
  for (const def of ELEMENTS) {
    const det = detected[def.key];
    const ev = det.phrases;
    const fromAi = ai.has(def.key);
    const key = evidenceKey(ev, fromAi);
    const raw = x.answers?.[def.key];
    const ans: ElementAnswer | null = raw == null ? null : typeof raw === 'string' ? { answer: raw, evidence: raw === 'no' ? '' : null } : raw;
    const sources: ElementSource[] = [];
    if (implied === def.key) sources.push('kind');
    if (ev.length) sources.push('wording');
    if (fromAi) sources.push('ai');
    const note = def.key === 'assessment' && ev.length && !ev.some((p) => NAMED_ASSESSMENT.test(p))
      ? 'An assessment is defined by what a charge pays for, not by its name. If this mandatory charge pays for a capital project, a deficit or another club cost, it is an assessment even if it’s called a fee.'
      : null;
    const base = { key: def.key, question: def.question, label: def.label, evidence: ev, sentences: det.sentences, strong: det.strong, quote: det.quote, evidenceKey: key, note };
    if (implied === def.key) { out.push({ ...base, state: 'confirmed', sources }); continue; }
    const suggested = ev.length > 0 || fromAi;
    let lapsed = false;
    if (ans?.answer === 'yes') {
      if (yesHolds(ans, ev, fromAi, x.text)) { out.push({ ...base, state: 'confirmed', sources: [...sources, 'proposer'] }); continue; }
      lapsed = true;
    } else if (ans?.answer === 'no') {
      if ((ans.evidence ?? '') === key) {
        if (!suggested) continue;
        const reason = String(ans.reason ?? '').trim();
        // A "no" against wording that states the element outright needs a recorded reason; until then it still counts.
        if (det.strong && reason.length < MIN_REASON) { out.push({ ...base, state: 'disputed', sources: [...sources, 'proposer'], reason: reason || null }); continue; }
        out.push({ ...base, state: 'rejected', sources: [...sources, 'proposer'], reason: reason || null });
        continue;
      }
      lapsed = suggested;
    }
    if (suggested) out.push({ ...base, state: 'suggested', sources, lapsed });
  }
  return out;
}

export const activeElementKeys = (els: ElementState[]) => new Set(els.filter((e) => e.state !== 'rejected').map((e) => e.key));
export const pendingElements = (els: ElementState[]) => els.filter((e) => e.state === 'suggested');
export const disputedElements = (els: ElementState[]) => els.filter((e) => e.state === 'disputed');

/** The discrepancy shown when the proposer said no to something the wording states outright. */
export function disputeMessage(e: Pick<ElementState, 'quote' | 'label' | 'sentences'>): string {
  const q = e.quote ?? (e.sentences[0] ? trimEnd(e.sentences[0]) : null);
  return `You selected No, but the motion says ${q ? `“${q}.”` : 'otherwise.'} Resolve this before relying on the voting rule: correct the wording, or record why it isn’t ${e.label}.`;
}

/** Normalize answers sent from a form or stored on a motion: only known keys, only yes/no. */
export function cleanAnswers(raw: unknown): Record<string, ElementAnswer> {
  const out: Record<string, ElementAnswer> = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [k, v] of Object.entries(raw as Record<string, any>)) {
    if (!isElementKey(k)) continue;
    const a = typeof v === 'string' ? v : v?.answer;
    if (a !== 'yes' && a !== 'no') continue;
    const o = typeof v === 'object' && v ? v : {};
    out[k] = {
      answer: a,
      evidence: o.evidence != null ? String(o.evidence).slice(0, 2000) : a === 'no' ? '' : null,
      ...(o.reason != null && String(o.reason).trim() ? { reason: String(o.reason).trim().slice(0, 1000) } : {}),
      ...(o.basis != null ? { basis: String(o.basis).slice(0, 5000) } : {}),
    };
  }
  return out;
}
export const cleanAi = (raw: unknown): ElementKey[] => (Array.isArray(raw) ? raw.filter(isElementKey) : []);

/* ---------------- the kind of action: who chose it ---------------- */

/**
 * Who set the motion's kind of action, and on what evidence. "Classify with AI" may change the kind (a dues
 * change becomes a special assessment because the wording charges every membership a fee); that choice
 * belongs to the wording it read. When the wording that triggered it is gone, the AI's kind is withdrawn and
 * the kind the proposer had goes back, so the draft converges with a fresh proposal of the same wording.
 */
export type CategorySource = {
  by: 'user' | 'ai';
  /** The kind this source chose (an AI choice applies only while the motion still has this kind). */
  category?: string | null;
  /** For an AI choice: the kind before it, and who chose that one. */
  prev?: string | null;
  prev_by?: 'user' | 'ai' | null;
  /** For an AI choice: the phrases in the wording that suggested its element when it was made. */
  evidence?: string[] | null;
  /** For an AI choice: the wording it read. */
  basis?: string | null;
};

export function cleanCategorySource(raw: unknown): CategorySource | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, any>;
  if (r.by !== 'user' && r.by !== 'ai') return null;
  const str = (v: any, n: number) => (v == null || v === '' ? null : String(v).slice(0, n));
  return {
    by: r.by,
    category: str(r.category, 60),
    ...(r.by === 'ai' ? {
      prev: str(r.prev, 60),
      prev_by: r.prev_by === 'ai' ? 'ai' : 'user',
      evidence: Array.isArray(r.evidence) ? r.evidence.map((x: any) => String(x).slice(0, 300)).slice(0, 12) : [],
      basis: str(r.basis, 5000),
    } : {}),
  };
}

export type KindCheck = {
  /** The kind on the form. */
  chosen: string;
  /** The kind authority is computed for (the earlier kind when the AI's choice was withdrawn). */
  effective: string;
  by: 'user' | 'ai' | null;
  /** The AI's kind was withdrawn because the wording that triggered it is gone. */
  reverted: boolean;
  /** Shown with the panel when the kind was put back. */
  message: string | null;
  /** The proposer's chosen kind contradicts the wording ("no assessment is authorized"): a discrepancy. */
  conflict: string | null;
};

const NEG_WORD_START = /^(?:no|not|none|neither|nor|without)\b/i;
/** A sentence that mentions the element only to rule it out ("No assessment is authorized."). */
export function negatedMention(text: string, key: ElementKey): string | null {
  for (const s of sentences(String(text ?? ''))) {
    for (const p of PATTERNS[key]) {
      if (p.unless === NEGATED_ASSESSMENT && NEGATED_ASSESSMENT.test(s)) return s;
      const g = new RegExp(p.re.source, p.re.flags.includes('g') ? p.re.flags : `${p.re.flags}g`);
      for (const m of Array.from(s.matchAll(g))) {
        const start = m.index ?? 0;
        if (negated(s, start, start + m[0].length)) return s;
      }
    }
    if (key === 'dues_increase' && /\b(?:no|without\s+an?)\s+(?:change|increase)\s+(?:to|in)\s+(?:annual\s+)?dues\b|\bdues\s+(?:will|shall|would)\s+(?:not\s+(?:change|increase)|remain|stay)\b/i.test(s)) return s;
  }
  return null;
}

const dot = (t: string) => (/[.!?”]$/.test(t) ? t : `${t}.`);
const article = (l: string) => (/^[aeiou]/i.test(l) ? `an ${l}` : `a ${l}`);
/** "says no assessment is authorized" for a short ruling-out sentence; otherwise the sentence quoted. */
const saysIt = (s: string) => {
  const t = trimEnd(s);
  return NEG_WORD_START.test(t) && t.split(/\s+/).length <= 10 ? `says ${t.charAt(0).toLowerCase()}${t.slice(1)}` : `says “${t}.”`;
};

/**
 * Settle the kind of action against the wording. An AI-assigned kind holds while its element is still in the
 * wording (or in the AI's reading of this same wording); otherwise it is withdrawn and the earlier kind used.
 * A kind the proposer chose stays, but if the wording rules its element out, that is a discrepancy.
 */
export function resolveKind(x: { category: string; source?: CategorySource | null; text: string; ai?: string[] | null; directorNames?: string[]; labelOf: (c: string) => string; nounOf?: (c: string) => string }): KindCheck {
  const chosen = String(x.category ?? '');
  const src = x.source ?? null;
  const by = src?.by ?? null;
  const none: KindCheck = { chosen, effective: chosen, by, reverted: false, message: null, conflict: null };
  const el = categoryElement(chosen);
  if (!el) return none;
  const det = detectElementsDetailed(x.text, { directorNames: x.directorNames })[el];
  const aiNow = (x.ai ?? []).includes(el);
  const negation = det.phrases.length ? null : negatedMention(x.text, el);
  const label = x.labelOf(chosen);
  if (src?.by === 'ai' && (src.category ?? chosen) === chosen) {
    const sameText = src.basis != null && src.basis.replace(/\s+/g, ' ').trim() === String(x.text ?? '').replace(/\s+/g, ' ').trim();
    const supported = det.phrases.length > 0 || aiNow || (sameText && !negation);
    if (supported) return none;
    const prev = src.prev && src.prev !== chosen ? src.prev : 'general';
    const why = src.evidence?.length ? ` because the motion said “${trimEnd(src.evidence[0])}”` : '';
    const now = negation ? dot(`The motion now ${saysIt(negation)}`) : 'That wording is gone.';
    return {
      ...none, effective: prev, reverted: true,
      message: `Classify with AI had changed the kind of action to ${label}${why}. ${now} The kind is back to ${x.labelOf(prev)}, the one chosen before.`,
    };
  }
  if (negation) return { ...none, conflict: `${dot(`The selected action is ${article((x.nounOf ?? ((c: string) => x.labelOf(c).toLowerCase()))(chosen))}, but the motion explicitly ${saysIt(negation)}`)} Confirm the correct action.` };
  return none;
}

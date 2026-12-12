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

import { DEBT_STRONG, DEBT_SUGGEST, debtIn } from './borrowing';
import { duesAnalysis } from './numbers';
import { figures, splitSentences, type Figure } from './text';

export const ELEMENT_KEYS = [
  'new_membership_class', 'member_voting_rights', 'membership_count', 'bylaw_change',
  'assessment', 'borrowing', 'real_property', 'dues_increase', 'director_interest', 'discipline',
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
  { key: 'discipline', question: 'Does it suspend, expel or terminate a member, or take away a member’s privileges as discipline?', label: 'discipline of a member', implies: 'discipline' },
];
export const ELEMENT: Record<ElementKey, ElementDef> = Object.fromEntries(ELEMENTS.map((e) => [e.key, e])) as Record<ElementKey, ElementDef>;
export const isElementKey = (k: unknown): k is ElementKey => typeof k === 'string' && (ELEMENT_KEYS as readonly string[]).includes(k);

/** The element the proposer's chosen kind of action already is. */
const CATEGORY_ELEMENT: Record<string, ElementKey> = {
  bylaw_amendment: 'bylaw_change', assessment: 'assessment', borrowing: 'borrowing', real_property: 'real_property',
  dues_change: 'dues_increase', self_dealing: 'director_interest', discipline: 'discipline',
};
export const categoryElement = (category: string | null | undefined): ElementKey | null => CATEGORY_ELEMENT[String(category ?? '')] ?? null;

/* ---------------- detection ---------------- */

/**
 * A pattern, optionally skipped when the sentence it matched in also matches `unless` (or lacks `needs`).
 * `strong`: the wording states the element outright, so a plain "no" can't clear it (see resolveElements).
 */
type P = { re: RegExp; unless?: RegExp; needs?: RegExp; textNeeds?: RegExp; strong?: boolean };
/** A structural detector's finding: a span in one sentence. */
type Hit = { i: number; start: number; end: number; strong: boolean };

const MEMBERISH = /\b(members?|memberships?|households?|families|family|accounts?)\b/i;
const NEW_WORD = /\b(new|another|additional|second|separate|creat\w*|add\w*|establish\w*|authoriz\w*|introduc\w*|launch\w*|offer\w*)\b/i;
const NEGATED_ASSESSMENT = /\b(no|without(\s+an?)?|not\s+(?:require|need|levy|impose)\w*(\s+an?)?|avoid\w*(\s+an?)?|instead of(\s+an?)?|rather than(\s+an?)?)\s+(special\s+)?(assess\w*|lev(y|ies|ying)|special charge)/i;
const PUT_TO_MEMBERS = /\b(put|submit\w*|send\w*|refer\w*|recommend\w*|ballot|members[’']? vote on)\b/i;

/** Wording that changes the voting unit: a ballot or vote per adult, per person or per member instead of per membership. */
export const VOTING_UNIT = /\b(?:separate|individual|own|additional|second|extra)\s+ballots?\b[^.;]{0,80}\b(?:per|each|every|instead|rather)\b|\b(?:each|every|all)\s+(?:adults?|persons?|individuals?|spouses?|household\s+members?|(?:adult\s+)?family\s+members?)\b[^.;]{0,80}\b(?:ballots?|votes?|vote)\b|\b(?:ballots?|votes?)\s+per\s+(?:adult|person|individual|spouse)\b|\b(?:instead\s+of|rather\s+than|not)\s+(?:the\s+current\s+)?(?:one|a\s+single)\s+(?:ballot|vote)\s+per\s+(?:membership|household)\b|\bballots?\b[^.;]{0,40}\b(?:to|for)\s+(?:each|every|all)\s+(?:adults?|persons?|individuals?|spouses?|household\s+members?|(?:adult\s+)?family\s+members?|(?:people|names?|members?)\s+(?:listed|on))\b|\bmultiple\s+(?:returns|ballots|votes)\s+(?:under|from|per|for)\s+(?:one|a\s+single|the\s+same|each)\s+membership\b|\bmore\s+than\s+one\s+(?:ballot|vote)\s+(?:per|under|from|for)\s+(?:a\s+|one\s+|each\s+)?membership\b/i;
/**
 * Round 10: wording about an election or a members' vote (ballots, the tally, proxies, nominations). Every such
 * motion establishes how many independently counted votes each membership gets, even when it calls itself
 * ballot administration.
 */
export const ELECTION_WORDS = /\b(?:ballots?|tall(?:y|ies)|prox(?:y|ies)|director\s+elections?|elections?\s+(?:of|for)\s+(?:the\s+)?directors|(?:annual|next|board)\s+elections?|members['’]?\s+(?:vote|votes|voting|meeting|election)|vote\s+of\s+the\s+members|voting\s+(?:rights?|unit|power)|nominat\w*\s+by\s+petition)\b/i;

const PATTERNS: Record<ElementKey, P[]> = {
  new_membership_class: [
    { re: /\b(new|another|additional|second|separate|creat\w*|add\w*|establish\w*|authoriz\w*|introduc\w*|launch\w*|offer\w*)\b[^.?!]{0,60}\b(class|classes|category|categories|tier|tiers|type|types|kind|level)\b[^.?!]{0,40}\bmember/i, strong: true },
    { re: /\b(class|category|tier|type|kind|level)\s+of\s+(membership|members?)\b/i, needs: NEW_WORD, strong: true },
    { re: /\bmember(ship)?s?\s+(class|classes|category|categories|tier|tiers|type|types|level|levels)\b/i, needs: NEW_WORD, strong: true },
    { re: /\bnon-?voting\b[^.?!]{0,40}\bmember/i, needs: NEW_WORD },
    // "add Weekday Members", "create a Junior Membership": a named group of members, capitalized as a class.
    // "Offer 20 Weekday Memberships", "Add up to 50 Junior Members": a count before the class name too.
    { re: /\b(?:[Aa]dd(?:s|ed|ing)?|[Cc]reat(?:e|es|ed|ing)|[Ee]stablish(?:es|ed|ing)?|[Ii]ntroduc(?:e|es|ed|ing)|[Oo]ffer(?:s|ed|ing)?|[Ll]aunch(?:es|ed|ing)?|[Aa]uthoriz(?:e|es|ed|ing)|[Nn]ew|[Ss]ell(?:s|ing)?)\s+(?:a\s+|an\s+|the\s+)?(?:up\s+to\s+|as\s+many\s+as\s+)?(?:\d[\d,]*\s+|(?:one|two|three|four|five|six|seven|eight|nine|ten|twelve|fifteen|twenty|thirty|forty|fifty)\s+)?(?:new\s+)?(?!(?:Regular|Associate|Members?|Memberships?)\b)(?:[A-Z][\w’'-]+\s+){1,3}(?:Members|Memberships|Member|Membership)\b/, strong: true,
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
    { re: /\b(voting rights?|voting power|right to vote|vote by proxy|proxy voting|proxies|cumulative voting|votes? per (membership|member|household))\b/i, strong: true },
    // "Let Associate Members vote in director elections", "allow members to cast two votes".
    { re: /\b(?:let|lets|allow\w*|permit\w*|enabl\w*|entitl\w*|authoriz\w*|giv\w*)\s+(?:the\s+|all\s+|our\s+)?(?:[A-Z][\w’'-]+\s+)?(?:members?|memberships?|households?)\s+(?:to\s+)?(?:a\s+)?(?:vote|cast|elect)\b/i, strong: true },
    { re: /\bcast\s+(?:one|two|three|four|five|\d+|multiple|several|additional|extra|more)\s+votes?\b/i, strong: true },
    { re: /\bvote\s+in\s+(?:director|board|club)\s+elections?\b/i, needs: MEMBERISH, strong: true },
    // Transfer: "allow members to sell their Regular Memberships to outside buyers".
    { re: /\b(?:sell|transfer|assign|bequeath|gift)\w*\s+(?:their|a|the|his|her|its|one['’]s)\s+(?:own\s+)?(?:[\w-]+\s+)?memberships?\b/i, strong: true },
    { re: /\b(?:will|shall|would|to|may|each)\s+(?:each\s+)?(?:have|carry|get|receive|hold|be given|be entitled to|be granted)\s+(?:one|a|an|two|three|\d+|half a|no|full)\s+votes?\b/i },
    { re: /\b(?:has|have|carries|carry|gets|holds)\s+(?:one|a|an|two|three|\d+|half a|no|full)\s+votes?\b/i, needs: MEMBERISH },
    { re: /\b(?:one|two|three|\d+|a|half a)\s+votes?\s+(?:per|for each|each)\b/i, needs: MEMBERISH, strong: true },
    { re: /\bmay\s+(?:also\s+)?(?:vote\b|elect(?:\s+the)?\s+directors|stand for election|serve as directors?)/i, needs: MEMBERISH },
    { re: /\b(remov|eliminat|reduc|limit|restrict|chang|end|suspend|strip|deny|denie|withdraw|take away|takes away|grant|extend|give|gives)\w*\b[^.]{0,40}\b(vote|votes|voting)\b/i, needs: MEMBERISH, unless: PUT_TO_MEMBERS },
    { re: /\b(dissolution|redemption)\b/i, needs: MEMBERISH },
    { re: /\btransfer\w*\s+(?:of\s+)?(?:a\s+|their\s+)?memberships?\b|\bmemberships?\s+(?:may|can|shall)\s+(?:not\s+)?be\s+(?:sold|transferred|assigned)/i },
    // Round 8: the voting UNIT, by ballots as well as votes: "let each adult in a Regular Membership submit a
    // separate ballot instead of one ballot per membership". Changing who casts a counted vote is a voting-rights change.
    { re: VOTING_UNIT, strong: true },
  ],
  membership_count: [
    { re: /\b(?:number of|cap on|limit on|maximum(?: number of)?|ceiling on)\s+(?:regular\s+|equity\s+|associate\s+|\w+\s+)?(?:members|memberships)\b/i, strong: true },
    { re: /\bmembership\s+(?:cap|limit|ceiling|roster size)\b/i, strong: true },
    { re: /\b(?:increas|rais|reduc|lower|expand|cap|limit)\w*\b[^.]{0,40}\b(?:to|from|at)\s+\d[\d,]*\s+(?:\w+\s+)?memberships?\b/i, strong: true },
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
    // "No assessment other than the $337 court charge is authorized": the exception is authorized.
    { re: /\bno\s+(?:other\s+|further\s+|special\s+)?(?:assessments?|charges?|levies|fees?|surcharges?)\s+(?:other\s+than|except(?:\s+for)?|besides|beyond|apart\s+from|save)\s+[^.;,]{2,60}/i },
  ],
  // One vocabulary with the operating-line check (borrowing.ts): debt by what it does, not what it is called.
  borrowing: [
    ...DEBT_STRONG.map((re): P => ({ re, strong: true })),
    { re: /\b(?:refinanc\w*|financ(?:e|ed|ing)\b)/i, unless: /\bfinance committee\b|\bfinance director\b|\bchief financ/i, strong: true },
    ...DEBT_SUGGEST.map((re): P => ({ re, unless: /\b(?:members?|memberships?|households?|applicants?)\b[^.;]{0,40}\b(?:may|can|will|shall|must|to)?\s*(?:choose\s+to\s+|elect\s+to\s+)?pay\b|\b(?:assessment|initiation\s+fee|dues)\b[^.;]{0,60}\b(?:installments?|payable)\b/i })),
  ],
  // Conveyances and long leases are found structurally (realPropertyHits): what is conveyed, and for how long.
  real_property: [
    { re: /\b(?:mortgage|encumbrance|deed of trust|easement|lien on|right[- ]of[- ]way|rights[- ]of[- ]way|deed restriction|restrictive covenant|conservation easement|CC&Rs?)\b/i, strong: true },
  ],
  dues_increase: [
    { re: /\bdues\b[^.]{0,50}\b(?:increas\w*|rais\w*|adjust\w*|chang\w*|go(?:es)?\s+up|ris(?:e|es|ing)|climb\w*|reduc\w*|decreas\w*|cut|freez\w*)\b/i, strong: true },
    { re: /\b(?:increas\w*|rais\w*|adjust\w*|chang\w*|reduc\w*|decreas\w*|set|freez\w*)\b[^.]{0,40}\bdues\b/i, unless: /\b(no|not|without)\b[^.]{0,15}\bdues\b/i, strong: true },
  ],
  director_interest: [
    { re: /\b(?:conflicts?\s+of\s+interest|interested\s+directors?|self[- ]dealing|related[- ]party)\b/i },
    { re: /\b(?:director|board member|trustee|president|vice president|treasurer|secretary)(?:['’]s)?\s+(?:own\w*\s+)?(?:company|firm|business|employer|agency|practice|spouse|husband|wife|partner|brother|sister|son|daughter|relative|family|in-law|brother-in-law|sister-in-law|son-in-law|daughter-in-law|father|mother|nephew|niece|cousin|stepson|stepdaughter|grandson|granddaughter|child|children|household)\b/i },
    { re: /\b(?:owned|run|operated|managed|controlled)\s+by\s+(?:a\s+|the\s+|our\s+|one of our\s+)?(?:directors?|board members?|trustees?|president|vice president|treasurer|secretary)\b/i },
    { re: /\b(?:director|board member|officer)s?\b[^.]{0,60}\b(?:has|have|holds|hold|owns|own)\s+(?:an?\s+)?(?:(?:financial|ownership|material|direct|indirect|personal|significant|substantial|equity|controlling)\s+){0,3}(?:interest|stake|share)s?\b/i, strong: true },
    // Round 10: an officer named by title: "a company whose sole shareholder is the club treasurer", "the president owns the firm".
    { re: /\b(?:shareholders?|stockholders?|owners?|co-?owners?|principals?|partners?|proprietors?|members?\s+of\s+the\s+llc)\b[^.;]{0,30}\b(?:is|are|was|includes?)\s+(?:the\s+|our\s+|a\s+|one\s+of\s+(?:the|our)\s+)?(?:club['’]s\s+|club\s+)?(?:current\s+)?(?:directors?|board\s+members?|president|vice[\s-]president|treasurer|secretary|officers?)\b/i, strong: true },
    { re: /\b(?:the\s+|our\s+|a\s+)?(?:club['’]s\s+|club\s+)?(?:directors?|board\s+members?|president|vice[\s-]president|treasurer|secretary)\b[^.;]{0,30}\b(?:owns?|co-?owns?|controls?|holds?)\s+(?:all\s+|half\s+|part\s+|most\s+|a\s+(?:majority|minority|stake|share)\s+)?(?:of\s+)?(?:the\s+|that\s+|this\s+)?(?:company|firm|business|vendor|supplier|contractor|shares?|stake|llc|corporation)\b/i, strong: true },
    { re: /\bwhere\s+(?:a\s+|the\s+|one\s+of\s+our\s+)?(?:director|board member|president|treasurer|secretary)\b[^.;]{0,40}\b(?:is|works|serves)\b/i, strong: true },
  ],
  // An individual member suspended, expelled, terminated or barred: "Suspend member John Doe", "Expel the Smith household",
  // "Terminate the Regular Membership of account 1234". Names stay capitalized, so a rule about members in general doesn't match.
  discipline: [
    { re: /\b(?:[Ss]uspend\w*|[Ee]xpel\w*|[Tt]erminat\w*|[Bb]ar(?:s|red|ring)?|[Bb]an(?:s|ned|ning)?|[Rr]evok\w*|[Cc]ensur\w*|[Dd]isciplin\w*)\s+(?:the\s+)?(?:[Rr]egular\s+|[Aa]ssociate\s+)?[Mm]ember(?:ship)?s?\s+(?:of\s+(?:account\s+|member\s+|the\s+)?)?(?:#?\d+|[A-Z][\w.'’-]*(?:\s+[A-Z][\w.'’-]*){0,2})/, strong: true },
    { re: /\b(?:[Ss]uspend\w*|[Ee]xpel\w*|[Tt]erminat\w*|[Bb]ar(?:s|red|ring)?|[Bb]an(?:s|ned|ning)?|[Rr]evok\w*|[Cc]ensur\w*|[Dd]isciplin\w*)\s+(?:the\s+)?[A-Z][\w'’-]+\s+(?:household|family|account)\b/, strong: true },
    { re: /\b(?:[Ss]uspend\w*|[Ee]xpel\w*|[Tt]erminat\w*|[Rr]evok\w*)\s+(?:the\s+)?(?:membership|privileges)\s+of\s+(?:member\s+|account\s+|the\s+)?(?:#?\d+|[A-Z][\w.'’-]*)/, strong: true },
    { re: /\b(?:suspension|expulsion|termination)\s+of\s+(?:member\s+|the\s+membership\s+of\s+)?[A-Z][\w.'’-]*(?:\s+[A-Z][\w.'’-]*){0,2}/, strong: true },
  ],
};

const sentences = splitSentences;

/**
 * Directors named in the wording (the roster's names). Paying a director, buying from one, contracting with
 * a director's firm or relative, or a firm carrying a director's name is a director's financial interest
 * (the bylaws' self-dealing section; Corp. Code §7233). A name anywhere in a money motion is at least asked about.
 */
const FIRM = String.raw`(?:company|firm|business|employer|agency|practice|partnership|llc|inc|corporation|consult\w*|store|shop|studio|group|brokerage|dealership|landscaping|construction|services)`;
const RELATIVE = String.raw`(?:spouse|husband|wife|partner|brother|sister|son|daughter|relative|family|in-law|brother-in-law|sister-in-law|son-in-law|daughter-in-law|father|mother|nephew|niece|cousin|child|children|household)`;
const MONEY_MOTION = /[$]|\b(?:dollars?|usd|pay\w*|paid|buy\w*|purchas\w*|contract\w*|hire\w*|retain\w*|engag\w*|award\w*|compensat\w*|fee|invoice|lease\w*|rent\w*|sell\w*|sale|vendor|supplier|bid)\b/i;
function namePatterns(names: string[]): P[] {
  const esc = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const out: P[] = [];
  for (const n of names.map((x) => x.trim()).filter((x) => x.length > 3)) {
    const nm = esc(n);
    const parts = n.split(/\s+/);
    const sur = parts.length > 1 ? esc(parts[parts.length - 1]) : null;
    out.push(
      // Their firm, relative or interest; owned by them.
      { re: new RegExp(String.raw`\b${nm}(?:['’]s)?\s+(?:own\w*\s+)?(?:[\w-]+\s+){0,2}?(?:${FIRM}|${RELATIVE})\b|\b(?:owned|run|operated|managed|controlled|founded)\s+by\s+(?:director\s+)?${nm}\b|\b${nm}\b[^.;]{0,40}\b(?:has|holds|owns)\s+(?:an?\s+)?(?:financial\s+|ownership\s+)?(?:interest|stake|share)\b`, 'i'), strong: true },
      // Round 10: "Morgan Ellis and Riley Chen each own half the company", "Riley Chen holds 40% of the shares".
      { re: new RegExp(String.raw`\b${nm}\b[^.;]{0,60}\b(?:owns?|co-?owns?|holds?|controls?)\b[^.;]{0,40}\b(?:company|firm|business|vendor|supplier|half|shares?|stake|interest|percent|equity|llc)\b|\b(?:company|firm|business|vendor|supplier|llc)\b[^.;]{0,40}\b(?:owned|controlled|held)\b[^.;]{0,30}\b${nm}\b`, 'i'), strong: true },
      // Paid by, selling to, contracting with the club: "Pay Morgan Ellis $2,000", "contract with Riley Chen".
      { re: new RegExp(String.raw`\b(?:pay|paying|compensat\w*|reimburs\w*|hire|hiring|retain\w*|engag\w*|award\w*[^.;]{0,60}\bto|contract\w*\s+with|buy\w*[^.;]{0,50}\bfrom|purchas\w*[^.;]{0,50}\bfrom|lease\w*[^.;]{0,40}\b(?:to|from)|rent\w*[^.;]{0,40}\b(?:to|from))\s+(?:director\s+|board\s+member\s+)?${nm}\b`, 'i'), strong: true },
      // Anything of theirs in a money motion: "Buy Drew Patel’s used ball machine".
      { re: new RegExp(String.raw`\b${nm}['’]s\b`, 'i'), needs: MONEY_MOTION, strong: true },
      { re: new RegExp(String.raw`\b${nm}\s+(?:is|as|serves\s+as|works\s+as)\s+(?:a|an|the)?\s*(?:partner|principal|owner|co-owner|employee|officer|shareholder|member|consultant|agent)\b`, 'i'), strong: true },
      // Their name in a firm's name: "Avery Stone Consulting".
      { re: new RegExp(String.raw`\b${nm}\s+(?:&\s+|and\s+)?(?:Consulting|Associates|Partners|Group|Law|LLC|Inc|Co|Company|Agency|Landscaping|Construction|Services|Enterprises|Holdings|Realty|Insurance)\b`), strong: true },
      // The name anywhere in a money motion: asked, not decided (a director signing as an officer is common).
      { re: new RegExp(String.raw`\b${nm}\b`, 'i'), textNeeds: MONEY_MOTION, unless: new RegExp(String.raw`\b(?:moved|seconded|proposed|presented|reported|recommended)\s+by\s+(?:director\s+)?${nm}\b|\b(?:president|treasurer|secretary|vice\s+president),?\s+${nm},?\s+to\s+(?:sign|execute)\b`, 'i') },
    );
    if (sur) out.push({ re: new RegExp(String.raw`\b${sur}\s+(?:&\s+|and\s+)(?:Associates|Partners|Sons|Daughters|Co)\b|\b${sur}\s+(?:Consulting|Law|Group|LLC|Agency|Landscaping|Construction|Holdings|Enterprises|Realty|Insurance)\b`) });
  }
  return out;
}

/* Negation: "No assessment or borrowing is authorized" mentions both and suggests neither. */
const CLAUSE_BREAK = /[,;:(]|\b(?:but|however|while|whereas|then)\b/gi;
const NEG_BEFORE = /\b(?:no|not|without|nor|never|neither|rather than|instead of|avoid\w*|excluding|in lieu of)\b(?:\s+\S+){0,4}\s*$/i;
const NEG_AFTER = /^(?:\s+\S+){0,3}?\s+(?:is|are|will|shall|would|may|can)\s+(?:not|never)\s+(?:be\s+)?(?:authoriz|approv|permit|allow|levied|impos|requir|need|used|made|taken|sought|incurred)/i;
/** "will not levy … without member approval", "not without member approval", "unless the members approve": a condition put to the members, not a negation. */
const CONDITIONAL = /\bwithout\s+(?:the\s+)?(?:approval|consent|vote)\s+of\s+(?:the\s+)?(?:regular\s+)?members\b|\bwithout\s+(?:the\s+)?(?:members?['’]?|membership['’]?s?|regular\s+members['’]?)\s+(?:approval|vote|consent)\b|\bunless\s+(?:the\s+)?(?:regular\s+)?members\b|\buntil\s+(?:the\s+)?(?:regular\s+)?members\b|\bnot\s+without\b/i;
/** A negation that runs over a list: "no assessment, loan or dues increase is needed" negates all three. */
const NEG_LIST = /\b(?:no|not|without|neither|never)\s+(?:an?\s+|any\s+)?(?:[\w’'-]+\s+){0,2}?[\w’'-]+(?:\s*,\s*(?:an?\s+|any\s+)?(?:[\w’'-]+\s+){0,2}?[\w’'-]+)+,?\s+(?:or|nor|and)\s+(?:an?\s+|any\s+)?(?:[\w’'-]+\s+){0,2}[\w’'-]+/gi;
function negated(s: string, start: number, end: number): boolean {
  if (CONDITIONAL.test(s)) return false;
  for (const m of Array.from(s.matchAll(NEG_LIST))) {
    const a = m.index ?? 0;
    if (start > a && end <= a + m[0].length) return true;
  }
  let before = s.slice(0, start);
  let cut = 0;
  for (const m of Array.from(before.matchAll(CLAUSE_BREAK))) cut = (m.index ?? 0) + m[0].length;
  before = before.slice(cut);
  if (NEG_BEFORE.test(before)) return true;
  const after = s.slice(end).split(/[,;:]|\bbut\b/i)[0];
  return NEG_AFTER.test(after);
}

/* ---------------- structural detectors ---------------- */

/**
 * A mandatory charge to members, by structure rather than by name (bylaws: "any charge to the members, other
 * than dues, fees for services and charges for food and merchandise"): money (or a share of a cost) attached
 * to members, memberships or households, billed/charged/debited/owed/paid/contributed or distributed to each,
 * and not optional. A priced service ("per hour", a guest or locker fee) or a fine is not one. A disclaimer
 * ("this does not levy an assessment") never cancels a real charge; only a negation of the charge itself does.
 */
const MEMBER_UNIT = /\b(?:members?|memberships?|households?|families|family|accounts?)\b/i;
const DISTRIBUTIVE = /\b(?:each|every|all|apiece|per[\s-]+(?:regular\s+|equity\s+|associate\s+)?(?:member|membership|household|family|account))\b|-(?:household|member|membership)\b|\bamong\s+(?:the\s+|all\s+|our\s+)?(?:\d[\d,]*\s+|[a-z-]+\s+)?(?:\w+\s+)?(?:members|memberships|households)\b|\bnot\s+one\b[^.;]{0,40}\bexempt|\bwithout\s+exception\b|\bno\s+exemptions?\b/i;
const CHARGE_VERB = /\b(?:bill(?:s|ed|ing)?|invoic(?:e|es|ed|ing)|charg(?:e|es|ed|ing)|debit(?:s|ed|ing)?|owe(?:s|d)?|pa(?:y|ys|id|ying)|contribut(?:e|es|ed|ing|ion)|collect(?:s|ed|ing)?|assess(?:es|ed|ing)?|lev(?:y|ies|ied|ying)|must\s+(?:buy|purchase)|required\s+to\s+(?:buy|purchase|pay)|line\s+item|statements?|billing|added\s+to|appl(?:y|ies)\s+to|impos\w*|recover\w*)\b/i;
const COST_SHARE = /\b(?:their|its|each(?:\s+membership)?['’]s?|a|an)\s+(?:pro[- ]rata\s+|equal\s+|fair\s+|proportional\s+)?share\b|\b(?:shared|split|divided|spread|allocated|apportioned)\s+(?:equally\s+|evenly\s+|pro[- ]rata\s+)?(?:among|between|across|over)\b/i;
const OPTIONAL = /\b(?:optional(?:ly)?|voluntar\w*|opt[- ]in|no\s+(?:member|one|household)\s+(?:is|will\s+be)\s+(?:required|obligated)|not\s+required|if\s+they\s+(?:wish|choose|want)|(?:members?|those|households?)\s+who\s+(?:wish|choose|want|elect)\s+to|may\s+choose\s+to\s+(?:buy|purchase|join|participate|sponsor|donate|give|contribute|sign\s+up)|donat\w*|sponsorships?)\b/i;
const SERVICE = /\bper\s+(?:hour|lesson|visit|guest|round|session|night|class|court\s+hour|use|day|ride|cart|person|ticket|meal|event)\b|\b(?:guest|locker|cart|lesson|clinic|camp|program|rental|transfer|late)\s+(?:fees?|charges?|rates?)\b|\b(?:food|merchandise|beverages?)\s+(?:purchases?|charges?)\b/i;
const FINE = /\b(?:fines?|penalt(?:y|ies)|late\s+(?:fee|charge))\b/i;
const CONDUCT = /\b(?:members?|households?|those)\s+who\s+(?:do\s+not|don['’]t|fail\w*|neglect\w*|refus\w*|miss\w*|violat\w*|break\w*)\b|\bif\s+(?:a\s+)?(?:member|household)s?\s+(?:do(?:es)?\s+not|fails?)\b/i;
const DESCRIPTIVE = /\b(?:about|approximately|roughly|around|equivalent\s+to|works\s+out\s+to|in\s+cost|on\s+average)\b/i;
/** The initiation fee new members pay (set by the board) is not a charge to the members who already belong. */
const NEW_MEMBERS_ONLY = (s: string) => /\binitiation\s+fees?\b/i.test(s) && !/\b(?:current|existing|all|every|each)\s+(?:\w+\s+)?members?\b/i.test(s);

function memberChargeHits(ss: string[], duesUsed: Set<string>): Hit[] {
  const out: Hit[] = [];
  ss.forEach((s, i) => {
    if (!MEMBER_UNIT.test(s) || OPTIONAL.test(s) || FINE.test(s) || NEW_MEMBERS_ONLY(s)) return;
    // Money a dues change already accounts for ("raise monthly dues by $25") is dues, not a charge.
    const money = figures(s).filter((f) => f.type === 'money' && !duesUsed.has(`${i}:${f.start}`));
    const share = COST_SHARE.exec(s);
    if (!money.length && !share) return;
    if (money.length && SERVICE.test(s) && !/\b(?:mandatory|required)\b/i.test(s)) return;
    const verb = CHARGE_VERB.exec(s);
    const dist = DISTRIBUTIVE.exec(s);
    if (!verb && !dist && !share) return;
    // The amount charged is the one nearest the member word ("$121,200 … $337 on each membership" → $337).
    const unitAt = MEMBER_UNIT.exec(s)!.index;
    const near = money.slice().sort((a, b) => Math.abs(a.start - unitAt) - Math.abs(b.start - unitAt))[0];
    const anchor = near ?? { start: share!.index, end: share!.index + share![0].length };
    // A negation of the charge itself ("Members will not be billed $337"), judged at the verb and the amount.
    if (verb && negated(s, verb.index, verb.index + verb[0].length) && money.every((m) => negated(s, m.start, m.end))) return;
    if (!verb && money.length && money.every((m) => negated(s, m.start, m.end))) return;
    const soft = CONDUCT.test(s) || /\bminimums?\b/i.test(s) || (!verb && DESCRIPTIVE.test(s));
    const ends = [anchor.end, verb ? verb.index + verb[0].length : 0, dist ? dist.index + dist[0].length : 0, share ? share.index + share[0].length : 0];
    const starts = [anchor.start, verb?.index ?? anchor.start, dist?.index ?? anchor.start, share?.index ?? anchor.start];
    out.push({ i, start: Math.min(...starts), end: Math.max(...ends), strong: !soft });
  });
  return out;
}

/** Real property, and what makes a phrase about it something else ("pool heater", "Court 8 naming rights"). */
const REAL_NOUN = /\b(?:land|lands|property|properties|parcels?|lots?|acres?|acreage|real\s+estate|clubhouse|buildings?|premises|grounds|frontage|courts?|pool|parking|site|roof|rooftop|strip|field|space|shop|snack\s+bar|facility|facilities)\b/gi;
const REAL_HEAD = /^(?:land|lands|property|properties|parcels?|lots?|acres?|acreage|estate|clubhouse|buildings?|premises|grounds|frontage|courts?|pool|parking|site|roof|rooftop|strip|field|space|shop|bar|facility|facilities|area|house)$/i;
const PHRASE_STOP = /^(?:to|for|from|with|along|at|on|in|and|or|as|under|by|of|that|which|who|into|onto|across|near|behind|beside|giving|including|plus|until|through|over|during|instead|now|next)$/i;
const DETERMINER = /^(?:the|a|an|our|its|their|this|that|club['’]s|association['’]s)$/i;
const PRONOUN = /^(?:it|them|this|that|same)$/i;
const words = (x: string) => Array.from(x.matchAll(/[A-Za-z0-9][\w’'&]*(?:-[\w’'&]+)*\.?/g)).map((m) => ({ w: m[0].replace(/\.$/, ''), start: m.index ?? 0, end: (m.index ?? 0) + m[0].length, dot: m[0].endsWith('.') }));
/** The thing a verb acts on: "the north parking lot" (head "lot"), skipping a recipient that comes first ("Sell to Acme Inc. the back lot"). */
function objectOf(win: string): { head: string; end: number } | null {
  let ws = words(win);
  if (!ws.length) return null;
  if (/^(?:of)$/i.test(ws[0].w)) ws = ws.slice(1);
  if (/^to$/i.test(ws[0]?.w ?? '')) {
    const k = ws.findIndex((x, j) => j > 0 && j <= 7 && DETERMINER.test(x.w));
    if (k < 0) return null;
    ws = ws.slice(k);
  }
  // The head is the last word before a preposition; numbers after a noun label it ("Courts 9–10", "Lot 4").
  let head: string | null = null, end = 0;
  for (let j = 0; j < ws.length && j < 8; j++) {
    const x = ws[j];
    if (j > 0 && /[,;.]/.test(win.slice(ws[j - 1].end, x.start))) break;
    if (PHRASE_STOP.test(x.w)) break;
    if (DETERMINER.test(x.w) && head == null) continue;
    if (!(/^[\d-]+[a-z]?$/i.test(x.w) && head)) head = x.w;
    end = x.end;
    if (x.dot && !/^(?:inc|co|st|ltd|corp)$/i.test(x.w)) break;
  }
  return head ? { head, end } : null;
}
/** Anywhere in the window, a real-property noun phrase ("on the clubhouse roof"). */
function realPhraseIn(win: string): boolean {
  for (const m of Array.from(win.matchAll(REAL_NOUN))) {
    const o = objectOf(win.slice(m.index ?? 0));
    if (o && REAL_HEAD.test(o.head)) return true;
  }
  return false;
}
const CONVEY = /\b(?:sell|sells|selling|sold|sale\s+of|convey\w*|dispos\w*\s+of|donat\w*|transfer\w*|swap\w*|exchang\w*|trad(?:e|es|ed|ing)|deed(?:s|ed|ing)?|quitclaim\w*|mortgag\w*|encumb\w*|pledg\w*|hypothecat\w*)\b/gi;
const LEASE = /\b(?:leas(?:e|es|ed|ing)|sublease\w*|licen[cs](?:e|es|ed|ing)|rent(?:s|ed|ing)?|right\s+to\s+(?:use|occupy|install)|rights?\s+to\s+(?:use|occupy|install)|use\s+(?:rights?|agreement)|occupancy\s+agreement|concession)\b/i;

/**
 * Selling, giving away, exchanging, mortgaging or otherwise encumbering real property, or leasing it (or licensing
 * a use of it) for longer than five years (the bylaws' limits on the board; terms in years and months, renewal
 * options included). A lease or sale of personal property, or of naming rights, is not.
 */
/**
 * Discipline by EFFECT, not by the word "suspend" (round 7: an "administrative hold" that disables one
 * member's gate, court and pool access is a suspension, whatever it is called). A sentence that (a) names
 * or identifies one member, household or account and (b) holds, freezes, pauses, deactivates, disables,
 * blocks, revokes or restricts that member's membership, access, privileges, booking or gate card is
 * discipline (Corp. Code §7341). Not: a pause the member asked for ("at her request", "John Doe's request
 * for a leave"), lifting a hold, or a closure for everyone (no one member is identified).
 */
const CLASS_WORD = String.raw`(?:Regular|Associate|Equity|Junior|Social|Family|Weekday|Senior|Corporate|Honorary|Life|Club|All|Each|Every|Any|The|This|That|Our|Board|Pool|Tennis|Golf|Fitness)`;
const MEMBER_ID = new RegExp([
  String.raw`\b[Mm]ember(?:ship)?s?\s+(?:#\s*|[Nn]o\.?\s*|[Nn]os\.?\s*)?\d+`,
  String.raw`\b[Aa]ccounts?\s+(?:#\s*|[Nn]o\.?\s*|[Nn]os\.?\s*)?\d+`,
  String.raw`\b[Mm]ember\s+(?!${CLASS_WORD}\b)[A-Z][\w.'’-]*(?:\s+[A-Z][\w.'’-]*){0,2}`,
  String.raw`\b(?!${CLASS_WORD}\b)[A-Z][\w'’-]+\s+(?:households?|famil(?:y|ies)|accounts?|memberships?)\b`,
  // Plural surnames: "bar the Smiths", "the Smith and Jones families" (above).
  String.raw`\bthe\s+(?!${CLASS_WORD}\b)[A-Z][a-z]+(?:s|es)\b(?!\s+(?:Committee|Club|Rules?|Courts?|Pool|Bylaws|Board))`,
  String.raw`\b(?:Mr|Mrs|Ms|Dr)\.?\s+[A-Z][\w'’-]+`,
  String.raw`\b(?!${CLASS_WORD}\b)[A-Z][a-z]+\s+(?:[A-Z]\.\s+)?[A-Z][\w'-]+['’]s\b`,
].join('|'));
/**
 * Round 8: members identified by REFERENCE rather than by name or number: "the households identified in the
 * attached incident report", "the members listed in Exhibit A", "those involved in the July 4 incident",
 * "the individuals named in the GM's memo", "the family discussed in executive session", "the above-named
 * members", "members who violated the guest policy". Specific people, picked out by a document, a list, an
 * incident, a past act or a prior discussion. A rule for everyone ("members may not bring glass") names no one.
 */
const PERSON_NOUN = String.raw`(?:members?|memberships?|households?|famil(?:y|ies)|individuals?|persons?|people|players?|guests?|parties|party|juniors?|accounts?|residents?|participants?|respondents?|those|anyone|everyone|parents?|children)`;
const REF_VERB = String.raw`(?:identified|listed|named|described|discussed|referenced|referred\s+to|mentioned|cited|specified|set\s+(?:forth|out)|noted|involved|implicated|reported|responsible|appearing|shown|included|captured|recorded|observed|seen|written\s+up)`;
const REF_TARGET = new RegExp([
  // "the households identified in the attached incident report", "those involved in the July 4 incident"
  String.raw`\b${PERSON_NOUN}\s+(?:who\s+(?:were|was|are|is|have\s+been|has\s+been)\s+|that\s+(?:were|was|are)\s+)?${REF_VERB}\b`,
  // "the above-named members", "the aforementioned household", "said member", "the following members"
  String.raw`\b(?:above|below|aforementioned|aforesaid|said|foregoing|following|subject|referenced|identified|listed|named)(?:[- ](?:named|listed|identified|referenced|mentioned))?\s+${PERSON_NOUN}\b`,
  // "the member in question", "the households at issue", "members on the attached list", "members in Exhibit A"
  String.raw`\b${PERSON_NOUN}\s+(?:in\s+question|at\s+issue|concerned|(?:in|on|from)\s+(?:the\s+)?(?:attached|enclosed|accompanying|following|confidential)?\s*(?:Exhibit|Attachment|Appendix|Schedule|list|roster|report|memo|letter))\b`,
  // A past act picks out the people who did it: "members who violated the guest policy in July".
  String.raw`\b${PERSON_NOUN}\s+who\s+(?:violated|broke|fought|damaged|vandali[sz]ed|harass(?:ed)?|threatened|assaulted|caused|engaged\s+in|participated\s+in|took\s+part\s+in|were\s+(?:cited|warned|involved|responsible|found))\b`,
].join('|'), 'i');
/** Effects that bar people from something by name of the place: "bar … from the pool", "prohibit … from entering". */
const BAR_EFFECT = /\b(?:[Bb]ar|[Bb]ars|[Bb]an|[Bb]ans|prohibit\w*|forbid\w*|exclud(?:e|es|ed|ing)|disallow\w*|trespass\w*)\b[^.;]{0,120}?\bfrom\b|\b(?:[Bb]ar|[Bb]an)\s+(?:the|those|these|all|any|said|each|both|him|her|them)\b|\b(?:not|no\s+longer)\s+(?:be\s+)?(?:permitted|allowed|welcome)\b|\b(?:may|can|will|shall|must)\s+(?:not|no\s+longer|never\s+again)\s+(?:use|enter|access|book|reserve|attend|play|visit|come\s+to|bring\s+guests)\b|\bpersona\s+non\s+grata\b|\bturn\w*\s+(?:\w+\s+){0,6}?away\b|\b(?:refus\w*|deny|denied|denying)\s+(?:them\s+|him\s+|her\s+)?(?:entry|admission|admittance|entrance)\b|\bsend\w*\s+(?:\w+\s+){0,4}?away\b|\b(?:not|no\s+longer)\s+(?:be\s+)?admit(?:ted)?\b/i;
/** A sanction without a named restriction: a warning, reprimand, probation, censure, fine for conduct. */
const SANCTION = /\b(?:reprimand\w*|censur\w*|probation\w*|disciplin\w*|sanction\w*|written\s+warnings?|formal\s+warnings?|final\s+warnings?|fin(?:e|ed|es)\b[^.;]{0,40}\b(?:conduct|violation|incident|behaviou?r)|(?:consequences?|penalt(?:y|ies)|punishment)\s+for\b)\b/i;
/** Effects that take a membership away on their own: a hold, freeze, pause, deactivation, suspension, ban. */
const HOLD_EFFECT = /\b(?:on\s+(?:an?\s+)?(?:\w+\s+)?hold|(?:administrative|disciplinary|account|membership|billing|temporary|indefinite)\s+hold|hold\s+on|freez\w*|froze\w*|paus\w*|deactivat\w*|suspen\w*|expel\w*|expulsion|bann?(?:ed|ing|s)?\b|barr(?:ed|ing)|bar\s+(?:him|her|them)|lock\w*\s+out)/i;
/** Effects that restrict something named: disabling, blocking, revoking, restricting, removing, denying, cutting off. */
const RESTRICT_EFFECT = /\b(?:disabl\w*|block\w*|revok\w*|revocation|restrict\w*|remov\w*|deny|denied|denying|withdraw\w*|take\s+away|taking\s+away|tak(?:e|es|ing)\s+(?:\w+\s+){1,3}away|strip\w*|cut\w*\s+off|shut\w*\s+off|turn\w*\s+off|cancel\w*|lock\w*|terminat\w*|limit\w*|no\s+longer\s+(?:have|be\s+able|be\s+allowed|be\s+permitted))\b/i;
const ACCESS_OBJ = /\b(?:access|privileges?|booking\w*|book\s+courts?|reservations?|gate\s*(?:card|code|fob)?|key\s*(?:fob|card)|fob|access\s+card|membership\s+card|card|charging|account|membership|entry|use\s+of)\b/i;
const VOLUNTARY = /\b(?:at\s+(?:the\s+)?(?:(?:member|family|household)['’]s|their|his|her|its)\s+(?:own\s+)?request|request(?:ed|s)?\s+by\s+(?:the\s+)?(?:member|family|household)|(?:has|have|had)\s+requested|['’]s\s+(?:written\s+)?request|(?:member|family|household|he|she|they)\s+(?:asked|requested|applied)|voluntar\w*|leave\s+of\s+absence|medical\s+leave|military\s+leave|parental\s+leave)\b/i;
const RESTORE = /\b(?:lift\w*|releas\w*|restor\w*|reinstat\w*|reactivat\w*|unfreez\w*|unblock\w*|re-?enabl\w*|end(?:s|ing)?\s+the\s+(?:\w+\s+)?(?:hold|suspension|freeze|pause))\b/i;
const BANKISH = /\b(?:bank\w*|vendor|supplier|checking|savings|credit|loan|brokerage|merchant|utility|escrow|investment|operating|reserve|payroll|card\s+processor|Fargo|Chase|Schwab|Amex|PayPal|Stripe)\b/i;
/**
 * Who a sentence targets: a member named or numbered (MEMBER_ID), or people picked out by reference
 * (REF_TARGET). With a restriction (a hold, a restriction of access, a bar from a place) or a sanction,
 * that is discipline, whatever it is called. A guest barred for conduct is targeted too: not a member, so
 * §7341 may not apply, but it is the same kind of decision about named people, and is reviewed as one.
 */
function targetIn(s: string): RegExpExecArray | null {
  const id = MEMBER_ID.exec(s);
  if (id && !(/\saccounts?$/i.test(id[0]) && BANKISH.test(s))) return id;
  return REF_TARGET.exec(s);
}
/** A credential: a card, fob, key, badge, code. */
const CREDENTIAL = String.raw`(?:(?:gate|access|key|member(?:ship)?|entry|door|parking|pool|ID)\s+)?(?:credentials?|cards?|fobs?|keys?|badges?|tags?|stickers?|codes?|transponders?|wristbands?)`;
/** The thing restricted is a lost, stolen or replaced credential. */
const LOST_CREDENTIAL = new RegExp(String.raw`^\s*(?:the\s+|its\s+|their\s+|his\s+|her\s+|that\s+)?(?:lost|missing|stolen|old|previous|former|damaged|broken|compromised|replaced|duplicate|misplaced|expired)\s+(?:\w+\s+){0,2}?${CREDENTIAL}\b`, 'i');
/** Replacing a credential, and the motion saying privileges stay as they are. */
const CREDENTIAL_SWAP = new RegExp(String.raw`\b(?:replac\w*|reissu\w*|re-issu\w*|issu\w*\s+(?:a\s+)?(?:new|replacement))\b[^.;]{0,40}${CREDENTIAL}|\b(?:lost|missing|stolen)\s+(?:\w+\s+){0,2}?${CREDENTIAL}\b`, 'i');
const PRIVILEGES_KEPT = /\b(?:all\s+)?(?:membership\s+)?privileges\s+(?:remain|are|stay|will\s+(?:remain|stay|be))\s+(?:unchanged|unaffected|intact|the\s+same|in\s+(?:full\s+)?(?:force|effect))|\b(?:no|without\s+any)\s+(?:change|restriction|reduction|suspension)\s+(?:to|in|of)\s+(?:any\s+|the\s+)?(?:membership\s+)?privileges\b/i;
function credentialOnly(s: string, eff: RegExpExecArray, all: string): boolean {
  if (BAR_EFFECT.test(s) || SANCTION.test(s)) return false;
  const after = s.slice(eff.index + eff[0].length);
  if (LOST_CREDENTIAL.test(after)) return true;
  // "Deactivate the gate credential of Membership 123 and issue a replacement. Privileges remain unchanged."
  return CREDENTIAL_SWAP.test(all) && PRIVILEGES_KEPT.test(all) && new RegExp(String.raw`^\s*(?:the\s+|its\s+|their\s+)?(?:\w+\s+){0,2}?${CREDENTIAL}\b`, 'i').test(after);
}
/** Round 8 (discipline facts): who a discipline motion targets, as written ("the households named in the attached conduct report"). */
export function disciplineParties(text: string): string | null {
  const ss = sentences(String(text ?? ''));
  for (const s of ss) {
    const id = targetIn(s);
    // The whole reference: "the households named in the attached conduct report", up to the end of the clause.
    if (id) return s.slice(id.index).split(/[,;:.]|\s+(?:for|from|until|through|due\s+to|because|while|and\s+(?:deny|bar|suspend|revoke|restrict))\s/i)[0].trim().slice(0, 120);
  }
  return null;
}
function disciplineByEffect(ss: string[]): Hit[] {
  const out: Hit[] = [];
  const all = ss.join(' ');
  ss.forEach((s, i) => {
    let id = targetIn(s);
    // "Regarding the members listed in Exhibit A. Suspend their pool privileges": the next sentence acts on them.
    if (!id && i > 0 && /\b(?:their|them|they|its|his|her|these\s+(?:members|households|individuals|families))\b/i.test(s) && targetIn(ss[i - 1])) id = /\b(?:their|them|they|its|his|her|these\s+(?:members|households|individuals|families))\b/i.exec(s);
    if (!id) return;
    if (VOLUNTARY.test(s) || RESTORE.test(s)) return;
    const hold = HOLD_EFFECT.exec(s);
    const restrict = RESTRICT_EFFECT.exec(s);
    const eff = hold ?? (restrict && ACCESS_OBJ.test(s) ? restrict : null) ?? BAR_EFFECT.exec(s) ?? SANCTION.exec(s);
    if (!eff) return;
    // Round 8: replacing a lost or stolen credential (deactivating the missing card, issuing a new one) restricts a
    // piece of plastic, not a member's privileges. Not discipline, as long as nothing else is restricted.
    if (credentialOnly(s, eff, all)) return;
    const a = Math.min(id.index, eff.index), b = Math.max(id.index + id[0].length, eff.index + eff[0].length);
    out.push({ i, start: a, end: b, strong: true });
  });
  return out;
}

/**
 * Round 8: a lease's term the way a contract's price is read: the initial term, every extension the club can't
 * get out of, and the renewal options it can. "An initial term of four years. It automatically continues for
 * another two years, with no right for the club to terminate" is SIX unavoidable years, not four.
 *  - mandatoryMonths: continuations with no club right to terminate (or "the club waives…", "non-cancellable");
 *  - optionalMonths: renewal options, or continuations the club may end;
 *  - unknownMonths: automatic continuations whose termination right the motion doesn't state.
 */
export type LeaseTerm = { sentence: number; phrase: string; initialMonths: number; mandatoryMonths: number; optionalMonths: number; unknownMonths: number; clubCanTerminate: boolean | null; unavoidableMonths: number; licence: boolean;
  /** Round 10: extensions the tenant controls (the club can't refuse them): counted in mandatoryMonths, shown on their own. */
  tenantMonths?: number;
  /** Round 10: the dates the wording gives ("from January 1, 2027 through December 31, 2032"), ISO, when it gives them. */
  startISO?: string | null; endISO?: string | null;
};
/** Round 10: an extension or renewal the TENANT controls: from the club's side it is unavoidable. */
const TENANT_OPTION = /\b(?:tenant|lessee|operator|licensee|concessionaire|vendor|they)\b[^.;]{0,40}\b(?:may|can|could|has\s+(?:the\s+|an?\s+)?(?:sole\s+)?(?:right|option)\s+to|holds?\s+(?:the\s+|an?\s+)?(?:right|option)\s+to|is\s+entitled\s+to)\s+(?:\w+\s+){0,2}?(?:extend|renew|continue)\w*|\bat\s+(?:the\s+)?(?:tenant|lessee|operator|licensee)['’]s\s+(?:sole\s+)?(?:option|election|discretion)|\b(?:controlled|exercisable)\s+(?:entirely\s+|solely\s+|only\s+)?by\s+the\s+(?:tenant|lessee|operator|licensee)\b|\b(?:tenant|lessee|operator|licensee)['’]s\s+(?:sole\s+)?(?:option|right)\s+to\s+(?:extend|renew)/i;
const MONTH_NAMES_FULL = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const DATE_RE = String.raw`(?:(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.?\s+\d{1,2}(?:st|nd|rd|th)?,?\s+(?:19|20)\d\d|(?:19|20)\d\d-\d{2}-\d{2})`;
const DATE_RANGE = new RegExp(String.raw`\b(?:from|beginning|commencing|starting|effective)\s+(?:on\s+)?(${DATE_RE})\s*(?:,\s*)?(?:through|thru|to|until|till|and\s+ending(?:\s+on)?|ending(?:\s+on)?|and\s+expiring(?:\s+on)?|expiring(?:\s+on)?|[-–—])\s+(?:on\s+)?(${DATE_RE})`, 'i');
/** "January 1, 2027" or "2027-01-01" as a UTC date. */
export function parseDate(x: string): Date | null {
  const iso = /^((?:19|20)\d\d)-(\d{2})-(\d{2})$/.exec(x.trim());
  if (iso) return new Date(Date.UTC(+iso[1], +iso[2] - 1, +iso[3]));
  const m = /^([a-z]+)\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+((?:19|20)\d\d)$/i.exec(x.trim());
  if (!m) return null;
  const mi = MONTH_NAMES_FULL.findIndex((n) => n.startsWith(m[1].toLowerCase().slice(0, 3)));
  return mi < 0 ? null : new Date(Date.UTC(+m[3], mi, +m[2]));
}
/** Whole months and leftover days from `a` up to (not including) `b`, as months (a day is 1/30.4375 of a month). */
export function monthsBetween(a: Date, b: Date): number {
  let months = 0;
  const at = (n: number) => new Date(Date.UTC(a.getUTCFullYear(), a.getUTCMonth() + n, a.getUTCDate()));
  while (at(months + 1) <= b) months++;
  const days = Math.round((b.getTime() - at(months).getTime()) / 86400000);
  return months + days / 30.4375;
}
/** A lease stated by its dates: the term runs through the end of the last day named (inclusive). */
export function leaseDates(s: string): { months: number; start: string; end: string } | null {
  const m = DATE_RANGE.exec(s);
  if (!m) return null;
  const a = parseDate(m[1]), b = parseDate(m[2]);
  if (!a || !b || b < a) return null;
  const endExcl = new Date(b.getTime() + 86400000);
  return { months: monthsBetween(a, endExcl), start: a.toISOString().slice(0, 10), end: b.toISOString().slice(0, 10) };
}
const CONTINUE_WORD = /\b(?:continu\w*|renew\w*|extend\w*|extension|roll\w*\s+over|automatic\w*)\b/i;
const NO_CLUB_EXIT = /\bno\s+(?:right|option)\s+(?:for\s+the\s+club\s+)?to\s+(?:terminate|cancel|end|exit)|\b(?:club|we)\s+(?:may|can|could|shall|will)\s*not\s+(?:terminate|cancel|end)|\bcannot\s+(?:terminate|cancel)|\bwithout\s+(?:a|any)\s+(?:club\s+)?(?:right|option)\s+to\s+(?:terminate|cancel)|\bnon-?(?:cancel+able|terminable)\b|\bwaiv\w*\s+(?:its|the|any)\s+right\s+to\s+(?:terminate|cancel)/i;
const CLUB_EXIT = /\b(?:club|either\s+party|we|lessor|landlord)\s+(?:may|can)\s+(?:terminate|cancel|end|decline)|\b(?:retains?|keeps?|has|with)\s+(?:the\s+|a\s+)?right\s+to\s+(?:terminate|cancel)|\bat\s+the\s+club['’]s\s+(?:option|election)|\b(?:renewal|extension)\s+options?\b|\boption\s+to\s+(?:renew|extend)\b|\bunless\s+the\s+club\s+(?:terminates|cancels|gives)/i;
function leaseTermsIn(ss: string[]): LeaseTerm[] {
  const out: LeaseTerm[] = [];
  ss.forEach((s, i) => {
    const lease = LEASE.exec(s);
    if (!lease) return;
    // The lease's own sentence, then sentences that carry it on ("It automatically continues for another two years…").
    const follow: string[] = [];
    for (let k = i + 1; k < ss.length && k <= i + 2; k++) {
      if (LEASE.test(ss[k]) && !/^\s*(?:it|the\s+lease|this\s+lease|the\s+term|that\s+term|the\s+agreement)\b/i.test(ss[k])) break;
      if (/^\s*(?:it|the\s+lease|this\s+lease|the\s+term|that\s+term|the\s+agreement|the\s+club|either|after)\b/i.test(ss[k]) || CONTINUE_WORD.test(ss[k])) follow.push(ss[k]);
      else break;
    }
    const chunks = [s, ...follow];
    let initial = 0, mandatory = 0, optional = 0, unknown = 0;
    let any = false;
    let exit: boolean | null = null;
    const all = chunks.join(' ');
    // The club's own exit right; an option the tenant holds says nothing about it (round 10).
    const clubSide = all.replace(new RegExp(TENANT_OPTION.source, 'gi'), ' ');
    if (NO_CLUB_EXIT.test(clubSide)) exit = false;
    else if (CLUB_EXIT.test(clubSide)) exit = true;
    let tenant = 0;
    let startISO: string | null = null, endISO: string | null = null;
    chunks.forEach((c, ci) => {
      // Days and weeks count too ("five years and one day" is longer than five years).
      const durs = figures(c).filter((f) => f.type === 'duration' && /^(?:y|mo|d|w)/i.test(f.unit ?? ''));
      // Round 10: a term given by its dates: "from January 1, 2027 through December 31, 2032" is six years.
      const dated = leaseDates(c);
      if (dated && !durs.some((d) => /^(?:y|mo)/i.test(d.unit ?? ''))) { any = true; initial = Math.max(initial, dated.months); startISO = dated.start; endISO = dated.end; return; }
      if (dated) { startISO = dated.start; endISO = dated.end; }
      if (!durs.length) return;
      any = true;
      const tenantChunk = TENANT_OPTION.test(c);
      const base: Figure[] = [];
      for (const d of durs) {
        const near = c.slice(Math.max(0, d.start - 45), d.start);
        const tail = c.slice(d.end, d.end + 25);
        const optionTail = /^\s*(?:renewal|extension|option)/i.test(tail);
        const cont = optionTail || /\b(?:another|additional|further|more|second|renewal|extension|continu\w*|renew\w*|extend\w*|roll\w*\s+over)\b[^.;]{0,25}$/i.test(near) || (ci > 0 && CONTINUE_WORD.test(c));
        if (!cont) { base.push(d); continue; }
        const cnt = /\b(\d+|one|two|three|four|five|an?)\s+(?:additional\s+|further\s+)?$/i.exec(c.slice(Math.max(0, d.start - 20), d.start))?.[1]?.toLowerCase();
        const n = optionTail ? (cnt == null ? 1 : ({ a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5 } as Record<string, number>)[cnt] ?? Number(cnt)) : 1;
        const months = d.value * (Number.isFinite(n) ? n : 1);
        // An extension the tenant controls can't be refused by the club: unavoidable (round 10). A renewal option
        // is otherwise the club's choice; an automatic continuation is the club's only if it may end it.
        if (tenantChunk) { mandatory += months; tenant += months; }
        else if (optionTail || /\boptions?\b/i.test(near)) optional += months;
        else if (exit === false) mandatory += months;
        else if (exit === true) optional += months;
        else unknown += months;
      }
      // "five years and one month": the parts add up.
      for (let k = 0; k < base.length; k++) {
        let sum = base[k].value;
        while (k + 1 < base.length && /^\s*(?:,\s*)?(?:and|plus)?\s*$/i.test(c.slice(base[k].end, base[k + 1].start)) && c.slice(base[k].end, base[k + 1].start).trim() !== '') { sum += base[k + 1].value; k++; }
        initial = Math.max(initial, sum);
      }
    });
    if (!any) return;
    const licence = /^(?:licen|right|use|occupancy|concession)/i.test(lease[0]);
    out.push({ sentence: i, phrase: chunks.join(' ').replace(/[.!?;]+$/, ''), initialMonths: initial, mandatoryMonths: mandatory, optionalMonths: optional, unknownMonths: unknown, clubCanTerminate: exit, unavoidableMonths: initial + mandatory, licence, tenantMonths: tenant, startISO, endISO });
  });
  return out;
}
/** The lease terms in a motion's wording (for the lease facts). */
export const leaseTerms = (text: string): LeaseTerm[] => leaseTermsIn(sentences(String(text ?? '')));

function realPropertyHits(ss: string[], maxMonths = 60): Hit[] {
  const out: Hit[] = [];
  const terms = leaseTermsIn(ss);
  ss.forEach((s, i) => {
    for (const m of Array.from(s.matchAll(CONVEY))) {
      const at = (m.index ?? 0) + m[0].length;
      const obj = objectOf(s.slice(at, at + 120));
      if (!obj || !REAL_HEAD.test(obj.head)) continue;
      out.push({ i, start: m.index ?? 0, end: at + obj.end, strong: true });
      break;
    }
    const lease = LEASE.exec(s);
    if (!lease) return;
    const t = terms.find((x) => x.sentence === i);
    if (!t) return;
    // Renewal options and continuations count toward the term (most restrictive); the unavoidable term alone
    // (initial + extensions the club can't end) states it outright.
    const total = t.initialMonths + t.mandatoryMonths + t.optionalMonths + t.unknownMonths;
    if (total <= maxMonths) return;
    const after = s.slice(lease.index + lease[0].length);
    const obj = objectOf(after);
    const real = (obj && REAL_HEAD.test(obj.head)) || realPhraseIn(after) || realPhraseIn(s) || !obj || PRONOUN.test(obj.head);
    if (!real) return; // "Lease two golf carts for 72 months"
    const durs = figures(s).filter((f) => f.type === 'duration');
    out.push({ i, start: lease.index, end: durs.length ? Math.max(...durs.map((d) => d.end)) : lease.index + lease[0].length, strong: t.unavoidableMonths > maxMonths && !t.licence });
  });
  return out;
}

/** Membership caps the bylaws set (Oak Valley §2.2: 360 Regular, 40 Associate), when the club has them on file. */
export type MembershipCaps = { regular?: number | null; associate?: number | null };
export type MembershipCount = { cls: 'regular' | 'associate' | 'other'; n: number; kind: 'total' | 'add' | 'mention'; phrase: string; i: number; start: number; end: number; over: boolean; cap: number | null };
const TOTAL_BEFORE = /\b(?:up\s+to|total\s+(?:of\s+)?|totall?ing|bringing\s+(?:the\s+)?(?:total|number|roster|count)\s+(?:of\s+\w+\s+)?to|to|cap\s+(?:of|at)|limit\s+(?:of|to|at)|maximum\s+of|at\s+most|no\s+more\s+than|allow\w*|permit\w*|authoriz\w*|as\s+many\s+as)\s*(?:a\s+)?$/i;
const ADD_BEFORE = /\b(?:admit\w*|add\w*|accept\w*|elect\w*|another)\s+$/i;
/**
 * Counts of memberships the wording sets: "up to 50 Associate Memberships", "bringing the total to 372 Regular
 * Memberships", "from 360 to 400", "Allow 45 Associate Memberships". A total above the bylaws' cap raises it.
 */
export function membershipCounts(text: string, caps: MembershipCaps = {}): MembershipCount[] {
  const out: MembershipCount[] = [];
  const capOf = (cls: string) => (cls === 'associate' ? caps.associate ?? null : cls === 'regular' ? caps.regular ?? null : null);
  sentences(String(text ?? '')).forEach((s, i) => {
    for (const f of figures(s)) {
      if (f.type !== 'count' || !/^member/i.test(f.unit ?? '')) continue;
      const adj = f.raw.split(/\s+/).slice(1, -1);
      const named = adj.filter((w) => /^[A-Z]/.test(w) && !/^(?:New|Additional|More|Current|Existing|Regular|Associate|Equity)$/.test(w));
      const cls = adj.some((w) => /^associate$/i.test(w)) ? 'associate' : adj.some((w) => /^(?:regular|equity)$/i.test(w)) ? 'regular' : named.length ? 'other' : 'regular';
      const before = s.slice(Math.max(0, f.start - 60), f.start);
      const add = ADD_BEFORE.test(before) || adj.some((w) => /^(?:new|additional|more)$/i.test(w));
      const kind: MembershipCount['kind'] = !add && TOTAL_BEFORE.test(before) ? 'total' : add ? 'add' : 'mention';
      const cap = capOf(cls);
      out.push({ cls, n: f.value, kind, phrase: f.raw, i, start: f.start, end: f.end, over: kind === 'total' && cap != null && f.value > cap, cap });
    }
    // "the number of Regular Memberships from 360 to 400": the second figure is the new total.
    const ft = /\b(?:number|cap|limit|count|maximum)\s+(?:of|on)\s+(?:(regular|associate|equity)\s+)?(?:members|memberships)\s+from\s+(\d[\d,]*)\s+to\s+(\d[\d,]*)/i.exec(s)
      ?? /\bfrom\s+(\d[\d,]*)\s+to\s+(\d[\d,]*)\s+(?:(regular|associate|equity)\s+)?memberships?\b/i.exec(s);
    if (ft) {
      const nums = ft.slice(1).filter((x) => x && /^\d/.test(x)).map((x) => Number(x.replace(/,/g, '')));
      const c = (ft.slice(1).find((x) => x && /^[a-z]/i.test(x)) ?? 'regular').toLowerCase();
      const cls = c === 'associate' ? 'associate' : 'regular';
      const n = nums[nums.length - 1];
      const cap = capOf(cls);
      const same = out.find((o) => o.i === i && o.n === n);
      if (same) { same.kind = 'total'; same.over = cap != null && n > cap; }
      else out.push({ cls, n, kind: 'total', phrase: ft[0], i, start: ft.index, end: ft.index + ft[0].length, over: cap != null && n > cap, cap });
    }
  });
  return out;
}

/**
 * Topics the bylaws themselves govern. A motion that sets a different value for one is a bylaw amendment
 * whatever it is called ("Board policy: directors may serve three consecutive full terms"). `clause` is the
 * letter of an Oak Valley-style §12.3 list ("amendments requiring member approval") the topic falls under.
 */
export type GovernedTopic = { topic: string; label: string; clause: 'a' | 'b' | 'c' | 'd' | 'e' | null; phrase: string; sentence: string };
const NUMW = String.raw`(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|thirty|forty-eight|unlimited)`;
const RULE_MARK = /\b(?:policy|henceforth|hereafter|going\s+forward|from\s+now\s+on|in\s+(?:the\s+)?future|interpretation|resolved\s+that|resolution|may|shall|will\s+be|no\s+longer|without\s+a\s+(?:board\s+)?vote)\b/i;
const TOPICS: { topic: string; label: string; clause: GovernedTopic['clause']; re: RegExp; needsRule?: boolean }[] = [
  { topic: 'board_size', label: 'the number of directors', clause: 'a', re: new RegExp(String.raw`\b(?:reduc|increas|expand|shrink|enlarg|chang|cut|grow|set)\w*\s+(?:the\s+)?(?:size\s+of\s+the\s+)?board\b[^.;]{0,40}\b${NUMW}\b|\bboard\s+(?:of\s+directors\s+)?(?:shall\s+|will\s+|to\s+)?(?:consist|be\s+composed|comprise)\w*\s+(?:of\s+)?${NUMW}\b|\bnumber\s+of\s+directors\b|\bfrom\s+${NUMW}\s+to\s+${NUMW}\s+directors\b`, 'i') },
  { topic: 'director_terms', label: 'directors’ terms', clause: 'a', re: new RegExp(String.raw`\b(?:directors?|board\s+members?)\b[^.;]{0,40}\b(?:may|shall|can|will|to)\s+serve\s+(?:up\s+to\s+|no\s+more\s+than\s+|more\s+than\s+|a\s+maximum\s+of\s+)?${NUMW}\b[^.;]{0,30}\bterms?\b|\bterm\s+limits?\b[^.;]{0,30}\bdirectors?|\bdirectors?['’]?\s+term\s+limits?\b|\b(?:director|board)\s+terms?\b[^.;]{0,30}\b${NUMW}\s+years?\b|\bconsecutive\s+(?:full\s+)?terms?\b`, 'i') },
  { topic: 'director_election', label: 'how directors are elected or removed', clause: 'a', re: /\b(?:elect\w*|remov\w*)\s+(?:of\s+)?(?:the\s+)?directors?\b[^.;]{0,50}\b(?:by\s+(?:the\s+)?(?:board|president|acclamation|plurality)|without\s+(?:a\s+)?(?:member|ballot))/i },
  { topic: 'vacancies', label: 'how board vacancies are filled', clause: null, re: /\b(?:fill\w*|appoint\w*)\b[^.;]{0,50}\bvacanc\w*|\bvacanc\w*[^.;]{0,50}\b(?:filled|appointed)\s+by\b/i, needsRule: true },
  { topic: 'board_quorum', label: 'the board’s quorum', clause: null, re: new RegExp(String.raw`\bquorum\b[^.;]{0,30}\b(?:is|shall\s+be|will\s+be|be\s+(?:set|reduced|changed|lowered|raised)\s+to|to)\s+(?:a\s+|one-|one\s+)?(?:${NUMW}|majority|third|half|quarter)\b`, 'i') },
  { topic: 'board_notice', label: 'notice of board meetings', clause: null, re: new RegExp(String.raw`\bnotice\b[^.;]{0,60}\b(?:board|special|directors?)\b[^.;]{0,60}\b${NUMW}\s+(?:hours?|days?)\b|\b(?:board|special)\s+meetings?\b[^.;]{0,60}\bnotice\b[^.;]{0,40}\b${NUMW}\s+(?:hours?|days?)\b`, 'i'), needsRule: true },
  { topic: 'member_notice', label: 'notice of members’ meetings', clause: null, re: new RegExp(String.raw`\bnotice\b[^.;]{0,60}\bmembers['’]?\s+meetings?\b[^.;]{0,60}\b${NUMW}\s+days?\b`, 'i'), needsRule: true },
  { topic: 'discipline_procedure', label: 'the procedure for disciplining members', clause: 'e', re: new RegExp(String.raw`\b(?:discipline|disciplinary|suspensions?|expulsions?)\b[^.;]{0,60}\b(?:notices?|hearings?|responses?|appeals?)\b|\b(?:notices?|hearings?)\b[^.;]{0,60}\b(?:suspension|expulsion|discipline)\b|\b${NUMW}\s+days?\b[^.;]{0,30}\bbefore\s+(?:a|the|any)\s+(?:suspension|expulsion)\b`, 'i'), needsRule: true },
  { topic: 'children_age', label: 'who shares a membership’s privileges', clause: null, re: new RegExp(String.raw`\bchild(?:ren)?['’]?s?\b[^.;]{0,50}\b(?:to\s+|until\s+|through\s+)?(?:age|under|aged)\s+(?:of\s+)?${NUMW}\b`, 'i') },
  { topic: 'proxies', label: 'members’ voting by proxy', clause: 'd', re: /\bvot\w*\s+by\s+proxy|\bproxy\s+vot\w*|\bproxies\b/i },
];
export function governedTopics(text: string): GovernedTopic[] {
  const out: GovernedTopic[] = [];
  for (const s of sentences(String(text ?? ''))) {
    for (const t of TOPICS) {
      const m = t.re.exec(s);
      if (!m) continue;
      if (t.needsRule && !RULE_MARK.test(s)) continue;
      if (negated(s, m.index, m.index + m[0].length)) continue;
      if (!out.some((o) => o.topic === t.topic)) out.push({ topic: t.topic, label: t.label, clause: t.clause, phrase: trimEnd(m[0]), sentence: s });
    }
  }
  return out;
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

export type DetectOptions = { directorNames?: string[]; caps?: MembershipCaps | null; maxLeaseMonths?: number | null };

/** Every element with what suggested it. Deterministic. */
export function detectElementsDetailed(text: string, opts: DetectOptions = {}): Record<ElementKey, Detection> {
  const out = Object.fromEntries(ELEMENT_KEYS.map((k) => [k, emptyDetection()])) as Record<ElementKey, Detection>;
  const t = String(text ?? '');
  if (!t.trim()) return out;
  const ss = sentences(t);
  const duesUsed = duesAnalysis(t).used;
  const caps = opts.caps ?? {};
  const structural: Partial<Record<ElementKey, Hit[]>> = {
    assessment: memberChargeHits(ss, duesUsed),
    discipline: disciplineByEffect(ss),
    real_property: realPropertyHits(ss, opts.maxLeaseMonths ?? 60),
    // A total the wording sets for a class with a cap on file counts only above the cap; with no cap on file it is asked about.
    membership_count: membershipCounts(t, caps).filter((c) => c.kind === 'total' && c.cls !== 'other' && (c.cap == null || c.over)).map((c) => ({ i: c.i, start: c.start, end: c.end, strong: c.over })),
    bylaw_change: governedTopics(t).map((g) => { const i = ss.indexOf(g.sentence); const at = Math.max(0, g.sentence.indexOf(g.phrase)); return { i, start: at, end: at + g.phrase.length, strong: true }; }).filter((h) => h.i >= 0),
  };
  for (const key of ELEMENT_KEYS) {
    const pats = key === 'director_interest' ? [...PATTERNS[key], ...namePatterns(opts.directorNames ?? [])] : PATTERNS[key];
    const found = new Set<string>();
    const sents: string[] = [];
    // Per sentence, the span covered by strong matches: the quote.
    const spans = new Map<number, [number, number]>();
    let strong = false;
    const take = (s: string, i: number, start: number, end: number, isStrong: boolean, quoteIfNone = false) => {
      found.add(s.slice(start, end).trim().replace(/\s+/g, ' '));
      if (!sents.includes(s)) sents.push(s);
      if (isStrong) {
        strong = true;
        const cur = spans.get(i);
        if (cur && quoteIfNone) return;
        spans.set(i, cur ? [Math.min(cur[0], start), Math.max(cur[1], end)] : [start, end]);
      }
    };
    for (const p of pats) {
      if (p.textNeeds && !p.textNeeds.test(t)) continue;
      const g = new RegExp(p.re.source, p.re.flags.includes('g') ? p.re.flags : `${p.re.flags}g`);
      ss.forEach((s, i) => {
        if (p.unless && p.unless.test(s)) return;
        if (p.needs && !p.needs.test(s)) return;
        for (const m of Array.from(s.matchAll(g))) {
          const start = m.index ?? 0, end = start + m[0].length;
          if (negated(s, start, end)) continue;
          take(s, i, start, end, !!p.strong);
          break;
        }
      });
    }
    for (const h of structural[key] ?? []) {
      const s = ss[h.i];
      if (!s) continue;
      if (key !== 'assessment' && negated(s, h.start, h.end)) continue;
      take(s, h.i, h.start, h.end, h.strong, true);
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
export function detectElements(text: string, opts: DetectOptions = {}): Record<ElementKey, string[]> {
  const d = detectElementsDetailed(text, opts);
  return Object.fromEntries(ELEMENT_KEYS.map((k) => [k, d[k].phrases])) as Record<ElementKey, string[]>;
}

/** Wording that reads as disciplining a member: the motion is restricted (executive session, kept out of AI) whatever kind was picked. */
export const disciplineInText = (text: string) => detectElementsDetailed(String(text ?? '')).discipline.phrases.length > 0;

/** A dues percentage named in the wording ("increase dues by 6%"), if any: the first change it states. */
export function duesPctFromText(text: string): number | null {
  const c = duesAnalysis(String(text ?? '')).changes.find((x) => !x.prior);
  return c ? c.pct : null;
}

/**
 * The wording denies a label ("this motion does not levy an assessment") while charging members anyway:
 * the contradiction, stated in full. The charge still counts; the denial never cancels it.
 */
export function labelDenial(text: string, key: ElementKey, det: Detection): string | null {
  if (!det.phrases.length || !det.strong) return null;
  const neg = negatedMention(text, key);
  if (!neg) return null;
  const q = det.quote;
  if (!q || neg.includes(q)) return null;
  return `The motion says “${trimEnd(neg)},” but it also says “${q}.” What a charge does decides what it is, not its name. Confirm what this is before relying on the voting rule.`;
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
  /** Who accepted a proposer's "No" against explicit wording (the secretary or president, not the proposer). */
  accepted_by?: string | null;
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
  /** A "No" against wording that states it outright, with a reason: recorded as the proposer's override. */
  override?: boolean;
  /** Who accepted the override; until then authority is not clear. */
  accepted_by?: string | null;
};

/** A "no" against explicit wording holds only with a reason at least this long. */
export const MIN_REASON = 12;
/** And with at least this many real words. */
export const MIN_REASON_WORDS = 5;

/**
 * Why a reason for overriding explicit wording doesn't count, or null when it does: at least five real words
 * (letters, not repeated, not filler), so "............" or "no no no no no" never clears "Levy a $337 assessment".
 */
export function reasonProblem(reason: string | null | undefined): string | null {
  const r = String(reason ?? '').trim();
  if (r.length < MIN_REASON) return 'Give a reason of at least a short sentence.';
  const ws = (r.toLowerCase().match(/[a-z][a-z’'-]*/g) ?? []).filter((w) => w.length >= 2 && !/^(?:x+|a+|z+|asdf\w*|qwer\w*|test|testing|lorem|ipsum|blah|etc|na|tbd|idk)$/.test(w));
  const distinct = new Set(ws);
  if (ws.length < MIN_REASON_WORDS || distinct.size < Math.min(MIN_REASON_WORDS, 4)) return `Give a reason in at least ${MIN_REASON_WORDS} real words.`;
  const letters = (r.match(/[a-z]/gi) ?? []).length;
  if (letters < r.replace(/\s/g, '').length * 0.6) return 'The reason should be written in words.';
  return null;
}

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
  /** The bylaws' membership caps, when on file. */
  caps?: MembershipCaps | null;
};

/** Assessment evidence that never uses the words "assessment" or "levy": a mandatory charge called something else. */
const NAMED_ASSESSMENT = /\b(assess\w*|lev(?:y|ies|ied|ying))\b/i;

export function resolveElements(x: ElementInput): ElementState[] {
  const detected = detectElementsDetailed(x.text, { directorNames: x.directorNames, caps: x.caps });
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
        // A "no" against wording that states the element outright needs a real reason; until then it still counts.
        if (det.strong && reasonProblem(reason)) { out.push({ ...base, state: 'disputed', sources: [...sources, 'proposer'], reason: reason || null }); continue; }
        // With one, it is the proposer's override: recorded and shown, and authority isn't clear until someone else accepts it.
        out.push({ ...base, state: 'rejected', sources: [...sources, 'proposer'], reason: reason || null, ...(det.strong ? { override: true, accepted_by: ans.accepted_by ?? null } : {}) });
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
/** Proposer overrides of explicit wording that nobody else has accepted yet. */
export const pendingOverrides = (els: ElementState[]) => els.filter((e) => e.override && !e.accepted_by);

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
      ...(o.accepted_by != null && String(o.accepted_by).trim() ? { accepted_by: String(o.accepted_by).trim().slice(0, 100) } : {}),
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

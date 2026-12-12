import type { MemberVote, Method, Quorum, Threshold, ThresholdExplain } from './rules';
import { statutoryFlags, type StatuteFlag } from './statutes';
import { activeElementKeys, categoryElement, detectElementsDetailed, disputedElements, disputeMessage, ELEMENTS, governedTopics, labelDenial, membershipCounts, pendingElements, pendingOverrides, resolveElements, resolveKind, type CategorySource, type ElementAnswer, type ElementState, type KindCheck } from './elements';
import { commitment, duesAnalysis, duesTimeline, duesTotalText, figureProposals, fmtPct, fmtUsd, moneyInText, numberConflicts, pctAtLeast, pctExceeds, unplacedFigures, type Commitment, type Discrepancy, type FigureConfirmation, type FigureProposal } from './numbers';
import { applyContractValues, borrowingFacts, confirmLine, contractFacts, contractOpenSettled, contractValuesFor, disciplineFacts, duesFacts, electionFacts, interestFacts, leaseFacts, likelyLabel, resignGroup, votingUnitChange, AUTHORITY_CONFIRMED, NEEDS_REVIEW, type AuthorityState, type EachReading, type FactConfirmations, type FactGroup, type FactValues } from './facts';
import { ELECTION_WORDS, leaseTerms } from './elements';
import { screenAnswer, screenElementAnswers, screenFacts, screenProtected, screenSuggestions, type ScreenKey, type ScreenSuggestion } from './screen';
import { borrowingCheck, type AiBorrowingNumbers, type BorrowingCheck, type BorrowingFacts, type OperatingLineException } from './borrowing';
import { explainBoardThreshold, explainMemberVote, memberThresholdLabel, memberVoteFromParams, quorumRequired, requiredYes, thresholdLabel, yesVotesText } from './rules';

/**
 * Motion preflight: before a motion reaches the agenda, say who can approve it, under which
 * provision, with what quorum and threshold, and what's missing. Deterministic: it reads the
 * club's VERIFIED rules (br_rules). The AI only suggests the category; a person confirms it.
 *
 * Two questions, kept apart on purpose:
 *  - Who decides (authority): runPreflight + authoritySummary. Which body, quorum, votes needed, source.
 *  - Ready to decide? (readiness): motionReadiness. Prior related decisions, attachments the
 *    earlier vote asked for, funding against the reserve floor, and who owes the next step.
 * Quoting the bylaws exactly is not the same as resolving the rule that applies: where the
 * bylaws and a statute's safe harbor differ, or two provisions disagree, preflight says so and
 * asks for a recorded review instead of showing a green light.
 *
 * "Authority confirmed" only when four sources agree: the motion's current wording, the structured fields
 * (amount, dues percent, borrowing answers), the confirmed material elements, and the rules with their
 * exceptions. Any disagreement is a discrepancy, stated in full, and the status is "Needs review".
 * No source silently overrides another.
 */

export type Route = 'delegated' | 'committee_recommendation' | 'board_meeting' | 'written_consent' | 'members' | 'multiple_steps' | 'needs_review';

export type RuleRow = {
  key: string;
  label: string;
  route: Route;
  params: {
    quorum?: Quorum;
    threshold?: Threshold;
    cap_pct?: number;
    limit_cents?: number;
    steps?: string[];
    conflicts_with?: string;
    member_threshold?: string;
    member_vote?: MemberVote;        // structured member vote: who votes, quorum, denominator
    notice_days?: number;            // discipline: days of prior notice the bylaws give
    response_days_before?: number;   // discipline: last day (before the effective date) to respond / be heard
    /** A date the action must be decided by: e.g. dues set no later than the regular December meeting (deadlineCheck). */
    deadline?: { applies_to: string[]; meeting_kind?: string; month: number; what: string };
    ballot_min_days?: number;        // members' written ballot: the shortest return period the bylaws allow
    /** Other provisions the same rule rests on (e.g. assessments: §3.4 and §6.2(b)), cited with it. */
    also_section_refs?: string[];
    /** An exception written into the rule itself: borrowing under an operating line of credit (borrowing.ts). */
    exception?: OperatingLineException;
    /** Membership caps the bylaws set (Oak Valley §2.2): a total above one needs the members. */
    caps?: { regular?: number | null; associate?: number | null };
    /** Letters of the bylaws' list of amendments only the members can make (Oak Valley §12.3(a)–(e)). */
    member_topics?: string[];
    /** The members' voting unit the bylaws set (Oak Valley §5.5: one vote per Regular Membership). */
    voting_unit?: 'membership' | 'adult';
  };
  section_ref: string | null;
  quote: string | null;
  status: 'extracted' | 'verified';
};

export const CATEGORIES = [
  ['general', 'General board business'],
  ['spend', 'Contract or spending'],
  ['budget', 'Annual budget'],
  ['dues_change', 'Dues change'],
  ['assessment', 'Special assessment'],
  ['borrowing', 'Borrowing / loan'],
  ['real_property', 'Sell or encumber real property'],
  ['bylaw_amendment', 'Bylaw amendment'],
  ['rules_change', 'Club rules & regulations'],
  ['admission', 'Admit new members'],
  ['discipline', 'Suspend or terminate a member'],
  ['committee', 'Create a committee / appoint members'],
  ['self_dealing', 'Transaction with a director (self-dealing)'],
  ['officers', 'Elect or remove officers'],
  ['vacancy', 'Fill a board vacancy'],
] as const;
export type Category = (typeof CATEGORIES)[number][0];
export const categoryLabel = (c: string) => CATEGORIES.find(([k]) => k === c)?.[1] ?? c;
/** The kind as a noun in a sentence: "The selected action is a special assessment". */
const KIND_NOUN: Record<string, string> = {
  assessment: 'special assessment', borrowing: 'borrowing', dues_change: 'dues change', real_property: 'sale or encumbrance of real property',
  bylaw_amendment: 'bylaw amendment', self_dealing: 'transaction with a director',
};
export const categoryNoun = (c: string) => KIND_NOUN[c] ?? categoryLabel(c).toLowerCase();

/** Kinds of action that are always executive session: restricted before any narrative is typed. */
export const ALWAYS_RESTRICTED: ReadonlySet<string> = new Set(['discipline']);
export const mustBeRestricted = (category: string | null | undefined) => ALWAYS_RESTRICTED.has(String(category ?? ''));

export type PreflightInput = {
  category: Category;
  amount_cents?: number | null;
  dues_pct?: number | null;
  method: Method;
  inOffice: number;
  interested?: number; // directors with a disclosed conflict on this motion
  state?: string;      // the club's state; statutory comparisons are California-only today
  entity_form?: string; // e.g. ca_mutual_benefit: which statutory rules apply (statutes.ts)
  subject?: string;     // the motion's title and text, for statutory subject-matter checks
  /** The motion's title alone (subject begins with it): a label checked against the text, never a second source of figures. */
  title?: string | null;
  /** The proposer's answers to the material-element questions (elements.ts). */
  elements?: Record<string, ElementAnswer | 'yes' | 'no'> | null;
  /** Elements the AI classifier suggested for THIS wording (stale ones are dropped by the caller). */
  aiElements?: string[] | null;
  /** Directors' names, so "Riley Chen's company" suggests a director's financial interest. */
  directorNames?: string[];
  /** The proposer's answers to the borrowing questions (operating-line exception). */
  borrowing?: BorrowingFacts | null;
  /** Who chose the kind of action (the proposer or "Classify with AI") and on what wording (elements.ts resolveKind). */
  categorySource?: CategorySource | null;
  /** Figures "Classify with AI" read in THIS wording (stale ones are dropped by the caller): a third source for every number the rules use. */
  aiNumbers?: (AiBorrowingNumbers & { amount_cents?: number | null; dues_pct?: number | null }) | null;
  /** Proposed readings of figures (numbers.ts figureProposals) a person confirmed, each for the exact wording it was made on. */
  figures?: Record<string, FigureConfirmation> | null;
  /** Round 8: material facts people entered where the wording leaves them open (facts.ts), per group. */
  factValues?: FactValues | null;
  /** Round 8: a person's confirmation of each group of material facts, for the exact facts shown (signature). */
  factConfirmations?: FactConfirmations | null;
  /** The recorded legal review this motion needs is on file and complete (voting.ts legalReviewMissing). */
  legalReviewDone?: boolean;
  /** Round 10: who holds each office (treasurer, president…), so "the club treasurer" resolves to a person. */
  officers?: Record<string, string> | null;
};
/** Round 10: what a person confirmed, in one line: "Facts confirmed by Pat Rivera on Dec 12, 2026 · Approval required from the board · 5 affirmative votes required from eligible directors". */
export type AuthorityConfirmation = { by: string | null; at: string | null; body: string; votes: number | null; text: string };

/** A proposed reading of figures, with whether a person confirmed it for this wording, and who and when. */
export type ProposalState = FigureProposal & { confirmed: boolean; by: string | null; at: string | null };
/** "Total: 4 × $2,000 = $8,000" without the "Confirm." prompt. */
export const proposalStatement = (p: Pick<FigureProposal, 'message'>) => p.message.replace(/\.?\s*Confirm(?: these figures)?\.$/, '');

export type Authority = { key: string; label: string; ref: string | null; quote: string | null; verified: boolean };

/** One of two provisions that disagree. Preflight shows both and never picks one. */
export type CompetingProvision = { key: string; label: string; ref: string | null; quote: string | null; threshold: Threshold | null; thresholdText: string | null };

export type LegalReviewNeed = {
  kind: 'discipline' | 'bylaw_amendment' | 'member_approval';
  reason: string;
  checklist: { key: string; label: string }[]; // what the reviewer must record before a binding outcome
};

/**
 * One vote the action needs, stated in full. A member-vote item has two: the board decides whether
 * to put it to the members (a recommendation, not approval), then the members decide.
 */
export type VoteStep = { body: 'board' | 'members'; purpose: string; rule: string; ref: string | null; explain: ThresholdExplain };

/**
 * WHO DECIDES, as one record. Built once, in runPreflight, after the subject has been tested against
 * state law and the bylaws' limits; the motion page, the propose form, the board packet, Ask and the AI
 * connector all show this, so they can't give different answers about the same decision.
 *  - members: the members decide; any board vote is only a recommendation to them.
 *  - members_maybe: counsel must confirm whether the members decide before the board acts.
 */
export type Decider = 'management' | 'board' | 'board_written_consent' | 'members' | 'members_maybe' | 'review';
export type AuthorityDecision = {
  decider: Decider;
  /** "Member approval required", "Board vote at a meeting"… */
  headline: string;
  /** Why, with the citation: "The board cannot authorize a new membership class independently (…)". */
  reason: string | null;
  /** decides: the board's vote is the decision. recommends: it only puts the question to the members. */
  boardRole: 'decides' | 'recommends' | 'none' | 'unsettled';
  /** A suggested material element is still unconfirmed: this answer counts it (most restrictive) but isn't final. */
  provisional?: boolean;
};

export type Preflight = {
  route: Route;
  /** Every vote this action needs, in order, each with its denominator spelled out. */
  votes?: VoteStep[];
  steps: string[];
  quorum: string | null;
  threshold: string | null;
  thresholdRule: Threshold | null;
  quorumRule: Quorum | null;
  methodOk: boolean;
  unresolved: string[];
  authorities: Authority[];
  status: 'eligible' | 'additional_requirements' | 'conflicting_rules' | 'review_required' | 'confirm_elements' | 'discrepancy';
  /** Where the wording, the fields, the proposer's answers and the rules disagree. Any one keeps authority from being clear. */
  discrepancies?: Discrepancy[];
  /** The borrowing check against the rule's operating-line exception, when it applies. */
  borrowing?: BorrowingCheck | null;
  /** The kind of action: chosen, used, who chose it, and whether an AI-assigned kind was withdrawn. */
  kind?: KindCheck;
  /** Where the governing documents differ from a statute's safe harbor or each other. Plain-language, "confirm with counsel". */
  counsel?: string[];
  competing?: CompetingProvision[];
  legalReview?: LegalReviewNeed | null;
  restricted?: boolean; // this kind of action must be executive session
  /** State-law limits on the motion's subject matter (statutes.ts), tested before the bylaws' thresholds. */
  statutory?: StatuteFlag[];
  /** Who decides, after the subject was tested. The one authority record every screen shows. */
  decision?: AuthorityDecision;
  /** The material elements considered: confirmed, suggested (counted until answered) or rejected by the proposer. */
  elements?: ElementState[];
  /** Readings of figures the parser proposes for one-click confirmation; confirmed ones feed authority. */
  proposals?: ProposalState[];
  /** Round 8: the material facts that decide authority, per kind of motion: proposed, editable, confirmable. */
  facts?: FactGroup[];
  /**
   * Round 8: "Likely decision maker: <body>" (facts not all confirmed), "Needs review" (anything disagrees, is
   * missing or needs a recorded review) or "Authority confirmed". The gate requires "Authority confirmed".
   */
  authority?: AuthorityState;
  /** Round 10: what ClubMode proposes for each initial-screen question (the person's answers are in facts, kind 'screen'). */
  screen?: Record<ScreenKey, ScreenSuggestion>;
  /** Round 10: set only when authority is confirmed: who confirmed the facts, when, which body approves and the votes it needs. */
  confirmation?: AuthorityConfirmation | null;
};

const fmt$ = (c: number) => '$' + Math.round(c / 100).toLocaleString('en-US');
const memberWho = (r: RuleRow) => memberVoteFromParams(r.params)?.voters_short ?? 'members';
/** "Article III – Dues… › Section 3.3 Limit…" → "Section 3.3 Limit…". */
export const shortRef = (ref: string) => ref.split('›').pop()!.trim();

/* ---------- discipline vs Corp. Code §7341 ---------- */

/** California Corporations Code §7341(c): a procedure is fair and reasonable when (among other things) it gives these. */
export const CA_7341_SAFE_HARBOR = { noticeDays: 15, heardDaysBefore: 5 } as const;

export type DisciplineProcedure = { noticeDays: number | null; responseDaysBefore: number | null };

/** The bylaws' procedure, from structured params when present, otherwise read from the verified quote/steps. */
export function disciplineProcedure(r: RuleRow | undefined | null): DisciplineProcedure {
  if (!r) return { noticeDays: null, responseDaysBefore: null };
  const text = [r.quote ?? '', ...(r.params.steps ?? [])].join(' \n ');
  const notice = r.params.notice_days ?? Number(/(\d+)\s*days?[’']?\s*(?:prior\s+)?notice/i.exec(text)?.[1] ?? /notice[^.\d]{0,40}?(\d+)\s*days?/i.exec(text)?.[1] ?? NaN);
  const resp = r.params.response_days_before ?? Number(/(?:response|heard|hearing)[^.\d]{0,40}?(\d+)\s*days?\s*before/i.exec(text)?.[1] ?? NaN);
  return { noticeDays: Number.isFinite(notice) ? notice : null, responseDaysBefore: Number.isFinite(resp) ? resp : null };
}

/**
 * Compare the bylaws' discipline procedure with §7341's safe harbor. A different procedure is not
 * automatically invalid (a court can still find it fair), so this never says "invalid": it flags the
 * difference and sends it to counsel.
 */
export function compareDisciplineToStatute(p: DisciplineProcedure): { matches: boolean; flags: string[] } {
  const flags: string[] = [];
  const S = CA_7341_SAFE_HARBOR;
  const diffs: string[] = [];
  if (p.noticeDays == null) diffs.push('the bylaws’ notice period isn’t on file');
  else if (p.noticeDays < S.noticeDays) diffs.push(`notice: your bylaws give ${p.noticeDays} days; the statute’s safe harbor gives ${S.noticeDays} days’ prior notice with the reasons`);
  if (p.responseDaysBefore == null) diffs.push('the bylaws’ deadline for the member to respond isn’t on file');
  else if (p.responseDaysBefore < S.heardDaysBefore) diffs.push(`chance to be heard: your bylaws allow a written response up to ${p.responseDaysBefore} days before it takes effect; the safe harbor gives an opportunity to be heard, orally or in writing, at least ${S.heardDaysBefore} days before the effective date`);
  if (diffs.length) {
    flags.push('Your bylaws’ procedure differs from the statute’s safe harbor (California Corporations Code §7341). Confirm with counsel before acting.');
    for (const d of diffs) flags.push(d.charAt(0).toUpperCase() + d.slice(1) + '.');
    flags.push('A different procedure can still be found fair and reasonable in the circumstances, so this doesn’t mean your bylaws are invalid. Many boards follow the longer statutory timeline to be safe.');
  }
  return { matches: diffs.length === 0, flags };
}

type MemberNeed = { kind: string; rule: RuleRow; what: string; item: string; reason: string; purpose?: string; boardPurpose?: string };
/** What the bylaws reserve, as a plural (reason) and as this motion's item (purpose). */
const RESERVED: Record<string, [string, string]> = {
  assessment: ['assessments', 'the assessment'],
  borrowing: ['borrowing', 'the borrowing'],
  real_property: ['selling or encumbering real property', 'the sale or encumbrance of property'],
};
const joinAnd = (xs: string[]) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);
/** Every provision a rule rests on: its own section plus any it names as also applying (e.g. §3.4 and §6.2(b)). */
export const ruleRefs = (r: RuleRow): string[] => [r.section_ref, ...(r.params.also_section_refs ?? [])].filter((x): x is string => !!x);
/** "Section 3.3 Limit on Dues Increases" for one provision; "Sections 3.4 and 6.2" for several. */
export function sectionsText(refs: string[]): string {
  const uniq = refs.filter((x, i) => refs.indexOf(x) === i);
  if (uniq.length <= 1) return uniq[0] ? shortRef(uniq[0]) : '';
  const nums = uniq.map((r) => /Section\s+([\dIVXLC]+(?:\.\d+)*)/i.exec(shortRef(r))?.[1] ?? null);
  if (nums.every((n) => n)) return `Sections ${joinAnd(nums as string[])}`;
  return uniq.map(shortRef).join('; ');
}
/** Unresolved line shown while a suggested material element is unconfirmed (the panel lists them itself). */
export const CONFIRM_ELEMENTS = 'Confirm these before authority is final';
/** Wording that creates a committee ("Create an Executive Committee of three directors"). */
const COMMITTEE_CREATE = /\b(?:creat\w*|establish\w*|form(?:s|ed|ing)?|constitut\w*|set(?:s|ting)?\s+up)\s+(?:an?\s+|the\s+)?(?:new\s+|standing\s+|ad\s+hoc\s+|special\s+)?(?:[\w’'-]+\s+){0,3}?committee\b/i;
const NONE_T = { yes: 0, no: 0, abstain: 0, recuse: 0 };

export function runPreflight(input0: PreflightInput, rules: RuleRow[]): Preflight {
  // The kind of action first: an AI-assigned kind whose triggering wording is gone is withdrawn (the earlier
  // kind is used), and a chosen kind the wording rules out is a discrepancy. Same answer as a fresh proposal.
  const kindCheck = resolveKind({ category: input0.category, source: input0.categorySource ?? null, text: input0.subject ?? '', ai: input0.aiElements ?? null, directorNames: input0.directorNames, labelOf: categoryLabel, nounOf: categoryNoun });
  const input: PreflightInput = kindCheck.effective === input0.category ? input0 : { ...input0, category: kindCheck.effective as Category };
  const by = new Map(rules.map((r) => [r.key, r]));
  const auth: Authority[] = [];
  const unresolved: string[] = [];
  const steps: string[] = [];
  const counsel: string[] = [];
  let competing: CompetingProvision[] | undefined;
  let legalReview: LegalReviewNeed | null = null;
  let restricted = false;
  const california = (input.state ?? 'CA') === 'CA';
  const use = (k: string) => {
    const r = by.get(k);
    if (r && !auth.some((a) => a.key === r.key)) auth.push({ key: r.key, label: r.label, ref: r.section_ref, quote: r.quote, verified: r.status === 'verified' });
    return r;
  };

  const boardAct = use('board_action');
  const boardQuorum = use('board_quorum');
  const qRule = boardQuorum?.params.quorum ?? null;
  const qCount = qRule ? quorumRequired(qRule, input.inOffice) : input.inOffice;
  // Every board threshold that applies; the strictest one decides (most restrictive wins).
  const thresholds: { t: Threshold; key: string }[] = boardAct?.params.threshold ? [{ t: boardAct.params.threshold, key: 'board_action' }] : [];
  let conflicting = false;
  let needsReview = false;
  let withinDelegated: number | null = null;
  const memberNeeds: MemberNeed[] = [];
  let amendment: { rule: RuleRow; purpose: string } | null = null;
  let boardPurpose: string | null = null;

  if (!boardAct || !boardQuorum) unresolved.push('The board’s quorum and voting rule have not been set up and verified yet.');

  // MATERIAL ELEMENTS first (elements.ts): the facts that change who decides, from the kind picked, the
  // wording, the AI's suggestions and the proposer's answers. Every confirmed or still-suggested element
  // applies its own rules, so a compound motion ("a contract AND an assessment") is decided by the most
  // restrictive, and the answer is the same before and after "Classify with AI".
  const text = input.subject ?? '';
  const caps = by.get('membership_caps')?.params.caps ?? null;
  // Round 10: the initial screen's answers (stamped with this wording by the caller) answer the elements they stand for.
  const fv: FactValues = input.factValues ?? {};
  const screenVals = fv.screen ?? null;
  const sa = (k: ScreenKey) => screenAnswer(screenVals, k);
  const elements0 = resolveElements({ category: input.category, text, answers: input.elements ?? null, ai: input.aiElements ?? null, directorNames: input.directorNames, caps });
  const derived = screenElementAnswers(screenVals, elements0, text, input.elements ?? null);
  const elements = Object.keys(derived).length ? resolveElements({ category: input.category, text, answers: { ...derived, ...(input.elements ?? {}) }, ai: input.aiElements ?? null, directorNames: input.directorNames, caps }) : elements0;
  const active = activeElementKeys(elements);
  const pending = pendingElements(elements);
  const kinds: string[] = [input.category];
  for (const e of ELEMENTS) if (active.has(e.key) && e.implies && !kinds.includes(e.implies)) kinds.push(e.implies);
  // Creating a committee is its own action with its own vote (e.g. a majority of the directors in office), whatever kind was picked.
  if (COMMITTEE_CREATE.test(text) && !kinds.includes('committee')) kinds.push('committee');
  // Round 10: a Yes on the initial screen expands the matching checklist and makes it required, whatever the kind.
  if (sa('interest') === 'yes' && !kinds.includes('self_dealing')) kinds.push('self_dealing');
  if (sa('restrict') === 'yes' && !kinds.includes('discipline')) kinds.push('discipline');
  if (sa('dues') === 'yes' && !kinds.includes('dues_change') && !kinds.includes('assessment')) kinds.push('dues_change');
  // An element only the AI suggested, for wording that states another element outright and has nothing the
  // suggestion could rest on (no money for a charge): asked, but it can't by itself put the decision with the members.
  const chosenEl = categoryElement(input.category);
  const chosenStrong = !!chosenEl && !!elements.find((e) => e.key === chosenEl)?.strong;
  const noMoney = moneyInText(text).length === 0;
  const aiOnly = new Set(elements.filter((e) => e.state === 'suggested' && e.sources.length === 1 && e.sources[0] === 'ai' && chosenStrong && e.key !== chosenEl && (e.key !== 'assessment' || noMoney)).map((e) => e.key as string));
  const aiMaybe: string[] = [];
  // Topics the bylaws reserve to the members whatever the motion calls itself (Oak Valley §12.3).
  const topicRule = by.get('bylaw_member_topics');
  const memberTopics = topicRule && active.has('bylaw_change') ? governedTopics(text).filter((t) => t.clause && (topicRule.params.member_topics ?? []).includes(t.clause)) : [];
  // The wording's numbers against the fields. A disagreement is never resolved by picking one: it is shown,
  // and while it stands the dues test uses the higher figure (most restrictive) and nothing is final.
  const numbers = numberConflicts({ text, title: input.title ?? null, dues_pct: input.dues_pct ?? null, amount_cents: input.amount_cents ?? null, ai: input.aiNumbers ?? null });
  // Dues from the wording (numbers.ts duesAnalysis): every change, per class, summed over the fiscal year the
  // cap applies to. The cap applies to Regular dues; a decrease is not an increase. The field is used only when
  // the wording states no figure, and while the two disagree the higher one is tested (most restrictive).
  const dues = duesAnalysis(text, { title: input.title ?? null });
  const duesAbove = dues.changes.some((c) => c.above && c.cls !== 'associate' && !c.prior && c.pct > 0);
  // Readings the parser proposes where it can't place a figure on its own. A confirmed one (for this exact
  // wording, recorded with who and when) resolves the figures it covers and feeds the tests below; an
  // unconfirmed one keeps them unresolved, shown with the proposal so one click can settle it.
  // Round 8: the dues facts (the full dated timeline) confirmed as a group confirm the timeline's reading too.
  const fconf = input.factConfirmations ?? null;
  const timeline = duesTimeline(text);
  // Round 10: every confirmation is signed over the wording AND the fields (amount, dues percent): change either and
  // the visible confirmation lapses at once, on every panel.
  const sigBasis = `${text}\u0003amount=${input.amount_cents ?? ''}\u0003dues=${input.dues_pct ?? ''}`;
  const duesEarly0 = kinds.includes('dues_change') ? duesFacts({ text, dues, timeline, field_pct: input.dues_pct ?? null, pct: null, conf: fconf }) : null;
  const duesEarly = duesEarly0 ? resignGroup(duesEarly0, sigBasis, fconf) : null;
  // Round 10: one calculation and one confirmation. ClubMode's reading of "four reels at $2,000 each" is shown inside
  // the contract facts with the total it gives, and confirming those facts confirms the reading (no second checklist
  // that could be confirmed at $2,000 while the panel above says $8,000).
  const c00 = commitment(text);
  const eachP0 = c00.unknownSplit ? figureProposals(text).find((p) => p.kind === 'each_total' && p.covers.includes(c00.unknownSplit!)) ?? null : null;
  const reading: EachReading | null = eachP0 ? { phrase: eachP0.phrase, count: eachP0.count!, each_cents: eachP0.each_cents!, total_cents: eachP0.total_cents! } : null;
  const withReading = (c: Commitment): Commitment => (reading && c.unknownSplit ? { ...c, unknownSplit: null, total: Math.max(c.total ?? 0, reading.total_cents), how: `${reading.count} × ${fmtUsd(reading.each_cents)}` } : c);
  // A club spending commitment filed under another kind (e.g. General board business) still needs its contract facts:
  // the kind chosen never lets money skip the checklist (round 8 follow-up), and a Yes on the screen requires them (round 10).
  const otherKindSpend = !kinds.includes('spend') && !kinds.some((k) => k === 'dues_change' || k === 'borrowing' || k === 'assessment' || k === 'real_property')
    && /\b(contracts?|agreements?|purchase|buy|pay|retain|hire|sign|spend|engage|award|order)\b/i.test(text) ? c00 : null;
  const otherSpendFound = !!otherKindSpend && (otherKindSpend.total != null || !!otherKindSpend.openEnded);
  const contractGroup = kinds.includes('spend') || otherSpendFound || sa('spend') === 'yes'
    ? resignGroup(contractFacts({ text, c: withReading(c00), amount_cents: input.amount_cents ?? null, limit_cents: by.get('delegated_spend')?.params.limit_cents ?? null, values: fv.contract, conf: fconf, ai_amount_cents: input.aiNumbers?.amount_cents ?? null, interest: { answer: sa('interest') }, reading }), sigBasis, fconf)
    : null;
  const proposals: ProposalState[] = figureProposals(text).map((p) => {
    const c = input.figures?.[p.key];
    const viaFacts = (p.kind === 'dues_series' && !!duesEarly && !!fconf?.dues && fconf.dues.sig === duesEarly.sig)
      || (p.kind === 'each_total' && !!contractGroup && !!fconf?.contract && fconf.contract.sig === contractGroup.sig);
    const ok = (!!c && c.basis === text) || viaFacts;
    const src = c && c.basis === text ? c : viaFacts ? (p.kind === 'dues_series' ? fconf!.dues! : fconf!.contract!) : null;
    return { ...p, confirmed: ok, by: ok ? src?.by ?? null : null, at: ok ? src?.at ?? null : null };
  });
  const duesSeries = dues.regularPct == null ? proposals.find((p) => p.confirmed && p.kind === 'dues_series' && p.dues_pct != null) ?? null : null;
  let duesPct = duesSeries ? (input.dues_pct != null ? Math.max(input.dues_pct, duesSeries.dues_pct!) : duesSeries.dues_pct!) : dues.regularPct != null
    ? (input.dues_pct != null && numbers.some((n) => n.key === 'dues_pct') ? Math.max(input.dues_pct, dues.regularPct) : dues.regularPct)
    : input.dues_pct ?? null;
  // Fail closed: a figure nothing could place keeps "Authority clear" off and is quoted back.
  const confirmedCovers = new Set(proposals.filter((p) => p.confirmed).flatMap((p) => p.covers));
  const unplaced: Discrepancy[] = [];
  const spendC0 = kinds.includes('spend') ? commitment(text) : null;
  for (const d of unplacedFigures(text)) {
    if (d.phrase && confirmedCovers.has(d.phrase)) continue;
    // A part of the cost the wording leaves open, settled by a fact a person entered (the maximum for it, or
    // whether the club can cancel the renewal): no longer unplaced; the contract facts show it as entered.
    // Round 9: only an entry that fills a gap counts; one that contradicts the wording ("no ceiling") settles nothing.
    if (d.key === 'open_commitment' && spendC0 && contractOpenSettled(spendC0, contractValuesFor(text, spendC0, fv.contract).values)) continue;
    const p = d.phrase ? proposals.find((x) => !x.confirmed && x.covers.includes(d.phrase!)) : null;
    if (!p) { unplaced.push(d); continue; }
    if (!unplaced.some((x) => x.key === `proposal:${p.key}`)) unplaced.push({ key: `proposal:${p.key}`, kind: 'unplaced', phrase: p.phrase, proposal: p, message: `Needs review: ClubMode reads “${p.phrase}” as: ${p.message}` });
  }
  if (duesSeries && input.dues_pct != null && Math.abs(input.dues_pct - duesSeries.dues_pct!) > 0.006) {
    numbers.push({ key: 'dues_pct', kind: 'numbers', message: `The confirmed dues figures give ${fmtPct(duesSeries.dues_pct!)}. The dues field says ${fmtPct(input.dues_pct)}. Correct one before determining who can approve this motion.` });
  }
  const discrepancies: Discrepancy[] = [...(kindCheck.conflict ? [{ key: 'kind', kind: 'kind' as const, message: kindCheck.conflict }] : []), ...numbers, ...unplaced];
  for (const p of proposals) if (p.confirmed) steps.push(`${proposalStatement(p)} (confirmed${p.by ? ` by ${p.by}` : ''}${p.at ? `, ${p.at.slice(0, 10)}` : ''}).`);
  let borrow: BorrowingCheck | null = null;
  let spendC: Commitment | null = null;
  let spendLimit: number | null = null;

  // Then the SUBJECT against state law, before any of the bylaws' board thresholds: state law can take the
  // decision away from the board entirely (a bylaw amendment that authorizes a new membership class needs
  // the members, Corp. Code §7150(a)(4)), and then the board's own amendment thresholds don't decide anything.
  const statutory = statutoryFlags({ category: input.category, body: text }, { state: input.state ?? 'CA', entity_form: input.entity_form }, active);
  const membersBy = statutory.find((f) => f.decider === 'members') ?? null;
  let maybeMembers = membersBy ? null : statutory.find((f) => f.decider === 'members_maybe') ?? null;
  // A delegation the statute forbids (§7212): who decides isn't settled until it is corrected or counsel confirms.
  const reviewBy = statutory.find((f) => f.decider === 'review') ?? null;

  for (const kind of kinds) {
    switch (kind) {
      case 'dues_change': {
        const r = use('dues_increase_cap');
        const cap = r?.params.cap_pct;
        const total = duesTotalText(dues);
        if (total) steps.push(total);
        if (cap == null) unresolved.push('No dues-increase limit on file.');
        else if (duesPct == null) unresolved.push(`Enter the annual dues increase in percent. Above ${cap}% needs a member vote.`);
        // Round 9: compared exactly (5% + one cent is above a 5% cap), never as a rounded percent.
        else if (pctExceeds(duesPct, cap) || (duesAbove && pctAtLeast(duesPct, cap))) {
          // "above 5%" is more than the figure itself.
          const over = pctExceeds(duesPct, cap);
          const pct = over ? fmtPct(duesPct) : `more than ${fmtPct(duesPct)}`;
          const a = over ? `A ${pct} increase` : `An increase of ${pct}`;
          memberNeeds.push({
            kind, rule: r!, what: `a dues increase above ${cap}%`, item: `the ${pct} increase`,
            reason: `${a} exceeds the ${cap}% the board may approve on its own`,
            purpose: `The ${memberWho(r!)} decide whether to approve the ${pct} increase. It exceeds the ${cap}% the board may approve alone.`,
            boardPurpose: `The board votes whether to recommend the ${pct} increase and put it to the members. This is a recommendation, not approval of the increase.`,
          });
        }
        break;
      }
      case 'assessment':
      case 'borrowing':
      case 'real_property': {
        const r = use(kind);
        const [what, item] = RESERVED[kind];
        // Borrowing: test the rule's own exception (an operating line for ordinary expenses, under a cap).
        if (kind === 'borrowing') {
          borrow = borrowingCheck({ text, amount_cents: input.amount_cents ?? null, facts: input.borrowing ?? null, ai: input.aiNumbers ?? null }, r);
          if (borrow?.result === 'within') { steps.push(borrow.message); break; }
          if (borrow?.result === 'outside') steps.push(borrow.message);
          if (borrow?.result === 'conflict') discrepancies.push({ key: 'borrowing', kind: 'numbers', message: borrow.conflicts.join(' ') });
          if (borrow?.result === 'check') discrepancies.push({ key: 'borrowing', kind: 'exception', message: borrow.message });
        }
        if (r?.route === 'members' && aiOnly.has(kind)) { aiMaybe.push(kind); break; }
        if (r?.route === 'members') memberNeeds.push({ kind, rule: r, what, item, reason: `The bylaws reserve ${what} to the ${memberWho(r)}` });
        else if (!r) unresolved.push(`No rule on file for ${what}. Ask the secretary to check the bylaws.`);
        break;
      }
      case 'bylaw_amendment': {
        if (membersBy || memberTopics.length) {
          // The board can't adopt this amendment at any threshold, so its amendment provisions (and any
          // disagreement between them) don't decide it. The board's only vote is whether to recommend it to
          // the members: ordinary board action.
          const r = by.get('bylaw_amendment_board');
          const other = r?.params.conflicts_with ? by.get(r.params.conflicts_with) : undefined;
          if (r?.params.conflicts_with) counsel.push(`Your bylaws’ board amendment provisions disagree on the board vote${r.section_ref && other?.section_ref ? ` (${shortRef(r.section_ref)} vs ${shortRef(other.section_ref)})` : ''}, but that doesn’t decide this amendment: the board can’t adopt it at any threshold.`);
          break;
        }
        const r = use('bylaw_amendment_board');
        const m = use('bylaw_amendment_members');
        if (r?.params.threshold) thresholds.push({ t: r.params.threshold, key: 'bylaw_amendment_board' });
        if (r?.params.conflicts_with) {
          const other = use(r.params.conflicts_with);
          conflicting = true;
          const prov = (x: RuleRow): CompetingProvision => ({ key: x.key, label: x.label, ref: x.section_ref, quote: x.quote, threshold: x.params.threshold ?? null, thresholdText: x.params.threshold ? thresholdLabel(x.params.threshold) : null });
          competing = [prov(r), ...(other ? [prov(other)] : [])];
          unresolved.push(`Two provisions disagree on the board vote needed${other?.section_ref ? ` (${r.section_ref} vs ${other.section_ref})` : ''}. ClubMode doesn’t choose between them. Record a review of authority, subject matter and notice before recording a binding result.`);
          legalReview = {
            kind: 'bylaw_amendment',
            reason: 'The bylaws contain competing amendment provisions. Someone has to decide, with counsel, which one governs this amendment.',
            checklist: [
              { key: 'authority', label: 'Authority: which provision governs this amendment, and why' },
              { key: 'subject', label: `Subject matter: whether this change needs member approval${california ? ' (Corp. Code §7150(a) lets the board amend bylaws except changes that materially and adversely affect members’ voting, dissolution, redemption or transfer rights; change the number of members authorized; exchange, reclassify or cancel memberships; or authorize a new class of membership)' : ''}` },
              { key: 'notice', label: 'Notice: written notice with the substance of the amendment went to every director as the bylaws require' },
            ],
          };
          if (california) counsel.push('Bylaw amendments: Corp. Code §7150 sets which changes the board can make alone and which need the members. Confirm with counsel which of your two provisions applies.');
        }
        steps.push('Send the written amendment to every director at least one week before the meeting, with the substance set out in the notice.');
        if (m) {
          const mv = memberVoteFromParams(m.params);
          steps.push(`Or: put it to the members by ballot. Approval needs ${mv ? memberThresholdLabel(mv) : 'what the bylaws require'}.`);
        }
        steps.push('The board alone can’t remove a limit on its own powers or take away a power the bylaws reserve to members.');
        break;
      }
      case 'admission': {
        const r = use('admission');
        if (r?.params.threshold) thresholds.push({ t: r.params.threshold, key: 'admission' });
        if (input.method === 'written_consent') steps.push('By email: 100% of directors must approve.');
        else steps.push('In person: two-thirds of the directors must vote yes.');
        steps.push('Membership is granted only after the initiation fee and any assessments are received.');
        break;
      }
      case 'discipline': {
        const r = use('discipline');
        restricted = true;
        needsReview = true;
        if (r?.params.threshold) thresholds.push({ t: r.params.threshold, key: 'discipline' });
        const proc = disciplineProcedure(r);
        steps.push(
          `Your bylaws: give the member ${proc.noticeDays ?? '(not on file)'} days’ notice of the proposed action and the reasons.`,
          `Your bylaws: accept a written response up to ${proc.responseDaysBefore ?? '(not on file)'} days before it takes effect.`,
          'The board decides in executive session. This motion is restricted: directors only, kept out of AI processing, member letters and ordinary packets.',
        );
        if (california) {
          const cmp = compareDisciplineToStatute(proc);
          counsel.push(...cmp.flags);
          if (cmp.matches) counsel.push('Your bylaws’ timing meets or exceeds the statute’s safe harbor (Corp. Code §7341). Confirm the rest of the procedure with counsel.');
        } else counsel.push('Member discipline is governed by state law as well as your bylaws. Confirm the procedure with counsel.');
        legalReview = {
          kind: 'discipline',
          reason: 'Suspending or terminating a member carries legal risk. Record that counsel (or the board, with counsel’s advice) reviewed the procedure before recording a binding result.',
          checklist: [
            { key: 'procedure', label: 'Procedure reviewed against the bylaws and Corp. Code §7341' },
            { key: 'notice', label: 'Notice with the reasons was given, and on what date' },
            { key: 'heard', label: 'The member had the chance to be heard, and on what date' },
          ],
        };
        break;
      }
      case 'committee': {
        const r = use('committee');
        if (r?.params.threshold) thresholds.push({ t: r.params.threshold, key: 'committee' });
        break;
      }
      case 'self_dealing': {
        const r = use('self_dealing');
        if (r?.params.threshold) thresholds.push({ t: r.params.threshold, key: 'self_dealing' });
        steps.push('Interested directors disclose and don’t vote.', 'Before the transaction, the board finds it is for the club’s benefit, fair and reasonable, and the best available arrangement.');
        if (!input.interested) unresolved.push('Record which director has the interest before voting.');
        break;
      }
      case 'spend': {
        const d = use('delegated_spend');
        const limit = d?.params.limit_cents;
        // The limit is tested on everything the motion commits the club to: the contract total, monthly × term,
        // each × count, a deposit's contract. A payment, a deposit or one piece of a split never stands for the whole.
        let c = commitment(text);
        // "Four reels at $2,000 each", confirmed as 4 × $2,000: the confirmed total is the commitment.
        const each = proposals.find((p) => p.confirmed && p.kind === 'each_total' && c.unknownSplit != null && p.covers.includes(c.unknownSplit));
        if (each) c = { ...c, unknownSplit: null, total: Math.max(c.total ?? 0, each.total_cents!), how: `${each.count} × ${fmtUsd(each.each_cents!)}` };
        // Round 8: the maximum UNAVOIDABLE obligation, with the facts a person entered where the wording is open.
        spendC = c; spendLimit = limit ?? null;
        c = applyContractValues(c, contractValuesFor(text, c, fv.contract).values);
        const amt = input.amount_cents == null ? c.total : Math.max(input.amount_cents, c.total ?? 0);
        if (c.openEnded && c.openCap == null) {
          // Round 7: "$6,000 repair agreement plus reimbursement of materials" has no maximum. Never management.
          if (limit != null) steps.push(c.openNote ? `${c.openNote} The ${fmtUsd(limit)} delegated limit can’t be tested until then.` : `Part of the cost (“${c.openEnded}”) has no cap, so the most the club could owe is unknown. The ${fmtUsd(limit)} delegated limit can’t be tested until the motion gives a “not to exceed” figure.`);
        } else if (amt == null) unresolved.push('Enter the amount.');
        else if (c.split || c.recurring || c.unknownSplit) {
          if (limit != null) steps.push(`The motion ${c.split ? `splits one project (“${c.split}”)` : c.recurring ? `commits to a recurring payment (“${c.recurring}”)` : 'splits one project'}${c.total != null && c.how ? `: ${c.how} = ${fmtUsd(c.total)}` : ''}. The ${fmtUsd(limit)} delegated limit applies to the whole, so the board decides.`);
        } else if (limit != null && amt <= limit) withinDelegated = limit;
        else if (limit == null) unresolved.push('No delegated spending limit is on file, so every contract goes to the board.');
        else if (input.amount_cents != null && amt > input.amount_cents && limit != null && input.amount_cents <= limit) steps.push(`The amount field is ${fmtUsd(input.amount_cents)}, but the motion commits ${fmtUsd(amt)}${c.how ? ` (${c.how})` : ''}. The ${fmtUsd(limit)} delegated limit applies to the whole, so the board decides.`);
        use('contracts');
        break;
      }
      case 'rules_change':
        use('rules_change');
        steps.push('New rules take effect one week after they’re made available to members online.');
        break;
      case 'budget':
        use('budget');
        break;
      default:
        break;
    }
  }

  // Raising a membership cap the bylaws set (Oak Valley §2.2, §12.3(b)): the members decide.
  const capRule = by.get('membership_caps');
  if (capRule && active.has('membership_count')) {
    const over = membershipCounts(text, caps ?? {}).filter((c) => c.over);
    if (over.length) {
      use(capRule.key);
      const o = over[0];
      const cls = o.cls === 'associate' ? 'Associate' : 'Regular';
      memberNeeds.push({ kind: 'membership_caps', rule: capRule, what: 'raising the number of memberships', item: `the increase to ${o.n} ${cls} Memberships`, reason: `${o.n} ${cls} Memberships is more than the ${o.cap} the bylaws allow, and only the ${memberWho(capRule)} can raise that limit` });
    }
  }
  // Bylaw topics only the members can change (§12.3), however the motion is labeled.
  if (topicRule && memberTopics.length) {
    use(topicRule.key);
    const labels = memberTopics.map((t) => t.label);
    memberNeeds.push({ kind: 'bylaw_member_topics', rule: topicRule, what: `changes to ${joinAnd(labels)}`, item: `the change to ${joinAnd(labels)}`, reason: `The motion changes ${joinAnd(labels)}, which the bylaws govern (“${memberTopics[0].phrase}”). A change there is a bylaw amendment only the ${memberWho(topicRule)} can approve` });
  }
  // Round 8: the voting UNIT (bylaws: one vote per Regular Membership). A ballot per adult that counts on its
  // own changes it: a voting-rights change only the members can approve. Whether each ballot counts on its own
  // is asked before anything else, not inferred from what the motion calls itself ("election administration").
  const vu = votingUnitChange(text);
  const unitRule = by.get('voting_unit');
  const unitText = unitRule ? unitRule.params.voting_unit === 'membership' ? 'One vote per Regular Membership' : unitRule.quote ?? unitRule.label : 'Not on file';
  const unitRef = unitRule?.section_ref ? shortRef(unitRule.section_ref) : null;
  let voteFacts: FactGroup | null = null;
  if (vu) {
    if (unitRule) use(unitRule.key);
    voteFacts = electionFacts({ text, change: vu, unitText, ref: unitRef, values: fv.election, conf: fconf });
    const ind = vu.independent ?? (fv.election?.independent === 'yes' ? true : fv.election?.independent === 'no' ? false : null);
    const sec = unitRef ? /Section\s+[\dIVXLC]+(?:\.\d+)*/i.exec(unitRef)?.[0] ?? unitRef : 'the bylaws';
    const topicRef = topicRule?.section_ref ? /Section\s+[\dIVXLC]+(?:\.\d+)*/i.exec(shortRef(topicRule.section_ref))?.[0] : null;
    if (ind === true && unitRule) {
      memberNeeds.push({ kind: 'voting_unit', rule: unitRule, what: 'changes to the voting unit', item: 'the change to the voting unit', reason: `${sec} gives ${unitText.charAt(0).toLowerCase()}${unitText.slice(1)}. Counting each ballot as its own vote changes the voting unit, a change to members’ voting rights only the ${memberWho(unitRule)} can approve` });
    } else if (ind == null) {
      needsReview = true;
      const reason = `${sec} gives ${unitText === 'Not on file' ? 'a voting unit that isn’t on file' : unitText.charAt(0).toLowerCase() + unitText.slice(1)}. The motion would let “${vu.phrase}”. Does each ballot count as its own vote? If it does, the voting unit changes: a change to members’ voting rights that needs member approval${topicRef ? ` (${topicRef}(d))` : ''}${california ? ' and California Corporations Code §7150' : ''}, whatever the motion calls itself. If the ballots together still count as the membership’s one vote, it is election administration the board can decide.`;
      if (maybeMembers) counsel.push(maybeMembers.message);
      maybeMembers = { key: 'voting_unit', citation: sec, severity: 'review', message: reason, decider: 'members_maybe', headline: 'Needs review: does each ballot count independently?', reason };
    }
  } else {
    // Round 10: every election-related motion (or a Yes to "changing voting or membership rights" with nothing
    // else that explains it) establishes how many independently counted votes each membership gets.
    const el = ELECTION_WORDS.exec(text);
    const otherVoting = elements.some((e) => (e.key === 'member_voting_rights' || e.key === 'new_membership_class' || e.key === 'membership_count') && e.state !== 'rejected') || memberTopics.length > 0;
    if (el || (sa('voting') === 'yes' && !otherVoting)) {
      if (unitRule) use(unitRule.key);
      const sent = el ? (text.split(/(?<=[.!?])\s+/).find((x) => ELECTION_WORDS.test(x)) ?? el[0]) : text;
      voteFacts = electionFacts({ text, change: { phrase: sent.replace(/[.!?;]+$/, '').trim(), independent: null }, unitText, ref: unitRef, values: fv.election, conf: fconf, general: true });
      if (fv.election?.independent === 'yes' && unitRule) {
        const sec = unitRef ? /Section\s+[\dIVXLC]+(?:\.\d+)*/i.exec(unitRef)?.[0] ?? unitRef : 'the bylaws';
        memberNeeds.push({ kind: 'voting_unit', rule: unitRule, what: 'changes to the voting unit', item: 'the change to the voting unit', reason: `${sec} gives ${unitText.charAt(0).toLowerCase()}${unitText.slice(1)}. Counting more than one vote for a membership changes the voting unit, a change to members’ voting rights only the ${memberWho(unitRule)} can approve` });
      }
    }
  }
  // What the subject test found changes the decider, not just the notes.
  for (const f of [...statutory].reverse()) counsel.unshift(f.message);
  if (membersBy) {
    needsReview = true;
    unresolved.unshift(membersBy.reason ?? membersBy.message);
    const mr = by.get('bylaw_amendment_members');
    if (mr) {
      use(mr.key);
      amendment = { rule: mr, purpose: `The ${memberWho(mr)} decide whether to approve the amendment. ${membersBy.reason ?? membersBy.message}` };
      steps.push('Send the members the full text of the amendment with the board’s recommendation, by written ballot or at a members’ meeting.');
    } else steps.push(...(membersBy.steps ?? []));
    legalReview = {
      kind: 'member_approval',
      reason: 'State law requires member approval for this change, and may require a separate vote of each affected class. Record what counsel confirmed before recording a binding result.',
      checklist: [
        { key: 'class_vote', label: 'Class approvals: which classes of members must approve (Corp. Code §7150(b)), and how' },
        { key: 'notice', label: 'Notice: how and when the members get the amendment and the ballot or meeting notice' },
      ],
    };
  } else if (maybeMembers) {
    needsReview = true;
    unresolved.unshift(maybeMembers.reason ?? maybeMembers.message);
  }
  if (reviewBy && !membersBy) {
    needsReview = true;
    unresolved.unshift(reviewBy.reason ?? reviewBy.message);
  }
  // Unanimous written consent on a director's own transaction: the interested director's consent is part of
  // "unanimous", and California's exception for that is narrow (§7211(b), §7233). A person confirms it.
  if (input.method === 'written_consent' && kinds.includes('self_dealing')) needsReview = true;
  if (pending.length) unresolved.splice(membersBy || maybeMembers ? 1 : 0, 0, `${CONFIRM_ELEMENTS}: ${pending.map((e) => e.label).join('; ')}.`);

  // A "no" against wording that states the element outright: still counted, and a discrepancy until resolved.
  for (const e of disputedElements(elements)) discrepancies.push({ key: `element:${e.key}`, kind: 'element', message: disputeMessage(e) });
  // A "No" against explicit wording, with a reason: the proposer's override, shown, and not final until accepted.
  for (const e of pendingOverrides(elements)) discrepancies.push({ key: `override:${e.key}`, kind: 'override', message: `Proposer override recorded: the motion says “${e.quote ?? (e.sentences[0] ?? '').replace(/[.!?;]+$/, '')},” and the proposer says it isn’t ${e.label} (“${e.reason}”). The secretary or president must accept the override before relying on the voting rule.` });
  // A label denied while the substance is there ("This does not levy an assessment. Each membership pays $337."):
  // the substance counts; the contradiction is shown.
  {
    const det = detectElementsDetailed(text, { directorNames: input.directorNames, caps });
    for (const e of elements) {
      if (e.state === 'rejected') continue;
      const msg = labelDenial(text, e.key, det[e.key]);
      if (msg) discrepancies.push({ key: `denial:${e.key}`, kind: 'element', message: msg });
    }
  }
  // An assessment is defined by purpose: say so, with this club's provision, when the charge goes by another name.
  const assessRule = by.get('assessment');
  const assessNum = assessRule?.section_ref ? /Section\s+([\dIVXLC]+(?:\.\d+)*)/i.exec(shortRef(assessRule.section_ref))?.[1] : null;
  for (const e of elements) if (e.key === 'assessment' && e.note && assessNum) e.note = `Section ${assessNum} defines an assessment by what a charge pays for, not by its name. If this mandatory charge pays for a capital project, a deficit or another club cost, it is an assessment even if it’s called a fee.`;
  // Round 8: the material facts per kind, each proposed from the wording, the fields and Classify, editable
  // where the wording is open, and confirmed by a person for exactly what is shown.
  const facts: FactGroup[] = [];
  if (contractGroup) facts.push(contractGroup);
  if (kinds.includes('dues_change')) facts.push(duesFacts({ text, dues, timeline, field_pct: input.dues_pct ?? null, pct: duesPct, conf: fconf, ai_pct: input.aiNumbers?.dues_pct ?? null }));
  if (borrow) facts.push(borrowingFacts({ text, b: borrow, conf: fconf }));
  if (kinds.includes('real_property') || active.has('real_property')) { const lf = leaseFacts({ text, terms: leaseTerms(text), maxMonths: 60, values: fv.lease, conf: fconf }); if (lf) facts.push(lf); }
  if (kinds.includes('discipline')) facts.push(disciplineFacts({ text, values: fv.discipline, conf: fconf }));
  if (voteFacts) facts.push(voteFacts);
  if (kinds.includes('self_dealing')) facts.push(interestFacts({ text, directorNames: input.directorNames ?? [], interested: input.interested ?? 0, inOffice: input.inOffice, amount_cents: spendC?.total ?? input.amount_cents ?? null, values: fv.interest, conf: fconf, officers: input.officers ?? null }));
  // Round 10: the initial screen, first, on every motion. What ClubMode proposes is shown beside each question; a
  // person resolves all six.
  const spendTotal = contractGroup ? (c00.total ?? reading?.total_cents ?? null) : null;
  const screen = screenSuggestions({ category: input.category, categoryLabel: (CATEGORIES as readonly (readonly [string, string])[]).find((c) => c[0] === input.category)?.[1], text, elements, spend: spendTotal != null ? fmtUsd(spendTotal) : contractGroup && c00.openEnded ? 'club money with no stated maximum' : null });
  const propertyUnplaced = sa('property') === 'yes' && !borrow && !kinds.includes('borrowing') && !kinds.includes('real_property') && !active.has('real_property') && !active.has('borrowing') && leaseTerms(text).length === 0;
  facts.unshift(screenFacts({ text, suggestions: screen, values: screenVals, conf: fconf, propertyUnplaced }));
  if (screenProtected(screenVals)) restricted = true;
  // Every confirmation is signed over the wording and the fields together (round 10).
  for (let i = 0; i < facts.length; i++) facts[i] = resignGroup(facts[i], sigBasis, fconf);
  // Classify read a figure the calculation doesn't give: a disagreement, everywhere, until corrected (round 8:
  // never "correct whichever is wrong" on one part of the screen while another says authority is settled).
  for (const g of facts) if (g.kind === 'contract' || g.kind === 'dues') for (const m of g.disputes) if (!discrepancies.some((d) => d.message === m)) discrepancies.push({ key: `ai_${g.kind}`, kind: 'numbers', message: m });
  // Every discrepancy leads the open items, so every screen that reads them (packet, Ask, readiness) sees it first.
  unresolved.unshift(...discrepancies.map((d) => d.message));

  // Route: the members decide if state law or the bylaws reserve any element to them; management only
  // when the spending is within its delegated limit and nothing else about the motion needs the board.
  let route: Route = 'board_meeting';
  if (membersBy || memberNeeds.length) route = 'multiple_steps';
  else if (withinDelegated != null && kinds.length === 1 && !pending.length && !aiMaybe.length) route = 'delegated';
  if (route === 'delegated') steps.push(`Within the ${fmt$(withinDelegated!)} delegated limit, so management can approve it without a board vote.`);
  else if (withinDelegated != null) {
    const why = elements.filter((e) => active.has(e.key) && e.key !== categoryElement(input.category)).map((e) => e.label);
    steps.push(`The amount is within the ${fmt$(withinDelegated)} delegated limit, but ${why.length ? joinAnd(why) : 'this motion'} takes it outside management’s authority.`);
  }
  if (membersBy) boardPurpose = 'The board votes whether to recommend the amendment and put it to the members. This is a recommendation, not approval: the board can’t adopt it.';
  else if (memberNeeds.length === 1 && memberNeeds[0].boardPurpose) boardPurpose = memberNeeds[0].boardPurpose;
  else if (memberNeeds.length) boardPurpose = 'The board votes whether to put it to the members. This is a recommendation, not approval.';

  // The strictest board threshold, unless two provisions disagree (never pick one: a person records which governs).
  let threshold: Threshold | null = null;
  let thresholdKey = 'board_action';
  if (!competing && thresholds.length) {
    const score = (t: Threshold) => [requiredYes(t, input.inOffice, qCount, NONE_T), requiredYes(t, input.inOffice, input.inOffice, NONE_T)];
    let best = thresholds[0];
    for (const c of thresholds.slice(1)) {
      const [a1, a2] = score(c.t), [b1, b2] = score(best.t);
      if (a1 > b1 || (a1 === b1 && a2 > b2)) best = c;
    }
    threshold = best.t; thresholdKey = best.key;
  }
  // A member step decides; the board's vote to recommend it is ordinary board action.
  if (membersBy) { threshold = boardAct?.params.threshold ?? threshold; thresholdKey = 'board_action'; }

  // Method checks.
  let methodOk = true;
  if (input.method === 'written_consent') {
    const wc = use('written_consent');
    if ((route as string) === 'multiple_steps' || (route as string) === 'members') steps.unshift('Written consent can only cover the board’s step.');
    threshold = { kind: 'unanimous_in_office' };
    if (!wc) unresolved.push('No written-consent rule verified for this club.');
    if (route !== 'delegated') route = route === 'board_meeting' ? 'written_consent' : route;
    if (california) steps.push('Every director in office must consent in writing (Corp. Code §7211(b)). Each consent is kept with the exact text and filed with the minutes.');
    if (input.interested) counsel.push('A director has a conflict. California’s written-consent rule has a narrow exception for interested directors (§7211(b), §7233). ClubMode doesn’t apply it; confirm with counsel.');
  }
  if (input.method === 'secret_ballot' && input.category !== 'officers' && input.category !== 'vacancy') {
    methodOk = false;
    unresolved.push('Board decisions are normally recorded by name. Use a secret ballot only where the bylaws allow it, such as officer elections.');
  }

  if (route === 'delegated') threshold = null;
  const q = route === 'delegated' || input.method === 'written_consent' ? null : qRule;
  const qText = q ? `${quorumRequired(q, input.inOffice)} of ${input.inOffice} directors in office must be present` : null;

  // Every vote, with its denominator spelled out, derived from the rule (never paraphrased).
  const votes: VoteStep[] = [];
  if (threshold && route !== 'delegated') {
    const src = input.method === 'written_consent' ? by.get('written_consent') : by.get(thresholdKey);
    votes.push({ body: 'board', purpose: boardPurpose ?? (input.method === 'written_consent' ? 'The board acts by unanimous written consent, without a meeting.' : 'The board decides by vote at a meeting.'), rule: thresholdLabel(threshold), ref: src?.section_ref ?? boardAct?.section_ref ?? null, explain: explainBoardThreshold(threshold, q, input.inOffice) });
  }
  if (boardPurpose) steps.push(boardPurpose);
  // Member steps: the amendment (state law) first, then each distinct member rule the bylaws apply.
  const memberSteps: { rule: RuleRow; purpose: string; refs: string[] }[] = [];
  if (amendment) memberSteps.push({ rule: amendment.rule, purpose: amendment.purpose, refs: ruleRefs(amendment.rule) });
  const groups = new Map<string, MemberNeed[]>();
  for (const n of memberNeeds) {
    const sig = JSON.stringify(memberVoteFromParams(n.rule.params) ?? n.rule.key);
    groups.set(sig, [...(groups.get(sig) ?? []), n]);
  }
  for (const g of Array.from(groups.values())) {
    const refs = g.flatMap((n) => ruleRefs(n.rule));
    const purpose = g.length === 1 && g[0].purpose ? g[0].purpose : `The ${memberWho(g[0].rule)} decide whether to approve ${joinAnd(g.map((n) => n.item))}.`;
    memberSteps.push({ rule: g[0].rule, purpose, refs });
  }
  for (const ms of memberSteps) {
    const mv = memberVoteFromParams(ms.rule.params);
    if (mv) {
      const ex = explainMemberVote(mv);
      votes.push({ body: 'members', purpose: ms.purpose, rule: memberThresholdLabel(mv), ref: ms.refs[0] ?? null, explain: ex });
      steps.push(`${ms.purpose} Approval needs ${memberThresholdLabel(mv)}${ms.refs.length ? ` (${sectionsText(ms.refs)})` : ''}. ${ex.needed}`);
    } else {
      steps.push(`${ms.purpose} The bylaws’ member threshold isn’t on file.`);
      unresolved.push('The members’ voting threshold isn’t on file. Check the bylaws before putting this to the members.');
    }
  }

  const unverified = auth.some((a) => !a.verified);
  if (unverified) unresolved.push('One or more provisions used here haven’t been verified by the secretary yet.');

  // Never a green light while the sources disagree, or while a suggested element is unconfirmed.
  const status: Preflight['status'] = discrepancies.length ? 'discrepancy'
    : pending.length ? 'confirm_elements'
    : conflicting ? 'conflicting_rules'
    : unverified || needsReview || (!boardAct && route !== 'delegated') ? 'review_required'
    : unresolved.length || !methodOk ? 'additional_requirements' : 'eligible';

  // Why the members decide under the bylaws: every reserved element, with the provisions it rests on.
  const memberReason = memberNeeds.length
    ? Array.from(groups.values()).map((g) => g.length === 1 && g[0].kind === 'dues_change' ? `${g[0].reason} (${sectionsText(ruleRefs(g[0].rule))})` : `The bylaws reserve ${joinAnd(g.map((n) => n.what))} to the ${memberWho(g[0].rule)} (${sectionsText(g.flatMap((n) => ruleRefs(n.rule)))})`).join('. ')
    : null;
  const numberConflict = discrepancies.find((d) => d.kind === 'numbers' || d.kind === 'kind') ?? null;
  const unplacedFirst = discrepancies.find((d) => d.kind === 'unplaced') ?? null;
  const b = borrow as BorrowingCheck | null;
  const borrowOnly = !membersBy && memberNeeds.length > 0 && memberNeeds.every((n) => n.kind === 'borrowing');
  const aiMaybeText = aiMaybe.length ? `Classify with AI suggested ${joinAnd(aiMaybe.map((k) => RESERVED[k as keyof typeof RESERVED]?.[0] ?? k))}, but nothing in the wording says so. Confirm or answer No before relying on the voting rule.` : null;
  const decision = decideAuthority({ route, membersBy, maybeMembers, memberReason, competing, method: input.method, provisional: pending.length > 0, numberConflict, borrow: b, borrowOnly, reviewBy, unplaced: unplacedFirst, aiMaybe: aiMaybeText });

  // Round 8: the three states. Needs review while anything disagrees, a fact is unknown, the decision is unsettled
  // or a required review isn't recorded; "Likely decision maker" while facts await a person's confirmation;
  // "Authority confirmed" only when every applicable fact is accounted for.
  const lr = legalReview as LegalReviewNeed | null;
  const reviewOutstanding = unverified ? 'One or more provisions used here haven’t been verified by the secretary yet.'
    : !boardAct && route !== 'delegated' ? 'The board’s quorum and voting rule have not been set up and verified yet.'
    : (needsReview || conflicting) && !(lr && input.legalReviewDone)
      ? lr ? `Record the ${lr.kind === 'discipline' ? 'legal review of the discipline procedure' : lr.kind === 'member_approval' ? 'review of the member and class approvals' : 'review of which amendment provision governs'} before relying on who decides.` : 'Counsel must confirm this before relying on who decides.'
      : null;
  const needs: string[] = [];
  const addN = (m: string | null | undefined) => { if (m && !needs.includes(m)) needs.push(m); };
  for (const d of discrepancies) addN(d.message);
  for (const g of facts) for (const m of [...g.disputes, ...g.unknown]) addN(m);
  if (decision.decider === 'review' || decision.decider === 'members_maybe') addN(decision.reason ?? decision.headline);
  addN(reviewOutstanding);
  // Round 10: the lease result never says "within the 5 years the board may approve" while the members decide.
  for (const g of facts) if (g.kind === 'lease' && g.result && /within the .* the board may approve alone/.test(g.result) && (decision.decider === 'members' || decision.decider === 'members_maybe')) {
    g.result = g.result.replace(/, within the .* the board may approve alone\.$/, `. The term alone is within what the board may approve, but ${decision.decider === 'members' ? 'member approval is required' : 'member approval may be required'} for another reason: ${(decision.reason ?? decision.headline).replace(/\.$/, '')}.`);
  }
  const likely: string[] = [];
  if (pending.length) likely.push(`${CONFIRM_ELEMENTS}: ${pending.map((e) => e.label).join('; ')}.`);
  for (const g of facts) {
    if (g.pending.length) likely.push(...g.pending.map((m) => `Answer: ${m}.`.replace(/\.\.$/, '.')));
    else if (!g.confirmed) likely.push(confirmLine(g));
  }
  const authority: AuthorityState = needs.length ? { state: 'needs_review', label: NEEDS_REVIEW, tone: 'red', reasons: needs }
    : likely.length ? { state: 'likely', label: likelyLabel(decision.decider), tone: 'amber', reasons: likely }
    : { state: 'confirmed', label: AUTHORITY_CONFIRMED, tone: 'green', reasons: [] };
  // Round 10: the final presentation, only once authority is confirmed.
  let confirmation: AuthorityConfirmation | null = null;
  if (authority.state === 'confirmed') {
    const last = facts.filter((g) => g.at).sort((a, b) => String(b.at).localeCompare(String(a.at)))[0] ?? null;
    const names = Array.from(new Set(facts.map((g) => g.by).filter((x): x is string => !!x)));
    const body = route === 'delegated' ? 'management (within the delegated limit)' : decision.decider === 'members' ? 'the members (the board votes only to recommend it)' : input.method === 'written_consent' ? 'the board, by unanimous written consent' : 'the board';
    const eligible = Math.max(0, input.inOffice - (input.interested ?? 0));
    const votesNeeded = route === 'delegated' || !threshold ? null : requiredYes(threshold, input.inOffice, eligible, NONE_T);
    const at = last?.at ? new Date(last.at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }) : null;
    const text0 = [`Facts confirmed by ${names.length ? joinAnd(names) : 'a director'}${at ? ` on ${at}` : ''}`, `Approval required from ${body}`];
    if (votesNeeded != null) text0.push(`${votesNeeded} affirmative vote${votesNeeded === 1 ? '' : 's'} required from ${decision.decider === 'members' ? 'the board to recommend it' : `eligible directors${input.interested ? ` (${input.interested} recused)` : ''}`}`);
    confirmation = { by: names.length ? joinAnd(names) : null, at: last?.at ?? null, body, votes: votesNeeded, text: text0.join(' · ') };
  }

  // Wording and fields disagree, a figure couldn't be placed, or the statute forbids the delegation: who decides
  // can't be determined, so no vote is stated as if it were settled.
  if (numberConflict || decision.decider === 'review') {
    return {
      route: 'needs_review', steps: [], quorum: null, votes: [], threshold: null, thresholdRule: null, quorumRule: null,
      methodOk, unresolved, authorities: auth, status, counsel, competing, legalReview, restricted, statutory, decision, elements, discrepancies, borrowing: b, kind: kindCheck, proposals, facts, authority, screen, confirmation,
    };
  }
  return {
    route, steps, quorum: qText, votes,
    threshold: threshold ? thresholdLabel(threshold) : competing ? 'Not settled: two provisions disagree (both shown below)' : null,
    thresholdRule: threshold, quorumRule: q, methodOk, unresolved, authorities: auth, status,
    counsel, competing, legalReview, restricted, statutory, decision, elements, discrepancies, borrowing: b, kind: kindCheck, proposals, facts, authority, screen, confirmation,
  };
}

/* ---------- the same resolved interpretation at every transition ---------- */

/**
 * What still has to be resolved before a motion may move forward: opening voting, a vote recorded at a
 * meeting, a written consent completing, or anything an AI connector reports as settled. Recomputed from a
 * server-side preflight every time; nothing the browser sends is trusted. Empty means the interpretation is
 * resolved (the authority itself may still need a recorded legal review, which voting.ts enforces separately).
 *  - every discrepancy: wording vs fields, an unplaced or uncapped figure, an unconfirmed proposal, a kind
 *    the wording rules out, an element disputed, a proposer's override not yet accepted;
 *  - a suggested material element not yet confirmed or answered;
 *  - a decision ClubMode can't settle ("Needs review") or one counsel must settle ("Member approval may be required");
 *  - discipline not restricted to executive session.
 */
export function transitionBlockers(pf: Pick<Preflight, 'route' | 'decision'> & Partial<Preflight>, motion?: { restricted?: boolean | null } | null): string[] {
  const out: string[] = [];
  const add = (m: string | null | undefined) => { if (m && !out.includes(m)) out.push(m); };
  for (const d of pf.discrepancies ?? []) add(d.message);
  const pending = (pf.elements ?? []).filter((e) => e.state === 'suggested');
  if (pending.length) add(`${CONFIRM_ELEMENTS}: ${pending.map((e) => e.label).join('; ')}.`);
  const d = decisionOf(pf);
  if (d.decider === 'review' || d.decider === 'members_maybe' || pf.route === 'needs_review') add(d.reason ?? d.headline);
  const discipline = !!pf.restricted || (pf.elements ?? []).some((e) => e.key === 'discipline' && e.state !== 'rejected');
  if (discipline && motion && !motion.restricted) add('This motion disciplines a member. It must be restricted to executive session (directors only) before it can go any further.');
  return out;
}

/** The authority record from what runPreflight found. State law, then the bylaws' member reservations, then counsel's open question, then the bylaws' route. */
function decideAuthority(x: { route: Route; membersBy: StatuteFlag | null; maybeMembers: StatuteFlag | null; memberReason: string | null; competing?: CompetingProvision[]; method: Method; provisional: boolean; numberConflict: Discrepancy | null; borrow: BorrowingCheck | null; borrowOnly: boolean; reviewBy?: StatuteFlag | null; unplaced?: Discrepancy | null; aiMaybe?: string | null }): AuthorityDecision {
  const base = (d: Omit<AuthorityDecision, 'provisional'>): AuthorityDecision => ({ ...d, provisional: x.provisional });
  // The wording and the fields disagree: correct one first. Nothing else is decided on a number that may be wrong.
  if (x.numberConflict) return base({ decider: 'review', headline: x.numberConflict.kind === 'kind' ? KIND_HEADLINE : x.borrow?.result === 'conflict' && x.numberConflict.key === 'borrowing' ? x.borrow.headline : NUMBERS_HEADLINE, reason: x.numberConflict.message, boardRole: 'unsettled' });
  // Only the borrowing needs the members, and whether it fits the bylaws' exception isn't known yet.
  if (x.borrowOnly && x.borrow?.result === 'check') return base({ decider: 'members_maybe', headline: x.borrow.headline, reason: x.borrow.message, boardRole: 'unsettled' });
  if (x.membersBy) return base({ decider: 'members', headline: x.membersBy.headline ?? 'Member approval required', reason: `${x.membersBy.reason ?? x.membersBy.message}${x.memberReason ? ` ${x.memberReason}.` : ''}`, boardRole: 'recommends' });
  if (x.route === 'multiple_steps' || x.route === 'members') {
    return base({ decider: 'members', headline: 'Member approval required', reason: `${x.memberReason ?? 'The bylaws reserve this decision to the members'}. The board’s vote only recommends it to the members.`, boardRole: 'recommends' });
  }
  if (x.maybeMembers) return base({ decider: 'members_maybe', headline: x.maybeMembers.headline ?? 'Member approval may be required', reason: x.maybeMembers.reason ?? x.maybeMembers.message, boardRole: 'unsettled' });
  if (x.aiMaybe) return base({ decider: 'members_maybe', headline: 'Member approval may be required', reason: x.aiMaybe, boardRole: 'unsettled' });
  // The statute forbids the delegation as written (§7212).
  if (x.reviewBy) return base({ decider: 'review', headline: x.reviewBy.headline ?? ROUTE_LABEL.needs_review, reason: x.reviewBy.reason ?? x.reviewBy.message, boardRole: 'unsettled' });
  // Fail closed: a figure nothing could place. The board isn't shown as deciding on wording ClubMode can't read.
  if (x.unplaced) return base({ decider: 'review', headline: x.unplaced.key === 'open_commitment' ? OPEN_COMMITMENT_HEADLINE : x.unplaced.proposal ? PROPOSAL_HEADLINE : UNPLACED_HEADLINE, reason: x.unplaced.proposal ? `ClubMode read “${x.unplaced.proposal.phrase}” as: ${proposalStatement(x.unplaced.proposal)}. A person must confirm that reading before relying on who decides.` : x.unplaced.message, boardRole: 'unsettled' });
  if (x.route === 'delegated') return base({ decider: 'management', headline: ROUTE_LABEL.delegated, reason: null, boardRole: 'none' });
  if (x.route === 'written_consent') return base({ decider: 'board_written_consent', headline: ROUTE_LABEL.written_consent, reason: null, boardRole: 'decides' });
  if (x.route === 'needs_review') return base({ decider: 'review', headline: ROUTE_LABEL.needs_review, reason: null, boardRole: 'unsettled' });
  return base({ decider: 'board', headline: ROUTE_LABEL.board_meeting, reason: x.competing?.length ? 'Two provisions of the bylaws disagree on the vote needed. A recorded review must say which one governs.' : x.borrow?.result === 'within' ? x.borrow.message : null, boardRole: x.competing?.length ? 'unsettled' : 'decides' });
}

/** The headline while the motion's wording and its fields disagree. */
export const NUMBERS_HEADLINE = 'Not settled: the motion and its fields disagree';
/** The headline while a figure in the wording couldn't be placed. */
export const UNPLACED_HEADLINE = 'Needs review: a figure in the motion ClubMode couldn’t place';
/** The headline while ClubMode has proposed a reading of a figure that nobody has confirmed yet. */
export const PROPOSAL_HEADLINE = 'Needs review: confirm how ClubMode read the figures';
/** The headline while part of what the motion commits the club to has no cap. */
export const OPEN_COMMITMENT_HEADLINE = 'Needs review: part of the cost has no cap';
/** The headline while the chosen kind of action and the motion's wording disagree. */
export const KIND_HEADLINE = 'Not settled: the kind of action and the motion disagree';

/** The authority record for a preflight, including ones stored before `decision` existed. */
export function decisionOf(pf: Pick<Preflight, 'route' | 'decision'> & Partial<Preflight>): AuthorityDecision {
  if (pf.decision) return pf.decision;
  const members = pf.route === 'multiple_steps' || pf.route === 'members';
  return { decider: members ? 'members' : pf.route === 'delegated' ? 'management' : pf.route === 'written_consent' ? 'board_written_consent' : 'board', headline: members ? 'Member approval required' : ROUTE_LABEL[pf.route] ?? pf.route, reason: null, boardRole: members ? 'recommends' : pf.route === 'delegated' ? 'none' : 'decides' };
}

/** "Who decides" as one line of text, for Ask, MCP, packet text and email. */
export function authorityText(pf: Pick<Preflight, 'route' | 'decision'> & Partial<Preflight>): string {
  const d = decisionOf(pf);
  // Round 8: the authority state travels with every text copy (Ask, the packet, the connector, exports), so no
  // screen can say "Authority confirmed" where another says the facts aren't settled.
  const a = pf.authority;
  return `${d.headline}.${d.reason ? ` ${d.reason}` : ''}${a ? ` Status: ${a.label}${a.state === 'confirmed' ? '' : a.reasons[0] ? ` (${a.reasons[0].replace(/\.$/, '')})` : ''}.` : ''}`;
}

/* ---------- "Who decides" (authority) ---------- */

export const ROUTE_LABEL: Record<Route, string> = {
  delegated: 'Management can approve this (delegated authority)', board_meeting: 'Board vote at a meeting', written_consent: 'Board written consent (unanimous)',
  members: 'Members must approve', multiple_steps: 'Board recommends, then the members decide', committee_recommendation: 'Committee recommends, board decides', needs_review: 'Needs the secretary’s review',
};

export type AuthoritySummary = { decider: string;
  /** Why this body decides, with the citation (state law or bylaws). */
  reason: string | null;
  boardRole: AuthorityDecision['boardRole'];
  quorum: string | null; votesNeeded: string | null; sources: { label: string; ref: string | null }[]; settled: boolean;
  /** Each vote in full (board, then members where they decide), from the same rule as everywhere else. */
  votes: VoteStep[] };

/** Who decides, in plain words: the body, quorum, votes needed and where that comes from. */
export function authoritySummary(pf: Preflight, inOffice: number): AuthoritySummary {
  let votes: string | null = null;
  const t = pf.thresholdRule;
  if (t && pf.route !== 'delegated') {
    if (t.kind === 'majority_present' || t.kind === 'fraction_present') {
      const all = requiredYes(t, inOffice, inOffice, { yes: 0, no: 0, abstain: 0, recuse: 0 });
      const q = pf.quorumRule ? quorumRequired(pf.quorumRule, inOffice) : null;
      const bare = q ? requiredYes(t, inOffice, q, { yes: 0, no: 0, abstain: 0, recuse: 0 }) : null;
      votes = `${thresholdLabel(t)}: ${all} yes if all ${inOffice} attend${bare != null && q !== inOffice ? `, ${bare} with only ${q} present` : ''}. Abstentions count against it.`;
    } else if (t.kind === 'majority_cast') votes = thresholdLabel(t);
    else if (t.kind === 'unanimous_in_office') votes = `${thresholdLabel(t)}: all ${inOffice} must consent in writing`;
    else votes = `${thresholdLabel(t)}: ${yesVotesText(t, requiredYes(t, inOffice, null, { yes: 0, no: 0, abstain: 0, recuse: 0 }))}`;
  } else if (pf.competing?.length) votes = `Not settled. ${pf.competing.map((c) => `${c.ref ?? c.label}: ${c.thresholdText ?? 'not stated'}`).join(' vs ')}.`;
  const d = decisionOf(pf);
  return {
    decider: d.headline, reason: d.reason, boardRole: d.boardRole,
    quorum: pf.quorum,
    votesNeeded: votes,
    sources: pf.authorities.map((a) => ({ label: a.label, ref: a.ref })),
    settled: !pf.competing?.length && pf.status !== 'conflicting_rules',
    votes: pf.votes ?? [],
  };
}

/** The votes as plain text: for Ask, MCP and email, so they say exactly what the screens say. */
export function votesText(pf: Pick<Preflight, 'votes'>): string {
  return (pf.votes ?? []).map((v) => `${v.body === 'board' ? 'Board vote' : 'Member vote'}: ${v.purpose} Needs ${v.rule}${v.ref ? ` (${shortRef(v.ref)})` : ''}. Who votes: ${v.explain.eligible} Quorum: ${v.explain.quorum} ${v.explain.counts} ${v.explain.abstentions} ${v.explain.needed}`).join('\n');
}

/* ---------- "Ready to decide?" (readiness) ---------- */

export type ReadinessDecision = { id: string; title: string; resolution: string; decided_on: string; status: string; tally?: { yes?: number; no?: number; abstain?: number } | null; source_excerpt?: string | null; tags?: string[] | null; amount_cents?: number | null };
export type ReadinessEvidence = { title: string; kind?: string | null; href?: string | null };
export type ReadinessInput = {
  motion: { title: string; body: string; category: string; amount_cents: number | null; params?: Record<string, any> | null; status?: string | null };
  /** The preflight's verdict on the rules. Given → a "rules on file and verified" item. */
  rules?: { unresolved: string[]; status: string } | null;
  /** Adopted decisions on file (non-restricted ones for packets). Related ones are found here. */
  decisions: ReadinessDecision[];
  /** Attachments known for this motion. null = nobody has checked, so nothing can be confirmed. */
  evidence: ReadinessEvidence[] | null;
  /** Reserve position, or null if not on file. */
  reserve: { reserve_cents: number; committed_cents: number; floor_cents: number;
    /** The month-by-month forecast's view of this payment on its scheduled date (reserveTiming.ts): the cash low right after it is paid. */
    onSchedule?: { label: string; low: number; known: boolean } | null } | null;
  /** Names for "next owner". */
  people?: { gm?: string | null; treasurer?: string | null; secretary?: string | null };
  /** Open assignments linked to readiness items, by item key: the owner and due date shown on each missing item. */
  assignments?: Record<string, { owner: string | null; due: string | null }>;
  /** Deadlines from the rules (deadlineCheck). Given → a deadline item when the decision can't be made in time. */
  schedule?: DeadlineContext | null;
};
export type ReadinessState = 'met' | 'not_confirmed' | 'missing' | 'info';
export type OwnerRole = 'gm' | 'treasurer' | 'secretary';
export type ReadinessItem = {
  key: string;
  /** What is needed, as a noun that reads the same whether it's there or not: "GM’s written recommendation". */
  label: string;
  state: ReadinessState; detail: string; owner: string | null; decisionId?: string | null;
  /** Which office owes this, so it can become an assignment for whoever holds it. */
  ownerRole?: OwnerRole | null;
  /** What the owner has to do, as a verb phrase: "attach a written recommendation". */
  todo?: string;
  /** The owner's plain name and the due date, from the linked assignment when there is one. */
  ownerName?: string | null;
  due?: string | null;
  /** paper: something someone brings. warning: a problem with the decision itself (a deadline). */
  kind?: 'paper' | 'warning';
};
export type Readiness = { status: 'ready' | 'not_confirmed' | 'not_ready'; summary: string; items: ReadinessItem[]; nextOwner: string | null };

const STOP = new Set(['the', 'and', 'for', 'with', 'from', 'that', 'this', 'into', 'board', 'club', 'approve', 'authorize', 'general', 'manager', 'motion', 'contract', 'cost', 'exceed', 'work']);
const tokens = (s: string) => new Set(s.toLowerCase().replace(/[–—-]/g, ' ').split(/[^a-z0-9]+/).filter((w) => w.length >= 4 && !STOP.has(w)).map((w) => w.slice(0, 6)));

/** Earlier decisions about the same subject (by explicit link, or shared title words). */
export function relatedDecisions(motion: ReadinessInput['motion'], decisions: ReadinessDecision[]): ReadinessDecision[] {
  const linked = new Set<string>((motion.params?.related_decision_ids as string[] | undefined) ?? []);
  const mt = tokens(`${motion.title}`);
  return decisions.filter((d) => {
    if (linked.has(d.id)) return true;
    const dt = tokens(d.title);
    let shared = 0;
    for (const t of Array.from(mt)) if (dt.has(t)) shared++;
    return shared >= 2;
  }).sort((a, b) => b.decided_on.localeCompare(a.decided_on));
}

const WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5 };
const NUM_WORD: Record<number, string> = { 2: 'two', 3: 'three', 4: 'four', 5: 'five' };
/** How many bids an earlier decision asked for ("three bids" → 3), if any. */
export function bidsRequired(resolutions: string[]): number | null {
  for (const r of resolutions) {
    const m = /\b(\d|one|two|three|four|five)\s+(?:written\s+|competitive\s+)?(?:bids|quotes|proposals)\b/i.exec(r);
    if (m) return WORDS[m[1].toLowerCase()] ?? Number(m[1]);
  }
  return null;
}

const has = (ev: ReadinessEvidence[] | null, re: RegExp) => (ev ?? []).some((e) => re.test(`${e.kind ?? ''} ${e.title}`));
const fmtDay = (iso: string) => new Date(`${iso.slice(0, 10)}T12:00:00Z`).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });

/**
 * Is the board ready to decide this? Missing evidence is "not confirmed", never assumed.
 * The ONE readiness check: the motion page, the board packet and the assignments it creates all
 * call this, so they can't disagree.
 */
export function motionReadiness(input: ReadinessInput): Readiness {
  const { motion, evidence, reserve } = input;
  const gm = input.people?.gm ? `${input.people.gm} (GM)` : 'The GM';
  const treasurer = input.people?.treasurer ? `${input.people.treasurer} (treasurer)` : 'The treasurer';
  const secretary = input.people?.secretary ? `${input.people.secretary} (secretary)` : 'The secretary';
  const items: ReadinessItem[] = [];

  if (input.rules) {
    const ok = input.rules.unresolved.length === 0 && input.rules.status === 'eligible';
    items.push({ key: 'rules', label: 'Verified rules for this decision', state: ok ? 'met' : 'not_confirmed', owner: ok ? null : secretary, ownerName: ok ? null : input.people?.secretary ?? null, ownerRole: ok ? null : 'secretary', todo: 'confirm which rules apply',
      detail: ok ? 'The quorum and the vote needed come from provisions the secretary verified.' : input.rules.unresolved[0] ?? 'The secretary hasn’t confirmed which rules apply.' });
  }
  if (motion.status === 'draft') {
    items.push({ key: 'wording', label: 'Final motion wording', state: 'missing', owner: secretary, ownerName: input.people?.secretary ?? null, ownerRole: 'secretary', todo: 'settle the motion’s wording',
      detail: 'The wording is still a draft. The board votes only on final text.' });
  }
  const related = relatedDecisions(motion, input.decisions.filter((d) => ['adopted', 'amended'].includes(d.status)));
  const text = `${motion.title} ${motion.body}`;

  for (const d of related.slice(0, 2)) {
    const src = `${d.resolution} ${d.source_excerpt ?? ''}`;
    const tally = d.tally && d.tally.yes != null ? ` (${d.tally.yes}–${d.tally.no ?? 0})` : '';
    const bidsOnly = /\bbids?\b/i.test(src) && /(recommend|before the contract|separate vote)/i.test(src);
    items.push({
      key: `prior_${d.id}`, label: 'Earlier decision', state: 'info', decisionId: d.id, owner: null,
      detail: bidsOnly
        ? `${fmtDay(d.decided_on)}: the board voted${tally} only to get bids and a recommendation. No contract has been approved; this motion is that separate vote.`
        : `${fmtDay(d.decided_on)}: ${d.title}${tally}.`,
    });
    if (bidsOnly) {
      const bids = (evidence ?? []).filter((e) => !/recommendation|funding/i.test(e.kind ?? '') && /\b(bid|quote|proposal)s?\b/i.test(`${e.kind ?? ''} ${e.title}`));
      const wanted = bidsRequired([d.resolution]);
      const comparison = bids.some((e) => /compar|tabulat|summary/i.test(e.title)) || bids.length >= (wanted ?? 2);
      const word = wanted && NUM_WORD[wanted] ? NUM_WORD[wanted].charAt(0).toUpperCase() + NUM_WORD[wanted].slice(1) : null;
      items.push({ key: 'bid_comparison', label: word ? `${word} bids` : 'Bid comparison', state: comparison ? 'met' : 'not_confirmed', owner: comparison ? null : gm, ownerName: comparison ? null : input.people?.gm ?? null, ownerRole: comparison ? null : 'gm', todo: word ? `attach the ${word.toLowerCase()} bids` : 'attach the bids and a comparison',
        detail: comparison ? `${bids.length} bid paper${bids.length === 1 ? '' : 's'} attached${wanted ? `, as the ${fmtDay(d.decided_on)} decision asked` : ''}.` : !evidence?.length ? 'Not confirmed: no attachments are on file for this motion.' : wanted ? `Not confirmed: ${bids.length} of ${wanted} bids attached.` : bids.length === 1 ? 'Not confirmed: only one bid is attached, with no comparison.' : 'Not confirmed: no bid comparison is attached.' });
      const rec = has(evidence, /recommend/i);
      items.push({ key: 'gm_recommendation', label: 'GM’s written recommendation', state: rec ? 'met' : 'not_confirmed', owner: rec ? null : gm, ownerName: rec ? null : input.people?.gm ?? null, ownerRole: rec ? null : 'gm', todo: 'attach a written recommendation',
        detail: rec ? 'The recommendation is attached.' : `Not confirmed: the ${fmtDay(d.decided_on)} motion asked for a recommendation before the contract is awarded, and none is attached.` });
    }
  }

  // Funding against the reserve floor.
  if (motion.amount_cents && /reserve/i.test(text)) {
    const floorPolicy = input.decisions.find((d) => ['adopted', 'amended'].includes(d.status) && /reserve/i.test(d.title + d.resolution) && /floor|minimum/i.test(d.title + d.resolution));
    if (!reserve) {
      items.push({ key: 'funding', label: 'Reserve balance', state: 'not_confirmed', owner: treasurer, ownerName: input.people?.treasurer ?? null, ownerRole: 'treasurer', todo: 'confirm the reserve balance', detail: 'Not confirmed: the reserve balance isn’t on file, so the effect on the reserve can’t be checked.' });
    } else {
      const after = reserve.reserve_cents - reserve.committed_cents - motion.amount_cents;
      const plan = !!motion.params?.funding_plan || has(evidence, /funding[ _]plan/i);
      // Two tests of the same payment: paid today, and paid on its scheduled date (that month's low point).
      const sch = reserve.onSchedule ?? null;
      const floor = reserve.floor_cents;
      const vs = (v: number) => (v >= 0 ? `${fmt$(v)} above the floor` : `${fmt$(-v)} below the floor`);
      const policy = floorPolicy ? `The ${fmtDay(floorPolicy.decided_on)} policy keeps the floor at all times` : 'The floor applies at all times';
      const timing = !sch ? '' : ` On the ${sch.label} schedule${sch.known ? '' : ' (month assumed)'}: ${vs(sch.low - floor)} at the low point (${fmt$(sch.low)} right after the payment, before that month’s contribution).`
        + (sch.low < floor ? ` ${policy}, so the funding plan must cover the ${fmt$(floor - sch.low)} shortfall at the ${sch.label} low point.`
          : after < floor ? ` ${policy} and the payment is scheduled for ${sch.label}, so the funding plan must address the ${sch.label} schedule: confirm that payment date and the contributions it relies on, and cover the ${fmt$(floor - after)} if the contractor is paid sooner.` : '');
      if (floor && (after < floor || (sch && sch.low < floor))) {
        items.push({
          key: 'funding_plan', label: 'Treasurer’s funding plan', state: plan ? 'met' : 'not_confirmed', owner: plan ? null : treasurer, ownerName: plan ? null : input.people?.treasurer ?? null, ownerRole: plan ? null : 'treasurer', todo: 'attach a funding plan for the shortfall', decisionId: floorPolicy?.id ?? null,
          detail: sch
            ? `If paid today: ${after < floor ? `${fmt$(floor - after)} below the ${fmt$(floor)} floor` : `${fmt$(after - floor)} above the ${fmt$(floor)} floor`} (${fmt$(after)} left after ${fmt$(reserve.committed_cents)} already committed).${timing}${plan ? ' A funding plan is attached.' : ' None is attached (not confirmed).'}`
            : `Paying ${fmt$(motion.amount_cents)} from reserves leaves ${fmt$(after)} after ${fmt$(reserve.committed_cents)} already committed, ${fmt$(reserve.floor_cents - after)} below the ${fmt$(reserve.floor_cents)} floor${floorPolicy ? ` the board set on ${fmtDay(floorPolicy.decided_on)}` : ''}.${plan ? ' A funding plan is attached.' : ' That resolution requires a funding plan; none is attached (not confirmed).'}`,
        });
      } else {
        items.push({ key: 'funding', label: 'Funding', state: 'met', owner: null, detail: `Paying from reserves leaves ${fmt$(after)}, above the ${fmt$(reserve.floor_cents)} floor.${timing}` });
      }
    }
  }

  // Deadlines from the rules: e.g. dues must be set by the regular December meeting, and a member ballot
  // needs at least 15 days. A decision that can't be made in time is a problem with the decision itself.
  if (input.schedule) {
    const dl = deadlineCheck({ category: motion.category, params: motion.params ?? null }, input.schedule);
    if (dl) items.unshift(dl);
  }

  // Owner and due date from the linked assignment, so every summary says who brings it and by when.
  for (const i of items) {
    const a = input.assignments?.[i.key];
    if (a && i.state !== 'met' && i.state !== 'info') { if (a.owner) i.ownerName = a.owner; if (a.due) i.due = a.due; }
  }

  const open = items.filter((i) => i.state === 'missing' || i.state === 'not_confirmed');
  const nextOwner = open.find((i) => i.owner)?.owner ?? null;
  const status: Readiness['status'] = items.some((i) => i.state === 'missing') ? 'not_ready' : open.length ? 'not_confirmed' : 'ready';
  const summary = status === 'ready'
    ? (items.length ? 'Everything the record asks for is in place.' : 'No open prerequisites found in the record.')
    : `${open.map(readinessLine).join('; ')}.`;
  return { status, summary, items, nextOwner };
}

const shortDay = (iso: string) => new Date(`${iso.slice(0, 10)}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

/**
 * One readiness item as a line that can't be misread as done:
 * "Missing: GM’s written recommendation — Chris Walker, due Dec 12", "Done: Three bids",
 * "Deadline: Member approval can’t finish before December 15".
 */
export function readinessLine(i: { label: string; state: string; owner?: string | null; ownerName?: string | null; due?: string | null; kind?: 'paper' | 'warning' }): string {
  if (i.kind === 'warning') return `${i.state === 'met' ? 'On time' : 'Deadline'}: ${i.label}`;
  if (i.state === 'met') return `Done: ${i.label}`;
  if (i.state === 'info') return i.label;
  const who = i.ownerName ?? i.owner;
  return `Missing: ${i.label}${who ? ` — ${who}` : ''}${i.due ? `, due ${shortDay(i.due)}` : ''}`;
}

/* ---------- deadlines ---------- */

export type DeadlineContext = {
  /** Today in club time, YYYY-MM-DD. */
  today: string;
  rules: RuleRow[];
  /** Upcoming meetings (any kind), so the deadline names a real date. */
  meetings: { kind: string; starts_at: string; title?: string | null }[];
  /** Kinds of action the motion's elements imply (e.g. 'dues_change' for a dues change in a General-business motion). */
  kinds?: string[];
  /** The preflight says the members must approve (a member vote step). */
  memberStep: boolean;
  /** The motion's own dues percentage, when it has one. */
  duesPct?: number | null;
};

const CLUB_TZ = 'America/Los_Angeles';
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const localDay = (iso: string) => new Date(iso).toLocaleDateString('en-CA', { timeZone: CLUB_TZ });
const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const monthDay = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString('en-US', { month: 'long', day: 'numeric', timeZone: 'UTC' });

/**
 * Can this decision still be made by the date the rules set? Rule-driven: a rule with a `deadline`
 * param (dues set no later than the regular December meeting) applies to the categories it lists; a
 * member step takes at least the shortest member process the rules allow (a written ballot's minimum
 * return period, or a members' meeting's notice period), counted from today unless a member process is
 * already underway (motion.params.member_process). Returns null when no deadline rule applies.
 */
const NON_DUES_KINDS: ReadonlySet<string> = new Set(['spend', 'admission', 'discipline', 'committee', 'officers', 'vacancy', 'self_dealing', 'borrowing', 'real_property']);
export function deadlineCheck(motion: { category: string; params?: Record<string, any> | null }, ctx: DeadlineContext): ReadinessItem | null {
  // Keyed to what the motion does, not the kind picked: a dues change the wording states (an element, or a dues
  // figure) carries the dues deadline whether the kind is Dues, Special assessment or General business.
  const kinds = new Set<string>([motion.category, ...(ctx.kinds ?? [])]);
  // A dues figure counts for kinds that can carry a dues change (not, say, a contract or an admission).
  if ((ctx.duesPct != null || motion.params?.dues_pct != null) && !NON_DUES_KINDS.has(motion.category)) kinds.add('dues_change');
  const rule = ctx.rules.find((r) => (r.params.deadline?.applies_to ?? []).some((k) => kinds.has(k)));
  if (!rule) return null;
  const d = rule.params.deadline!;
  const month = MONTHS[d.month - 1] ?? 'the required month';
  const meeting = ctx.meetings
    .map((m) => ({ ...m, day: localDay(m.starts_at) }))
    .filter((m) => (!d.meeting_kind || m.kind === d.meeting_kind) && Number(m.day.slice(5, 7)) === d.month && m.day >= ctx.today)
    .sort((a, b) => a.day.localeCompare(b.day))[0];
  const src = rule.section_ref ? shortRef(rule.section_ref) : 'The bylaws';
  const kindWord = d.meeting_kind ? `${d.meeting_kind} ` : '';
  const when = meeting ? `${monthDay(meeting.day)} (the ${kindWord}${month} meeting)` : `the ${kindWord}${month} meeting`;
  const head = `${src} requires the board to ${d.what} no later than its ${kindWord}meeting in ${month}${meeting ? `, ${fmtDay(meeting.day)}` : ''}.`;
  if (!meeting) {
    return { key: 'deadline', kind: 'warning', label: `No ${kindWord}${month} meeting is on the calendar`, state: 'not_confirmed', owner: null,
      detail: `${head} No ${kindWord}meeting in ${month} is scheduled, so the deadline can’t be checked. Add the meeting to the calendar.` };
  }
  if (!ctx.memberStep) return null; // the board can decide at that meeting itself

  const ballot = ctx.rules.find((r) => r.params.ballot_min_days != null);
  const notice = ctx.rules.find((r) => r.key === 'member_meeting_notice' && r.params.notice_days != null);
  const proc = motion.params?.member_process as { kind?: string; opened_on?: string; closes_on?: string } | undefined;
  const ways: string[] = [];
  if (ballot) ways.push(`a written ballot must allow at least ${ballot.params.ballot_min_days} days for return${ballot.section_ref ? ` (${shortRef(ballot.section_ref)})` : ''}`);
  if (notice) ways.push(`a members’ meeting needs at least ${notice.params.notice_days} days’ notice${notice.section_ref ? ` (${shortRef(notice.section_ref)})` : ''}`);
  const minDays = Math.min(...[ballot?.params.ballot_min_days, notice?.params.notice_days].filter((n): n is number => n != null));
  const earliest = proc?.closes_on ? proc.closes_on.slice(0, 10) : Number.isFinite(minDays) ? addDays(ctx.today, minDays) : null;
  const cap = ctx.rules.find((r) => r.key === 'dues_increase_cap' && r.params.cap_pct != null);
  const pct = ctx.duesPct != null ? `A ${ctx.duesPct}% increase` : 'This decision';
  const needs = `${pct} needs the members’ approval${cap?.section_ref && motion.category === 'dues_change' ? ` (${shortRef(cap.section_ref)})` : ''}`;
  const underway = proc?.opened_on ? `A member ${proc.kind === 'meeting' ? 'meeting' : 'ballot'} is underway${proc.closes_on ? `, closing ${monthDay(proc.closes_on.slice(0, 10))}` : ''}.` : 'No member ballot or members’ meeting is underway.';
  const fallback = cap && motion.category === 'dues_change' ? ` Fallback: an increase of up to ${cap.params.cap_pct}% is within the board’s own authority${cap.section_ref ? ` (${shortRef(cap.section_ref)})` : ''}, so the board can set that on ${monthDay(meeting.day)}.` : '';
  // Name the route behind each date: a members' meeting and a written ballot close on different days.
  const routeDates = proc?.closes_on ? [] : [
    notice ? { label: 'at a members’ meeting', day: addDays(ctx.today, notice.params.notice_days!) } : null,
    ballot ? { label: 'by written ballot', day: addDays(ctx.today, ballot.params.ballot_min_days!) } : null,
  ].filter((x): x is { label: string; day: string } => !!x).sort((x, y) => x.day.localeCompare(y.day));
  const routes = routeDates.length === 2 ? ` ${routeDates[0].label}; ${routeDates[1].label} it would be ${monthDay(routeDates[1].day)}` : routeDates.length === 1 ? ` ${routeDates[0].label}` : '';
  if (earliest && earliest > meeting.day) {
    return {
      key: 'deadline', kind: 'warning', state: 'missing', owner: null,
      label: `Member approval can’t finish before the ${monthDay(meeting.day)} deadline`,
      detail: `${head} ${needs}, and ${ways.join('; ')}. ${underway} The earliest the members could approve is ${monthDay(earliest)}${routes}, after the deadline.${fallback}`,
    };
  }
  if (!proc?.opened_on && earliest) {
    const lastStart = addDays(meeting.day, -minDays);
    return {
      key: 'deadline', kind: 'warning', state: 'not_confirmed', owner: null,
      label: `Member process must start by ${monthDay(lastStart)} to meet the ${monthDay(meeting.day)} deadline`,
      detail: `${head} ${needs}, and ${ways.join('; ')}. ${underway}${fallback}`,
    };
  }
  return { key: 'deadline', kind: 'warning', state: 'met', owner: null, label: `Member approval can finish by ${when}`, detail: `${head} ${underway}` };
}

/* ---------- readiness → assignments ---------- */

/** Readiness items about a paper someone must bring. Each becomes a tracked assignment for whoever holds the office. */
export const ASSIGNABLE_READINESS: ReadonlySet<string> = new Set(['gm_recommendation', 'funding_plan', 'bid_comparison']);
export const readinessSourceKey = (key: string) => `readiness:${key}`;
export const readinessAssignmentTitle = (i: Pick<ReadinessItem, 'todo' | 'label'>, motionTitle: string) => {
  const what = i.todo ?? i.label;
  return `${what.charAt(0).toUpperCase()}${what.slice(1)}: ${motionTitle}`;
};

export type ExistingAssignment = { id: string; source_key: string | null; status: string };
export type AssignmentPlan = {
  create: { source_key: string; title: string; ownerRole: OwnerRole; notes: string }[];
  close: string[];   // ids: the paper is now attached
  reopen: string[];  // ids: closed earlier, but the paper was taken off again
};

/**
 * What to change in the assignments so they match readiness. Idempotent: running it twice on the
 * same readiness plans nothing the second time.
 */
export function planReadinessAssignments(motionTitle: string, items: ReadinessItem[], existing: ExistingAssignment[]): AssignmentPlan {
  const plan: AssignmentPlan = { create: [], close: [], reopen: [] };
  const byKey = new Map(existing.filter((e) => e.source_key).map((e) => [e.source_key!, e]));
  for (const i of items) {
    if (!ASSIGNABLE_READINESS.has(i.key)) continue;
    const sk = readinessSourceKey(i.key);
    const row = byKey.get(sk);
    const open = i.state === 'missing' || i.state === 'not_confirmed';
    if (open && i.ownerRole) {
      if (!row) plan.create.push({ source_key: sk, title: readinessAssignmentTitle(i, motionTitle), ownerRole: i.ownerRole, notes: i.detail });
      else if (row.status === 'completed') plan.reopen.push(row.id);
    } else if (i.state === 'met' && row && row.status !== 'completed') plan.close.push(row.id);
  }
  return plan;
}

/* ---------- club-specific approval notes (capital planner, funding options) ---------- */

/** "Oak Valley Swim & Tennis Club (Sample)" → "Oak Valley": how a club is named in a sentence. */
export function clubShortName(name: string | null | undefined): string | null {
  if (!name) return null;
  const s = name.replace(/\s*\([^)]*\)\s*/g, ' ').trim()
    .replace(/\s+(?:(?:swim\s*(?:&|and)\s*tennis|tennis|golf|country|yacht|racquet|swim|athletic|beach|lawn tennis|golf\s*(?:&|and)\s*country)\s+)?(?:club|association|assn\.?)$/i, '').trim();
  return s || name.trim();
}

const APPROVES: Record<'assessment' | 'borrowing' | 'real_property', string> = {
  assessment: 'assessments', borrowing: 'borrowing', real_property: 'selling or encumbering club property',
};

/**
 * Who must approve one way of paying for a project, from the club's own rules: "Member approval required.
 * Oak Valley's bylaws require Regular Members to approve assessments (Sections 3.4 and 6.2)." Null when the
 * club has no rule on file for it (the caller then says to check the bylaws).
 */
export function memberApprovalNote(rules: RuleRow[], key: 'assessment' | 'borrowing' | 'real_property', clubName?: string | null): string | null {
  const r = rules.find((x) => x.key === key);
  if (!r) return null;
  const club = clubShortName(clubName);
  const whose = club ? `${club}’s bylaws` : 'The bylaws';
  const refs = ruleRefs(r);
  const cite = refs.length ? ` (${sectionsText(refs)})` : '';
  const what = key === 'borrowing' && /^borrowing\s+\S/i.test(r.label) ? r.label.charAt(0).toLowerCase() + r.label.slice(1) : APPROVES[key];
  if (r.route === 'members') return `Member approval required. ${whose} require ${memberWho(r)} to approve ${what}${cite}.`;
  return `${whose} let the board approve ${what}${cite}.`;
}

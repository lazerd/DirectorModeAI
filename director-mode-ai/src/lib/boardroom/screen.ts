/**
 * Round 10: the mandatory initial screen. Every proposed motion, whatever kind it is filed as (General board
 * business included), answers six questions before any checklist or authority result is relied on:
 *
 *   1. Spending, purchasing or committing club money?
 *   2. A director, officer, or their family or business receiving a financial benefit?
 *   3. Restricting anyone's membership privileges (any identifiable person, membership, family or referenced group)?
 *   4. Changing dues, assessments or member charges?
 *   5. Borrowing, or committing, leasing or selling club property?
 *   6. Changing voting or membership rights?
 *
 * The parser (and Classify, for its own reading) PROPOSE an answer; a person must resolve every one: Yes, No or
 * Unsure. Yes expands the matching checklist and makes it required. Unsure is Needs review. No while the wording
 * states the thing is a dispute (Needs review) that holds only with a substantive reason accepted by the secretary
 * or president (not the person who answered): the same override mechanism the material elements use. A Yes or
 * Unsure to the restriction question is protected handling at once: executive session, no AI.
 *
 * The answers are material facts like any other (facts.ts): stored on the motion as params.fact_values.screen,
 * stamped with the wording they were given for (a new wording drops them), shown as one group that a person
 * confirms for exactly what is shown. Pure.
 */
import { ELECTION_WORDS, reasonProblem, type ElementAnswer, type ElementKey, type ElementState } from './elements';
import { factBasis, finish, votingUnitChange, type FactConfirmations, type FactGroup, type FactItem, type FactValue } from './facts';

export type ScreenKey = 'spend' | 'interest' | 'restrict' | 'dues' | 'property' | 'voting';
export const SCREEN_KEYS: ScreenKey[] = ['spend', 'interest', 'restrict', 'dues', 'property', 'voting'];
export const SCREEN_QUESTIONS: Record<ScreenKey, string> = {
  spend: 'Spending, purchasing or committing club money?',
  interest: 'A director, officer, or their family or business receiving a financial benefit?',
  restrict: 'Restricting anyone’s membership privileges (any identifiable person, membership, family or referenced group)?',
  dues: 'Changing dues, assessments or member charges?',
  property: 'Borrowing, or committing, leasing or selling club property?',
  voting: 'Changing voting or membership rights?',
};
export type ScreenAnswer = 'yes' | 'no' | 'unsure';
export const SCREEN_OPTIONS: { value: ScreenAnswer; label: string }[] = [{ value: 'yes', label: 'Yes' }, { value: 'no', label: 'No' }, { value: 'unsure', label: 'Unsure' }];
/** The material elements each question stands for: a Yes confirms them, an accepted No answers them. */
export const SCREEN_ELEMENTS: Record<ScreenKey, ElementKey[]> = {
  spend: [], interest: ['director_interest'], restrict: ['discipline'], dues: ['dues_increase', 'assessment'],
  property: ['borrowing', 'real_property'], voting: ['member_voting_rights', 'new_membership_class', 'membership_count'],
};
/** The kinds of action that already answer a question Yes. */
const KIND_KEY: Record<string, ScreenKey> = {
  spend: 'spend', budget: 'spend', self_dealing: 'interest', discipline: 'restrict', dues_change: 'dues', assessment: 'dues',
  borrowing: 'property', real_property: 'property', bylaw_amendment: 'voting',
};

export type ScreenSuggestion = {
  key: ScreenKey;
  /** What ClubMode proposes (a suggestion only: never applied without a person). */
  suggested: 'yes' | 'no';
  /** The wording or the kind states it outright: a "No" is a dispute unless an officer accepts the reason. */
  detected: boolean;
  /** Why, in a few words: the kind, or the words quoted from the motion. */
  why: string | null;
  source: 'kind' | 'wording' | 'ai' | null;
};
export type ScreenValues = Record<string, FactValue>;

const q = (x: string | null | undefined) => (x ? x.replace(/[.!?;:,]+$/, '').trim() : null);

/** What ClubMode proposes for each question, from the kind chosen, the wording, the elements and Classify. */
export function screenSuggestions(x: { category: string; categoryLabel?: string; text: string; elements: ElementState[]; spend: string | null }): Record<ScreenKey, ScreenSuggestion> {
  const out = {} as Record<ScreenKey, ScreenSuggestion>;
  const vu = votingUnitChange(x.text);
  const election = ELECTION_WORDS.exec(x.text);
  for (const key of SCREEN_KEYS) {
    let s: ScreenSuggestion = { key, suggested: 'no', detected: false, why: null, source: null };
    if (KIND_KEY[x.category] === key) s = { key, suggested: 'yes', detected: true, why: `the kind of action is ${x.categoryLabel ?? x.category}`, source: 'kind' };
    for (const e of x.elements.filter((el) => SCREEN_ELEMENTS[key].includes(el.key))) {
      if (s.detected) break;
      if (e.sources.includes('wording')) s = { key, suggested: 'yes', detected: true, why: e.quote ? `the motion says “${q(e.quote)}”` : e.evidence[0] ? `the motion says “${q(e.evidence[0])}”` : `the motion reads as ${e.label}`, source: 'wording' };
      else if (e.sources.includes('ai') && s.suggested === 'no') s = { key, suggested: 'yes', detected: false, why: `Classify with AI read ${e.label}`, source: 'ai' };
      else if (e.sources.includes('kind') && s.suggested === 'no') s = { key, suggested: 'yes', detected: true, why: `the kind of action is ${x.categoryLabel ?? x.category}`, source: 'kind' };
    }
    if (!s.detected && key === 'spend' && x.spend) s = { key, suggested: 'yes', detected: true, why: `the motion commits ${x.spend}`, source: 'wording' };
    if (!s.detected && key === 'voting' && (vu || election)) s = { key, suggested: 'yes', detected: true, why: vu ? `the motion says “${q(vu.phrase)}”` : `the motion is about a members’ election or vote (“${election![0]}”)`, source: 'wording' };
    out[key] = s;
  }
  return out;
}

const ans = (v: FactValue | undefined): ScreenAnswer | null => (v === 'yes' || v === 'no' || v === 'unsure' ? v : null);
/** The person's answer to one question, or null while unanswered. */
export const screenAnswer = (vals: ScreenValues | null | undefined, key: ScreenKey): ScreenAnswer | null => ans(vals?.[key]);
/** A No that holds against wording that states the thing: a real reason, accepted by an officer who didn't answer. */
function overrideState(vals: ScreenValues | null | undefined, key: ScreenKey): { reason: string | null; problem: string | null; accepted_by: string | null } {
  const reason = typeof vals?.[`${key}_reason`] === 'string' ? String(vals![`${key}_reason`]).trim() : null;
  const accepted = typeof vals?.[`${key}_accepted_by`] === 'string' ? String(vals![`${key}_accepted_by`]).trim() : null;
  return { reason: reason || null, problem: reasonProblem(reason), accepted_by: accepted || null };
}
/** Restricting privileges answered Yes or Unsure: executive session and no AI, before anything else happens. */
export const screenProtected = (vals: ScreenValues | null | undefined) => { const a = screenAnswer(vals, 'restrict'); return a === 'yes' || a === 'unsure'; };

/**
 * The screen as a group of facts. Unanswered questions are pending (Likely decision maker); Unsure is unknown
 * (Needs review); a No against the wording is a dispute until an officer accepts the recorded reason.
 */
export function screenFacts(x: { text: string; suggestions: Record<ScreenKey, ScreenSuggestion>; values?: ScreenValues | null; conf?: FactConfirmations | null; propertyUnplaced?: boolean }): FactGroup {
  const v = x.values ?? {};
  const items: FactItem[] = [];
  const disputes: string[] = [];
  for (const key of SCREEN_KEYS) {
    const s = x.suggestions[key];
    const a = ans(v[key]);
    const o = overrideState(v, key);
    const sug = `suggested: ${s.suggested === 'yes' ? 'Yes' : 'No'}${s.why ? `, because ${s.why}` : ''}`;
    let text: string;
    if (a === 'yes') text = 'Yes';
    else if (a === 'unsure') text = 'Unsure: needs review. Answer Yes or No once it is known';
    else if (a === 'no') text = s.detected ? `No, although ${s.why}${o.reason ? ` (reason recorded: “${o.reason}”${o.accepted_by ? `; accepted by ${o.accepted_by}` : ''})` : ''}` : 'No';
    else text = `Not answered (${sug})`;
    if (a === 'no' && s.detected) {
      if (o.problem) disputes.push(`You answered No to “${SCREEN_QUESTIONS[key]}”, but ${s.why}. Answer Yes, or record why it doesn’t apply in at least five real words; the secretary or president (not the person who answered) then accepts it.`);
      else if (!o.accepted_by) disputes.push(`Override recorded: No to “${SCREEN_QUESTIONS[key]}”, although ${s.why} (“${o.reason}”). The secretary or president (not the person who answered) must accept it before anyone relies on who decides.`);
    }
    items.push({ key, label: SCREEN_QUESTIONS[key], text, from: a ? 'person' : null, pending: a == null, unknown: a === 'unsure',
      input: { kind: 'choice', question: SCREEN_QUESTIONS[key], options: SCREEN_OPTIONS, suggested: s.suggested } });
  }
  if (x.propertyUnplaced) items.push({ key: 'property_which', label: 'Which: borrowing or club property', text: 'The motion doesn’t say what is borrowed or which property is committed. Say so in the wording, or choose the kind (Borrowing / loan, or Sell or encumber real property)', from: null, unknown: true });
  const open = items.filter((i) => i.pending).length;
  const result = open ? `${open} of ${SCREEN_KEYS.length} questions still to answer. Every motion answers all six before any authority result is relied on.` : 'Every question answered: the checklists that apply are shown below.';
  return finish('screen', x.text, items, result, x.conf, disputes);
}

/**
 * The element answers the screen implies (filling only what the proposer hasn't answered directly): a Yes
 * confirms the suggested elements it stands for; a No answers them No (with the accepted override where the
 * wording states them). One answer, not two questions about the same thing.
 */
export function screenElementAnswers(vals: ScreenValues | null | undefined, elements: ElementState[], text: string, explicit: Record<string, unknown> | null | undefined): Record<string, ElementAnswer> {
  const out: Record<string, ElementAnswer> = {};
  for (const key of SCREEN_KEYS) {
    const a = screenAnswer(vals, key);
    if (a !== 'yes' && a !== 'no') continue;
    const o = overrideState(vals, key);
    for (const e of elements) {
      if (!SCREEN_ELEMENTS[key].includes(e.key) || explicit?.[e.key] != null || e.state !== 'suggested') continue;
      if (a === 'yes') out[e.key] = { answer: 'yes', evidence: e.evidenceKey, basis: text };
      else if (!e.sources.includes('wording')) out[e.key] = { answer: 'no', evidence: e.evidenceKey, basis: text };
      else if (!o.problem && o.accepted_by) out[e.key] = { answer: 'no', evidence: e.evidenceKey, basis: text, reason: o.reason, accepted_by: o.accepted_by };
    }
  }
  return out;
}

/** Tests and the sample board: answer every question as ClubMode suggests (a person does this on a real board). */
export function acceptScreenSuggestions(pf: { facts?: FactGroup[] }): ScreenValues {
  const g = pf.facts?.find((x) => x.kind === 'screen');
  const out: ScreenValues = {};
  for (const i of g?.items ?? []) if (i.input?.kind === 'choice' && i.input.suggested) out[i.key] = i.input.suggested;
  return out;
}

/**
 * Tests and the sample board: a person answers the screen as suggested (keeping earlier answers) and selects the
 * lender's fees the way the wording states them. Returns the preflight input with those answers added.
 */
export function answerScreenAsSuggested<T extends { factValues?: Record<string, Record<string, FactValue>> | null; borrowing?: Record<string, unknown> | null }>(pf: { facts?: FactGroup[]; borrowing?: { fees?: { choice: string | null; word: string | null } } | null }, x: T): T {
  const screen = { ...acceptScreenSuggestions(pf), ...(x.factValues?.screen ?? {}) };
  const out: T = { ...x, factValues: { ...(x.factValues ?? {}), screen } };
  const f = pf.borrowing?.fees;
  if (f && f.choice == null && !(x.borrowing && 'fees' in x.borrowing)) {
    const fees = f.word === 'financed' ? 'financed' : f.word === 'financed_unknown' ? 'unknown' : f.word === 'separate' ? 'separate' : 'none';
    out.borrowing = { ...(x.borrowing ?? {}), fees };
  }
  return out;
}
/** Tests and the sample board: params.fact_values with the screen answered as suggested, stamped with the wording. */
export const screenFactValues = (pf: { facts?: FactGroup[] }, subject: string, extra: Record<string, Record<string, FactValue>> = {}) =>
  ({ ...extra, screen: { ...acceptScreenSuggestions(pf), for: factBasis(subject) } });
/** Keys a browser may set on the screen: the answers and the reasons. Who accepted an override is set by the server only. */
export function cleanScreenInput(raw: Record<string, FactValue> | null | undefined, prev: ScreenValues | null | undefined): ScreenValues {
  const out: ScreenValues = {};
  for (const key of SCREEN_KEYS) {
    const a = ans(raw?.[key]);
    if (a) out[key] = a;
    const r = raw?.[`${key}_reason`];
    if (a === 'no' && typeof r === 'string' && r.trim()) out[`${key}_reason`] = r.trim().slice(0, 300);
    // An acceptance stays only while the answer and the reason it accepted are unchanged.
    const pa = prev?.[`${key}_accepted_by`];
    if (a === 'no' && typeof pa === 'string' && prev?.[key] === 'no' && prev?.[`${key}_reason`] === out[`${key}_reason`]) out[`${key}_accepted_by`] = pa;
  }
  if (typeof prev?.answered_by === 'string') out.answered_by = prev.answered_by;
  return out;
}

export const screenLabel = (key: string) => SCREEN_QUESTIONS[key as ScreenKey] ?? key;
export const isScreenKey = (k: unknown): k is ScreenKey => typeof k === 'string' && (SCREEN_KEYS as string[]).includes(k);

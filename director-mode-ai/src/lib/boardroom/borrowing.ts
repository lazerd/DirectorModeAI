import type { RuleRow } from './preflight';
import { fmtUsd, moneyInText } from './numbers';

/**
 * Borrowing and the bylaws' exception for it. Oak Valley §6.2(c): the board may not "borrow money, except
 * under an operating line of credit for ordinary operating expenses not exceeding one hundred thousand
 * dollars ($100,000) outstanding at any time". Whether a draw fits turns on four facts: is it an existing
 * operating line, is it for ordinary operating expenses, what is outstanding now, and what will be
 * outstanding after it. They come from the wording and from the form's borrowing questions; when the two
 * disagree neither wins, and when a fact is unknown the answer is "Check the operating-line exception".
 *
 * ONE function for every screen: the propose form and motion page (preflight.ts) and Ask the Club
 * (ask.ts) all call borrowingCheck, so they can't give different answers about the same draw.
 */

export type YesNo = 'yes' | 'no';
/** The proposer's answers to the borrowing questions (stored on the motion as params.borrowing). */
export type BorrowingFacts = { existing_line?: YesNo | null; ordinary?: YesNo | null; outstanding_cents?: number | null; after_cents?: number | null };
export type OperatingLineException = { kind: 'operating_line'; cap_cents: number; purpose: string };

export const BORROWING_QUESTIONS = {
  existing_line: 'Is this a draw on an existing operating line of credit?',
  ordinary: 'Is the money for ordinary operating expenses (payroll, utilities, routine bills)?',
  outstanding_cents: 'How much is already outstanding on the line?',
  after_cents: 'What will the outstanding balance be after this draw?',
} as const;
export type BorrowingQuestion = keyof typeof BORROWING_QUESTIONS;

type Fact<T> = { value: T | null; from: 'wording' | 'answer' | 'both' | 'computed' | null; said?: string | null };
export type BorrowingCheck = {
  result: 'within' | 'outside' | 'check' | 'conflict';
  /** "Check the operating-line exception", "Within the operating-line exception"… */
  headline: string;
  message: string;
  cap_cents: number;
  ref: string | null;
  amount_cents: number | null;
  facts: { existing_line: Fact<YesNo>; ordinary: Fact<YesNo>; outstanding_cents: Fact<number>; after_cents: Fact<number> };
  /** Questions still unanswered. */
  missing: BorrowingQuestion[];
  /** Why it falls outside the exception. */
  reasons: string[];
  /** Wording vs answers, each stated in full. */
  conflicts: string[];
};

/** The exception a borrowing rule carries: explicit params, or read from the verified quote ("except under an operating line of credit … ($100,000) outstanding"). */
export function operatingLineException(rule: RuleRow | null | undefined): OperatingLineException | null {
  if (!rule) return null;
  const p = (rule.params as any)?.exception;
  if (p && p.kind === 'operating_line' && Number.isFinite(Number(p.cap_cents))) return { kind: 'operating_line', cap_cents: Number(p.cap_cents), purpose: String(p.purpose ?? 'ordinary operating expenses') };
  const q = `${rule.quote ?? ''}`;
  const m = /except\s+under\s+an?\s+(?:operating\s+)?line\s+of\s+credit\s+for\s+([^,;()]+?)\s+not\s+exceeding\s+[^($]*?\(?\$\s?([\d,]+)\)?\s+outstanding/i.exec(q);
  if (!m) return null;
  return { kind: 'operating_line', cap_cents: Number(m[2].replace(/,/g, '')) * 100, purpose: m[1].trim() };
}

const sentences = (text: string) => String(text ?? '').split(/(?<=[.!?;])\s+|\n+/).map((s) => s.trim()).filter(Boolean);
const LINE = /\b(?:lines?\s+of\s+credit|credit\s+line|credit\s+facility|revolving\s+(?:credit|line)|operating\s+line)\b/i;
const EXISTING_LINE = /\b(?:existing|current|our|the\s+club['’]s|its)\s+(?:\w+\s+){0,2}?(?:lines?\s+of\s+credit|credit\s+line|credit\s+facility|revolving\s+(?:credit|line)|operating\s+line)\b|\b(?:draw\w*|advance\w*)\b[^.;]{0,40}\bon\s+the\s+(?:\w+\s+){0,2}?(?:lines?\s+of\s+credit|operating\s+line|credit\s+line)\b/i;
const NEW_DEBT = /\b(?:new|open\w*|establish\w*|obtain\w*|arrang\w*|apply\s+for)\s+(?:an?\s+)?(?:\w+\s+){0,2}?(?:lines?\s+of\s+credit|credit\s+line|credit\s+facility)\b|\b(?:loans?|mortgag\w*|promissory\s+note|notes?\s+payable|bonds?|lease[- ]purchase|equipment\s+(?:financ\w*|lease)|refinanc\w*|financed\s+by|term\s+loan)\b/i;
const ORDINARY = /\b(?:payroll|wages|salar(?:y|ies)|utilit(?:y|ies)|ordinary\s+(?:operating\s+)?(?:expenses?|costs?|bills|payroll)|operating\s+(?:expenses?|costs?|shortfall)|working\s+capital|seasonal\s+cash|cash[- ]flow|routine\s+(?:bills|expenses?)|insurance\s+premiums?)\b/i;
const CAPITAL = /\b(?:resurfac\w*|renovat\w*|construct\w*|capital|projects?|replac\w*|rebuild\w*|purchas\w*|acqui\w*|improvements?|remodel\w*|land|equipment|expansion|new\s+(?:courts?|pool|building|clubhouse))\b/i;
const ZERO_BALANCE = /\b(?:with\s+)?no\s+(?:other|existing|outstanding|current|prior)\s+(?:\w+\s+)?balance\b|\bnothing\s+(?:else\s+)?(?:is\s+)?(?:outstanding|drawn)\b|\b(?:balance|outstanding)\s+(?:is|of)\s+(?:zero|\$0(?:\.00)?)\b|\b(?:currently|now)\s+(?:undrawn|unused)\b|\bzero\s+balance\b/i;
const OUTSTANDING_AMT = /\$\s?([\d,]+(?:\.\d\d)?)\s+(?:already\s+|currently\s+)?(?:outstanding|drawn|owed)\b|\b(?:outstanding\s+balance|balance\s+outstanding|already\s+(?:drawn|outstanding))\s+(?:of|is)\s+\$\s?([\d,]+(?:\.\d\d)?)/i;
const AFTER_AMT = /\b(?:leav\w*|bring\w*|tak\w*)\s+(?:\w+\s+){0,4}?(?:balance|outstanding)\s+(?:\w+\s+){0,2}?(?:to|at)\s+\$\s?([\d,]+(?:\.\d\d)?)|\b(?:total|balance)\s+outstanding\s+(?:after\s+\w+\s+(?:\w+\s+)?)?(?:of|will be|is)\s+\$\s?([\d,]+(?:\.\d\d)?)/i;
const usdCents = (s: string) => Math.round(Number(s.replace(/,/g, '')) * 100);

/** What the wording itself says about the four facts. Only sentences about borrowing count. */
export function borrowingFactsFromText(text: string): { facts: BorrowingFacts; said: Partial<Record<BorrowingQuestion, string>>; amount_cents: number | null } {
  const facts: BorrowingFacts = {};
  const said: Partial<Record<BorrowingQuestion, string>> = {};
  let amount: number | null = null;
  const ss = sentences(text).filter((s) => LINE.test(s) || /\b(?:borrow\w*|loans?|draw\w*|financ\w*|mortgag\w*|credit|debt|notes?)\b/i.test(s));
  for (const s of ss) {
    const strip = (x: string) => x.replace(/[.!?;]+$/, '');
    if (facts.existing_line == null) {
      if (EXISTING_LINE.test(s) && !NEW_DEBT.test(s)) { facts.existing_line = 'yes'; said.existing_line = strip(s); }
      else if (NEW_DEBT.test(s)) { facts.existing_line = 'no'; said.existing_line = strip(s); }
    }
    if (facts.ordinary == null) {
      const o = ORDINARY.test(s), c = CAPITAL.test(s);
      if (o && !c) { facts.ordinary = 'yes'; said.ordinary = strip(s); }
      else if (c && !o) { facts.ordinary = 'no'; said.ordinary = strip(s); }
    }
    if (facts.outstanding_cents == null) {
      if (ZERO_BALANCE.test(s)) { facts.outstanding_cents = 0; said.outstanding_cents = strip(s); }
      else { const m = OUTSTANDING_AMT.exec(s); if (m) { facts.outstanding_cents = usdCents(m[1] ?? m[2]); said.outstanding_cents = strip(s); } }
    }
    if (facts.after_cents == null) { const m = AFTER_AMT.exec(s); if (m) { facts.after_cents = usdCents(m[1] ?? m[2]); said.after_cents = strip(s); } }
    if (amount == null) {
      const outstandingRaw = OUTSTANDING_AMT.exec(s)?.[0] ?? '', afterRaw = AFTER_AMT.exec(s)?.[0] ?? '';
      const total = moneyInText(s).find((m) => !m.perUnit && !outstandingRaw.includes(m.raw) && !afterRaw.includes(m.raw));
      if (total) amount = total.cents;
    }
  }
  return { facts, said, amount_cents: amount };
}

/** Normalize the borrowing answers sent from a form or stored on a motion. */
export function cleanBorrowing(raw: unknown): BorrowingFacts {
  if (!raw || typeof raw !== 'object') return {};
  const r = raw as Record<string, any>;
  const yn = (v: any): YesNo | null => (v === 'yes' || v === 'no' ? v : null);
  const money = (v: any): number | null => { if (v === '' || v == null) return null; const n = Math.round(Number(String(v).replace(/[$,]/g, ''))); return Number.isFinite(n) && n >= 0 ? n : null; };
  const out: BorrowingFacts = {};
  if (yn(r.existing_line)) out.existing_line = yn(r.existing_line);
  if (yn(r.ordinary)) out.ordinary = yn(r.ordinary);
  if (money(r.outstanding_cents) != null) out.outstanding_cents = money(r.outstanding_cents);
  if (money(r.after_cents) != null) out.after_cents = money(r.after_cents);
  return out;
}

const shortRef = (ref: string) => ref.split('›').pop()!.trim();
/** "Section 6.2(c)": the section, plus the clause letter the verified quote starts with. */
const refNum = (ref: string | null, quote: string | null) => {
  if (!ref) return null;
  const m = /Section\s+([\dIVXLC]+(?:\.\d+)*)/i.exec(shortRef(ref));
  const clause = /^\s*\(([a-z])\)/i.exec(quote ?? '')?.[1] ?? '';
  return m ? `Section ${m[1]}${clause ? `(${clause})` : ''}` : shortRef(ref);
};
const joinAnd = (xs: string[]) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);
const FACT_WORDS: Record<BorrowingQuestion, string> = {
  existing_line: 'whether it is a draw on an existing operating line of credit',
  ordinary: 'whether it pays for ordinary operating expenses',
  outstanding_cents: 'how much is already outstanding',
  after_cents: 'the balance after the draw',
};
const yesNoText: Record<'existing_line' | 'ordinary', Record<YesNo, string>> = {
  existing_line: { yes: 'a draw on an existing operating line of credit', no: 'not a draw on an existing operating line of credit' },
  ordinary: { yes: 'for ordinary operating expenses', no: 'not for ordinary operating expenses' },
};

/**
 * Does this borrowing fall within the bylaws' operating-line exception? Null when the rule has no such
 * exception (then the rule's own route decides, as before).
 */
export function borrowingCheck(input: { text: string; amount_cents?: number | null; facts?: BorrowingFacts | null }, rule: RuleRow | null | undefined): BorrowingCheck | null {
  const ex = operatingLineException(rule);
  if (!ex) return null;
  const fromText = borrowingFactsFromText(input.text);
  const ans = cleanBorrowing(input.facts);
  const conflicts: string[] = [];
  const merge = <T extends YesNo | number>(k: BorrowingQuestion, show: (v: T) => string): Fact<T> => {
    const w = (fromText.facts as any)[k] as T | null | undefined;
    const a = (ans as any)[k] as T | null | undefined;
    if (w != null && a != null) {
      if (w !== a) conflicts.push(`The motion says “${fromText.said[k]}.” Your answer to “${BORROWING_QUESTIONS[k]}” says ${show(a)}. Correct one before determining who can approve this motion.`);
      return { value: w === a ? w : null, from: 'both', said: fromText.said[k] ?? null };
    }
    if (w != null) return { value: w, from: 'wording', said: fromText.said[k] ?? null };
    if (a != null) return { value: a, from: 'answer' };
    return { value: null, from: null };
  };
  const existing = merge<YesNo>('existing_line', (v) => (v === 'yes' ? 'it is' : 'it isn’t'));
  const ordinary = merge<YesNo>('ordinary', (v) => (v === 'yes' ? 'it is' : 'it isn’t'));
  const outstanding = merge<number>('outstanding_cents', (v) => fmtUsd(v));
  let after = merge<number>('after_cents', (v) => fmtUsd(v));
  const amount = input.amount_cents ?? fromText.amount_cents ?? null;
  if (after.value == null && outstanding.value != null && amount != null) after = { value: outstanding.value + amount, from: 'computed' };
  else if (after.value != null && outstanding.value != null && amount != null && after.value !== outstanding.value + amount) {
    conflicts.push(`${fmtUsd(outstanding.value)} already outstanding plus this ${fmtUsd(amount)} draw is ${fmtUsd(outstanding.value + amount)}, but the balance after the draw is given as ${fmtUsd(after.value)}. Correct one before determining who can approve this motion.`);
  }

  const ref = rule?.section_ref ?? null;
  const cite = refNum(ref, rule?.quote ?? null);
  const cap = fmtUsd(ex.cap_cents);
  const reasons: string[] = [];
  if (existing.value === 'no') reasons.push(`it is ${yesNoText.existing_line.no}`);
  if (ordinary.value === 'no') reasons.push(`it is ${yesNoText.ordinary.no}`);
  const over = after.value != null ? after.value > ex.cap_cents : amount != null && amount > ex.cap_cents;
  if (over) reasons.push(after.value != null ? `it would leave ${fmtUsd(after.value)} outstanding, above the ${cap} limit` : `the ${fmtUsd(amount!)} alone is above the ${cap} limit`);
  const missing: BorrowingQuestion[] = [];
  if (existing.value == null) missing.push('existing_line');
  if (ordinary.value == null) missing.push('ordinary');
  if (after.value == null && !over) { if (outstanding.value == null) missing.push('outstanding_cents'); missing.push('after_cents'); }

  const rule6 = `${cite ? `${cite} ` : 'The bylaws '}let${cite ? 's' : ''} the board borrow without the members only under an operating line of credit for ${ex.purpose}, up to ${cap} outstanding at any time.`;
  const facts = { existing_line: existing, ordinary, outstanding_cents: outstanding, after_cents: after };
  const base = { cap_cents: ex.cap_cents, ref, amount_cents: amount, facts, missing, reasons, conflicts };
  if (conflicts.length) return { ...base, result: 'conflict', headline: 'Not settled: the motion and the borrowing answers disagree', message: `${conflicts.join(' ')} ${rule6}` };
  if (reasons.length) {
    return { ...base, result: 'outside', headline: 'Outside the operating-line exception',
      message: `Outside the operating-line exception: ${joinAnd(reasons)}. ${rule6} Anything else needs the members.` };
  }
  if (!missing.length) {
    return { ...base, result: 'within', headline: 'Within the operating-line exception',
      message: `Within the operating-line exception: ${yesNoText.existing_line.yes}, ${yesNoText.ordinary.yes}, leaving ${fmtUsd(after.value!)} outstanding, within the ${cap} limit. ${rule6} The board can approve it; it needs no member vote.` };
  }
  const onlyBalance = missing.every((m) => m === 'outstanding_cents' || m === 'after_cents');
  return { ...base, result: 'check', headline: 'Check the operating-line exception',
    message: `Check the operating-line exception. ${rule6} ${onlyBalance && amount != null
      ? `This ${fmtUsd(amount)} draw fits only if the balance outstanding after it stays at or under ${cap}. Still unknown: ${joinAnd(missing.map((m) => FACT_WORDS[m]))}.`
      : `Still unknown: ${joinAnd(missing.map((m) => FACT_WORDS[m]))}. If it doesn’t fit, the members must approve it.`}` };
}

/** Ask the Club: run the same check on each borrowing scenario in a question ("…a payroll draw? What about a capital loan?"). */
export function borrowingScenarios(question: string, rule: RuleRow | null | undefined): { scenario: string; check: BorrowingCheck }[] {
  if (!operatingLineException(rule)) return [];
  const parts = String(question ?? '').split(/[?;]|\bwhat about\b|\bversus\b|\bvs\.?\s|\bcompared (?:to|with)\b|\bor would\b/i).map((x) => x.trim()).filter(Boolean);
  const out: { scenario: string; check: BorrowingCheck }[] = [];
  for (const p of parts) {
    if (!(LINE.test(p) || /\b(?:borrow\w*|loans?|draw\w*|financ\w*|mortgag\w*|debt)\b/i.test(p))) continue;
    const c = borrowingCheck({ text: p }, rule);
    if (c) out.push({ scenario: p, check: c });
  }
  return out;
}

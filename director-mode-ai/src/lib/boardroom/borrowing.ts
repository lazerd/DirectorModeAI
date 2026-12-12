import type { RuleRow } from './preflight';
import { fmtUsd, moneyInText } from './numbers';
import { splitSentences } from './text';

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
export type BorrowingFacts = { existing_line?: YesNo | null; ordinary?: YesNo | null; outstanding_cents?: number | null; after_cents?: number | null;
  /**
   * Round 10: the lender's fees, an explicit selection (never inferred from silence): none, paid separately, added to
   * the principal (fees_cents), or not known yet. "None stated" is never zero; an unknown amount is Needs review.
   */
  fees?: FeeChoice | null; fees_cents?: number | null };
export type FeeChoice = 'none' | 'separate' | 'financed' | 'unknown';
export const FEE_CHOICES: { value: FeeChoice; label: string }[] = [
  { value: 'none', label: 'No fees' }, { value: 'separate', label: 'Fees paid separately (not borrowed)' },
  { value: 'financed', label: 'Fees added to the principal' }, { value: 'unknown', label: 'Not known yet' },
];
export type OperatingLineException = { kind: 'operating_line'; cap_cents: number; purpose: string };

export const BORROWING_QUESTIONS = {
  existing_line: 'Is this a draw on an existing operating line of credit?',
  ordinary: 'Is the money for ordinary operating expenses (payroll, utilities, routine bills)?',
  outstanding_cents: 'How much is already outstanding on the line?',
  after_cents: 'What will the outstanding balance be after this draw?',
  fees: 'Does the lender charge fees, and are they added to the principal?',
} as const;
export type BorrowingQuestion = keyof typeof BORROWING_QUESTIONS;

type Fact<T> = { value: T | null; from: 'wording' | 'ai' | 'answer' | 'both' | 'computed' | null; said?: string | null };
/** Balance figures "Classify with AI" read in the wording (kept only while the wording is unchanged). */
export type AiBorrowingNumbers = { outstanding_cents?: number | null; after_cents?: number | null };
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
  /** Round 8: the draw itself and the fees added to the principal; amount_cents (peak new principal) is their sum. */
  draw_cents?: number | null;
  financed_fees_cents?: number;
  /** Round 10: the fee selection, what the wording says about fees, and whether their amount is still unknown. */
  fees?: { choice: FeeChoice | null; word: 'financed' | 'financed_unknown' | 'separate' | null; said: string | null; unknown: boolean; cents: number };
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

const sentences = splitSentences;

/**
 * Wording that creates debt the club must repay, by what it does rather than what it is called: ONE list,
 * shared by the material element (elements.ts) and the exception check below, so a capital lease is
 * "outside the exception" and never "check".
 *  - DEBT_STRONG states borrowing outright (a plain "no" can't clear it);
 *  - DEBT_SUGGEST is paying a vendor over time, which may be borrowing: asked, not decided.
 */
export const DEBT_STRONG: RegExp[] = [
  /\bborrow(?:s|ed|ing)?\b/i,
  /\bmortgag\w*\b/i,
  /\bloans?\b/i,
  /\b(?:lines? of credit|credit (?:line|facility|agreement)|revolving credit|facility agreement|loan agreement|credit arrangement)\b/i,
  /\b(?:promissory notes?|notes? payable|debentures?|debt|bonds? (?:issue|offering)|(?:member|revenue|club|capital|municipal) bonds?|lease[- ]purchase|capital lease|equipment lease|sale[- ]and[- ]leaseback)\b/i,
  /\b(?:issu|sell|offer|float)\w*\s+(?:\$[\d,.]+\s*(?:k|m|million|thousand)?\s+(?:of\s+|in\s+)?)?(?:[\w-]+\s+){0,2}?bonds?\b/i,
  /\badvances?\b[^.;]{0,60}\b(?:repay\w*|repaid|interest)\b|\brepay\w*\b[^.;]{0,40}\badvances?\b/i,
  /\bat\s+\d+(?:\.\d+)?\s*%\s*(?:annual\s+|simple\s+|fixed\s+)?(?:interest|apr)\b|\binterest\s+(?:rate\s+)?(?:of|at)\s+\d|\bwith\s+interest\b/i,
  /\bguarant(?:ee|y|ees|eed|ies|eeing)\b[^.;]{0,60}\b(?:loan|debt|note|line|obligation|borrowing|lease)\b/i,
];
/** Paying a vendor over time: "in 36 equal monthly installments", "a 0% 24-month payment plan", "the rest deferred to 2028". Not when members are the ones paying. */
export const DEBT_SUGGEST: RegExp[] = [
  /\b(?:in|over|across)\s+(?:\d+|two|three|four|five|six|eight|ten|twelve|eighteen|twenty-four|thirty-six|forty-eight|sixty)\s+(?:equal\s+)?(?:monthly\s+|quarterly\s+|annual\s+)?(?:installments?|payments?)\b/i,
  /\bpayment\s+plan\b|\bdeferred\s+payments?\b|\bvendor\s+(?:credit|terms)\b|\bseller\s+(?:carry|financ\w*|credit)\b/i,
  /\bdefer(?:red|ring|s)?\b[^.;]{0,40}\b(?:to|until|into|till)\s+(?:(?:19|20)\d\d|next\s+(?:year|fiscal\s+year)|a\s+later)\b/i,
  /\b(?:pay|paid|payable|repay\w*)\b[^.;]{0,60}\bover\s+(?:the\s+next\s+)?(?:\d+|two|three|four|five|six|ten|twelve)\s+(?:months|years)\b/i,
];
/** A sentence where members are the ones paying in installments (an assessment's terms, an initiation fee), not the club. */
const MEMBERS_PAY = /\b(?:members?|memberships?|households?|applicants?)\b[^.;]{0,40}\b(?:may|can|will|shall|must|to)?\s*(?:choose\s+to\s+|elect\s+to\s+)?pay\b|\b(?:assessment|initiation\s+fee|dues)\b[^.;]{0,60}\b(?:installments?|payable)\b/i;
/** Borrowing stated outright, or vendor credit asked about, in one sentence. */
export const debtIn = (s: string): 'strong' | 'suggest' | null => DEBT_STRONG.some((r) => r.test(s) && !/\bfinance committee\b/i.test(s.match(r)?.[0] ?? '')) ? 'strong'
  : !MEMBERS_PAY.test(s) && DEBT_SUGGEST.some((r) => r.test(s)) ? 'suggest' : null;

const LINE = /\b(?:lines?\s+of\s+credit|credit\s+line|credit\s+facility|revolving\s+(?:credit|line)|operating\s+line)\b/i;
const EXISTING_LINE = /\b(?:existing|current|our|the\s+club['’]s|its)\s+(?:\w+\s+){0,2}?(?:lines?\s+of\s+credit|credit\s+line|credit\s+facility|revolving\s+(?:credit|line)|operating\s+line)\b|\b(?:draw\w*|advance\w*)\b[^.;]{0,40}\bon\s+the\s+(?:\w+\s+){0,2}?(?:lines?\s+of\s+credit|operating\s+line|credit\s+line)\b/i;
const NEW_DEBT = /\b(?:new|open\w*|establish\w*|obtain\w*|arrang\w*|apply\s+for)\s+(?:an?\s+)?(?:\w+\s+){0,2}?(?:lines?\s+of\s+credit|credit\s+line|credit\s+facility)\b|\b(?:loans?|mortgag\w*|promissory\s+note|notes?\s+payable|bonds?|lease[- ]purchase|equipment\s+(?:financ\w*|lease)|refinanc\w*|financed\s+by|term\s+loan)\b/i;
const ORDINARY = /\b(?:payroll|wages|salar(?:y|ies)|utilit(?:y|ies)|ordinary\s+(?:operating\s+)?(?:expenses?|costs?|bills|payroll)|operating\s+(?:expenses?|costs?|shortfall)|working\s+capital|seasonal\s+cash|cash[- ]flow|routine\s+(?:bills|expenses?)|insurance\s+premiums?)\b/i;
const CAPITAL = /\b(?:resurfac\w*|renovat\w*|construct\w*|capital|projects?|replac\w*|rebuild\w*|purchas\w*|acqui\w*|improvements?|remodel\w*|land|equipment|expansion|new\s+(?:courts?|pool|building|clubhouse))\b/i;
const ZERO_BALANCE = /\b(?:with\s+)?no\s+(?:other|existing|outstanding|current|prior|remaining)\s+(?:\w+\s+)?(?:balance|borrowing|debt)\b|\bno\s+(?:balance|amount|money)\s+(?:is\s+)?(?:currently\s+)?(?:outstanding|drawn|owed)\b|\bnothing\s+(?:else\s+)?(?:is\s+)?(?:currently\s+|yet\s+)?(?:outstanding|drawn|owed|borrowed)\b|\b(?:balance|outstanding)\s+(?:is|of|stands\s+at|sits\s+at)\s+(?:currently\s+|now\s+)?(?:zero|nil|nothing|\$0(?:\.00)?)\b|\$0(?:\.00)?\s+(?:is\s+)?(?:currently\s+|already\s+)?(?:outstanding|drawn|owed)\b|\b(?:currently|now|fully)\s+(?:undrawn|unused|paid\s+(?:off|down))\b|\b(?:line|facility)\s+(?:is\s+)?(?:currently\s+)?(?:undrawn|unused|at\s+zero)\b|\bzero\s+(?:balance|outstanding)\b|\b(?:we|the\s+club)\s+(?:currently\s+)?owes?\s+nothing\b/i;
/** Sentences about a balance owed, even with no borrowing words: "$10,001 is already outstanding." */
const BALANCE_WORDS = /\b(?:outstanding|balances?|ow(?:e|es|ed|ing)|drawn|undrawn)\b/i;
/** Balances that aren't on a loan or line: the reserve, a fund, a bank account. */
const OTHER_BALANCE = /\b(?:reserves?|fund|cash|bank|checking|savings|operating\s+account|account|dues|member(?:ship)?['’]?s?)\s+balances?\b|\bbalances?\s+(?:in|of)\s+(?:the\s+)?(?:\w+\s+)?(?:reserves?|fund|bank|account)\b/i;
const BORROW_WORDS = /\b(?:borrow\w*|loans?|draw\w*|financ\w*|mortgag\w*|credit|debt|notes?|lease[- ]purchase|bonds?|advances?)\b/i;
const BALANCE_VERB = /\b(?:the\s+line|facility)\b[^.;]{0,30}\b(?:carries|carrying|holds|shows|sits|stands|is\s+at|has)\b/i;
const isBorrowSentence = (s: string) => LINE.test(s) || BORROW_WORDS.test(s) || BALANCE_WORDS.test(s) || BALANCE_VERB.test(s) || debtIn(s) != null;
const DRAW_VERB = /\b(?:draw\w*|advance\w*|borrow\w*|take\s+down|disburse\w*)\b/i;
const MORE_DRAWS = /\b(?:another|a\s+second|second|additional|further|more|then|and\s+(?:a\s+further\s+)?\$)/i;

export type TextBorrowing = {
  facts: BorrowingFacts;
  said: Partial<Record<BorrowingQuestion, string>>;
  /** The draw: every draw the wording names, summed ("$60,000 now and another $45,000 in March" is $105,000 outstanding by March). */
  amount_cents: number | null;
  /** The separate draws, when there are several. */
  draws: number[];
  /** Amounts in a sentence about the line that are neither a draw nor a recognized balance: unreconciled, so a $0 answer can't stand. */
  unplaced: string[];
  /** Every figure the wording gives for each balance: two different ones is a conflict in the wording itself. */
  all: { outstanding_cents: number[]; after_cents: number[] };
  /**
   * Round 8: fees the lender adds to the principal ("a $1,000 arrangement fee added to the loan principal"). They
   * are borrowed too, so they count toward what is outstanding. A fee paid separately is not.
   */
  financed: { cents: number; said: string }[];
  /** Round 10: a fee the lender adds to the principal as a percent of the draw ("a 1% financed charge"). */
  financedPct: { pct: number; said: string }[];
  /** Round 10: the wording says fees are added to the principal but gives no amount ("customary closing costs… not yet known"). */
  financedUnknown: string | null;
  /** Round 10: the wording says the lender's fees are paid separately. */
  separate: string | null;
};
/** A lender's fee, charge or cost. */
const FEE_WORD = /\b(?:fees?|charges?|costs?|points?|premiums?|commissions?)\b/i;
/** Added to what is borrowed: "added to the loan principal", "rolled into the loan", "financed", "capitalized". */
const FINANCED = /\b(?:add\w*|roll\w*|financ\w*|capitali[sz]\w*|includ\w*|built|wrapp\w*|fold\w*)\b[^.;]{0,60}\b(?:principal|loan|balance|amount\s+(?:borrowed|drawn|outstanding|financed)|the\s+(?:line|draw|advance))\b|\b(?:principal|loan\s+balance)\b[^.;]{0,30}\b(?:includ\w*|plus)\b|\bnot\s+(?:be\s+)?paid\s+separately\b/i;
/** Paid on its own, not borrowed. */
const PAID_SEPARATELY = /\b(?<!not\s(?:be\s)?)(?:paid|payable)\s+(?:separately|in\s+cash|up\s*front|at\s+closing\s+from|from\s+(?:operating|club|reserve))|\bnot\s+(?:be\s+)?(?:added|financed|rolled|capitali[sz]ed)\b/i;

/**
 * What the wording itself says about the four facts. Only sentences about borrowing or a balance owed count.
 * The three numbers are kept apart: what is already outstanding, the draw itself, and the balance after it.
 */
export function borrowingFactsFromText(text: string): TextBorrowing {
  const facts: BorrowingFacts = {};
  const said: Partial<Record<BorrowingQuestion, string>> = {};
  const all = { outstanding_cents: [] as number[], after_cents: [] as number[] };
  let amount: number | null = null;
  const draws: { cents: number; s: string }[] = [];
  const unplaced: string[] = [];
  const financed: { cents: number; said: string }[] = [];
  const financedPct: { pct: number; said: string }[] = [];
  let financedUnknown: string | null = null;
  let separate: string | null = null;
  const strip = (x: string) => x.replace(/[.!?;]+$/, '');
  const add = (k: 'outstanding_cents' | 'after_cents', v: number, s: string) => {
    if (!all[k].includes(v)) all[k].push(v);
    if (facts[k] == null) { facts[k] = v; said[k] = strip(s); }
  };
  for (const s of sentences(text).filter(isBorrowSentence)) {
    const newDebt = NEW_DEBT.test(s) || (debtIn(s) != null && !LINE.test(s));
    if (facts.existing_line == null) {
      if (EXISTING_LINE.test(s) && !newDebt) { facts.existing_line = 'yes'; said.existing_line = strip(s); }
      else if (newDebt) { facts.existing_line = 'no'; said.existing_line = strip(s); }
    }
    if (facts.ordinary == null) {
      const o = ORDINARY.test(s), c = CAPITAL.test(s);
      if (o && !c) { facts.ordinary = 'yes'; said.ordinary = strip(s); }
      else if (c && !o) { facts.ordinary = 'no'; said.ordinary = strip(s); }
    }
    if (ZERO_BALANCE.test(s) && (LINE.test(s) || BORROW_WORDS.test(s) || !OTHER_BALANCE.test(s))) add('outstanding_cents', 0, s);
    // Round 10: what the wording says about the lender's fees, figure or not.
    if (FEE_WORD.test(s)) {
      const feeMoney = moneyInText(s).some((m) => !m.role && FEE_WORD.test(s.slice(m.end ?? 0, (m.end ?? 0) + 40)));
      const pct = /(\d+(?:\.\d+)?)\s*(?:%|percent\b|per\s+cent\b)\s*(?:\w+\s+){0,3}?(?:fees?|charges?|costs?|points?|premiums?|commissions?)\b|\b(?:fees?|charges?|costs?|points?)\s+of\s+(\d+(?:\.\d+)?)\s*(?:%|percent\b)/i.exec(s);
      if (PAID_SEPARATELY.test(s)) separate ??= strip(s);
      else if (FINANCED.test(s) || /\bfinanced\s+(?:fees?|charges?|costs?)\b/i.test(s)) {
        if (pct && !feeMoney) financedPct.push({ pct: Number(pct[1] ?? pct[2]), said: strip(s) });
        else if (!feeMoney) financedUnknown ??= strip(s);
      }
    }
    for (const m of moneyInText(s)) {
      // A fee the lender adds to the principal is borrowed with the draw; one paid separately is neither.
      if (FEE_WORD.test(s.slice(m.end ?? 0, (m.end ?? 0) + 40)) && !m.role) {
        if (FINANCED.test(s) && !PAID_SEPARATELY.test(s)) { financed.push({ cents: m.cents, said: strip(s) }); continue; }
        if (PAID_SEPARATELY.test(s)) continue;
      }
      if (m.role === 'outstanding') add('outstanding_cents', m.cents, s);
      else if (m.role === 'after') add('after_cents', m.cents, s);
      else if (!m.perUnit && (DRAW_VERB.test(s) || ((LINE.test(s) || BORROW_WORDS.test(s)) && !BALANCE_VERB.test(s)))) draws.push({ cents: m.cents, s });
      else if (!m.perUnit && (BALANCE_VERB.test(s) || BALANCE_WORDS.test(s)) && !OTHER_BALANCE.test(s)) unplaced.push(`${m.raw} (“${strip(s)}”)`);
    }
  }
  // Several draws named ("now and another … in March", "a second draw of"): all of them count toward what is outstanding at any time.
  const several = draws.length > 1 && draws.some((d) => DRAW_VERB.test(d.s) && MORE_DRAWS.test(d.s));
  amount = draws.length ? (several ? draws.reduce((a, d) => a + d.cents, 0) : draws[0].cents) : null;
  // "The lender adds its closing costs to the balance. The amount is not yet known." is unknown even if a later sentence restates it.
  if (financedUnknown == null && financed.length === 0 && financedPct.length === 0) {
    const t = sentences(text).find((x) => FEE_WORD.test(x) && (FINANCED.test(x) || /\bfinanced\s+(?:fees?|charges?|costs?)\b/i.test(x)) && !PAID_SEPARATELY.test(x));
    if (t) financedUnknown = strip(t);
  }
  return { facts, said, amount_cents: amount, draws: several ? draws.map((d) => d.cents) : [], all, unplaced, financed, financedPct, financedUnknown, separate };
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
  if (['none', 'separate', 'financed', 'unknown'].includes(r.fees)) out.fees = r.fees;
  if (out.fees === 'financed' && money(r.fees_cents) != null) out.fees_cents = money(r.fees_cents);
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
  fees: 'whether the lender’s fees are added to the principal, and how much',
};
const yesNoText: Record<'existing_line' | 'ordinary', Record<YesNo, string>> = {
  existing_line: { yes: 'a draw on an existing operating line of credit', no: 'not a draw on an existing operating line of credit' },
  ordinary: { yes: 'for ordinary operating expenses', no: 'not for ordinary operating expenses' },
};

/**
 * Does this borrowing fall within the bylaws' operating-line exception? Null when the rule has no such
 * exception (then the rule's own route decides, as before).
 */
export function borrowingCheck(input: { text: string; amount_cents?: number | null; facts?: BorrowingFacts | null; ai?: AiBorrowingNumbers | null }, rule: RuleRow | null | undefined): BorrowingCheck | null {
  const ex = operatingLineException(rule);
  if (!ex) return null;
  const fromText = borrowingFactsFromText(input.text);
  const ans = cleanBorrowing(input.facts);
  const ai = cleanBorrowing(input.ai);
  // The draw: the field, unless the wording names several draws that add up to more (the field is one of them).
  const drawn = input.amount_cents != null && fromText.draws.length > 1 && fromText.draws.includes(input.amount_cents) ? Math.max(input.amount_cents, fromText.amount_cents ?? 0)
    : input.amount_cents ?? fromText.amount_cents ?? null;
  // Fees added to the principal are borrowed too: the principal the draw puts outstanding is draw + financed fees
  // (unless the amount field already includes them). Round 10: a percent fee is figured on the draw.
  const pctFees = drawn != null ? fromText.financedPct.reduce((a, f) => a + Math.round((drawn * f.pct) / 100), 0) : 0;
  const wordFees = fromText.financed.reduce((a, f) => a + f.cents, 0) + pctFees;
  const conflicts: string[] = [];
  const notes: string[] = [];
  // Round 10: the fees are an explicit selection. The wording proposes; the answer must agree with it; silence is not zero.
  const wordFeeKind: 'financed' | 'financed_unknown' | 'separate' | null = wordFees || fromText.financedPct.length ? 'financed' : fromText.financedUnknown ? 'financed_unknown' : fromText.separate ? 'separate' : null;
  const wordFeeSaid = fromText.financed[0]?.said ?? fromText.financedPct[0]?.said ?? fromText.financedUnknown ?? fromText.separate ?? null;
  const fc = ans.fees ?? null;
  let fees = wordFees;
  let feesUnknown = wordFeeKind === 'financed_unknown' || (wordFeeKind === 'financed' && drawn == null && fromText.financedPct.length > 0);
  if (fc === 'none' || fc === 'separate') {
    if (wordFeeKind === 'financed' || wordFeeKind === 'financed_unknown') conflicts.push(`The motion says “${wordFeeSaid}.” The fee answer says ${fc === 'none' ? 'there are no fees' : 'the fees are paid separately'}. Correct one before proceeding.`);
    else if (fc === 'none' && wordFeeKind === 'separate') conflicts.push(`The motion says “${wordFeeSaid}.” The fee answer says there are no fees. Correct one before proceeding.`);
  } else if (fc === 'financed') {
    const entered = ans.fees_cents ?? null;
    if (wordFeeKind === 'separate') conflicts.push(`The motion says “${wordFeeSaid}.” The fee answer says the fees are added to the principal. Correct one before proceeding.`);
    else if (wordFeeKind === 'financed_unknown' && entered != null) conflicts.push(`The motion says the fees are added to the principal but their amount isn’t known (“${wordFeeSaid}”). The fee answer says ${fmtUsd(entered)}. Put the amount in the wording, or answer “Not known yet”.`);
    else if (wordFeeKind === 'financed' && entered != null && entered !== wordFees && !feesUnknown) conflicts.push(`The motion’s financed fees come to ${fmtUsd(wordFees)}. The fee answer says ${fmtUsd(entered)}. Correct one before proceeding.`);
    else if (wordFeeKind == null && entered != null) fees = entered;
    if (entered == null && wordFeeKind !== 'financed') feesUnknown = true;
  } else if (fc === 'unknown') feesUnknown = true;
  const amount = drawn == null ? (fees || null) : fees && fromText.amount_cents != null && drawn === fromText.amount_cents + fees ? drawn : drawn + fees;
  if (fees && drawn != null) notes.push(`The lender adds ${joinAnd(fromText.financed.map((f) => fmtUsd(f.cents)))} in fees to the principal, so the draw puts ${fmtUsd(amount!)} of principal outstanding (${fmtUsd(amount! - fees)} drawn + ${fmtUsd(fees)} financed fees).`);
  if (fromText.draws.length > 1) notes.push(`The motion names ${fromText.draws.length} draws (${joinAnd(fromText.draws.map(fmtUsd))}); together they are ${fmtUsd(fromText.draws.reduce((a, b) => a + b, 0))} outstanding at once.`);
  const merge = <T extends YesNo>(k: 'existing_line' | 'ordinary', show: (v: T) => string): Fact<T> => {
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

  // The balances: the wording, what "Classify with AI" read in it, and the borrowing fields. Three sources,
  // and any two that disagree are a conflict stated in full; neither wins.
  const over = (after: number) => after > ex.cap_cents;
  const impact = (k: 'outstanding_cents' | 'after_cents', x: number, y: number) => {
    const ax = k === 'after_cents' ? x : amount != null ? x + amount : null;
    const ay = k === 'after_cents' ? y : amount != null ? y + amount : null;
    if (ax == null || ay == null) return 'This can change who can approve the draw.';
    return over(ax) !== over(ay) ? 'This changes who can approve the draw.' : '';
  };
  const says = (k: 'outstanding_cents' | 'after_cents', v: number) => k === 'outstanding_cents'
    ? (v === 0 ? 'nothing is already outstanding' : `${fmtUsd(v)} is already outstanding`)
    : `the balance after this draw will be ${fmtUsd(v)}`;
  const field = (k: 'outstanding_cents' | 'after_cents') => (k === 'outstanding_cents' ? 'The borrowing field for the balance already outstanding' : 'The borrowing field for the balance after the draw');
  const end = (msg: string) => msg.replace(/\s+/g, ' ').trim();
  const mergeNum = (k: 'outstanding_cents' | 'after_cents'): Fact<number> => {
    const many = fromText.all[k];
    if (many.length > 1) {
      conflicts.push(end(`The motion gives ${many.length} different figures for ${FACT_WORDS[k]}: ${joinAnd(many.map(fmtUsd))}. Correct the wording before proceeding.`));
      return { value: null, from: 'wording', said: fromText.said[k] ?? null };
    }
    const w = fromText.facts[k] ?? null;
    const c = ai[k] ?? null;
    const a = ans[k] ?? null;
    // Where the wording states the figure it is the wording that counts; the classifier's reading fills in only
    // where the patterns read nothing ("ten thousand and one dollars is already outstanding").
    const word = w ?? c;
    const wordFrom: Fact<number>['from'] = w != null ? 'wording' : 'ai';
    const wordSaid = w != null ? fromText.said[k] ?? null : c != null ? `Classify with AI read ${says(k, c)}` : null;
    if (word != null && a != null) {
      if (word !== a) {
        const who = w != null ? `The motion says ${says(k, word)}${word === 0 && fromText.said[k] ? ` (“${fromText.said[k]}”)` : ''}.` : `Classify with AI read in the motion that ${says(k, word)}.`;
        const fieldSays = k === 'outstanding_cents' ? `The borrowing field says ${fmtUsd(a)}.` : `${field(k)} says ${fmtUsd(a)}.`;
        conflicts.push(end(`${who} ${fieldSays} ${impact(k, word, a)} Correct one before proceeding.`));
        return { value: null, from: 'both', said: wordSaid };
      }
      return { value: a, from: 'both', said: wordSaid };
    }
    if (word != null) return { value: word, from: wordFrom, said: wordSaid };
    if (a != null) return { value: a, from: 'answer' };
    return { value: null, from: null };
  };
  let outstanding = mergeNum('outstanding_cents');
  // A figure about the line the wording gives that is neither the draw nor a balance ClubMode recognizes: it may be the balance,
  // so an answer of what's outstanding can't be relied on against it, and without one the balance is unknown.
  if (fromText.unplaced.length && outstanding.from !== 'wording') {
    if (ans.outstanding_cents != null) conflicts.push(end(`The motion mentions ${joinAnd(fromText.unplaced)}, which ClubMode couldn’t place as the draw or a balance. The borrowing field says ${ans.outstanding_cents === 0 ? 'nothing' : fmtUsd(ans.outstanding_cents)} is already outstanding. Correct the wording or the field before proceeding.`));
    outstanding = { value: null, from: null };
  }
  let after = mergeNum('after_cents');
  // Fees not known yet: the balance after the draw isn't either (round 10: never computed as if they were zero).
  if (after.value == null && after.from == null && outstanding.value != null && amount != null && !feesUnknown) after = { value: outstanding.value + amount, from: 'computed' };
  else if (after.value != null && outstanding.value != null && amount != null && after.value !== outstanding.value + amount) {
    conflicts.push(end(`${fmtUsd(outstanding.value)} already outstanding plus this ${fmtUsd(amount)} draw is ${fmtUsd(outstanding.value + amount)}, but the balance after the draw is given as ${fmtUsd(after.value)}. ${over(outstanding.value + amount) !== over(after.value) ? 'This changes who can approve the draw. ' : ''}Correct one before proceeding.`));
  }

  const ref = rule?.section_ref ?? null;
  const cite = refNum(ref, rule?.quote ?? null);
  const cap = fmtUsd(ex.cap_cents);
  const reasons: string[] = [];
  if (existing.value === 'no') reasons.push(`it is ${yesNoText.existing_line.no}`);
  if (ordinary.value === 'no') reasons.push(`it is ${yesNoText.ordinary.no}`);
  const isOver = after.value != null ? after.value > ex.cap_cents : amount != null && amount > ex.cap_cents;
  if (isOver) reasons.push(after.value != null ? `it would leave ${fmtUsd(after.value)} outstanding, above the ${cap} limit` : `the ${fmtUsd(amount!)} alone is above the ${cap} limit`);
  if (isOver && notes.length) reasons.push(notes[0].replace(/\.$/, '').replace(/^The motion names/, 'the motion names').replace(/^The lender/, 'the lender'));
  const missing: BorrowingQuestion[] = [];
  if (existing.value == null) missing.push('existing_line');
  if (ordinary.value == null) missing.push('ordinary');
  if (after.value == null && !isOver) { if (outstanding.value == null) missing.push('outstanding_cents'); missing.push('after_cents'); }
  // Round 10: fees whose amount isn't known keep the draw unsettled. (The selection itself is always asked: the
  // borrowing facts can't be confirmed until someone picks one; see facts.ts borrowingFacts.)
  if (feesUnknown && !isOver && !missing.includes('fees')) missing.push('fees');

  const rule6 = `${cite ? `${cite} ` : 'The bylaws '}let${cite ? 's' : ''} the board borrow without the members only under an operating line of credit for ${ex.purpose}, up to ${cap} outstanding at any time.`;
  const facts = { existing_line: existing, ordinary, outstanding_cents: outstanding, after_cents: after };
  const base = { cap_cents: ex.cap_cents, ref, amount_cents: amount, facts, missing, reasons, conflicts, draw_cents: drawn, financed_fees_cents: fees,
    fees: { choice: fc, word: wordFeeKind, said: wordFeeSaid, unknown: feesUnknown, cents: fees } };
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
  // A part that only states a balance ("$10,001 is already outstanding") belongs to the scenario before it.
  const scen: string[] = [];
  for (const p of parts) {
    if (LINE.test(p) || /\b(?:borrow\w*|loans?|draw\w*|financ\w*|mortgag\w*|debt)\b/i.test(p)) scen.push(p);
    else if (scen.length && BALANCE_WORDS.test(p) && !OTHER_BALANCE.test(p)) scen[scen.length - 1] = `${scen[scen.length - 1].replace(/[.!?;]+$/, '')}. ${p}`;
  }
  const out: { scenario: string; check: BorrowingCheck }[] = [];
  for (const p of scen) {
    const c = borrowingCheck({ text: p }, rule);
    if (c) out.push({ scenario: p, check: c });
  }
  return out;
}

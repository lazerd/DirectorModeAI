/**
 * The numbers in a motion's wording, compared with the structured fields on the form. When the wording
 * says 6% and the dues field says 4%, neither wins: the conflict is shown and authority isn't settled
 * until one is corrected. Pure: preflight, the propose form and the tests share it.
 */

/** A disagreement between the sources authority rests on. Any one keeps "Authority clear" off. */
export type Discrepancy = {
  key: string;
  /** numbers: wording vs a field. element: an answer vs the wording. exception: a rule's exception can't be settled. kind: the chosen kind of action vs the wording. */
  kind: 'numbers' | 'element' | 'exception' | 'kind';
  message: string;
};

const sentences = (text: string) => String(text ?? '').split(/(?<=[.!?;])\s+|\n+/).map((s) => s.trim()).filter(Boolean);

export const fmtPct = (n: number) => `${Number.isInteger(n) ? n : Number(n.toFixed(2))}%`;
export const fmtUsd = (cents: number) => '$' + (cents % 100 === 0 ? (cents / 100).toLocaleString('en-US') : (cents / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
const joinOr = (xs: string[]) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);

/** Every percentage named in a sentence about dues ("raise dues by 6%", "dues go up 4.5 percent"). */
export function duesPercents(text: string): number[] {
  const out: number[] = [];
  for (const s of sentences(text)) {
    if (!/\bdues\b/i.test(s)) continue;
    for (const m of Array.from(s.matchAll(/(\d+(?:\.\d+)?)\s*(?:%|percent\b)/gi))) {
      const n = Number(m[1]);
      if (Number.isFinite(n) && !out.includes(n)) out.push(n);
    }
  }
  return out;
}

export type Money = {
  cents: number;
  /** As written: "$121,200". */
  raw: string;
  /** A per-membership, per-month or dues amount ("$337 on each Regular Membership"), not the motion's total. */
  perUnit: boolean;
  /**
   * A balance on a loan or line rather than the motion's own figure: what is already outstanding
   * ("$10,001 is already outstanding", "current balance of $10,001", "we owe $10,001") or what will be
   * outstanding afterwards ("bringing the balance to $100,001", "after this draw the line will be at $100,001").
   */
  role: BalanceRole | null;
  sentence: string;
};
export type BalanceRole = 'outstanding' | 'after';

/* Balance roles, judged from the words right before and right after an amount (within its clause). The
   resulting balance is tested first: "the balance will be $100,001 after this draw" is not what's owed now. */
const AFTER_BEFORE: RegExp[] = [
  /\b(?:bring\w*|tak(?:e|es|ing)|rais\w*|increas\w*|push\w*|put(?:s|ting)?|grow\w*|go(?:es|ing)?\s+up)\b[^$]{0,50}?\b(?:to|at)\s+(?:a\s+(?:total|balance)\s+of\s+)?(?:about\s+|approximately\s+)?$/i,
  /\b(?:bring\w*|tak(?:e|es|ing)|leav\w*|rais\w*)\b[^$]{0,40}?\b(?:balance|total)\s+of\s+$/i,
  /\bleav(?:e|es|ing)\s+(?:a\s+(?:total|balance)\s+of\s+|the\s+(?:line|balance)\s+at\s+|(?:about|approximately)\s+)?$/i,
  /\b(?:resulting|new|ending|closing|total|combined|projected|post-draw|aggregate)\s+(?:outstanding\s+)?(?:balance|outstanding|borrowing|debt|amount\s+outstanding)(?:\s+outstanding)?(?:\s+(?:after|once|following)\s+(?:this|the)\s+(?:draw|advance|borrowing))?\s*(?:of|is|will\s+be|would\s+be|at|to|:)?\s*(?:about\s+|approximately\s+)?$/i,
  /\b(?:after|once|following|with)\s+(?:this|the)\s+(?:draw|advance|borrowing|disbursement)\b[^$]{0,60}?\b(?:will|would|shall)\s+(?:then\s+)?(?:be|stand|sit|total|reach|come\s+to)\s*(?:at|to)?\s*(?:about\s+|approximately\s+)?$/i,
  /\b(?:balance|outstanding|line|debt|owed)\b[^$]{0,40}?\b(?:will|would|shall)\s+(?:then\s+)?(?:be|stand|sit|total|reach|come\s+to)\s*(?:at|to)?\s*(?:about\s+|approximately\s+)?$/i,
  /\b(?:balance|outstanding|total)\s+(?:after|once|following)\s+(?:this|the)\s+(?:draw|advance|borrowing)\s*(?:of|is|will\s+be|would\s+be|:)?\s*$/i,
];
const AFTER_AFTER: RegExp[] = [
  /^\s*(?:in\s+)?(?:total\s+)?(?:outstanding|owed|drawn|borrowed)\s+(?:after|once|following|when|in\s+total)\b/i,
  /^\s*(?:total\s+outstanding|in\s+total\s+outstanding)\b/i,
];
const OUTSTANDING_BEFORE: RegExp[] = [
  /\b(?:current|existing|outstanding|present|prior|today['’]s|opening|starting|unpaid|remaining|old)\s+(?:outstanding\s+|unpaid\s+)?(?:balance|principal|amount\s+(?:outstanding|owed|drawn))(?:\s+(?:outstanding|owed|drawn))?(?:\s+(?:on|of|under)\s+(?:the|our|this|its)\s+(?:[\w-]+\s+){0,4}?(?:line|credit|facility))?\s*(?:of|is|stands\s+at|sits\s+at|was|currently\s+at|at|=|:)?\s*(?:currently\s+|now\s+|about\s+|approximately\s+|only\s+|just\s+)?$/i,
  /\bbalance\s+(?:currently\s+|already\s+)?(?:outstanding|drawn|owed)?\s*(?:on\s+(?:the|our|this|its)\s+(?:[\w-]+\s+){0,4}?(?:line|credit|facility)\s*)?(?:is|stands\s+at|sits\s+at|of|today\s+is|right\s+now\s+is)\s+(?:currently\s+|now\s+|already\s+|about\s+|approximately\s+)?$/i,
  /\b(?:we|the\s+club|club|it|oak\s+valley|the\s+association)\s+(?:currently\s+|already\s+|still\s+|now\s+)?(?:owes?|has\s+(?:already\s+)?(?:drawn|borrowed)|have\s+(?:already\s+)?(?:drawn|borrowed))\s*(?:about\s+|approximately\s+)?$/i,
  /\b(?:already|currently|previously)\s+(?:drawn|outstanding|borrowed|owed)\s*(?:of|is|:)?\s*$/i,
];
const OUTSTANDING_AFTER: RegExp[] = [
  /^\s*(?:is|are|was|has\s+been|have\s+been|remains?)?\s*(?:already|currently|now|presently|still|previously)?\s*(?:outstanding|drawn|owed|borrowed)\b/i,
  /^\s*(?:has|have)\s+(?:already\s+|previously\s+)?been\s+(?:drawn|borrowed|advanced)\b/i,
  /^\s*(?:existing|current|outstanding)\s+balance\b/i,
  /^\s*(?:(?:is|are|has\s+been)\s+(?:already\s+|currently\s+)?|(?:already|currently)\s+)(?:on|against)\s+(?:the|our|this|its)\s+(?:[\w-]+\s+){0,4}?(?:line|credit|facility)\b/i,
];

const NOT_LOAN_BALANCE = /\b(?:reserves?|fund|cash|bank|checking|savings|account|deposit)s?['’]?\s+(?:balance|holds?|has|stands)\b[^$]{0,25}$|\bbalance\s+(?:in|of)\s+(?:the\s+)?(?:\w+\s+)?(?:reserves?|fund|bank|account)\b[^$]{0,25}$/i;

/** A sentence that can talk about a balance at all: about a loan, a line, a draw or what is owed. */
export const BALANCE_CONTEXT = /\b(?:balances?|outstanding|ow(?:e|es|ed|ing)|drawn|draws?|lines?\s+of\s+credit|credit\s+(?:line|facility)|operating\s+line|loans?|debt|borrow\w*)\b/i;

/** Whether an amount is a balance (already outstanding, or after the draw), from its own clause. */
export function balanceRole(before: string, after: string): BalanceRole | null {
  // The reserve's balance, a fund's or a bank account's is not a balance on a loan or line.
  if (NOT_LOAN_BALANCE.test(before)) return null;
  if (AFTER_BEFORE.some((r) => r.test(before)) || AFTER_AFTER.some((r) => r.test(after))) return 'after';
  if (OUTSTANDING_BEFORE.some((r) => r.test(before)) || OUTSTANDING_AFTER.some((r) => r.test(after))) return 'outstanding';
  return null;
}

const MONEY = /\$\s?(\d[\d,]*(?:\.\d+)?)(?:\s*(k|m|million|thousand)\b)?/gi;
const PER_UNIT = /\b(per|each|every|apiece|monthly|a month|per month|annually|a year|per year|dues|installments?)\b/i;

/** Dollar amounts in the wording, each marked as a total or a per-unit amount (judged within its own clause). */
export function moneyInText(text: string): Money[] {
  const out: Money[] = [];
  for (const s of sentences(text)) {
    const ms = Array.from(s.matchAll(MONEY));
    ms.forEach((m, i) => {
      const start = m.index ?? 0, end = start + m[0].length;
      const mult = /^(k|thousand)$/i.test(m[2] ?? '') ? 1_000 : /^(m|million)$/i.test(m[2] ?? '') ? 1_000_000 : 1;
      const cents = Math.round(Number(m[1].replace(/,/g, '')) * mult * 100);
      if (!Number.isFinite(cents) || cents <= 0) return;
      // The clause around this amount, bounded by the neighbouring amounts.
      const prevEnd = i > 0 ? (ms[i - 1].index ?? 0) + ms[i - 1][0].length : 0;
      const nextStart = i < ms.length - 1 ? ms[i + 1].index ?? s.length : s.length;
      const before = s.slice(Math.max(prevEnd, start - 80), start);
      const after = s.slice(end, Math.min(nextStart, end + 80));
      const role = BALANCE_CONTEXT.test(s) ? balanceRole(before, after) : null;
      out.push({ cents, raw: m[0].trim(), perUnit: !role && (PER_UNIT.test(before) || PER_UNIT.test(after)), role, sentence: s });
    });
  }
  return out;
}

/**
 * Where the wording's numbers and the form's fields disagree. A field that matches any figure in the
 * wording agrees; a field the wording doesn't mention at all (only per-unit amounts) can't be compared.
 */
export function numberConflicts(x: { text: string; dues_pct?: number | null; amount_cents?: number | null; ai?: { dues_pct?: number | null; amount_cents?: number | null } | null }): Discrepancy[] {
  const out: Discrepancy[] = [];
  const pcts = duesPercents(x.text);
  if (x.dues_pct != null && Number.isFinite(x.dues_pct) && pcts.length && !pcts.some((p) => Math.abs(p - x.dues_pct!) < 1e-9)) {
    out.push({ key: 'dues_pct', kind: 'numbers', message: `The motion says ${joinOr(pcts.map(fmtPct))}. The dues field says ${fmtPct(x.dues_pct)}. Correct one before determining who can approve this motion.` });
  }
  // Balances on a loan or line ("$10,001 is already outstanding") are not the motion's amount: the borrowing
  // check reconciles them (borrowing.ts). A field that equals a balance doesn't agree with the motion's figure.
  const money = moneyInText(x.text).filter((m) => !m.role);
  const totals = money.filter((m) => !m.perUnit);
  if (x.amount_cents != null && Number.isFinite(x.amount_cents) && totals.length && !money.some((m) => m.cents === x.amount_cents)) {
    const said = Array.from(new Set(totals.map((m) => fmtUsd(m.cents))));
    out.push({ key: 'amount', kind: 'numbers', message: `The motion says ${joinOr(said)}. The amount field says ${fmtUsd(x.amount_cents)}. Correct one before determining who can approve this motion.` });
  }
  // "Classify with AI" is a third reader of the same wording. Where the wording states the figure, the wording
  // is compared directly (above). Where it doesn't in a form the patterns read ("four percent", "ninety
  // thousand dollars"), the classifier's figure is compared with the field instead, so the two never quietly differ.
  const ai = x.ai ?? null;
  if (ai?.dues_pct != null && Number.isFinite(ai.dues_pct) && !pcts.length && x.dues_pct != null && Number.isFinite(x.dues_pct) && Math.abs(ai.dues_pct - x.dues_pct) > 1e-9) {
    out.push({ key: 'ai_dues_pct', kind: 'numbers', message: `Classify with AI read a ${fmtPct(ai.dues_pct)} dues change in the motion. The dues field says ${fmtPct(x.dues_pct)}. Correct one before determining who can approve this motion.` });
  }
  if (ai?.amount_cents != null && Number.isFinite(ai.amount_cents) && !moneyInText(x.text).length && x.amount_cents != null && Number.isFinite(x.amount_cents) && ai.amount_cents !== x.amount_cents) {
    out.push({ key: 'ai_amount', kind: 'numbers', message: `Classify with AI read ${fmtUsd(ai.amount_cents)} in the motion. The amount field says ${fmtUsd(x.amount_cents)}. Correct one before determining who can approve this motion.` });
  }
  return out;
}

/** The figures "Classify with AI" read, in cents and percent, as stored with the wording they were read from. */
export type AiNumbers = { amount_cents?: number | null; dues_pct?: number | null; outstanding_cents?: number | null; after_cents?: number | null };
export function cleanAiNumbers(raw: unknown): AiNumbers | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, any>;
  const num = (v: any) => { if (v === '' || v == null) return null; const n = Number(v); return Number.isFinite(n) && n >= 0 ? n : null; };
  const out: AiNumbers = {};
  for (const k of ['amount_cents', 'outstanding_cents', 'after_cents'] as const) { const n = num(r[k]); if (n != null) out[k] = Math.round(n); }
  const d = num(r.dues_pct); if (d != null) out.dues_pct = d;
  return Object.keys(out).length ? out : null;
}
/** From the classifier's reply (dollars) to stored figures (cents). */
export const aiNumbersFromSuggest = (r: { amount_dollars?: number | null; dues_pct?: number | null; outstanding_dollars?: number | null; after_dollars?: number | null }): AiNumbers | null => cleanAiNumbers({
  amount_cents: r.amount_dollars == null ? null : Math.round(Number(r.amount_dollars) * 100),
  dues_pct: r.dues_pct,
  outstanding_cents: r.outstanding_dollars == null ? null : Math.round(Number(r.outstanding_dollars) * 100),
  after_cents: r.after_dollars == null ? null : Math.round(Number(r.after_dollars) * 100),
});

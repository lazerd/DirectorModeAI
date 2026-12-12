/**
 * The numbers in a motion's wording, compared with the structured fields on the form. When the wording
 * says 6% and the dues field says 4%, neither wins: the conflict is shown and authority isn't settled
 * until one is corrected. Pure: preflight, the propose form and the tests share it.
 */

/** A disagreement between the sources authority rests on. Any one keeps "Authority clear" off. */
export type Discrepancy = {
  key: string;
  /** numbers: wording vs a field. element: an answer vs the wording. exception: a rule's exception can't be settled. */
  kind: 'numbers' | 'element' | 'exception';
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
  sentence: string;
};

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
      out.push({ cents, raw: m[0].trim(), perUnit: PER_UNIT.test(before) || PER_UNIT.test(after), sentence: s });
    });
  }
  return out;
}

/**
 * Where the wording's numbers and the form's fields disagree. A field that matches any figure in the
 * wording agrees; a field the wording doesn't mention at all (only per-unit amounts) can't be compared.
 */
export function numberConflicts(x: { text: string; dues_pct?: number | null; amount_cents?: number | null }): Discrepancy[] {
  const out: Discrepancy[] = [];
  const pcts = duesPercents(x.text);
  if (x.dues_pct != null && Number.isFinite(x.dues_pct) && pcts.length && !pcts.some((p) => Math.abs(p - x.dues_pct!) < 1e-9)) {
    out.push({ key: 'dues_pct', kind: 'numbers', message: `The motion says ${joinOr(pcts.map(fmtPct))}. The dues field says ${fmtPct(x.dues_pct)}. Correct one before determining who can approve this motion.` });
  }
  const money = moneyInText(x.text);
  const totals = money.filter((m) => !m.perUnit);
  if (x.amount_cents != null && Number.isFinite(x.amount_cents) && totals.length && !money.some((m) => m.cents === x.amount_cents)) {
    const said = Array.from(new Set(totals.map((m) => fmtUsd(m.cents))));
    out.push({ key: 'amount', kind: 'numbers', message: `The motion says ${joinOr(said)}. The amount field says ${fmtUsd(x.amount_cents)}. Correct one before determining who can approve this motion.` });
  }
  return out;
}

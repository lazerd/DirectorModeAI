/**
 * Presentation helpers for the Treasurer's Brief. Pure: they reshape findings finance.ts already
 * wrote (a short headline, the body, a severity label) and never change a figure or the wording of
 * the question put to management.
 */
import type { Insight, Metric } from './finance';

const usdText = (c: number) => `${c < 0 ? '−' : ''}$${Math.round(Math.abs(c) / 100).toLocaleString('en-US')}`;
const cap = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);

/** Severity in words, on the standard status colours. Never colour alone. */
export const SEVERITY: Record<Insight['severity'], { label: string; tone: 'red' | 'amber' | 'green' }> = {
  act: { label: 'Needs attention', tone: 'red' },
  watch: { label: 'Needs review', tone: 'amber' },
  good: { label: 'On track', tone: 'green' },
};

/** Split prose into sentences without breaking "$1.2M" or "3.5%". */
export function sentences(text: string): string[] {
  return String(text ?? '').trim().split(/(?<=[.!?])\s+(?=[A-Z$“"])/).map((x) => x.trim()).filter(Boolean);
}

/**
 * A short headline and the rest as the body. The operating result gets a headline that leads with
 * the comparison the board cares about ("Operating surplus is $69,000 below budget"); the surplus
 * itself and last year are in the summary strip above. Anything else: the first sentence (or the
 * clause before a semicolon) is the headline.
 */
export function insightView(i: Pick<Insight, 'id' | 'finding' | 'value'>, metrics: Record<string, Pick<Metric, 'value' | 'budget' | 'prior'>> = {}): { headline: string; body: string } {
  const ss = sentences(i.finding);
  const op = metrics.operating_result;
  if (i.id === 'op_result' && op?.value != null) {
    const noun = op.value >= 0 ? 'surplus' : 'loss';
    const vs = op.budget != null ? { d: op.value - op.budget, what: 'budget' } : op.prior != null ? { d: op.value - op.prior, what: 'last year' } : null;
    if (vs) {
      const headline = vs.d === 0 ? `Operating ${noun} is on ${vs.what}` : `Operating ${noun} is ${usdText(Math.abs(vs.d))} ${vs.d < 0 ? 'below' : 'above'} ${vs.what}`;
      return { headline, body: ss.slice(1).join(' ') || ss[0] || '' };
    }
  }
  if (ss.length > 1) return { headline: ss[0].replace(/\.$/, ''), body: ss.slice(1).join(' ') };
  const one = ss[0] ?? '';
  const semi = one.indexOf('; ');
  if (semi > 0) return { headline: one.slice(0, semi), body: cap(one.slice(semi + 2)) };
  return { headline: one.replace(/\.$/, ''), body: '' };
}

/** "Question for management" when the brief asks management something; otherwise it is the board's next step. */
export function actionLabel(action: string): string {
  return /^ask\b/i.test(action.trim()) ? 'Question for management' : 'Next step for the board';
}

/** "+$12,000" / "−$69,000" for a difference. */
export function signedUsd(cents: number | null | undefined): string {
  if (cents == null) return '—';
  return `${cents > 0 ? '+' : ''}${usdText(cents)}`;
}

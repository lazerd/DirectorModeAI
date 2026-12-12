/**
 * The reserve forecast's timing, for everything that isn't the Capital & Reserves page: Ask the
 * Club, the AI connector, and the readiness check on a spending motion. Pure (no database), so the
 * same words come out everywhere and the tests can check them.
 *
 * A spending motion is seen two ways, from one projection (reserve.ts):
 *  - paid today, from today's cash, before any new contributions;
 *  - paid on its scheduled date (the month in the motion's text, or the component's cost note),
 *    tested at that month's low point: right after the payment, before that month's contribution.
 */
import {
  guessQuoteComponent, knownPaymentMonths, monthlyProjection, parseMonthYear, projectTiming, projectTimingText, timingSummary, timingSummaryText,
  type Component, type ReservePlan, type ReserveSettings, type TimingSummary, type YearRow,
} from './reserve';
import { fundingComparison } from './reserveView';

/**
 * Each funding option's result in full sentences, keyed by option id: the same comparison the Capital &
 * Reserves page builds (fundingComparison), on the timing the plan itself was projected with (plan.timing:
 * the club's known payment months and the collection month, January by default), so the monthly check uses
 * the same dated cash flows as the year-end rows and Ask describes an option exactly as the page does.
 */
export function optionVerdicts(plan: ReservePlan, settings: ReserveSettings, components: CapForTiming['components']): Record<string, string> {
  const timing = plan.timing ?? { assessmentMonth: 1, paymentMonths: knownPaymentMonths(components) };
  const rows = fundingComparison(plan, (r: YearRow[]) => monthlyProjection(r, settings, plan.startCash, timing), { assessment: null, borrowing: null });
  return Object.fromEntries(rows.map((r) => [r.id, r.verdict]));
}

export type CapForTiming = {
  components: (Component & { cost_source?: string | null; notes?: string | null })[];
  settings: ReserveSettings | null;
  planYear: number;
  rows: YearRow[];
  plan: { startCash: number } | null;
};
export type SpendMotion = { title: string; body?: string | null; category?: string | null; amount_cents?: number | string | null };

/** "Pay today" and "pay on schedule" for one spending motion, or null without reserve settings or an amount. */
export function motionTiming(cap: CapForTiming, m: SpendMotion): TimingSummary | null {
  const cents = Number(m.amount_cents ?? 0);
  if (!cap.settings || !(cents > 0)) return null;
  const known = knownPaymentMonths(cap.components);
  const componentId = guessQuoteComponent(cap.components, cents, m.title);
  return projectTiming(cap.components, cap.settings, cap.planYear, { name: m.title, cents, componentId, pay: parseMonthYear(m.body) }, known);
}

/** Where the payment month came from, in words. */
function paySource(cap: CapForTiming, m: SpendMotion, t: TimingSummary): string {
  if (!t.project?.scheduled) return '';
  if (!t.project.scheduled.known) return ' No payment month is written down, so July is assumed.';
  return parseMonthYear(m.body) ? ' The payment month is from the motion’s text.' : ' The payment month is from the component’s cost note.';
}

const money = (c: number) => `$${Math.round(c / 100).toLocaleString('en-US')}`;

/**
 * The month-by-month source for Ask and the connector: the saved plan's monthly forecast, then each
 * undecided spending motion (at most three) paid today vs on its date. Empty without reserve settings.
 */
export function reserveTimingText(cap: CapForTiming, motions: SpendMotion[] = []): string {
  if (!cap.settings || !cap.plan || !cap.rows.length) return '';
  const known = knownPaymentMonths(cap.components);
  const saved = timingSummary(cap.rows, cap.settings, cap.plan.startCash, { paymentMonths: known });
  const lines = [`Saved plan. ${timingSummaryText(saved)}`];
  const spend = motions.filter((m) => m.category === 'spend' && Number(m.amount_cents ?? 0) > 0).slice(0, 3);
  for (const m of spend) {
    const t = motionTiming(cap, m);
    if (!t?.project) continue;
    lines.push(`Motion “${m.title}” (${money(Number(m.amount_cents))}), two different tests of the same payment. ${projectTimingText(t)}${paySource(cap, m, t)}`);
  }
  return lines.join('\n');
}

/**
 * Presentation helpers for the Capital & reserves screen. Pure functions over what reserve.ts
 * already calculated: no new math, nothing re-projected. The page's headline cards, the funding
 * comparison table and the chart axis all read from here so they always agree with each other.
 */
import { MONTHS, type MonthlyCheck, type PlanOption, type ReservePlan, type YearRow } from './reserve';

const usdText = (c: number) => `${c < 0 ? '−' : ''}$${Math.round(Math.abs(c) / 100).toLocaleString('en-US')}`;

/** Lowest point of a month: right after a payment, or the month end, whichever is lower. */
export const monthLow = (r: { low: number; end: number }) => Math.min(r.low, r.end);

export type CapitalSummary = {
  available: number;
  lowest: { cents: number; label: string } | null;
  floor: number;
  /** Lowest projected cash less the floor: positive is a cushion, negative is a shortfall. */
  cushion: number | null;
};

/** The three primary cards: available reserves, the lowest projected cash (month by month) and the floor with its cushion. */
export function capitalSummary(plan: ReservePlan, m: MonthlyCheck): CapitalSummary {
  const lo = m.lowest;
  const lowest = lo ? { cents: monthLow(lo), label: `${MONTHS[lo.month - 1]} ${lo.year}` } : null;
  return { available: plan.startCash, lowest, floor: plan.floor, cushion: lowest ? lowest.cents - plan.floor : null };
}

export type OptionStatus = 'within' | 'year_end_only' | 'below';
export type ComparisonRow = {
  id: string;
  option: string;
  memberCost: string;
  /** Lowest cash anywhere it was tested: the month-by-month window and every year end. */
  lowestCash: number | null;
  lowestWhen: string;
  approval: string;
  /** The rule behind a member approval, e.g. "Sections 3.4 and 6.2". Null when the board decides. */
  approvalCite: string | null;
  status: OptionStatus;
  statusText: string;
};

/** Who approves this way of paying, in a word or two, from the club's own rule text. */
export function approvalShort(note: string | null | undefined): string {
  if (!note) return 'Check the bylaws';
  return /^Member approval required/i.test(note) ? 'Members' : 'Board';
}

/** The section reference in a rule note: "… approve assessments (Sections 3.4 and 6.2)." → "Sections 3.4 and 6.2". */
export function approvalCite(note: string | null | undefined): string | null {
  const m = note ? /\(((?:Sections?|Art(?:icle|\.)|§)[^()]*)\)\.?\s*$/.exec(note) : null;
  return m ? m[1] : null;
}

/**
 * Who approves an option, from what it contains: an assessment follows the club's assessment rule
 * (often the members); contributions and deferrals alone are the board's.
 */
export function optionApproval(o: Pick<PlanOption, 'oneTime'>, assessmentNote: string | null): { approval: string; cite: string | null } {
  if (o.oneTime > 0) return { approval: approvalShort(assessmentNote), cite: approvalCite(assessmentNote) };
  return { approval: 'Board', cite: null };
}

/** "Year-end only" is the important case: every year end holds, but cash dips below the floor during the year. */
export function optionStatus(yearEndPasses: boolean, monthlyPasses: boolean): OptionStatus {
  if (!yearEndPasses) return 'below';
  return monthlyPasses ? 'within' : 'year_end_only';
}

function lowestOf(rows: YearRow[], m: MonthlyCheck): { cents: number | null; when: string } {
  let cents: number | null = null, when = '';
  for (const r of rows) if (cents == null || r.end < cents) { cents = r.end; when = `Year-end ${r.year}`; }
  if (m.lowest && (cents == null || monthLow(m.lowest) < cents)) { cents = monthLow(m.lowest); when = `${MONTHS[m.lowest.month - 1]} ${m.lowest.year}`; }
  return { cents, when };
}

function memberCost(o: PlanOption, plan: ReservePlan): string {
  const parts: string[] = [];
  if (o.oneTime > 0) parts.push(o.oneTimePerUnit != null ? `${usdText(o.oneTimePerUnit)} once per membership` : `${usdText(o.oneTime)} once`);
  const raise = o.laterContribution - plan.currentContribution;
  // The sign lives in the word "more", never as a leading "+", so joining parts can't produce "+ +$75".
  if (raise > 0) parts.push(o.increasePerUnitPerYear != null ? `${usdText(o.increasePerUnitPerYear)} more a year per membership` : `${usdText(raise)} more a year`);
  if (o.firstYearContribution > plan.currentContribution && o.firstYearContribution !== o.laterContribution) parts.push(`${usdText(o.firstYearContribution)} in ${plan.planYear}`);
  return parts.length ? parts.join(', then ') : 'No change';
}

/**
 * The funding comparison table: the current plan first, then every option reserve.ts calculated,
 * each with its lowest cash (month by month and year end) and whether it holds the floor at all
 * times, only at year end, or not at all.
 */
export function fundingComparison(plan: ReservePlan, monthly: (rows: YearRow[]) => MonthlyCheck, approval: { assessment: string | null; borrowing: string | null }): ComparisonRow[] {
  const statusText = (s: OptionStatus, m: MonthlyCheck) => s === 'within' ? 'Within floor' : s === 'below' ? 'Below floor' : `Year-end only: below floor in ${m.below.length} month${m.below.length === 1 ? '' : 's'}`;
  const row = (id: string, option: string, cost: string, rows: YearRow[], yearEndPasses: boolean, appr: { approval: string; cite: string | null }): ComparisonRow => {
    const m = monthly(rows);
    const lo = lowestOf(rows, m);
    const status = optionStatus(yearEndPasses, m.passes);
    return { id, option, memberCost: cost, lowestCash: lo.cents, lowestWhen: lo.when, approval: appr.approval, approvalCite: appr.cite, status, statusText: statusText(status, m) };
  };
  const out = [row('current', 'Keep the current plan', 'No change', plan.baseline.rows, plan.baseline.check.passes, { approval: 'Board', cite: null })];
  for (const o of plan.options) out.push(row(o.id, o.title, memberCost(o, plan), o.rows, o.check.passes, optionApproval(o, approval.assessment)));
  return out;
}

/** Round axis ticks (in cents) covering [min, max], about `count` of them, always including 0 when the range crosses it. */
export function niceTicks(min: number, max: number, count = 5): number[] {
  const lo = Math.min(0, min), hi = Math.max(lo + 1, max);
  const raw = (hi - lo) / Math.max(1, count - 1);
  const pow = Math.pow(10, Math.floor(Math.log10(raw)));
  const step = [1, 2, 2.5, 5, 10].map((k) => k * pow).find((s) => s >= raw) ?? 10 * pow;
  const start = Math.floor(lo / step) * step;
  const ticks: number[] = [];
  for (let v = start; v < hi + step; v += step) { ticks.push(Math.round(v)); if (v >= hi) break; }
  return ticks;
}

/** Axis label: "$0", "$150K", "$1.2M". */
export function axisUsd(cents: number): string {
  const v = cents / 100, a = Math.abs(v), sign = v < 0 ? '−' : '';
  if (a >= 1_000_000) return `${sign}$${(a / 1_000_000).toFixed(a % 1_000_000 === 0 ? 0 : 1)}M`;
  if (a >= 1_000) return `${sign}$${Math.round(a / 1_000)}K`;
  return `${sign}$${Math.round(a)}`;
}

/** The horizons the chart offers, clipped to what the projection covers. */
export function horizons(years: number): number[] {
  return [10, 20, 30].filter((n) => n < years).concat(years).filter((n, i, a) => a.indexOf(n) === i);
}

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

/**
 * One approval a way of paying needs, narrowed to what the option actually does (round 7):
 * "Board — reserve allocation" for contributions and deferrals, "Members — assessment" only when the
 * option levies one, "Funding source to confirm" when the option leaves a gap it doesn't say how to fill.
 */
export type ApprovalLine = {
  label: string;
  /** The rule behind it, e.g. "Sections 3.4 and 6.2". Null when the board decides or no rule is on file. */
  cite: string | null;
  /** Why the line is there when it isn't obvious: "About $28,000 short of the floor in Mar 2028 …". */
  why: string | null;
};

export type ComparisonRow = {
  id: string;
  option: string;
  /** Cost per membership in words: "$283 once per membership, then $75 more a year per membership". */
  memberCost: string;
  /** Lowest year-end (annual close) inside the shared annual horizon. */
  annualLow: number | null;
  annualLowYear: number | null;
  /** Lowest point within any month inside the shared monthly horizon (after a payment or at month end). */
  monthLow: number | null;
  monthLowWhen: string;
  /** Spans every row was checked over, the same for every row: "2027–2056" and "Jan 2027 – Dec 2028". */
  annualHorizon: string;
  monthHorizon: string;
  /** Every approval the option needs, strictest last. */
  approvals: ApprovalLine[];
  /** The labels joined, for search and tests: "Members — assessment; Board — reserve allocation". */
  approval: string;
  status: OptionStatus;
  /** Badge text: "Passes modeled checks", "Year-end only", "Below floor". */
  statusLabel: string;
  /** The line under the badge, with the horizons it was checked over. */
  statusText: string;
  /** Every project payment month in the monthly window is known; false when some were assumed. */
  timingResolved: boolean;
  /**
   * The one explanation of this option's result, in full sentences. The comparison table, the option's
   * expanded card and Ask all read this same text (optionVerdict), so they can't drift apart.
   */
  verdict: string;
};

const longMonth = (month: number, year: number) => `${MONTHS[month - 1]} ${year}`;

/**
 * The full-sentence result for one way of paying, from the two modeled checks: every annual close over
 * the shared horizon, and every month of the monthly window. Says what was tested and what was not.
 */
export function optionVerdict(x: { status: OptionStatus; annualCloses: number; annualLow: number | null; annualLowYear: number | null; floor: number; m: MonthlyCheck }): string {
  const { m, floor } = x;
  const months = m.rows.length;
  const lastRow = m.rows[months - 1];
  const beyond = lastRow ? ` Monthly timing beyond ${longMonth(lastRow.month, lastRow.year)} has not been tested.` : '';
  const assumed = m.resolved ? '' : ' Some project payment months are assumed: see question 4.';
  const lo = m.lowest ? monthLow(m.lowest) : null;
  const when = m.lowest ? longMonth(m.lowest.month, m.lowest.year) : '';
  const closes = `${x.annualCloses} annual close${x.annualCloses === 1 ? '' : 's'}`;
  if (x.status === 'within') {
    return `Passes both modeled checks. Reserves remain above the floor at all ${closes} and throughout the next ${months} months of modeled cash flow.${beyond}${assumed}`;
  }
  if (x.status === 'year_end_only') {
    const below = `${m.below.length} month${m.below.length === 1 ? '' : 's'}`;
    return `Passes the annual check only. Reserves close at or above the floor at all ${closes}, but within the year cash falls to ${usdText(lo ?? 0)} in ${when}, ${usdText(floor - (lo ?? 0))} below the floor (${below} below it in the next ${months}). The policy says the floor applies at all times, so this option needs the money in hand before the project is paid, or bridge financing.${beyond}${assumed}`;
  }
  const yearPart = x.annualLow != null ? `the lowest annual close is ${usdText(x.annualLow)} in ${x.annualLowYear}, ${usdText(floor - x.annualLow)} below the floor` : 'an annual close falls below the floor';
  const monthPart = !m.lowest ? '' : m.passes
    ? ` Month by month over the next ${months} months, cash stays above the floor (lowest ${usdText(lo!)} in ${when}).`
    : ` Month by month, cash falls to ${usdText(lo!)} in ${when}, ${usdText(floor - lo!)} below the floor.`;
  return `Fails the annual check: ${yearPart}.${monthPart}${assumed}`;
}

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

export const BOARD_ALLOCATION = 'Board — reserve allocation';
export const FUNDING_TO_CONFIRM = 'Funding source to confirm';

/** "Members — assessment" / "Board — assessment" / "Assessment approval: check the bylaws", from the club's assessment rule. */
function assessmentLine(note: string | null): ApprovalLine {
  const who = approvalShort(note);
  const label = who === 'Check the bylaws' ? 'Assessment approval: check the bylaws' : `${who} — assessment`;
  return { label, cite: approvalCite(note), why: note ? null : 'No assessment rule on file' };
}

/**
 * Who approves an option, from what it contains: an assessment follows the club's assessment rule
 * (often the members); contributions and deferrals are the board's reserve allocation.
 */
export function optionApproval(o: Pick<PlanOption, 'oneTime'> & Partial<Pick<PlanOption, 'laterContribution' | 'firstYearContribution' | 'deferred'>>, assessmentNote: string | null, currentContribution?: number): ApprovalLine[] {
  if (!(o.oneTime > 0)) return [{ label: BOARD_ALLOCATION, cite: null, why: null }];
  const lines = [assessmentLine(assessmentNote)];
  const raises = currentContribution != null && ((o.laterContribution ?? 0) > currentContribution || (o.firstYearContribution ?? 0) > currentContribution);
  if (raises || (o.deferred?.length ?? 0) > 0) lines.push({ label: BOARD_ALLOCATION, cite: null, why: null });
  return lines;
}

/** "Year-end only" is the important case: every year end holds, but cash dips below the floor during the year. */
export function optionStatus(yearEndPasses: boolean, monthlyPasses: boolean): OptionStatus {
  if (!yearEndPasses) return 'below';
  return monthlyPasses ? 'within' : 'year_end_only';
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

const short = (month: number, year: number) => `${MONTHS[month - 1].slice(0, 3)} ${year}`;

/**
 * The funding comparison table: the current plan first, then every option reserve.ts calculated.
 * Two lows that measure different things are kept in two columns, each over one span shared by every
 * row: the lowest annual close over the year-end projection, and the lowest point within a month over
 * the month-by-month window.
 */
export function fundingComparison(plan: ReservePlan, monthly: (rows: YearRow[]) => MonthlyCheck, approval: { assessment: string | null; borrowing: string | null }): ComparisonRow[] {
  // One horizon per measure for every row: rows are clipped to the shortest projection.
  const all = [plan.baseline.rows, ...plan.options.map((o) => o.rows)];
  const lastYear = Math.min(...all.map((r) => r[r.length - 1]?.year ?? Infinity));
  const firstYear = plan.baseline.rows[0]?.year ?? plan.planYear;
  const clip = (rows: YearRow[]) => (Number.isFinite(lastYear) ? rows.filter((r) => r.year <= lastYear) : rows);
  const annualHorizon = Number.isFinite(lastYear) && lastYear !== firstYear ? `${firstYear}–${lastYear}` : String(firstYear);
  const m0 = monthly(plan.baseline.rows);
  const f = m0.rows[0], l = m0.rows[m0.rows.length - 1];
  const monthHorizon = f && l ? `${short(f.month, f.year)} – ${short(l.month, l.year)}` : String(plan.planYear);
  const borrowWho = approvalShort(approval.borrowing);
  const borrowCite = approvalCite(approval.borrowing);

  const row = (id: string, option: string, cost: string, rows0: YearRow[], yearEndPasses: boolean, lines0: ApprovalLine[]): ComparisonRow => {
    const rows = clip(rows0);
    const m = monthly(rows0);
    let annualLow: number | null = null, annualLowYear: number | null = null;
    for (const r of rows) if (annualLow == null || r.end < annualLow) { annualLow = r.end; annualLowYear = r.year; }
    const status = optionStatus(yearEndPasses, m.passes);
    const lines = [...lines0];
    // A year-end-only option dips below the floor during the year and doesn't say how that gap is covered:
    // money in hand, or bridge financing. The option itself levies no borrowing, so the source is left to
    // confirm; the borrowing rule is named as the condition, not as the option's approval.
    if (status === 'year_end_only' && m.lowest) {
      const gap = Math.max(0, plan.floor - monthLow(m.lowest));
      const ifBorrowed = approval.borrowing
        ? `If borrowed: ${borrowWho} — borrowing${borrowCite ? ` (${borrowCite})` : ''}`
        : 'If borrowed: no borrowing rule on file';
      lines.push({ label: FUNDING_TO_CONFIRM, cite: null, why: `About ${usdText(gap)} short of the floor in ${short(m.lowest.month, m.lowest.year)}: money in hand before payment, or bridge financing. ${ifBorrowed}.` });
    }
    const statusLabel = status === 'within' ? 'Passes modeled checks' : status === 'below' ? 'Below floor' : 'Year-end only';
    const statusText = status === 'within'
      ? `Every year end ${annualHorizon} and every month ${monthHorizon} at or above the floor`
      : status === 'below'
        ? `A year end falls below the floor (lowest ${annualLowYear ?? ''}), checked ${annualHorizon}`.replace(' ()', '')
        : `Below the floor in ${m.below.length} month${m.below.length === 1 ? '' : 's'} of ${monthHorizon}; every year end ${annualHorizon} holds`;
    return {
      id, option, memberCost: cost,
      annualLow, annualLowYear,
      monthLow: m.lowest ? monthLow(m.lowest) : null,
      monthLowWhen: m.lowest ? short(m.lowest.month, m.lowest.year) : '',
      annualHorizon, monthHorizon,
      approvals: lines, approval: lines.map((x) => x.label).join('; '),
      status, statusLabel, statusText, timingResolved: m.resolved,
      verdict: optionVerdict({ status, annualCloses: rows.length, annualLow, annualLowYear, floor: plan.floor, m }),
    };
  };
  const out = [row('current', 'Keep the current plan', 'No change', plan.baseline.rows, plan.baseline.check.passes, [{ label: BOARD_ALLOCATION, cite: null, why: null }])];
  for (const o of plan.options) out.push(row(o.id, o.title, memberCost(o, plan), o.rows, o.check.passes, optionApproval(o, approval.assessment, plan.currentContribution)));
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

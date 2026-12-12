import { describe, expect, test } from 'vitest';
import { knownPaymentMonths, monthlyProjection, reservePlan, type MonthTiming, type ReserveSettings, type YearRow } from './reserve';
import { approvalShort, axisUsd, capitalSummary, fundingComparison, horizons, niceTicks, optionStatus } from './reserveView';

/** The demo club as seeded (same fixture as reserveTiming.test.ts), in cents. */
const $ = (d: number) => Math.round(d * 100);
const S: ReserveSettings = { reserve_cents: $(310000), committed_cents: $(40000), annual_contribution_cents: $(172800), floor_cents: $(150000), inflation_pct: 3.5, interest_pct: 2, member_units: 360 };
const SEED: [string, string, number, number, number, string][] = [
  ['Courts 1–8 acrylic resurfacing', 'tennis', 2018, 7, 121200, 'poor'],
  ['Court fencing & windscreens', 'tennis', 2010, 20, 95000, 'fair'],
  ['Court lighting (Courts 9–10)', 'tennis', 2004, 25, 80000, 'poor'],
  ['Pool plaster', 'aquatics', 2014, 15, 175000, 'fair'],
  ['Pool heater', 'aquatics', 2019, 12, 62000, 'good'],
  ['Pool pumps & filtration', 'aquatics', 2016, 15, 48000, 'fair'],
  ['Pool deck', 'aquatics', 2008, 25, 140000, 'fair'],
  ['Clubhouse roof', 'clubhouse', 2006, 25, 110000, 'fair'],
  ['Clubhouse HVAC', 'clubhouse', 2014, 15, 38000, 'fair'],
  ['Locker room renovation', 'clubhouse', 2008, 25, 260000, 'poor'],
  ['Parking lot reseal & stripe', 'grounds', 2022, 6, 28000, 'good'],
];
const components = SEED.map(([name, category, install_year, useful_life, cost, condition], i) => ({ id: `s${i}`, name, category, install_year, useful_life, remaining_life_override: null, cost_cents: $(cost), condition, cost_year: i === 0 ? 2027 : 2026, cost_source: i === 0 ? 'Fixed-price bid for March 2027 work (Briarwood Court Surfaces)' : 'Illustrative demo estimate' }));
const plan = reservePlan(components, { ...S, annual_contribution_cents: $(100000) }, 2027);
const demoPlan = reservePlan(components, S, 2027);
const timing: MonthTiming = { assessmentMonth: 1, paymentMonths: Object.fromEntries(Object.entries(knownPaymentMonths(components)).map(([id, m]) => [id, { year: m.year, month: m.month }])) };
const monthly = (rows: YearRow[]) => monthlyProjection(rows, S, plan.startCash, timing);

describe('capital summary cards', () => {
  test('available reserves, lowest projected cash with its month, and the cushion over the floor', () => {
    const s = capitalSummary(demoPlan, monthly(demoPlan.baseline.rows));
    expect(s.available).toBe($(270000));
    expect(s.lowest?.label).toBe('March 2027');
    expect(Math.round(s.lowest!.cents / 100)).toBe(178525);
    expect(s.floor).toBe($(150000));
    expect(Math.round(s.cushion! / 100)).toBe(28525);
  });
});

describe('funding comparison table', () => {
  const rows = fundingComparison(plan, monthly, { assessment: 'Member approval required. The bylaws require two-thirds of members to approve an assessment.', borrowing: null });
  test('the current plan comes first, then every calculated option, in order', () => {
    expect(plan.options.length).toBeGreaterThan(1);
    expect(rows[0].status).toBe('below');
    expect(rows[0].id).toBe('current');
    expect(rows.slice(1).map((r) => r.id)).toEqual(plan.options.map((o) => o.id));
  });
  test('statuses match the year-end and month-by-month checks', () => {
    for (const [i, o] of plan.options.entries()) {
      const m = monthly(o.rows);
      expect(rows[i + 1].status).toBe(optionStatus(o.check.passes, m.passes));
    }
    expect(rows[0].status).toBe(plan.baseline.check.passes ? (monthly(plan.baseline.rows).passes ? 'within' : 'year_end_only') : 'below');
  });
  test('assessment options name member approval; contribution-only is the board', () => {
    for (const [i, o] of plan.options.entries()) expect(rows[i + 1].approval).toBe(o.oneTime > 0 ? 'Members' : 'Board');
  });
  test('lowest cash is never above any year end or the month-by-month low', () => {
    for (const [i, o] of plan.options.entries()) {
      const r = rows[i + 1];
      const m = monthly(o.rows);
      expect(r.lowestCash).toBeLessThanOrEqual(Math.min(...o.rows.map((x) => x.end)));
      if (m.lowest) expect(r.lowestCash).toBeLessThanOrEqual(Math.min(m.lowest.low, m.lowest.end));
    }
  });
});

test('the demo plan needs no options: one row, within the floor', () => {
  const r = fundingComparison(demoPlan, monthly, { assessment: null, borrowing: null });
  expect(r).toHaveLength(1);
  expect(r[0].status).toBe('within');
});

describe('small helpers', () => {
  test('optionStatus separates year-end-only from within and below', () => {
    expect(optionStatus(true, true)).toBe('within');
    expect(optionStatus(true, false)).toBe('year_end_only');
    expect(optionStatus(false, true)).toBe('below');
  });
  test('approvalShort', () => {
    expect(approvalShort(null)).toBe('Check the bylaws');
    expect(approvalShort('Member approval required. …')).toBe('Members');
    expect(approvalShort('The bylaws let the board approve an assessment.')).toBe('Board');
  });
  test('niceTicks covers the range with round steps and includes zero', () => {
    const t = niceTicks($(-20000), $(410000));
    expect(t[0]).toBeLessThanOrEqual($(-20000));
    expect(t[t.length - 1]).toBeGreaterThanOrEqual($(410000));
    expect(t).toContain(0);
    const step = t[1] - t[0];
    expect(t.every((v, i) => i === 0 || v - t[i - 1] === step)).toBe(true);
  });
  test('axisUsd and horizons', () => {
    expect(axisUsd($(150000))).toBe('$150K');
    expect(axisUsd($(1200000))).toBe('$1.2M');
    expect(axisUsd(0)).toBe('$0');
    expect(horizons(30)).toEqual([10, 20, 30]);
    expect(horizons(5)).toEqual([5]);
  });
});

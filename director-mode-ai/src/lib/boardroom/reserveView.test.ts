import { describe, expect, test } from 'vitest';
import { assessmentTiming, knownPaymentMonths, monthlyProjection, optionTitle, reservePlan, type MonthTiming, type ReserveSettings, type YearRow } from './reserve';
import { approvalCite, approvalShort, axisUsd, capitalSummary, fundingComparison, horizons, niceTicks, optionApproval, optionStatus } from './reserveView';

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

describe('round 6: the $400,000 quote, paid March 2027 or March 2028', () => {
  const RULE = 'Member approval required. Oak Valley’s bylaws require Regular Members to approve assessments (Sections 3.4 and 6.2).';
  const run = (pay: { year: number; month: number }) => {
    const p = reservePlan(components, S, 2027, { quote: { cents: $(400000), componentId: 's0', pay }, timing });
    const m = (rows: YearRow[]) => monthlyProjection(rows, S, p.startCash, timing);
    return { p, rows: fundingComparison(p, m, { assessment: RULE, borrowing: null }) };
  };
  const mar28 = run({ year: 2028, month: 3 });
  const mar27 = run({ year: 2027, month: 3 });

  test('an option with no assessment is never named for one, and the board approves it', () => {
    const c = mar28.p.options.find((o) => o.id === 'assessment_and_contribution')!;
    expect(c.oneTime).toBe(0);
    expect(c.title).toBe('Increase annual contributions beginning in 2028');
    expect(c.summary).toMatch(/No assessment is needed/);
    const row = mar28.rows.find((r) => r.id === c.id)!;
    // Round 7: the option itself is the board's, but if it dips below the floor during the year it needs
    // bridge financing, and with no borrowing rule on file that can't be shown as "Board".
    if (row.status === 'year_end_only') { expect(row.approval).toBe('Check the bylaws'); expect(row.approvalWhy).toMatch(/Bridge financing/); }
    else { expect(row.approval).toBe('Board'); expect(row.approvalCite).toBeNull(); }
    for (const r of [...mar28.rows, ...mar27.rows]) expect(/assessment/i.test(r.option)).toBe(r.memberCost.includes('once'));
  });

  test('an option with an assessment needs the members, citing the club’s rule', () => {
    const c = mar27.p.options.find((o) => o.id === 'assessment_and_contribution')!;
    expect(c.oneTime).toBeGreaterThan(0);
    expect(c.title).toBe('One-time assessment in 2027, then higher contributions from 2028');
    const row = mar27.rows.find((r) => r.id === c.id)!;
    expect(row.approval).toBe('Members');
    expect(row.approvalCite).toBe('Sections 3.4 and 6.2');
  });

  test('the combined member cost has no doubled sign', () => {
    const row = mar27.rows.find((r) => r.id === 'assessment_and_contribution')!;
    expect(row.memberCost).toBe('$283 once per membership, then $75 more a year per membership');
    for (const r of [...mar28.rows, ...mar27.rows]) expect(r.memberCost).not.toMatch(/\+\s*\+|\+ \$/);
  });

  test('first modeled payment (assumed month) is kept apart from the first confirmed payment month', () => {
    const b = mar28.p.options.find((o) => o.id === 'assessment')!;
    const t = assessmentTiming(b.rows, timing);
    expect(t.modeled).toMatchObject({ name: 'Parking lot reseal & stripe', label: 'January 2028', assumed: true });
    expect(t.first).toMatchObject({ name: 'Courts 1–8 acrylic resurfacing', label: 'March 2028' });
    expect(t.text).toBe('in January 2027, ahead of the first modeled payment, Parking lot reseal & stripe in January 2028 (month assumed). First confirmed payment month: March 2028, Courts 1–8 acrylic resurfacing');
    // March 2027: the courts are the first payment in every sense, so there is one name.
    const b27 = mar27.p.options.find((o) => o.id === 'assessment')!;
    expect(assessmentTiming(b27.rows, timing).modeled).toBeUndefined();
  });

  test('optionTitle names exactly the parts an option has', () => {
    expect(optionTitle({ first: 200, later: 200, oneTime: 0 }, 100, 2027)).toBe('Increase annual contributions beginning in 2027');
    expect(optionTitle({ first: 100, later: 100, oneTime: 50 }, 100, 2027)).toBe('One-time assessment only');
    expect(optionTitle({ first: 100, later: 200, oneTime: 50 }, 100, 2027)).toBe('One-time assessment in 2027, then higher contributions from 2028');
    expect(optionTitle({ first: 100, later: 200, oneTime: 0 }, 100, 2027)).toBe('Increase annual contributions beginning in 2028');
    expect(optionTitle({ first: 100, later: 200, oneTime: 0, deferYears: 2 }, 100, 2027)).toBe('Defer calendar-only work 2 years, then higher contributions from 2028');
    expect(optionTitle({ first: 100, later: 200, oneTime: 50, deferYears: 2 }, 100, 2027)).toBe('Defer calendar-only work 2 years, a one-time assessment in 2027, then higher contributions from 2028');
  });

  test('approval helpers', () => {
    expect(approvalCite(RULE)).toBe('Sections 3.4 and 6.2');
    expect(approvalCite('Elm Grove’s bylaws let the board approve assessments (Section 4.6 Assessments).')).toBe('Section 4.6 Assessments');
    expect(approvalCite(null)).toBeNull();
    expect(optionApproval({ oneTime: 0 }, RULE)).toEqual({ approval: 'Board', cite: null });
    expect(optionApproval({ oneTime: 1 }, null)).toEqual({ approval: 'Check the bylaws', cite: null });
  });
});

describe('round 7: one horizon for every row; approval from every part, bridge financing included', () => {
  const BORROW = 'Member approval required. Oak Valley’s bylaws require Regular Members to approve borrowing beyond the operating line of credit (Section 6.2).';
  const ASSESS = 'Member approval required. Oak Valley’s bylaws require Regular Members to approve assessments (Sections 3.4 and 6.2).';
  const rows = fundingComparison(plan, monthly, { assessment: ASSESS, borrowing: BORROW });
  test('every row states the same horizon, and its lowest cash is looked for inside it', () => {
    expect(new Set(rows.map((r) => r.horizon)).size).toBe(1);
    const last = Number(/Dec (\d{4})$/.exec(rows[0].horizon)?.[1]);
    expect(last).toBe(plan.baseline.rows[plan.baseline.rows.length - 1].year);
    for (const r of rows) { const y = Number(/(\d{4})$/.exec(r.lowestWhen)?.[1]); expect(y).toBeLessThanOrEqual(last); }
  });
  test('a year-end-only row needs bridge financing, so it follows the borrowing rule (members), never “Board”', () => {
    for (const r of rows) {
      if (r.status !== 'year_end_only') continue;
      expect(r.approval).toBe('Members');
      expect(r.approvalWhy).toMatch(/^Bridge financing of about \$/);
      expect(r.approvalCite).toBe('Section 6.2');
    }
  });
  test('with no borrowing rule on file, a bridged row says to check the bylaws', () => {
    const r2 = fundingComparison(plan, monthly, { assessment: null, borrowing: null });
    for (const r of r2) if (r.status === 'year_end_only') expect(r.approval).toBe('Check the bylaws');
  });
  test('a row within the floor all year needs no bridge: approval is the option’s own', () => {
    for (const r of rows) if (r.status === 'within') expect(r.approvalWhy).toBeNull();
  });
});

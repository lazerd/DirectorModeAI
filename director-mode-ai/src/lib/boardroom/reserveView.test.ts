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
  test('assessment options name the members for the assessment; contribution-only is the board’s reserve allocation', () => {
    for (const [i, o] of plan.options.entries()) {
      const first = rows[i + 1].approvals[0].label;
      expect(first).toBe(o.oneTime > 0 ? 'Members — assessment' : 'Board — reserve allocation');
      if (o.oneTime === 0) expect(rows[i + 1].approval).not.toMatch(/Members/);
    }
  });
  test('the two lows are separate measures: lowest annual close and lowest point within a month', () => {
    for (const [i, o] of plan.options.entries()) {
      const r = rows[i + 1];
      const m = monthly(o.rows);
      expect(r.annualLow).toBe(Math.min(...o.rows.map((x) => x.end)));
      expect(r.monthLow).toBe(m.lowest ? Math.min(m.lowest.low, m.lowest.end) : null);
    }
  });
});

test('the demo plan needs no options: one row, within the floor', () => {
  const r = fundingComparison(demoPlan, monthly, { assessment: null, borrowing: null });
  expect(r).toHaveLength(1);
  expect(r[0].status).toBe('within');
  // Round 9: interest accrues monthly on the dated cash flows (work with no payment month dated July), so the
  // lowest annual close is $161,977.35 in 2034 (was $162,375 with year-start interest). Still no options.
  expect(r[0].annualLow).toBe($(161977.35));
  expect(r[0].annualLowYear).toBe(2034);
  // Round 7: never an unqualified "Within floor"; the green result names what was checked and over what span.
  expect(r[0].statusLabel).toBe('Passes modeled checks');
  expect(r[0].statusText).toBe(`Every year end ${r[0].annualHorizon} and every month ${r[0].monthHorizon} at or above the floor`);
  expect(r[0].annualHorizon).toBe('2027–2056');
  expect(r[0].monthHorizon).toBe('Jan 2027 – Dec 2028');
  expect(r[0].approval).toBe('Board — reserve allocation');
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
    // Round 7: the option itself is the board's reserve allocation. If it dips below the floor during the year
    // it leaves the funding source open; it levies no assessment, so members are never named for one.
    expect(row.approvals[0]).toEqual({ label: 'Board — reserve allocation', cite: null, why: null });
    expect(row.approval).not.toMatch(/assessment/);
    if (row.status === 'year_end_only') { expect(row.approvals[1].label).toBe('Funding source to confirm'); expect(row.approvals[1].why).toMatch(/bridge financing\. If borrowed: no borrowing rule on file\.$/); }
    else expect(row.approvals).toHaveLength(1);
    for (const r of [...mar28.rows, ...mar27.rows]) expect(/assessment/i.test(r.option)).toBe(r.memberCost.includes('once'));
  });

  test('an option with an assessment needs the members, citing the club’s rule', () => {
    const c = mar27.p.options.find((o) => o.id === 'assessment_and_contribution')!;
    expect(c.oneTime).toBeGreaterThan(0);
    expect(c.title).toBe('One-time assessment in 2027, then higher contributions from 2028');
    const row = mar27.rows.find((r) => r.id === c.id)!;
    expect(row.approvals[0]).toEqual({ label: 'Members — assessment', cite: 'Sections 3.4 and 6.2', why: null });
    // It also raises contributions from 2028: that part is the board's.
    expect(row.approvals.map((a) => a.label)).toContain('Board — reserve allocation');
  });

  test('the combined member cost has no doubled sign', () => {
    const row = mar27.rows.find((r) => r.id === 'assessment_and_contribution')!;
    // Round 9: re-sized on monthly interest over dated cash flows ($283 and $75 under the old year-start interest).
    expect(row.memberCost).toBe('$294 once per membership, then $75 more a year per membership');
    for (const r of [...mar28.rows, ...mar27.rows]) expect(r.memberCost).not.toMatch(/\+\s*\+|\+ \$/);
  });

  test('first modeled payment (assumed month) is kept apart from the first confirmed payment month', () => {
    // Round 9: work with no payment month is dated July, so with the courts paid March 2028 they come first
    // (one name). Paid September 2028, the 2028 parking reseal (July, assumed) is modeled ahead of them.
    const b = mar28.p.options.find((o) => o.id === 'assessment')!;
    const t28 = assessmentTiming(b.rows, timing);
    expect(t28.modeled).toBeUndefined();
    expect(t28.text).toBe('in January 2027, ahead of the first scheduled payment, Courts 1–8 acrylic resurfacing in March 2028');
    const sep28 = run({ year: 2028, month: 9 });
    const bs = sep28.p.options.find((o) => o.id === 'assessment')!;
    const t = assessmentTiming(bs.rows, timing);
    expect(t.modeled).toMatchObject({ name: 'Parking lot reseal & stripe', label: 'July 2028', assumed: true });
    expect(t.first).toMatchObject({ name: 'Courts 1–8 acrylic resurfacing', label: 'September 2028' });
    expect(t.text).toBe('in January 2027, ahead of the first modeled payment, Parking lot reseal & stripe in July 2028 (month assumed). First confirmed payment month: September 2028, Courts 1–8 acrylic resurfacing');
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
    expect(optionApproval({ oneTime: 0 }, RULE)).toEqual([{ label: 'Board — reserve allocation', cite: null, why: null }]);
    expect(optionApproval({ oneTime: 1 }, null)).toEqual([{ label: 'Assessment approval: check the bylaws', cite: null, why: 'No assessment rule on file' }]);
    expect(optionApproval({ oneTime: 1 }, RULE)).toEqual([{ label: 'Members — assessment', cite: 'Sections 3.4 and 6.2', why: null }]);
    expect(optionApproval({ oneTime: 1, laterContribution: 200, firstYearContribution: 100, deferred: [] }, RULE, 100).map((a) => a.label)).toEqual(['Members — assessment', 'Board — reserve allocation']);
  });
});

describe('round 7: two comparable lows over shared spans; approval narrowed to what each option does', () => {
  const BORROW = 'Member approval required. Oak Valley’s bylaws require Regular Members to approve borrowing beyond the operating line of credit (Section 6.2).';
  const ASSESS = 'Member approval required. Oak Valley’s bylaws require Regular Members to approve assessments (Sections 3.4 and 6.2).';
  const rows = fundingComparison(plan, monthly, { assessment: ASSESS, borrowing: BORROW });
  test('every row states the same two spans, and each low is looked for inside its own span', () => {
    expect(new Set(rows.map((r) => r.annualHorizon)).size).toBe(1);
    expect(new Set(rows.map((r) => r.monthHorizon)).size).toBe(1);
    const last = plan.baseline.rows[plan.baseline.rows.length - 1].year;
    expect(rows[0].annualHorizon).toBe(`2027–${last}`);
    expect(rows[0].monthHorizon).toBe('Jan 2027 – Dec 2028');
    for (const r of rows) {
      if (r.annualLowYear != null) expect(r.annualLowYear).toBeLessThanOrEqual(last);
      const y = Number(/(\d{4})$/.exec(r.monthLowWhen)?.[1]);
      if (r.monthLowWhen) expect(y).toBeLessThanOrEqual(2028);
    }
  });
  test('a year-end-only row leaves the funding source to confirm; borrowing is named only as the condition', () => {
    for (const r of rows) {
      if (r.status !== 'year_end_only') continue;
      const gap = r.approvals.find((a) => a.label === 'Funding source to confirm')!;
      expect(gap.why).toMatch(/^About \$[\d,]+ short of the floor in \w{3} \d{4}: money in hand before payment, or bridge financing\. If borrowed: Members — borrowing \(Section 6\.2\)\.$/);
      expect(r.approvals.map((a) => a.label)).not.toContain('Members');
      expect(r.statusLabel).toBe('Year-end only');
      expect(r.statusText).toMatch(/^Below the floor in \d+ months? of Jan 2027 – Dec 2028; every year end 2027–\d{4} holds$/);
    }
  });
  test('"Members — assessment" appears only on rows that levy one', () => {
    for (const r of rows) {
      const o = plan.options.find((x) => x.id === r.id);
      expect(r.approval.includes('Members — assessment')).toBe(!!o && o.oneTime > 0);
    }
  });
  test('a row within the floor all year has no funding gap line and says what it passed', () => {
    for (const r of rows) if (r.status === 'within') {
      expect(r.approval).not.toMatch(/Funding source/);
      expect(r.statusLabel).toBe('Passes modeled checks');
    }
    for (const r of rows) expect(r.statusLabel).not.toBe('Within floor');
  });
});

import { describe, expect, test } from 'vitest';
import { assessmentOnlySummary, assessmentTiming, checkRows, yearMonths, dueStatus, knownPaymentMonths, monthlyProjection, parseMonthYear, payMonthProblem, projectTiming, projectTimingText, fundingScenario, guessQuoteComponent, projectReserves, requiredContribution, reservePlan, timingSummary, timingSummaryText, type Component, type ReserveSettings } from './reserve';

/** The demo club's reserve study (src/lib/boardroom/demo/seed.ts), in cents. */
const $ = (d: number) => Math.round(d * 100);
const S: ReserveSettings = { reserve_cents: $(310000), committed_cents: $(40000), annual_contribution_cents: $(172800), floor_cents: $(150000), inflation_pct: 3.5, interest_pct: 2, member_units: 360, as_of: '2026-12-10' };
const C: [string, string, number, number, number, string][] = [
  ['Courts 1–8 acrylic resurfacing', 'tennis', 2018, 7, 121200, 'poor'],
  ['Court fencing & windscreens', 'tennis', 2010, 20, 95000, 'fair'],
  ['Court lighting (Courts 9–10)', 'tennis', 2004, 25, 80000, 'poor'],
  ['Pool plaster', 'aquatics', 2012, 15, 175000, 'fair'],
  ['Pool heater', 'aquatics', 2019, 12, 62000, 'good'],
  ['Pool pumps & filtration', 'aquatics', 2016, 15, 48000, 'fair'],
  ['Pool deck', 'aquatics', 2008, 25, 140000, 'fair'],
  ['Clubhouse roof', 'clubhouse', 2006, 25, 110000, 'fair'],
  ['Clubhouse HVAC', 'clubhouse', 2014, 15, 38000, 'fair'],
  ['Locker room renovation', 'clubhouse', 2001, 25, 260000, 'poor'],
  ['Parking lot reseal & stripe', 'grounds', 2021, 6, 28000, 'good'],
];
const CS: Component[] = C.map(([name, category, install_year, useful_life, cost, condition], i) => ({ id: `c${i}`, name, category, install_year, useful_life, remaining_life_override: null, cost_cents: $(cost), condition, cost_year: 2026 }));
const PLAN_YEAR = 2027; // from October 2026 the projection starts with 2027
const COURTS = 'c0';

describe('demo reserve plan reconciles', () => {
  test('one project today: $310,000 − $40,000 − $121,200 = $148,800, $1,200 under the floor', () => {
    const f = fundingScenario({ reserve_cents: S.reserve_cents, committed_cents: S.committed_cents, quote_cents: $(121200), floor_cents: S.floor_cents, units: 360, months: 12 });
    expect(f.cashAfterCommitments).toBe($(270000));
    expect(f.cashAfterProject).toBe($(148800));
    expect(f.gap).toBe($(1200));
    const p = reservePlan(CS, S, PLAN_YEAR, { quote: { cents: $(121200), componentId: COURTS } });
    expect(p.today).toEqual({ cashAfterCommitments: $(270000), quote: $(121200), cashAfterProject: $(148800), gap: $(1200) });
  });

  test('the courts quote is counted once when linked to the courts component', () => {
    const linked = projectReserves(CS, S, PLAN_YEAR, 5, { quote: { cents: $(121200), componentId: COURTS } });
    const unlinked = projectReserves(CS, S, PLAN_YEAR, 5, { quote: { cents: $(121200), componentId: null } });
    const courts = (r: typeof linked) => r[0].spends.filter((x) => /Courts 1–8|Quoted/.test(x.name));
    expect(courts(linked)).toHaveLength(1);
    expect(courts(linked)[0].cents).toBe($(121200));
    expect(courts(unlinked)).toHaveLength(2); // the trap the reviewer hit: quote + component estimate
    expect(guessQuoteComponent(CS, $(121200))).toBe(COURTS);
  });

  test('2027 reconciliation row: begin + contributions + interest − spending = close', () => {
    const rows = projectReserves(CS, S, PLAN_YEAR, 30, { quote: { cents: $(121200), componentId: COURTS } });
    const y = rows[0];
    expect(y.start).toBe($(270000));
    expect(y.contribution).toBe($(172800));
    // Round 9 interest convention: interest accrues monthly on the dated balance (rate ÷ 12 on the month's
    // opening balance plus any assessment that month), and the year's interest is the sum of the months.
    // No payment month is on file here, so all four projects (~$600k) are assumed paid in July (mid-year):
    // January–July earn on the growing balance, and from August the balance is negative and earns nothing.
    // Before round 9 this was $5,400 (2% of the opening $270,000 for the whole year, as if nothing was spent).
    expect(y.interest).toBe($(3671.19));
    // Courts quote (fixed) + plaster, locker rooms and parking at 2026 cost + 3.5%.
    expect(y.items.sort()).toEqual(['Courts 1–8 acrylic resurfacing', 'Locker room renovation', 'Parking lot reseal & stripe', 'Pool plaster'].sort());
    expect(y.spend).toBe($(121200) + Math.round($(175000) * 1.035) + Math.round($(260000) * 1.035) + Math.round($(28000) * 1.035));
    expect(y.end).toBe(y.start + y.contribution + y.interest - y.spend);
    for (let i = 1; i < rows.length; i++) expect(rows[i].start).toBe(rows[i - 1].end);
  });

  test('baseline: worst year, minimum balance and gap are reported', () => {
    const p = reservePlan(CS, S, PLAN_YEAR, { quote: { cents: $(121200), componentId: COURTS } });
    expect(p.baseline.check.passes).toBe(false);
    expect(p.baseline.check.firstShort).toBe(2027);
    expect(p.baseline.check.gap).toBe(S.floor_cents - p.baseline.check.minBalance!);
    expect(p.firstYearGap).toBe(S.floor_cents - p.baseline.rows[0].end);
    expect(p.firstYearGap).toBeGreaterThan($(286000)); // ≈ $306k with 2027 inflation; $285,800 in the reviewer's uninflated arithmetic
  });

  test('every proposed option is proved by rerunning the same projection: no year below the floor', () => {
    const p = reservePlan(CS, S, PLAN_YEAR, { quote: { cents: $(121200), componentId: COURTS } });
    expect(p.options.map((o) => o.id)).toEqual(['contribution', 'assessment', 'deferral']);
    for (const o of p.options) {
      const rerun = projectReserves(CS, S, PLAN_YEAR, 30, { quote: { cents: $(121200), componentId: COURTS }, oneTime: o.oneTime, contribution: (_y, i) => (i === 0 ? o.firstYearContribution : o.laterContribution), deferrals: Object.fromEntries(o.deferred.map((d) => [CS.find((c) => c.name === d.name)!.id, d.to - d.from])) });
      expect(checkRows(rerun, S.floor_cents).passes).toBe(true);
      for (const r of rerun) expect(r.end).toBeGreaterThanOrEqual(S.floor_cents);
      expect(o.check.passes).toBe(true);
      // $100 less would fail: the answer is the minimum, not just a big number.
      if (o.id === 'contribution') {
        const less = projectReserves(CS, S, PLAN_YEAR, 30, { quote: { cents: $(121200), componentId: COURTS }, contribution: o.laterContribution - 10_000 });
        expect(checkRows(less, S.floor_cents).passes).toBe(false);
      }
    }
    const a = p.options.find((o) => o.id === 'assessment')!;
    expect(a.laterContribution).toBe(S.annual_contribution_cents);
    expect(a.oneTimePerUnit).toBe(Math.ceil(a.oneTime / 360));
    const d = p.options.find((o) => o.id === 'deferral')!;
    expect(d.deferred.map((x) => x.name).sort()).toEqual(['Parking lot reseal & stripe', 'Pool plaster']);
    expect(d.deferred.every((x) => x.from === 2027 && x.to === 2029)).toBe(true);
  });

  test('the old "$255,900" figure cannot hold the floor in 2027', () => {
    const rows = projectReserves(CS, S, PLAN_YEAR, 30, { contribution: $(255900), quote: { cents: $(121200), componentId: COURTS } });
    expect(rows[0].end).toBeLessThan(S.floor_cents);
    const need = requiredContribution(CS, S, PLAN_YEAR)!;
    expect(checkRows(projectReserves(CS, S, PLAN_YEAR, 30, { contribution: need }), S.floor_cents).passes).toBe(true);
  });

  test('elapsed life is not a verified need', () => {
    expect(dueStatus(CS[0], 2026)).toBe('past_life_poor'); // courts: 2018 + 7 = 2025
    expect(dueStatus({ ...CS[0], condition: 'fair' }, 2026)).toBe('past_life');
    expect(dueStatus({ ...CS[0], remaining_life_override: 0 }, 2026)).toBe('inspected_due');
    expect(dueStatus({ ...CS[0], remaining_life_override: 3 }, 2026)).toBe('ok');
  });
});

describe('month by month, next 24 months', () => {
  // Just the courts, so every figure can be checked by hand.
  const courts: Component[] = [{ id: 'k', name: 'Courts 1–8 acrylic resurfacing', category: 'tennis', install_year: 2018, useful_life: 7, remaining_life_override: null, cost_cents: $(121200), condition: 'poor', cost_year: 2027 }];
  const quote = { cents: $(400000), componentId: 'k' };
  const plan = reservePlan(courts, S, PLAN_YEAR, { quote });
  const march = { quote: { year: 2027, month: 3 } };

  test('contributions arrive as annual ÷ 12 and add back to the year', () => {
    const m = monthlyProjection(plan.baseline.rows, S, plan.startCash, { paymentMonths: march });
    expect(m.rows).toHaveLength(24);
    expect(m.rows.slice(0, 12).reduce((a, r) => a + r.contribution, 0)).toBe(plan.baseline.rows[0].contribution);
    expect(m.rows[0].contribution).toBe($(14400));
  });

  test('a $400,000 quote paid in March: Jan $284,850, Feb $299,724.75, low −$100,275.25 in March', () => {
    const m = monthlyProjection(plan.baseline.rows, S, plan.startCash, { paymentMonths: march });
    expect(m.rows[0].interest).toBe($(450));
    expect(m.rows[0].end).toBe($(284850));
    expect(m.rows[1].end).toBe($(299724.75));
    expect(m.lowest!.label).toBe('Mar 2027');
    expect(m.lowest!.low).toBe($(-100275.25));
    expect(m.rows[2].end).toBe($(-100275.25) + $(14400) + $(499.54));
    expect(m.passes).toBe(false);
    expect(m.resolved).toBe(true);
  });

  test('a funding option that passes every year end can still break the floor in March', () => {
    const o = plan.options.find((x) => x.id === 'contribution')!;
    expect(o.check.passes).toBe(true);
    const m = monthlyProjection(o.rows, S, plan.startCash, { paymentMonths: march });
    expect(m.passes).toBe(false);
    expect(m.below[0].label).toBe('Mar 2027');
  });

  test('payment month unknown: assumed July (mid-year) and flagged as unresolved', () => {
    // Round 9: work with no payment month on file is dated July in both views (was January in the monthly view only).
    const m = monthlyProjection(plan.baseline.rows, S, plan.startCash);
    expect(m.rows[0].spend).toBe(0);
    expect(m.rows[6].spend).toBe($(400000));
    expect(m.rows[6].items[0].known).toBe(false);
    expect(m.resolved).toBe(false);
    expect(m.unresolved[0]).toMatch(/assumed paid in July 2027 \(mid-year\)/);
  });

  test('assessment month: a June assessment arrives in June and earns at most 7 months of interest', () => {
    const o = plan.options.find((x) => x.id === 'assessment')!;
    const jan = monthlyProjection(o.rows, S, plan.startCash, { paymentMonths: march, assessmentMonth: 1 });
    const jun = monthlyProjection(o.rows, S, plan.startCash, { paymentMonths: march, assessmentMonth: 6 });
    expect(jan.rows[0].assessment).toBe(o.oneTime);
    expect(jun.rows[5].assessment).toBe(o.oneTime);
    expect(jun.rows[0].assessment).toBe(0);
    expect(jun.rows[11].end).toBeLessThan(jan.rows[11].end);
    expect(jun.lowest!.low).toBeLessThan(jan.lowest!.low);
    expect(jan.notes.join(' ')).toMatch(/full year of interest/);
    expect(jun.notes.join(' ')).toMatch(/7 months of interest at most/);
  });

  test('payment month from a quote or motion', () => {
    expect(parseMonthYear('Fixed-price bid for March 2027 work (Briarwood Court Surfaces)')).toEqual({ year: 2027, month: 3 });
    expect(parseMonthYear('with work scheduled for Sept 2027.')).toEqual({ year: 2027, month: 9 });
    expect(parseMonthYear('Marina 2027 dredging')).toBeNull();
    expect(parseMonthYear(null)).toBeNull();
  });
});

describe('payment date: the whole payment moves to the month AND year entered', () => {
  const courts: Component[] = [{ id: 'k', name: 'Courts 1–8 acrylic resurfacing', category: 'tennis', install_year: 2018, useful_life: 7, remaining_life_override: null, cost_cents: $(121200), condition: 'poor', cost_year: 2027 }];
  const notes = { paymentMonths: { k: { year: 2027, month: 3 } } }; // the cost note says March 2027

  test('2027-03: charged in March 2027', () => {
    const p = reservePlan(courts, S, PLAN_YEAR, { quote: { cents: $(400000), componentId: 'k', pay: { year: 2027, month: 3 } } });
    expect(p.baseline.rows[0].spend).toBe($(400000));
    expect(p.baseline.rows[0].spends[0].basis).toMatch(/paid March 2027/);
    const m = monthlyProjection(p.baseline.rows, S, p.startCash, notes);
    expect(m.rows[2].spend).toBe($(400000));
    expect(m.rows[2].items[0].known).toBe(true);
    expect(m.lowest!.low).toBe($(-100275.25));
    expect(m.resolved).toBe(true);
  });

  test('2028-03: nothing in 2027, the quote in March 2028, the component moved out of 2027, next replacement 2035', () => {
    const p = reservePlan(courts, S, PLAN_YEAR, { quote: { cents: $(400000), componentId: 'k', pay: { year: 2028, month: 3 } } });
    const r = p.baseline.rows;
    expect(r[0].spend).toBe(0);
    expect(r[1].spend).toBe($(400000));
    expect(r[1].spends[0].basis).toMatch(/paid March 2028/);
    expect(r.find((y) => y.year === 2035)!.items).toContain('Courts 1–8 acrylic resurfacing');
    expect(r.filter((y) => y.year > 2028 && y.year < 2035).every((y) => y.spend === 0)).toBe(true);
    expect(p.assumptions.join(' ')).toMatch(/paid in March 2028.*moves from 2027 to 2028/);
    // Year end, chart and tiles all read these rows; the month view follows the same date.
    const m = monthlyProjection(r, S, p.startCash, notes);
    expect(m.rows.slice(0, 12).every((x) => x.spend === 0)).toBe(true);
    expect(m.rows[14].label).toBe('Mar 2028');
    expect(m.rows[14].spend).toBe($(400000));
    expect(m.rows[14].items[0].known).toBe(true);
    expect(m.resolved).toBe(true);
    expect(m.unresolved).toEqual([]);
  });

  test('2028-03 for a quote not linked to a component: added in 2028 on top of the plan', () => {
    const p = reservePlan(courts, S, PLAN_YEAR, { quote: { cents: $(50000), componentId: null, name: 'Shade structure', pay: { year: 2028, month: 6 } } });
    expect(p.baseline.rows[0].items).toEqual(['Courts 1–8 acrylic resurfacing']);
    expect(p.baseline.rows[1].items).toEqual(['Shade structure']);
    const m = monthlyProjection(p.baseline.rows, S, p.startCash, notes);
    expect(m.rows[17].items.map((x) => x.name)).toEqual(['Shade structure']);
  });

  test('blank: charged in the plan year, July assumed and flagged, even when the component has a note', () => {
    const p = reservePlan(courts, S, PLAN_YEAR, { quote: { cents: $(400000), componentId: 'k', pay: null } });
    expect(p.baseline.rows[0].spend).toBe($(400000));
    const m = monthlyProjection(p.baseline.rows, S, p.startCash, notes);
    // Round 9: assumed July (mid-year), was January.
    expect(m.rows[6].spend).toBe($(400000));
    expect(m.rows[6].items[0].known).toBe(false);
    expect(m.resolved).toBe(false);
    expect(p.assumptions.join(' ')).toMatch(/No payment date entered/);
  });

  test('a date before the plan starts, or past it, is refused with a reason, never moved to another year', () => {
    expect(() => reservePlan(courts, S, PLAN_YEAR, { quote: { cents: $(400000), componentId: 'k', pay: { year: 2026, month: 12 } } })).toThrow(/today’s cash/);
    expect(payMonthProblem({ year: 2060, month: 1 }, PLAN_YEAR)).toMatch(/runs through 2056/);
    expect(payMonthProblem({ year: 2027, month: 13 }, PLAN_YEAR)).toMatch(/valid month/);
    expect(payMonthProblem(null, PLAN_YEAR)).toBeNull();
  });
});

describe('timing summary for Ask and readiness (the demo club as seeded)', () => {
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
  const cs = SEED.map(([name, category, install_year, useful_life, cost, condition], i) => ({ id: `s${i}`, name, category, install_year, useful_life, remaining_life_override: null, cost_cents: $(cost), condition, cost_year: i === 0 ? 2027 : 2026, cost_source: i === 0 ? 'Fixed-price bid for March 2027 work (Briarwood Court Surfaces)' : 'Illustrative demo estimate' }));
  const known = knownPaymentMonths(cs);
  const plan = reservePlan(cs, S, PLAN_YEAR);
  const t = timingSummary(plan.baseline.rows, S, plan.startCash, { paymentMonths: known }, { name: cs[0].name, cents: $(121200), componentId: 's0' });

  test('known payment months come from the cost note', () => {
    expect(known).toEqual({ s0: { year: 2027, month: 3, source: 'Fixed-price bid for March 2027 work (Briarwood Court Surfaces)' } });
  });

  test('pay today: $148,800, $1,200 below the floor; March 2027 schedule: $178,525 low, $193,424 month-end, $28,525 above', () => {
    expect(t.project!.today).toEqual({ after: $(148800), vsFloor: $(-1200) });
    expect(t.project!.scheduled).toEqual({ label: 'March 2027', known: true, low: $(178524.75), monthEnd: $(193424.29), vsFloor: $(28524.75) });
    expect(t.lowestLow).toEqual({ label: 'March 2027', cents: $(178524.75) });
    expect(t.lowestEnd).toEqual({ label: 'March 2027', cents: $(193424.29) });
    expect(t.belowMonths).toEqual([]);
    expect(t.contribution).toEqual({ annual: $(172800), monthly: $(14400) });
    expect(t.payments[0]).toEqual({ name: 'Courts 1–8 acrylic resurfacing', cents: $(121200), label: 'March 2027', known: true });
  });

  test('the text says both views and the assumptions', () => {
    const p = projectTimingText(t);
    expect(p).toContain("If paid today from today's cash: $148,800 left, $1,200 below the floor.");
    expect(p).toContain('On the March 2027 schedule: January and February contributions arrive before the March payment. The March contribution arrives afterward. Cash briefly falls to $178,525, which is $28,525 above the reserve floor. It ends March 2027 at $193,424');
    const all = timingSummaryText(t);
    expect(all).toContain('$14,400 a month (annual ÷ 12)');
    expect(all).toContain('Courts 1–8 acrylic resurfacing $121,200 in March 2027');
    expect(all).toContain('Lowest cash during a month (right after a payment, before that month\'s contribution): $178,525 in March 2027, $28,525 above the floor');
    expect(all).toContain('Months below the floor: none in the 24 months.');
    // Round 9: no payment month on file → July (was January).
    expect(all).toMatch(/Parking lot reseal & stripe \$29,994 in July 2028 \(no payment month on file, July assumed\)/);
  });

  test('a motion: amount, its component and the month in its text give the same two views', () => {
    const body = 'Authorize the General Manager to contract for acrylic resurfacing of Courts 1–8 at a cost not to exceed $121,200, funded from the capital reserve, with work scheduled for March 2027.';
    const id = guessQuoteComponent(cs, $(121200), 'Resurface Courts 1–8');
    const m = projectTiming(cs, S, PLAN_YEAR, { name: 'Resurface Courts 1–8', cents: $(121200), componentId: id, pay: parseMonthYear(body) }, known);
    expect(m.project!.scheduled!.low).toBe($(178524.75));
    expect(m.project!.today.vsFloor).toBe($(-1200));
    // Paid in March 2028 instead: no 2027 payment at all, and the low moves to 2028.
    const later = projectTiming(cs, S, PLAN_YEAR, { name: 'Resurface Courts 1–8', cents: $(121200), componentId: id, pay: { year: 2028, month: 3 } }, known);
    expect(later.project!.scheduled!.label).toBe('March 2028');
    expect(later.payments.some((x) => x.label.endsWith('2027'))).toBe(false);
  });
});

describe('assessment wording uses the real first payment and the chosen collection month', () => {
  // Only the courts are due soon, and the $400,000 quote is paid March 2028: nothing is paid in 2027.
  const cs: Component[] = [
    { id: 'courts', name: 'Courts 1–8 acrylic resurfacing', category: 'tennis', install_year: 2018, useful_life: 9, remaining_life_override: null, cost_cents: $(121200), condition: 'fair', cost_year: 2026 },
    { id: 'roof', name: 'Clubhouse roof', category: 'clubhouse', install_year: 2010, useful_life: 25, remaining_life_override: null, cost_cents: $(110000), condition: 'fair', cost_year: 2026 },
  ];
  const LOW: ReserveSettings = { ...S, annual_contribution_cents: $(50000) };
  const plan = reservePlan(cs, LOW, PLAN_YEAR, { quote: { cents: $(400000), componentId: 'courts', pay: { year: 2028, month: 3 } } });
  const b = plan.options.find((o) => o.id === 'assessment')!;

  test('no 2027 project: the summary names the March 2028 payment, never "the first 2027 project"', () => {
    expect(b.rows[0].spends).toHaveLength(0);
    expect(b.summary).not.toMatch(/first 2027 project/);
    expect(b.summary).toMatch(/once in January 2027, ahead of the first scheduled payment, Courts 1–8 acrylic resurfacing in March 2028\./);
    expect(plan.assumptions.join(' ')).not.toMatch(/before the first 2027 project/);
  });

  test('the selected collection month is used', () => {
    expect(assessmentOnlySummary(b.oneTime, b.firstYearContribution, b.rows, { assessmentMonth: 6 })).toMatch(/once in June 2027, ahead of the first scheduled payment/);
    const t = assessmentTiming(b.rows, { assessmentMonth: 6 });
    expect(t.first).toEqual({ name: 'Courts 1–8 acrylic resurfacing', year: 2028, month: 3, label: 'March 2028' });
    expect(t.beforeFirst).toBe(true);
  });

  test('a collection month after a same-year payment is called out', () => {
    const p = reservePlan(cs, LOW, PLAN_YEAR, { quote: { cents: $(400000), componentId: 'courts', pay: { year: 2027, month: 3 } } });
    const o = p.options.find((x) => x.id === 'assessment')!;
    expect(assessmentTiming(o.rows, { assessmentMonth: 1 }).text).toMatch(/in January 2027, before the first scheduled payment, Courts 1–8 acrylic resurfacing in March 2027/);
    const late = assessmentTiming(o.rows, { assessmentMonth: 5 });
    expect(late.beforeFirst).toBe(false);
    expect(late.text).toMatch(/in May 2027, after the first scheduled payment.*before the assessment arrives/);
  });

  test('a payment month from the club’s notes is used when no quote date is given', () => {
    const noted = cs.map((c) => (c.id === 'courts' ? { ...c, notes: 'Work scheduled for September 2027.' } : c)) as Component[];
    const p = reservePlan(noted, LOW, PLAN_YEAR, { quote: { cents: $(400000), componentId: 'courts' } });
    const o = p.options.find((x) => x.id === 'assessment')!;
    expect(o.summary).toMatch(/in January 2027, before the first scheduled payment, Courts 1–8 acrylic resurfacing in September 2027/);
  });
});

describe('round 9: one set of dated cash flows drives the year-end table and the month-by-month view', () => {
  // The reviewer's case: the demo club as seeded, a $400,000 courts project paid March 2028, and the assessment option.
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
  const cs = SEED.map(([name, category, install_year, useful_life, cost, condition], i) => ({ id: `s${i}`, name, category, install_year, useful_life, remaining_life_override: null, cost_cents: $(cost), condition, cost_year: i === 0 ? 2027 : 2026, cost_source: i === 0 ? 'Fixed-price bid for March 2027 work (Briarwood Court Surfaces)' : 'Illustrative demo estimate' }));
  const pm = Object.fromEntries(Object.entries(knownPaymentMonths(cs)).map(([id, m]) => [id, { year: m.year, month: m.month }]));
  const quote = { cents: $(400000), componentId: 's0', pay: { year: 2028, month: 3 } };
  const jan = { assessmentMonth: 1, paymentMonths: pm };
  const dec = { assessmentMonth: 12, paymentMonths: pm };
  const OLD_ASSESSMENT = $(242100); // the figure the reviewer saw pass with a $58.74 cushion

  test('December collection: $242,100 no longer passes; annual interest counts only the month it is held', () => {
    const r = projectReserves(cs, S, PLAN_YEAR, 30, { quote, oneTime: OLD_ASSESSMENT, timing: dec });
    // Before round 9: 2027 interest $10,242 (2% of $270,000 + $242,100, a full year) and a 2033 low of $150,058.74.
    expect(r[0].interest).toBe($(7446.10));
    const c = checkRows(r, S.floor_cents);
    expect(c.passes).toBe(false);
    expect(c.worstYear).toBe(2033);
    expect(c.minBalance).toBe($(140077.08));
    expect(c.gap).toBe($(9922.92));
  });

  test('the assessment option is re-sized for the collection month: $246,400 in January, $250,900 in December', () => {
    const pj = reservePlan(cs, S, PLAN_YEAR, { quote, timing: jan });
    const pd = reservePlan(cs, S, PLAN_YEAR, { quote, timing: dec });
    const aj = pj.options.find((o) => o.id === 'assessment')!;
    const ad = pd.options.find((o) => o.id === 'assessment')!;
    expect(aj.oneTime).toBe($(246400));
    expect(ad.oneTime).toBe($(250900));
    expect(ad.oneTimePerUnit).toBe(Math.ceil($(250900) / 360));
    expect(pd.timing).toEqual(dec);
    for (const [p, a] of [[pj, aj], [pd, ad]] as const) {
      expect(a.check.passes).toBe(true);
      // The minimum, not just a big number: $100 less fails on the same dated cash flows.
      const less = projectReserves(cs, S, PLAN_YEAR, 30, { quote, oneTime: a.oneTime - 10_000, timing: p.timing });
      expect(checkRows(less, S.floor_cents).passes).toBe(false);
    }
    expect(pd.assumptions.join(' ')).toMatch(/collected in December 2027 .*sized for that month/);
    expect(pd.assumptions.join(' ')).toMatch(/money collected in December earns one month of interest that year/);
  });

  test('January vs December collection: same assessment, different annual interest (one month vs twelve)', () => {
    const a = $(262400);
    const rj = projectReserves(cs, S, PLAN_YEAR, 30, { quote, oneTime: a, timing: jan });
    const rd = projectReserves(cs, S, PLAN_YEAR, 30, { quote, oneTime: a, timing: dec });
    const none = projectReserves(cs, S, PLAN_YEAR, 30, { quote, timing: jan });
    expect(rj[0].interest).toBeGreaterThan(rd[0].interest);
    // December: the first eleven months are the no-assessment months; December earns one month on the assessment.
    expect(Math.abs(rd[0].interest - none[0].interest - Math.round(a * 0.02 / 12))).toBeLessThanOrEqual(1);
    // January: roughly twelve months of it (no 2027 payments, so it stays in the account all year).
    expect(Math.abs(rj[0].interest - none[0].interest - Math.round(a * 0.02))).toBeLessThan($(60));
  });

  test('every year end equals the sum of its months: December close and interest match the month-by-month view', () => {
    for (const timing of [jan, dec]) {
      const p = reservePlan(cs, S, PLAN_YEAR, { quote, timing });
      for (const rows of [p.baseline.rows, ...p.options.map((o) => o.rows)]) {
        const m = monthlyProjection(rows, S, p.startCash, p.timing);
        for (const y of [0, 1]) {
          const ms = m.rows.slice(y * 12, y * 12 + 12);
          expect(ms[11].end).toBe(rows[y].end);
          expect(ms.reduce((t, r) => t + r.interest, 0)).toBe(rows[y].interest);
          expect(ms.reduce((t, r) => t + r.assessment, 0)).toBe(rows[y].oneTime);
        }
        // Every later year is the same engine: rebuild it from its own start and check it closes the same.
        for (const r of rows) {
          const ms = yearMonths(r, r.start, S.interest_pct, p.timing);
          expect(ms[11].end).toBe(r.end);
          expect(r.end).toBe(r.start + r.oneTime + r.contribution + r.interest - r.spend);
        }
      }
    }
  });

  test('the shared verdict follows the collection month (optionVerdicts reads plan.timing)', async () => {
    const { optionVerdicts } = await import('./reserveTiming');
    const { fundingComparison } = await import('./reserveView');
    const pd = reservePlan(cs, S, PLAN_YEAR, { quote, timing: dec });
    const v = optionVerdicts(pd, S, cs);
    const rows = fundingComparison(pd, (r) => monthlyProjection(r, S, pd.startCash, dec), { assessment: null, borrowing: null });
    for (const r of rows.slice(1)) expect(v[r.id]).toBe(r.verdict);
    expect(v.assessment).toMatch(/^Passes both modeled checks/);
    // The verdict's annual low is the re-sized option's, not the old $242,100 one.
    expect(rows.find((r) => r.id === 'assessment')!.annualLow).toBe($(150014.67));
  });

  test('demo standard scenarios: lowest cash within 24 months and lowest annual close on the dated cash flows', () => {
    const run = (cents: number, year: number) => {
      const p = reservePlan(cs, S, PLAN_YEAR, { quote: { cents: $(cents), componentId: 's0', pay: { year, month: 3 } }, timing: jan });
      const m = monthlyProjection(p.baseline.rows, S, p.startCash, p.timing);
      return { month: Math.min(m.lowest!.low, m.lowest!.end), annual: p.baseline.check.minBalance, year: p.baseline.check.worstYear };
    };
    // Before round 9 (annual interest on the opening balance; monthly view assumed January for unknown months):
    // 24-month lows $178,525 / $270,000 / −$100,275 / $50,123; annual lows $162,375 / $179,780 / −$155,142 / −$128,038.
    // The $400,000 March 2028 low rises because the 2028 parking reseal (no month on file) is now dated July, not January.
    expect(run(121200, 2027)).toEqual({ month: $(178524.75), annual: $(161977.35), year: 2034 });
    expect(run(121200, 2028)).toEqual({ month: $(270000), annual: $(179430.94), year: 2033 });
    expect(run(400000, 2027)).toEqual({ month: $(-100275.25), annual: $(-158233.20), year: 2034 });
    expect(run(400000, 2028)).toEqual({ month: $(80167.33), annual: $(-131627.89), year: 2033 });
  });
});

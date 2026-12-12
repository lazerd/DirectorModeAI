import { describe, expect, test } from 'vitest';
import { checkRows, dueStatus, fundingScenario, guessQuoteComponent, projectReserves, requiredContribution, reservePlan, type Component, type ReserveSettings } from './reserve';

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
    expect(y.interest).toBe($(5400));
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

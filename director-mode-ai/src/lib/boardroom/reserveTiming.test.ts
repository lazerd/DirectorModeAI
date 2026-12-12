import { describe, expect, test } from 'vitest';
import { reservePlan, type ReserveSettings } from './reserve';
import { motionTiming, reserveTimingText, type CapForTiming } from './reserveTiming';
import { motionReadiness } from './preflight';
import { shortfallFor } from './askContext';

/** The demo club as seeded (src/lib/boardroom/demo/seed.ts), in cents. */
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
const plan = reservePlan(components, S, 2027);
const cap: CapForTiming = { components, settings: S, planYear: 2027, rows: plan.baseline.rows, plan };
const courts = { title: 'Resurface Courts 1–8', body: 'Authorize the General Manager to contract for acrylic resurfacing of Courts 1–8 at a cost not to exceed $121,200, funded from the capital reserve, with work scheduled for March 2027.', category: 'spend', amount_cents: $(121200) };

describe('reserve timing for Ask and the connector', () => {
  test('the saved plan by month, and the courts motion paid today vs in March 2027', () => {
    const t = reserveTimingText(cap, [courts, { title: 'Holiday closure', body: 'Close the club Dec 24–26.', category: 'policy', amount_cents: null }]);
    expect(t).toContain('Month-by-month reserve forecast, January 2027 to December 2028 (24 months)');
    expect(t).toContain('$14,400 a month (annual ÷ 12)');
    expect(t).toContain('Courts 1–8 acrylic resurfacing $121,200 in March 2027');
    expect(t).toContain('Lowest cash during a month (right after a payment, before that month\'s contribution): $178,525 in March 2027, $28,525 above the floor');
    expect(t).toContain('Lowest month-end balance: $193,424 in March 2027.');
    expect(t).toContain('Months below the floor: none in the 24 months.');
    expect(t).toContain('Motion “Resurface Courts 1–8” ($121,200), two different tests of the same payment.');
    expect(t).toContain("If paid today from today's cash: $148,800 left, $1,200 below the floor.");
    expect(t).toContain('On the March 2027 schedule: January and February contributions arrive before the March payment. The March contribution arrives afterward. Cash briefly falls to $178,525, which is $28,525 above the reserve floor. It ends March 2027 at $193,424');
    expect(t).toContain('The payment month is from the motion’s text.');
    expect(t).not.toContain('Holiday closure');
    expect(t.length).toBeLessThan(3000); // the connector cuts a record at 3,000 characters
  });

  test('without reserve settings there is nothing to say', () => {
    expect(reserveTimingText({ ...cap, settings: null }, [courts])).toBe('');
    expect(motionTiming({ ...cap, settings: null }, courts)).toBeNull();
  });

  test('a motion without a month in its text uses the component’s cost note', () => {
    const t = motionTiming(cap, { ...courts, body: 'Resurface Courts 1–8 for $121,200 from the capital reserve.' })!;
    expect(t.project!.scheduled).toMatchObject({ label: 'March 2027', known: true });
    expect(reserveTimingText(cap, [{ ...courts, body: 'Resurface Courts 1–8 for $121,200 from the capital reserve.' }])).toContain('The payment month is from the component’s cost note.');
  });
});

describe('readiness on the court motion states both views', () => {
  const floorPolicy = { id: 'floor', title: 'Capital reserve floor of $150,000', resolution: 'The club maintains a minimum capital reserve balance of $150,000 at all times; no capital project is approved that would take reserves below that floor without a funding plan.', decided_on: '2023-09-19', status: 'adopted' };
  const sc = motionTiming(cap, courts)!.project!.scheduled!;
  const reserve = { reserve_cents: S.reserve_cents, committed_cents: S.committed_cents, floor_cents: S.floor_cents, onSchedule: { label: sc.label, low: sc.low, known: sc.known } };

  test('if paid today $1,200 below; on the March 2027 schedule $28,525 above; the plan must address March 2027', () => {
    const r = motionReadiness({ motion: { ...courts, status: 'open' }, decisions: [floorPolicy], evidence: [], reserve, people: { treasurer: 'Morgan Ellis' } });
    const f = r.items.find((i) => i.key === 'funding_plan')!;
    expect(f.state).toBe('not_confirmed');
    expect(f.detail).toContain('If paid today: $1,200 below the $150,000 floor ($148,800 left after $40,000 already committed).');
    expect(f.detail).toContain('On the March 2027 schedule: $28,525 above the floor at the low point ($178,525 right after the payment');
    expect(f.detail).toContain('the funding plan must address the March 2027 schedule');
    expect(f.detail).toContain('cover the $1,200 if the contractor is paid sooner');
    expect(shortfallFor(f.detail)).toBe(', for the reserve floor (if paid today, $1,200 below it; on the March 2027 schedule, $28,525 above it at the low point)');
  });

  test('when the scheduled low point is itself below the floor, the plan must cover that shortfall', () => {
    const r = motionReadiness({ motion: { ...courts, status: 'open' }, decisions: [floorPolicy], evidence: [], reserve: { ...reserve, onSchedule: { label: 'January 2027', low: $(140000), known: false } } });
    const f = r.items.find((i) => i.key === 'funding_plan')!;
    expect(f.detail).toContain('On the January 2027 schedule (month assumed): $10,000 below the floor at the low point');
    expect(f.detail).toContain('the funding plan must cover the $10,000 shortfall at the January 2027 low point');
  });

  test('without the monthly view the old wording stands', () => {
    const r = motionReadiness({ motion: { ...courts, status: 'open' }, decisions: [floorPolicy], evidence: [], reserve: { ...reserve, onSchedule: null } });
    expect(r.items.find((i) => i.key === 'funding_plan')!.detail).toMatch(/^Paying \$121,200 from reserves leaves \$148,800/);
  });
});

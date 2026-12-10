/**
 * Reserve study math: component lifecycles, fully funded balance, percent funded, a 30-year
 * cash projection, and per-membership funding scenarios. Integer cents throughout; per-unit
 * charges round UP to the next cent so a scenario never under-collects.
 */

export type Component = {
  id: string; name: string; category: string;
  install_year: number; useful_life: number; remaining_life_override: number | null;
  cost_cents: number; condition?: string | null;
};

export type ReserveSettings = {
  reserve_cents: number; committed_cents: number; annual_contribution_cents: number; floor_cents: number;
  inflation_pct: number; interest_pct: number; member_units: number;
};

export function remainingLife(c: Component, year: number): number {
  if (c.remaining_life_override != null) return Math.max(0, c.remaining_life_override);
  return Math.max(0, c.install_year + c.useful_life - year);
}

export function isOverdue(c: Component, year: number): boolean {
  if (c.remaining_life_override != null) return c.remaining_life_override <= 0;
  return c.install_year + c.useful_life < year;
}

export function fullyFundedBalance(cs: Component[], year: number): number {
  let s = 0;
  for (const c of cs) {
    if (c.useful_life <= 0) continue;
    const effAge = Math.min(c.useful_life, c.useful_life - remainingLife(c, year));
    s += (c.cost_cents * effAge) / c.useful_life;
  }
  return Math.round(s);
}

export function deferredCents(cs: Component[], year: number): number {
  return cs.filter((c) => isOverdue(c, year)).reduce((a, c) => a + c.cost_cents, 0);
}

export type YearRow = { year: number; start: number; contribution: number; interest: number; spend: number; end: number; items: string[] };

export function projectReserves(cs: Component[], s: ReserveSettings, year: number, years = 30, contribution = s.annual_contribution_cents): YearRow[] {
  const rows: YearRow[] = [];
  let bal = s.reserve_cents - s.committed_cents;
  const infl = 1 + s.inflation_pct / 100;
  const next = new Map(cs.map((c) => [c.id, year + remainingLife(c, year)]));
  for (let y = year; y < year + years; y++) {
    const start = bal;
    let spend = 0;
    const items: string[] = [];
    for (const c of cs) {
      if (next.get(c.id) === y && c.useful_life > 0) {
        spend += Math.round(c.cost_cents * Math.pow(infl, y - year));
        items.push(c.name);
        next.set(c.id, y + c.useful_life);
      }
    }
    const interest = Math.round(Math.max(0, start) * (s.interest_pct / 100));
    bal = start + contribution + interest - spend;
    rows.push({ year: y, start, contribution, interest, spend, end: bal, items });
  }
  return rows;
}

export function firstYearBelow(rows: YearRow[], floor: number): number | null {
  return rows.find((r) => r.end < floor)?.year ?? null;
}

/** Smallest level annual contribution that keeps every year at or above the floor (binary search, $100 steps). */
export function requiredContribution(cs: Component[], s: ReserveSettings, year: number, years = 30): number {
  let lo = 0, hi = 1_000_000_000_00;
  if (firstYearBelow(projectReserves(cs, s, year, years, hi), s.floor_cents) != null) return hi;
  while (hi - lo > 10_000) {
    const mid = Math.floor((lo + hi) / 2);
    if (firstYearBelow(projectReserves(cs, s, year, years, mid), s.floor_cents) == null) hi = mid; else lo = mid;
  }
  return Math.ceil(hi / 10_000) * 10_000;
}

export type FundingScenario = {
  cashAfterCommitments: number; cashAfterProject: number; gap: number;
  oneTimePerUnit: number | null; monthlyPerUnit: number | null; state: 'ok' | 'review_required';
  notes: string[];
};

/** Acceptance case 16: 180000 / 40000 / 120000 / floor 50000 / 400 units / 12 months → gap 30000, $75, $6.25. */
export function fundingScenario(i: { reserve_cents: number; committed_cents: number; quote_cents: number; floor_cents: number; units: number; months: number }): FundingScenario {
  const cashAfterCommitments = i.reserve_cents - i.committed_cents;
  const cashAfterProject = cashAfterCommitments - i.quote_cents;
  const gap = Math.max(0, i.floor_cents - cashAfterProject);
  const notes = ['Hypothetical. Assumes collection before the contractor is paid; excludes financing, fees and defaults. Not an approval.'];
  if (!(i.units > 0) || !(i.months > 0) || !Number.isInteger(i.months)) {
    notes.push('Membership units and months must be positive, so no per-member cost is shown.');
    return { cashAfterCommitments, cashAfterProject, gap, oneTimePerUnit: null, monthlyPerUnit: null, state: 'review_required', notes };
  }
  const oneTime = Math.ceil(gap / i.units);
  const monthly = Math.ceil(oneTime / i.months);
  return { cashAfterCommitments, cashAfterProject, gap, oneTimePerUnit: oneTime, monthlyPerUnit: monthly, state: 'ok', notes };
}

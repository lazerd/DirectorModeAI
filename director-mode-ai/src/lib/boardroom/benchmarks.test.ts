import { describe, expect, test } from 'vitest';
import { MIN_COHORT, classifyClub, filingUrl, peerStats, recentFrom, universeCounts, type BenchRow } from './benchmarks';

const row = (ein: string, tax_year: number, club_type: string, revenue: number | null, extra: Partial<BenchRow> = {}): BenchRow => ({ ein, tax_year, name: `Club ${ein}`, state: 'CA', club_type, revenue, expenses: revenue, assets: 1000, liabilities: 500, net_assets: 500, program_revenue: revenue, investment_income: 0, salaries: revenue == null ? null : revenue / 2, payroll_tax: 0, mortgage: 0, ...extra });

describe('benchmark counts come from one population', () => {
  const rows: BenchRow[] = [];
  for (let i = 0; i < 20; i++) rows.push(row(`1${i}`, 2023, 'tennis', 1_000_000), row(`1${i}`, 2024, 'tennis', 1_100_000)); // two filings each
  for (let i = 0; i < 16; i++) rows.push(row(`2${i}`, 2024, 'swim_tennis', 900_000));
  rows.push(row('30', 2024, 'swim_tennis', 0)); // no revenue: on file, not usable
  rows.push(row('31', 2022, 'golf_country', 5_000_000));

  test('header and type counts add up and count each club once', () => {
    const c = universeCounts(rows);
    expect(c.clubsOnFile).toBe(38);
    expect(c.filings).toBe(58);
    expect(c.usable).toBe(37);
    expect(c.byType).toEqual({ tennis: 20, swim_tennis: 16, golf_country: 1 });
    expect(Object.values(c.byType).reduce((a, b) => a + b, 0)).toBe(c.usable);
  });

  test('peer group: unique clubs, latest year each, exclusions and tax years reported', () => {
    const me = row('10', 2024, 'tennis', 1_100_000);
    const r = peerStats(rows, me, { type: 'tennis' });
    expect(r.unique).toBe(19);
    expect(r.n).toBe(19);
    expect(r.excluded).toMatchObject({ self: 1, type: 17 });
    expect(r.years).toEqual({ 2024: 19 });
    expect(r.peers[0].url).toBe(filingUrl(r.peers[0].ein));
    expect(r.stats.find((x) => x.id === 'payroll')!.definition).toMatch(/line 11 fees for services/);
  });

  test(`groups under ${MIN_COHORT} are never shown, and no peer list is given`, () => {
    const r = peerStats(rows, null, { type: 'golf_country' });
    expect(r.suppressed).toBe(true);
    expect(r.stats.every((x) => x.median == null)).toBe(true);
    expect(r.peers).toEqual([]);
  });
});

describe('recency, exact filing links and the default club type', () => {
  const rows: BenchRow[] = [];
  for (let i = 0; i < 18; i++) rows.push(row(`4${i}`, 2024, 'swim_tennis', 1_000_000, { filing_url: i < 10 ? `https://projects.propublica.org/nonprofits/download-filing?path=IRS%2F4${i}_202412_990O.pdf` : null }));
  for (let i = 0; i < 3; i++) rows.push(row(`5${i}`, 2019, 'swim_tennis', 1_000_000)); // latest return is old

  test('the default leaves out clubs whose latest return is older than the last 3 tax years', () => {
    expect(recentFrom(3, new Date('2026-12-11'))).toBe(2023);
    const all = peerStats(rows, null, { type: 'swim_tennis' });
    const recent = peerStats(rows, null, { type: 'swim_tennis', minYear: 2023 });
    expect(all.unique).toBe(21);
    expect(recent.unique).toBe(18);
    expect(recent.excluded.old).toBe(3);
    expect(Object.keys(recent.years)).toEqual(['2024']);
  });

  test('peer links open the exact return used when it is on file, else the club page', () => {
    const r = peerStats(rows, null, { type: 'swim_tennis', minYear: 2023 });
    const exact = r.peers.filter((p) => p.exact);
    expect(exact).toHaveLength(10);
    expect(exact[0].url).toMatch(/download-filing/);
    const other = r.peers.find((p) => !p.exact)!;
    expect(other.url).toBe(filingUrl(other.ein));
  });

  test('a swim and tennis club defaults to the swim, tennis & recreation group', () => {
    expect(classifyClub('Oak Valley Swim & Tennis Club (Sample)')).toBe('swim_tennis');
    expect(classifyClub('Lakeside Tennis Club')).toBe('tennis');
  });

  test('typed total expenses give the surplus comparison', () => {
    const me: BenchRow = { ...row('typed', 2025, 'swim_tennis', 2_350_000), expenses: 2_190_000 };
    const r = peerStats(rows, me, { type: 'swim_tennis', minYear: 2023 });
    expect(r.stats.find((x) => x.id === 'margin')!.club).toBeCloseTo(160_000 / 2_350_000, 6);
  });
});

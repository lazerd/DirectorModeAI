import { MIN_COHORT, REGIONS, RECENT_YEARS, classifyClub, peerStats, recentFrom, regionOf, returnLink, universeCounts, type BenchRow, type PeerRef, type PeerStat, type UniverseCounts } from './benchmarks';

/**
 * The Benchmarks screen's numbers, from the 990 rows and what the person chose (review 9).
 *
 * Figures a club types in (clubs with no public 990) arrive in a POST body and live only in the page's memory:
 * never in the address, never stored, never logged. Pure, so the page, the API route and the tests share it.
 */

export const BENCH_TYPES: Record<string, string> = { swim_tennis: 'Swim, tennis & recreation clubs', tennis: 'Tennis & racquet clubs', golf_country: 'Golf & country clubs', yacht: 'Yacht clubs', athletic: 'Athletic & city clubs', other: 'Other social clubs', all: 'All 501(c)(7) clubs' };
const BANDS: Record<string, [number, number] | null> = { all: null, half: [0.5, 2], third: [0.33, 3] };

export const FIGURE_FIELDS = [['rev', 'Total revenue'], ['exp', 'Total expenses (incl. depreciation)'], ['pay', 'Salaries + payroll tax'], ['debt', 'Secured debt'], ['assets', 'Total assets'], ['liab', 'Total liabilities']] as const;
export type FigureKey = (typeof FIGURE_FIELDS)[number][0];
export type Figures = Partial<Record<FigureKey, string>>;
export type BenchFilters = { type?: string; band?: string; recent?: string; area?: string };

/** A typed figure: dollars, commas and spaces allowed; anything else (or zero) is no figure. */
export const figureNum = (v?: unknown): number | null => { const n = Number(String(v ?? '').replace(/[$,\s]/g, '')); return Number.isFinite(n) && n > 0 ? Math.round(n) : null; };

/** Only the six known fields, as short strings: whatever else a request carries is dropped. */
export function cleanFigures(raw: unknown): Figures | null {
  if (!raw || typeof raw !== 'object') return null;
  const out: Figures = {};
  for (const [k] of FIGURE_FIELDS) { const v = (raw as Record<string, unknown>)[k]; if (v != null && String(v).trim()) out[k] = String(v).slice(0, 20); }
  return Object.keys(out).length ? out : null;
}

export function cleanFilters(raw: unknown): BenchFilters {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const pick = (v: unknown, ok: (x: string) => boolean) => (typeof v === 'string' && ok(v) ? v : undefined);
  return {
    type: pick(r.type, (x) => x in BENCH_TYPES),
    band: pick(r.band, (x) => x in BANDS),
    recent: pick(r.recent, (x) => x === 'all' || /^\d{1,2}$/.test(x)),
    area: pick(r.area, (x) => x === 'all' || x === 'region' || x === 'state'),
  };
}

export type BenchView = {
  club: { name: string; tax_year: number; state: string | null } | null;
  typed: boolean;
  hasOwn990: boolean;
  ownLink: { url: string; exact: boolean } | null;
  filters: Required<BenchFilters>;
  typeOptions: { key: string; label: string; count: number }[];
  myRegion: string | null;
  clubState: string | null;
  minYear: number | null;
  statesLabel: string | null;
  stats: PeerStat[];
  peers: PeerRef[];
  unique: number;
  universe: number;
  excluded: { self: number; old: number; type: number; area: number; size: number };
  suppressed: boolean;
  years: [string, number][];
  exactLinks: number;
  counts: UniverseCounts;
  trend: { tax_year: number; revenue: number | null; expenses: number | null; salaries: number | null; mortgage: number | null; net_assets: number | null }[];
  recentOptions: { value: string; label: string }[];
  minCohort: number;
};

export function benchmarkView(rows: BenchRow[], org: { name: string; state: string | null; ein: string | null; settings?: Record<string, any> | null }, input: { filters?: BenchFilters; figures?: Figures | null }, now = new Date()): BenchView {
  const f = input.filters ?? {};
  const mine = rows.filter((r) => r.ein === org.ein?.replace(/\D/g, '')).sort((a, b) => b.tax_year - a.tax_year);
  const fig = input.figures ?? {};
  const typed = !mine.length && figureNum(fig.rev) ? ({ ein: 'typed', tax_year: now.getFullYear() - 1, name: org.name, state: org.state ?? null, club_type: null, revenue: figureNum(fig.rev), expenses: figureNum(fig.exp), assets: figureNum(fig.assets), liabilities: figureNum(fig.liab), net_assets: null, program_revenue: null, investment_income: null, salaries: figureNum(fig.pay), payroll_tax: 0, mortgage: figureNum(fig.debt) } as BenchRow) : null;
  const club = mine[0] ?? typed;
  // Default peer group: the club's own type as set up (a swim & tennis club compares with swim, tennis &
  // recreation clubs, not tennis-only), else its 990 classification, else its name.
  const setType = org.settings?.club_type as string | undefined;
  const type = f.type ?? (setType && BENCH_TYPES[setType] ? setType : null) ?? mine[0]?.club_type ?? classifyClub(org.name);
  const recent = f.recent ?? String(RECENT_YEARS);
  const minYear = recent === 'all' ? null : recentFrom(Number(recent) || RECENT_YEARS, now);
  const band = f.band ?? 'third';
  const clubState = club?.state ?? org.state ?? null;
  const myRegion = regionOf(clubState);
  const area = f.area ?? 'all';
  const states = area === 'state' && clubState ? [clubState] : area === 'region' && myRegion ? REGIONS[myRegion] : null;
  const rb = BANDS[band] && club?.revenue ? ([club.revenue * BANDS[band]![0], club.revenue * BANDS[band]![1]] as [number, number]) : null;
  const r = peerStats(rows, club, { type: type === 'all' ? null : type, revenueBand: rb, states, minYear });
  // Every count on this page comes from one population: each club's latest filing that reports revenue.
  const counts = universeCounts(rows);
  const typeCount = (t: string) => (t === 'all' ? counts.usable : counts.byType[t] ?? 0);
  return {
    club: club ? { name: club.name, tax_year: club.tax_year, state: club.state } : null,
    typed: !!typed && !mine.length,
    hasOwn990: mine.length > 0,
    ownLink: club && !typed ? returnLink(club) : null,
    filters: { type, band, recent, area },
    typeOptions: Object.entries(BENCH_TYPES).filter(([k]) => typeCount(k) > 0 || k === type).map(([k, l]) => ({ key: k, label: l, count: typeCount(k) })),
    myRegion, clubState, minYear,
    statesLabel: states ? (area === 'state' ? states[0] : `the ${myRegion}`) : null,
    stats: r.stats, peers: r.peers, unique: r.unique, universe: r.universe, excluded: r.excluded, suppressed: r.suppressed,
    years: Object.entries(r.years).sort(([a], [b]) => Number(a) - Number(b)).map(([y, n]) => [y, n as number]),
    exactLinks: r.peers.filter((p) => p.exact).length,
    counts,
    trend: mine.map((m) => ({ tax_year: m.tax_year, revenue: m.revenue, expenses: m.expenses, salaries: m.salaries, mortgage: m.mortgage, net_assets: m.net_assets })),
    recentOptions: [{ value: '3', label: `Latest return ${recentFrom(3, now)} or later` }, { value: '5', label: `Latest return ${recentFrom(5, now)} or later` }, { value: 'all', label: 'Any year on file' }],
    minCohort: MIN_COHORT,
  };
}

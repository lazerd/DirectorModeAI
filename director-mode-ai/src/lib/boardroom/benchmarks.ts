/**
 * Peer benchmarks from public IRS Form 990 data (ProPublica Nonprofit Explorer), for
 * 501(c)(7) social clubs. Only historical, filed years; a peer group under MIN_COHORT clubs
 * is never shown, and no club's figures are shown to another club by name (peers are listed
 * by name only, with a link to their public filing).
 *
 * One data source for every count: peerUniverse() (each club's latest filing that reports
 * revenue). The header count, the type counts in the picker and the peer group all come from it.
 *
 * What a 990 can't tell us (membership count, departmental results, reserve adequacy) is said
 * on the page rather than estimated.
 */

export const MIN_COHORT = 15;

export type BenchRow = { ein: string; tax_year: number; name: string; state: string | null; club_type: string | null; revenue: number | null; expenses: number | null; assets: number | null; liabilities: number | null; net_assets: number | null; program_revenue: number | null; investment_income: number | null; salaries: number | null; payroll_tax: number | null; mortgage: number | null; filing_url?: string | null };

export const TYPE_LABEL: Record<string, string> = { swim_tennis: 'Swim, tennis & recreation clubs', tennis: 'Tennis & racquet clubs', golf_country: 'Golf & country clubs', yacht: 'Yacht clubs', athletic: 'Athletic & city clubs', other: 'Other social clubs' };

export function classifyClub(name: string): string {
  const n = name.toLowerCase();
  if (/\bnud(e|ist)|naturist/.test(n)) return 'other'; // "recreation" in a naturist club's name isn't a swim club
  if (/yacht|sailing|boat|marina/.test(n)) return 'yacht';
  if (/golf|country club|\bcc\b|links/.test(n)) return 'golf_country';
  if (/swim|aquatic|pool/.test(n) && /tennis|racquet/.test(n)) return 'swim_tennis';
  if (/swim|aquatic|pool|recreation|rec assn|recreational/.test(n)) return 'swim_tennis';
  if (/tennis|racquet|pickleball/.test(n)) return 'tennis';
  if (/athletic|city club|university club/.test(n)) return 'athletic';
  return 'other';
}

/** ProPublica's page for a club, which lists each filing with the full return. */
export const filingUrl = (ein: string) => `https://projects.propublica.org/nonprofits/organizations/${ein.replace(/\D/g, '')}`;

/** The exact return a row was read from (ProPublica's copy of that filing) when we have it, else the club's page. */
export const returnLink = (r: Pick<BenchRow, 'ein' | 'filing_url'>) => ({ url: r.filing_url || filingUrl(r.ein), exact: !!r.filing_url });

/** Default recency: each club's latest return must be for one of the last 3 tax years. */
export const RECENT_YEARS = 3;
export const recentFrom = (years = RECENT_YEARS, now = new Date()) => now.getFullYear() - years;

type Ratio = {
  id: string; label: string; f: (r: BenchRow) => number | null; fmt: 'pct' | 'usd'; better: 'higher' | 'lower' | 'neither'; note: string;
  /** Exact numerator and denominator, by Form 990 line. */
  definition: string;
  /** Why a high or a low position can be the right one for a club. */
  context: string;
};

export const RATIOS: Ratio[] = [
  { id: 'revenue', label: 'Total revenue', f: (r) => r.revenue, fmt: 'usd', better: 'neither', note: 'Size, for context',
    definition: 'Form 990 Part I line 12, total revenue (includes dues, program fees, investment income and gains).',
    context: 'Size alone isn’t good or bad. A one-off gain on investments or a property sale can make a year look bigger than the club’s normal operations.' },
  { id: 'margin', label: 'Surplus after all expenses (incl. depreciation)', f: (r) => (r.revenue && r.expenses != null ? (r.revenue - r.expenses) / r.revenue : null), fmt: 'pct', better: 'higher', note: '990 expenses include depreciation, so this runs lower than an operating margin',
    definition: '(Part I line 12 total revenue − Part I line 18 total expenses) ÷ Part I line 12. Expenses include depreciation; capital spending is not an expense.',
    context: 'A low or negative surplus is normal for a club that depreciates a lot of recent capital work or budgets to break even. A high one can mean the club is funding reserves through dues, or had a one-off gain.' },
  { id: 'payroll', label: 'Salaries + payroll taxes ÷ revenue', f: (r) => (r.revenue && r.salaries != null ? (r.salaries + (r.payroll_tax ?? 0)) / r.revenue : null), fmt: 'pct', better: 'neither', note: 'Employees only: contractors and benefits are not included',
    definition: '(Part IX line 5 officer compensation + line 7 other salaries and wages + line 10 payroll taxes) ÷ Part I line 12 total revenue. Excludes line 6, lines 8–9 (pension and other employee benefits) and line 11 fees for services, which is where independent contractors are paid.',
    context: 'A club that pays its tennis pros or swim coaches as contractors shows lower payroll than an identical club that employs them, and a club that runs food service in-house shows more. High isn’t bad if the programs pay for themselves.' },
  { id: 'debt', label: 'Secured debt ÷ revenue', f: (r) => (r.revenue && r.mortgage != null ? r.mortgage / r.revenue : null), fmt: 'pct', better: 'lower', note: 'Mortgages and secured notes at year end',
    definition: 'Part X line 23, secured mortgages and notes payable to unrelated third parties, end of year ÷ Part I line 12 total revenue.',
    context: 'Debt can be a deliberate choice to build now rather than assess members; what matters is whether dues cover the payments. Zero debt can also mean deferred projects.' },
  { id: 'leverage', label: 'Liabilities ÷ assets', f: (r) => (r.assets && r.liabilities != null ? r.liabilities / r.assets : null), fmt: 'pct', better: 'lower', note: 'Book values; land is at cost',
    definition: 'Part X line 26 total liabilities ÷ Part X line 16 total assets, end of year, at book value.',
    context: 'Clubs that bought land decades ago carry it at cost, so their assets look small and leverage looks high; a newer club with the same debt looks safer than it is.' },
  { id: 'nonprogram', label: 'Revenue outside member programs', f: (r) => (r.revenue && r.program_revenue != null ? Math.max(0, r.revenue - r.program_revenue) / r.revenue : null), fmt: 'pct', better: 'neither', note: 'Includes investment income; relevant to the 501(c)(7) 35% guideline',
    definition: '(Part I line 12 total revenue − Part VIII line 2g total program service revenue) ÷ Part I line 12. Not the IRS test itself, which uses gross receipts and separates member from nonmember income.',
    context: 'Some clubs report dues on Part VIII line 1b (membership dues) rather than as program revenue, which makes this share look high without any outside income. Check the filing before reading anything into it.' },
];

export const DATA_NOTES = {
  source: 'IRS Form 990 data as published by ProPublica Nonprofit Explorer, for organizations the IRS lists as 501(c)(7) social clubs. Club type is assigned from the club’s name, so a few clubs may be in the wrong group.',
  latest: 'Each club counts once, using its most recent filing on file that reports revenue. Peers can be from different tax years; the years used are listed with each comparison.',
  amended: 'One return per club per tax year is kept, as ProPublica publishes it. If a club filed an amended return, Boardroom does not flag it separately, and the figures may be from either the original or the amended return: open the filing to check.',
  forms: 'Clubs that file the short Form 990-EZ or the 990-N postcard do not report every field. A club missing a figure is left out of that one comparison, so each comparison shows its own peer count.',
};

/** Census regions, so a Texas club can compare with the South rather than only Texas. */
export const REGIONS: Record<string, string[]> = {
  Northeast: ['CT', 'ME', 'MA', 'NH', 'RI', 'VT', 'NJ', 'NY', 'PA'],
  Midwest: ['IL', 'IN', 'MI', 'OH', 'WI', 'IA', 'KS', 'MN', 'MO', 'NE', 'ND', 'SD'],
  South: ['DE', 'DC', 'FL', 'GA', 'MD', 'NC', 'SC', 'VA', 'WV', 'AL', 'KY', 'MS', 'TN', 'AR', 'LA', 'OK', 'TX'],
  West: ['AZ', 'CO', 'ID', 'MT', 'NV', 'NM', 'UT', 'WY', 'AK', 'CA', 'HI', 'OR', 'WA'],
};
export const regionOf = (st?: string | null) => Object.entries(REGIONS).find(([, xs]) => !!st && xs.includes(st))?.[0] ?? null;

export function quantile(xs: number[], p: number): number {
  const a = [...xs].sort((x, y) => x - y);
  const i = (a.length - 1) * p;
  const lo = Math.floor(i), hi = Math.ceil(i);
  return a[lo] + (a[hi] - a[lo]) * (i - lo);
}

/** Latest filing per EIN. */
export function latestByEin(rows: BenchRow[]): BenchRow[] {
  const m = new Map<string, BenchRow>();
  for (const r of rows) { const x = m.get(r.ein); if (!x || r.tax_year > x.tax_year) m.set(r.ein, r); }
  return Array.from(m.values());
}

/** The one population every count and comparison is drawn from: each club's latest filing, if it reports revenue. */
export function peerUniverse(rows: BenchRow[]): BenchRow[] {
  return latestByEin(rows).filter((r) => (r.revenue ?? 0) > 0);
}

export type UniverseCounts = { clubsOnFile: number; filings: number; usable: number; byType: Record<string, number>; years: { min: number; max: number } | null };

/** Counts for the page header and the type picker, all from peerUniverse(). */
export function universeCounts(rows: BenchRow[]): UniverseCounts {
  const u = peerUniverse(rows);
  const byType: Record<string, number> = {};
  for (const r of u) byType[r.club_type ?? 'other'] = (byType[r.club_type ?? 'other'] ?? 0) + 1;
  const ys = u.map((r) => r.tax_year);
  return { clubsOnFile: new Set(rows.map((r) => r.ein)).size, filings: rows.length, usable: u.length, byType, years: ys.length ? { min: Math.min(...ys), max: Math.max(...ys) } : null };
}

export type PeerStat = { id: string; label: string; fmt: 'pct' | 'usd'; note: string; definition: string; context: string; better: string; n: number; missing: number; p25: number | null; median: number | null; p75: number | null; club: number | null; percentile: number | null };
export type PeerRef = { ein: string; name: string; state: string | null; tax_year: number; url: string; exact: boolean };

export function peerStats(rows: BenchRow[], club: BenchRow | null, opts: { type?: string | null; revenueBand?: [number, number] | null; states?: string[] | null; minYear?: number | null }) {
  const universe = peerUniverse(rows);
  const excluded = { self: 0, old: 0, type: 0, area: 0, size: 0 };
  let peers = universe.filter((r) => (r.ein === club?.ein ? (excluded.self++, false) : true));
  // A club whose latest return is older than the cutoff is left out, not compared on an old year.
  if (opts.minYear) peers = peers.filter((r) => (r.tax_year >= opts.minYear! ? true : (excluded.old++, false)));
  if (opts.type) peers = peers.filter((r) => (r.club_type === opts.type ? true : (excluded.type++, false)));
  if (opts.states?.length) peers = peers.filter((r) => (!!r.state && opts.states!.includes(r.state) ? true : (excluded.area++, false)));
  if (opts.revenueBand) peers = peers.filter((r) => (r.revenue! >= opts.revenueBand![0] && r.revenue! <= opts.revenueBand![1] ? true : (excluded.size++, false)));
  const suppressed = peers.length < MIN_COHORT;
  const years: Record<number, number> = {};
  for (const p of peers) years[p.tax_year] = (years[p.tax_year] ?? 0) + 1;
  const stats: PeerStat[] = RATIOS.map((k) => {
    const xs = peers.map(k.f).filter((x): x is number => x != null && Number.isFinite(x));
    const v = club ? k.f(club) : null;
    const ok = !suppressed && xs.length >= MIN_COHORT;
    return {
      id: k.id, label: k.label, fmt: k.fmt, note: k.note, definition: k.definition, context: k.context, better: k.better, n: xs.length, missing: peers.length - xs.length,
      p25: ok ? quantile(xs, 0.25) : null, median: ok ? quantile(xs, 0.5) : null, p75: ok ? quantile(xs, 0.75) : null,
      club: v, percentile: ok && v != null ? xs.filter((x) => x <= v).length / xs.length : null,
    };
  });
  const list: PeerRef[] = suppressed ? [] : peers.map((p) => ({ ein: p.ein, name: p.name, state: p.state, tax_year: p.tax_year, ...returnLink(p) })).sort((a, b) => a.name.localeCompare(b.name));
  return { n: peers.length, unique: new Set(peers.map((p) => p.ein)).size, universe: universe.length, excluded, years, suppressed, stats, peers: list };
}

/**
 * Peer benchmarks from public IRS Form 990 data (ProPublica Nonprofit Explorer), for
 * 501(c)(7) social clubs. Only historical, filed years; a peer group under MIN_COHORT clubs
 * is never shown, and no club's figures are shown to another club by name.
 *
 * What a 990 can't tell us (membership count, departmental results, reserve adequacy) is said
 * on the page rather than estimated.
 */

export const MIN_COHORT = 15;

export type BenchRow = { ein: string; tax_year: number; name: string; state: string | null; club_type: string | null; revenue: number | null; expenses: number | null; assets: number | null; liabilities: number | null; net_assets: number | null; program_revenue: number | null; investment_income: number | null; salaries: number | null; payroll_tax: number | null; mortgage: number | null };

export function classifyClub(name: string): string {
  const n = name.toLowerCase();
  if (/yacht|sailing|boat|marina/.test(n)) return 'yacht';
  if (/golf|country club|\bcc\b|links/.test(n)) return 'golf_country';
  if (/swim|aquatic|pool/.test(n) && /tennis|racquet/.test(n)) return 'swim_tennis';
  if (/swim|aquatic|pool|recreation|rec assn|recreational/.test(n)) return 'swim_tennis';
  if (/tennis|racquet|pickleball/.test(n)) return 'tennis';
  if (/athletic|city club|university club/.test(n)) return 'athletic';
  return 'other';
}

export const RATIOS: { id: string; label: string; f: (r: BenchRow) => number | null; fmt: 'pct' | 'usd'; better: 'higher' | 'lower' | 'neither'; note: string }[] = [
  { id: 'revenue', label: 'Total revenue', f: (r) => r.revenue, fmt: 'usd', better: 'neither', note: 'Size, for context' },
  { id: 'margin', label: 'Surplus after all expenses (incl. depreciation)', f: (r) => (r.revenue && r.expenses != null ? (r.revenue - r.expenses) / r.revenue : null), fmt: 'pct', better: 'higher', note: '990 expenses include depreciation, so this runs lower than an operating margin' },
  { id: 'payroll', label: 'Salaries + payroll taxes ÷ revenue', f: (r) => (r.revenue && r.salaries != null ? (r.salaries + (r.payroll_tax ?? 0)) / r.revenue : null), fmt: 'pct', better: 'neither', note: 'Benefits are not separated on the 990 summary' },
  { id: 'debt', label: 'Secured debt ÷ revenue', f: (r) => (r.revenue && r.mortgage != null ? r.mortgage / r.revenue : null), fmt: 'pct', better: 'lower', note: 'Mortgages and secured notes at year end' },
  { id: 'leverage', label: 'Liabilities ÷ assets', f: (r) => (r.assets && r.liabilities != null ? r.liabilities / r.assets : null), fmt: 'pct', better: 'lower', note: 'Book values; land is at cost' },
  { id: 'nonprogram', label: 'Revenue outside member programs', f: (r) => (r.revenue && r.program_revenue != null ? Math.max(0, r.revenue - r.program_revenue) / r.revenue : null), fmt: 'pct', better: 'neither', note: 'Includes investment income; relevant to the 501(c)(7) 35% guideline' },
];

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

export type PeerStat = { id: string; label: string; fmt: 'pct' | 'usd'; note: string; better: string; n: number; p25: number | null; median: number | null; p75: number | null; club: number | null; percentile: number | null };

export function peerStats(rows: BenchRow[], club: BenchRow | null, opts: { type?: string | null; revenueBand?: [number, number] | null; states?: string[] | null }) {
  let peers = latestByEin(rows).filter((r) => r.ein !== club?.ein && (r.revenue ?? 0) > 0);
  if (opts.type) peers = peers.filter((r) => r.club_type === opts.type);
  if (opts.states?.length) peers = peers.filter((r) => !!r.state && opts.states!.includes(r.state));
  if (opts.revenueBand) peers = peers.filter((r) => r.revenue! >= opts.revenueBand![0] && r.revenue! <= opts.revenueBand![1]);
  const suppressed = peers.length < MIN_COHORT;
  const stats: PeerStat[] = RATIOS.map((k) => {
    const xs = peers.map(k.f).filter((x): x is number => x != null && Number.isFinite(x));
    const v = club ? k.f(club) : null;
    const ok = !suppressed && xs.length >= MIN_COHORT;
    return {
      id: k.id, label: k.label, fmt: k.fmt, note: k.note, better: k.better, n: xs.length,
      p25: ok ? quantile(xs, 0.25) : null, median: ok ? quantile(xs, 0.5) : null, p75: ok ? quantile(xs, 0.75) : null,
      club: v, percentile: ok && v != null ? xs.filter((x) => x <= v).length / xs.length : null,
    };
  });
  return { n: peers.length, suppressed, stats };
}

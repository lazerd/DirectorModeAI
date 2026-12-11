import { redirect } from 'next/navigation';
import { getSession } from '@/lib/boardroom/access';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { MIN_COHORT, REGIONS, peerStats, regionOf, type BenchRow } from '@/lib/boardroom/benchmarks';
import { Card, Empty, PageHead } from '@/components/boardroom/kit';

export const dynamic = 'force-dynamic';

const BANDS: Record<string, [number, number] | null> = { all: null, half: [0.5, 2], third: [0.33, 3] };
const TYPES: Record<string, string> = { swim_tennis: 'Swim & tennis / recreation clubs', tennis: 'Tennis & racquet clubs', golf_country: 'Golf & country clubs', yacht: 'Yacht clubs', athletic: 'Athletic & city clubs', all: 'All 501(c)(7) clubs' };

const f = (fmt: string, v: number | null) => (v == null ? '—' : fmt === 'pct' ? `${(v * 100).toFixed(1)}%` : v >= 1e6 ? `$${(v / 1e6).toFixed(2)}M` : `$${Math.round(v / 1000)}k`);

export default async function Benchmarks({ searchParams }: { searchParams: { type?: string; band?: string; area?: string; rev?: string; pay?: string; debt?: string; assets?: string; liab?: string } }) {
  const s = await getSession();
  if (!s) return null;
  if (!s.can.finance) redirect('/boardroom/app');
  const db = getSupabaseAdmin();
  const rows: BenchRow[] = [];
  for (let from = 0; ; from += 1000) {
    const { data } = await db.from('br_benchmarks').select('*').order('ein').order('tax_year').range(from, from + 999);
    rows.push(...((data ?? []) as any));
    if (!data || data.length < 1000) break;
  }
  const mine = rows.filter((r) => r.ein === s.org.ein?.replace(/\D/g, '')).sort((a, b) => b.tax_year - a.tax_year);
  // Clubs with no public 990 (taxable clubs, or a 990-N) type in a few year-end figures instead. Nothing is saved.
  const num = (v?: string) => { const n = Number(String(v ?? '').replace(/[$,\s]/g, '')); return Number.isFinite(n) && n > 0 ? Math.round(n) : null; };
  const typed = !mine.length && num(searchParams.rev) ? ({ ein: 'typed', tax_year: new Date().getFullYear() - 1, name: s.org.name, state: s.org.state ?? null, club_type: null, revenue: num(searchParams.rev), expenses: null, assets: num(searchParams.assets), liabilities: num(searchParams.liab), net_assets: null, program_revenue: null, investment_income: null, salaries: num(searchParams.pay), payroll_tax: 0, mortgage: num(searchParams.debt) } as BenchRow) : null;
  const club = mine[0] ?? typed;
  const guess = /golf|country/i.test(s.org.name) ? 'golf_country' : /yacht/i.test(s.org.name) ? 'yacht' : /tennis|racquet/i.test(s.org.name) ? 'tennis' : 'swim_tennis';
  const type = searchParams.type ?? mine[0]?.club_type ?? guess;
  const band = searchParams.band ?? 'third';
  const myRegion = regionOf(club?.state ?? s.org.state);
  const area = searchParams.area ?? 'all';
  const states = area === 'state' && (club?.state ?? s.org.state) ? [club?.state ?? s.org.state!] : area === 'region' && myRegion ? REGIONS[myRegion] : null;
  const rb = BANDS[band] && club?.revenue ? ([club.revenue * BANDS[band]![0], club.revenue * BANDS[band]![1]] as [number, number]) : null;
  const r = peerStats(rows, club, { type: type === 'all' ? null : type, revenueBand: rb, states });
  const typeCount = (t: string) => new Set(rows.filter((x) => x.club_type === t).map((x) => x.ein)).size;
  const totalOrgs = new Set(rows.map((x) => x.ein)).size;

  return (
    <div className="space-y-6">
      <PageHead eyebrow="Benchmarks" title="How you compare to peer clubs" />
      <p className="max-w-3xl text-sm text-[#5C5A55]">Built from public IRS Form 990 filings of {totalOrgs.toLocaleString()} tax-exempt social clubs (501(c)(7)). Peer groups smaller than {MIN_COHORT} clubs are never shown. These are year-end tax-return figures: good for size, payroll, debt and leverage; your Treasurer’s Brief is the place for operating detail.</p>
      {!mine.length && (
        <Card title={typed ? 'Your figures (not saved)' : 'No public 990 for this club'}>
          <p className="mb-3 text-sm text-[#5C5A55]">{s.org.ein ? `We couldn’t find a Form 990 for EIN ${s.org.ein}.` : 'This club has no EIN on file, or files as a taxable club, so there’s no public 990 to read.'} Type last year’s figures from your audited statements to see where the club sits. Only revenue is required; nothing you type is stored.</p>
          <form className="grid gap-2 sm:grid-cols-6">
            <input type="hidden" name="type" value={type} /><input type="hidden" name="band" value={band} /><input type="hidden" name="area" value={area} />
            {([['rev', 'Total revenue'], ['pay', 'Salaries + payroll tax'], ['debt', 'Secured debt'], ['assets', 'Total assets'], ['liab', 'Total liabilities']] as const).map(([k, l]) => (
              <label key={k} className="text-xs text-[#6B675F]">{l}<input name={k} defaultValue={(searchParams as any)[k] ?? ''} inputMode="numeric" placeholder="$" className="mt-1 w-full rounded-lg border border-[#D9D1C2] bg-white px-2 py-1.5 text-sm" /></label>
            ))}
            <button className="self-end rounded-lg bg-[#0B1B2B] px-4 py-2 text-sm font-semibold text-white">Compare</button>
          </form>
        </Card>
      )}
      {!club ? <Empty>Enter the club’s revenue above to see the peer comparison.</Empty> : (
        <>
          <form className="flex flex-wrap gap-2">
            <select name="type" defaultValue={type} className="rounded-lg border border-[#D9D1C2] bg-white px-3 py-2 text-sm">{Object.entries(TYPES).map(([k, l]) => <option key={k} value={k}>{l}{k !== 'all' ? ` (${typeCount(k).toLocaleString()})` : ''}</option>)}</select>
            <select name="band" defaultValue={band} className="rounded-lg border border-[#D9D1C2] bg-white px-3 py-2 text-sm"><option value="half">Revenue ½× to 2× ours</option><option value="third">Revenue ⅓× to 3× ours</option><option value="all">Any size</option></select>
            <select name="area" defaultValue={area} className="rounded-lg border border-[#D9D1C2] bg-white px-3 py-2 text-sm"><option value="all">Nationwide</option>{myRegion && <option value="region">{myRegion} only</option>}{(club?.state ?? s.org.state) && <option value="state">{club?.state ?? s.org.state} only</option>}</select>
            {typed && (['rev', 'pay', 'debt', 'assets', 'liab'] as const).map((k) => (searchParams as any)[k] ? <input key={k} type="hidden" name={k} value={(searchParams as any)[k]} /> : null)}
            <button className="rounded-lg bg-[#0B1B2B] px-4 py-2 text-sm font-semibold text-white">Compare</button>
          </form>
          <p className="text-sm"><b>{club.name}</b>, {typed ? 'figures you entered' : `tax year ${club.tax_year}`} · compared against <b>{r.n}</b> peer clubs{states ? ` in ${area === 'state' ? states[0] : `the ${myRegion}`}` : ''}</p>
          {r.suppressed ? <Empty>Fewer than {MIN_COHORT} clubs match these filters, so the comparison is hidden. Widen the peer group.</Empty> : (
            <Card title="Peer comparison">
              <div className="space-y-6">
                {r.stats.map((x) => {
                  const lo = Math.min(x.p25 ?? 0, x.club ?? Infinity), hi = Math.max(x.p75 ?? 0, x.club ?? -Infinity);
                  const pad = (hi - lo) * 0.25 || 1; const a = lo - pad, b = hi + pad;
                  const pos = (v: number) => `${((v - a) / (b - a)) * 100}%`;
                  return (
                    <div key={x.id}>
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <p className="font-semibold">{x.label}</p>
                        <p className="text-sm"><span className="font-br-serif text-lg font-semibold">{f(x.fmt, x.club)}</span>{x.percentile != null && <span className="ml-2 text-xs text-[#7A766C]">higher than {Math.round(x.percentile * 100)}% of peers</span>}</p>
                      </div>
                      {x.median != null && (
                        <div className="relative mt-2 h-8">
                          <div className="absolute top-3.5 h-1 w-full rounded bg-[#EFE9DE]" />
                          <div className="absolute top-2 h-4 rounded bg-[#D9CBB0]" style={{ left: pos(x.p25!), width: `calc(${pos(x.p75!)} - ${pos(x.p25!)})` }} />
                          <div className="absolute top-1 h-6 w-0.5 bg-[#7A5C2E]" style={{ left: pos(x.median) }} />
                          {x.club != null && <div className="absolute top-1.5 h-5 w-5 -translate-x-1/2 rounded-full border-2 border-white bg-[#0B1B2B] shadow" style={{ left: pos(x.club) }} />}
                        </div>
                      )}
                      <p className="text-xs text-[#7A766C]">Middle half of peers {f(x.fmt, x.p25)} to {f(x.fmt, x.p75)} · median {f(x.fmt, x.median)} · {x.note}</p>
                    </div>
                  );
                })}
              </div>
              <p className="mt-6 text-xs text-[#7A766C]">● your club · ▮ peer median · shaded band = middle 50% of peers. “Better” depends on strategy: a club with higher payroll may simply run more programs in-house.</p>
            </Card>
          )}
          {mine.length > 1 && (
            <Card title="Your own trend (from your 990s)">
              <table className="w-full text-sm">
                <thead className="text-left text-xs uppercase tracking-wide text-[#7A766C]"><tr><th className="py-1">Year</th><th>Revenue</th><th>Expenses</th><th>Surplus</th><th>Salaries</th><th>Secured debt</th><th>Net assets</th></tr></thead>
                <tbody>{mine.map((m) => <tr key={m.tax_year} className="border-t border-[#F3EFE7] tabular-nums"><td className="py-1.5">{m.tax_year}</td><td>{f('usd', m.revenue)}</td><td>{f('usd', m.expenses)}</td><td className={(m.revenue ?? 0) - (m.expenses ?? 0) < 0 ? 'text-[#A24936]' : ''}>{f('usd', (m.revenue ?? 0) - (m.expenses ?? 0))}</td><td>{f('usd', m.salaries)}</td><td>{f('usd', m.mortgage)}</td><td>{f('usd', m.net_assets)}</td></tr>)}</tbody>
              </table>
            </Card>
          )}
        </>
      )}
    </div>
  );
}

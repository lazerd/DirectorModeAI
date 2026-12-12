import { redirect } from 'next/navigation';
import { getSession } from '@/lib/boardroom/access';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { DATA_NOTES, MIN_COHORT, REGIONS, RECENT_YEARS, classifyClub, peerStats, recentFrom, regionOf, returnLink, universeCounts, type BenchRow } from '@/lib/boardroom/benchmarks';
import { Card, Empty, PageHead } from '@/components/boardroom/kit';

export const dynamic = 'force-dynamic';

const BANDS: Record<string, [number, number] | null> = { all: null, half: [0.5, 2], third: [0.33, 3] };
const TYPES: Record<string, string> = { swim_tennis: 'Swim, tennis & recreation clubs', tennis: 'Tennis & racquet clubs', golf_country: 'Golf & country clubs', yacht: 'Yacht clubs', athletic: 'Athletic & city clubs', other: 'Other social clubs', all: 'All 501(c)(7) clubs' };

const f = (fmt: string, v: number | null) => (v == null ? '—' : fmt === 'pct' ? `${(v * 100).toFixed(1)}%` : v >= 1e6 ? `$${(v / 1e6).toFixed(2)}M` : `$${Math.round(v / 1000)}k`);

export default async function Benchmarks({ searchParams: sp }: { searchParams: { type?: string; band?: string; area?: string; recent?: string; rev?: string; exp?: string; pay?: string; debt?: string; assets?: string; liab?: string } }) {
  const s = await getSession();
  if (!s) return null;
  if (!s.can.finance) redirect('/boardroom/app');
  // The demo club is fictional and has no 990: show its sample year-end figures as if typed in.
  const searchParams = (s.org.is_demo && !sp.rev ? { ...(s.org.settings?.demo_benchmarks ?? {}), ...sp } : sp) as typeof sp;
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
  const typed = !mine.length && num(searchParams.rev) ? ({ ein: 'typed', tax_year: new Date().getFullYear() - 1, name: s.org.name, state: s.org.state ?? null, club_type: null, revenue: num(searchParams.rev), expenses: num(searchParams.exp), assets: num(searchParams.assets), liabilities: num(searchParams.liab), net_assets: null, program_revenue: null, investment_income: null, salaries: num(searchParams.pay), payroll_tax: 0, mortgage: num(searchParams.debt) } as BenchRow) : null;
  const club = mine[0] ?? typed;
  // Default peer group: the club's own type as set up (a swim & tennis club compares with swim, tennis &
  // recreation clubs, not tennis-only), else its 990 classification, else its name.
  const setType = (s.org.settings as any)?.club_type as string | undefined;
  const type = searchParams.type ?? (setType && TYPES[setType] ? setType : null) ?? mine[0]?.club_type ?? classifyClub(s.org.name);
  const recent = searchParams.recent ?? String(RECENT_YEARS);
  const minYear = recent === 'all' ? null : recentFrom(Number(recent) || RECENT_YEARS);
  const band = searchParams.band ?? 'third';
  const myRegion = regionOf(club?.state ?? s.org.state);
  const area = searchParams.area ?? 'all';
  const states = area === 'state' && (club?.state ?? s.org.state) ? [club?.state ?? s.org.state!] : area === 'region' && myRegion ? REGIONS[myRegion] : null;
  const rb = BANDS[band] && club?.revenue ? ([club.revenue * BANDS[band]![0], club.revenue * BANDS[band]![1]] as [number, number]) : null;
  const r = peerStats(rows, club, { type: type === 'all' ? null : type, revenueBand: rb, states, minYear });
  const exactLinks = r.peers.filter((p) => p.exact).length;
  const ownLink = club && !typed ? returnLink(club) : null;
  // Every count on this page comes from one population: each club's latest filing that reports revenue.
  const counts = universeCounts(rows);
  const typeCount = (t: string) => (t === 'all' ? counts.usable : counts.byType[t] ?? 0);
  const yearList = Object.entries(r.years).sort(([a], [b]) => Number(a) - Number(b));

  return (
    <div className="space-y-6">
      <PageHead eyebrow="Benchmarks" title="How you compare to peer clubs" />
      <p className="max-w-3xl text-base text-[#55534E]">Built from public IRS Form 990 filings of {counts.usable.toLocaleString()} tax-exempt social clubs (501(c)(7)), each counted once from its latest return that reports revenue{counts.years ? `, tax years ${counts.years.min}–${counts.years.max}` : ''}. By default a peer counts only if its latest return is for tax year {recentFrom()} or later. Peer groups smaller than {MIN_COHORT} clubs are never shown. These are year-end tax-return figures: good for size, payroll, debt and leverage; your Treasurer’s Brief is the place for operating detail.</p>
      {!mine.length && (
        <Card title={typed ? 'Your figures (not saved)' : 'No public 990 for this club'}>
          <p className="mb-3 text-sm text-[#5C5A55]">{s.org.ein ? `We couldn’t find a Form 990 for EIN ${s.org.ein}.` : 'This club has no EIN on file, or files as a taxable club, so there’s no public 990 to read.'} Type last year’s figures from your audited statements to see where the club sits. Only revenue is required; add total expenses (including depreciation, as a 990 reports them) to get the surplus comparison. Nothing you type is stored.</p>
          <form className="grid gap-x-3 gap-y-3 sm:grid-cols-3 lg:grid-cols-6">
            <input type="hidden" name="type" value={type} /><input type="hidden" name="band" value={band} /><input type="hidden" name="area" value={area} /><input type="hidden" name="recent" value={recent} />
            {([['rev', 'Total revenue'], ['exp', 'Total expenses (incl. depreciation)'], ['pay', 'Salaries + payroll tax'], ['debt', 'Secured debt'], ['assets', 'Total assets'], ['liab', 'Total liabilities']] as const).map(([k, l]) => (
              // Labels that wrap to two lines push nothing out of line: the label text takes the free space and every input sits on the same baseline.
              <label key={k} className="flex h-full flex-col text-[13px] leading-snug text-[#6B675F]"><span className="flex flex-1 items-end pb-1">{l}</span><input name={k} defaultValue={(searchParams as any)[k] ?? ''} inputMode="numeric" placeholder="$" className="min-h-[44px] w-full rounded-lg border border-[#D9D1C2] bg-white px-2 py-1.5 text-base tabular-nums" /></label>
            ))}
            <div className="sm:col-span-3 lg:col-span-6"><button className="inline-flex min-h-[44px] items-center rounded-lg bg-[#0B1B2B] px-4 text-[15px] font-semibold text-white hover:bg-[#1A2F45]">Compare my figures</button></div>
          </form>
        </Card>
      )}
      {!club ? <Empty>Enter the club’s revenue above to see the peer comparison.</Empty> : (
        <>
          <form className="flex flex-wrap gap-2">
            <select name="type" defaultValue={type} className="rounded-lg border border-[#D9D1C2] bg-white px-3 py-2 text-sm">{Object.entries(TYPES).filter(([k]) => typeCount(k) > 0 || k === type).map(([k, l]) => <option key={k} value={k}>{l} ({typeCount(k).toLocaleString()})</option>)}</select>
            <select name="band" defaultValue={band} className="rounded-lg border border-[#D9D1C2] bg-white px-3 py-2 text-sm"><option value="half">Revenue ½× to 2× ours</option><option value="third">Revenue ⅓× to 3× ours</option><option value="all">Any size</option></select>
            <select name="recent" defaultValue={recent} className="rounded-lg border border-[#D9D1C2] bg-white px-3 py-2 text-sm"><option value="3">Latest return {recentFrom(3)} or later</option><option value="5">Latest return {recentFrom(5)} or later</option><option value="all">Any year on file</option></select>
            <select name="area" defaultValue={area} className="rounded-lg border border-[#D9D1C2] bg-white px-3 py-2 text-sm"><option value="all">Nationwide</option>{myRegion && <option value="region">{myRegion} only</option>}{(club?.state ?? s.org.state) && <option value="state">{club?.state ?? s.org.state} only</option>}</select>
            {typed && (['rev', 'exp', 'pay', 'debt', 'assets', 'liab'] as const).map((k) => (searchParams as any)[k] ? <input key={k} type="hidden" name={k} value={(searchParams as any)[k]} /> : null)}
            <button className="inline-flex min-h-[44px] items-center rounded-lg border border-[#0B1B2B] bg-white px-4 text-[15px] font-semibold text-[#0B1B2B] hover:bg-[#F3EFE7]">Update peer group</button>
          </form>
          <div className="space-y-1 text-sm">
            <p><b>{club.name}</b>, {typed ? 'figures you entered' : <>tax year {club.tax_year} (<a className="underline" href={ownLink!.url} target="_blank" rel="noreferrer">{ownLink!.exact ? 'the return used' : 'filings'}</a>)</>} · compared against <b>{r.unique}</b> unique peer clubs{states ? ` in ${area === 'state' ? states[0] : `the ${myRegion}`}` : ''}</p>
            <p className="text-[13px] text-[#6B675F]">How the {r.unique} were chosen: {r.universe.toLocaleString()} clubs with a usable return{r.excluded.self ? `, less this club` : ''}{r.excluded.old ? `, less ${r.excluded.old.toLocaleString()} whose latest return is older than ${minYear}` : ''}{r.excluded.type ? `, less ${r.excluded.type.toLocaleString()} of other club types` : ''}{r.excluded.area ? `, less ${r.excluded.area.toLocaleString()} outside the area` : ''}{r.excluded.size ? `, less ${r.excluded.size.toLocaleString()} outside the revenue range` : ''}. Tax years used: {yearList.map(([y, n]) => `${y} (${n})`).join(', ') || 'none'}.</p>
          </div>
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
                        <p className="text-sm"><span className="font-br-serif text-lg font-semibold">{f(x.fmt, x.club)}</span>{x.percentile != null && <span className="ml-2 text-[13px] text-[#6B675F]">at or above {Math.round(x.percentile * 100)}% of peers</span>}</p>
                      </div>
                      {x.median != null && (
                        <div className="relative mt-2 h-8">
                          <div className="absolute top-3.5 h-1 w-full rounded bg-[#EFE9DE]" />
                          <div className="absolute top-2 h-4 rounded bg-[#D9CBB0]" style={{ left: pos(x.p25!), width: `calc(${pos(x.p75!)} - ${pos(x.p25!)})` }} />
                          <div className="absolute top-1 h-6 w-0.5 bg-[#7A5C2E]" style={{ left: pos(x.median) }} />
                          {x.club != null && <div className="absolute top-1.5 h-5 w-5 -translate-x-1/2 rounded-full border-2 border-white bg-[#0B1B2B] shadow" style={{ left: pos(x.club) }} />}
                        </div>
                      )}
                      <p className="text-[13px] text-[#6B675F]">Middle half of peers {f(x.fmt, x.p25)} to {f(x.fmt, x.p75)} · median {f(x.fmt, x.median)} · {x.n} clubs{x.missing ? ` (${x.missing} left out: figure not reported)` : ''} · {x.note}</p>
                      <p className="mt-1 text-[13px] text-[#5C5A55]"><span className="font-semibold">How it’s calculated:</span> {x.definition}</p>
                      <p className="mt-0.5 text-[13px] text-[#5C5A55]"><span className="font-semibold">Reading it:</span> {x.context}</p>
                    </div>
                  );
                })}
              </div>
              <p className="mt-6 text-[13px] text-[#6B675F]">● your club · ▮ peer median · shaded band = middle 50% of peers. A percentile is a position, not a grade: “better” depends on what the club has chosen to do.</p>
              <details className="mt-4 text-[13px]">
                <summary className="cursor-pointer font-semibold text-[#7A5C2E]">The {r.peers.length} peer clubs, with links to their filings</summary>
                <p className="mt-1 text-[#6B675F]">Names and filings are public. Their figures aren’t shown here one by one; open a filing to see it. {exactLinks === r.peers.length ? 'Each link opens the exact return used in this comparison.' : `${exactLinks} of ${r.peers.length} links open the exact return used; for the rest ProPublica has no copy of that return on file, so the link opens the club’s ProPublica page, which lists each year’s return.`}</p>
                <ul className="mt-2 grid gap-x-4 gap-y-0.5 sm:grid-cols-2">{r.peers.map((p) => <li key={p.ein}><a className="underline" href={p.url} target="_blank" rel="noreferrer">{p.name}</a> <span className="text-[#6B675F]">{p.state ?? ''} · tax year {p.tax_year}{p.exact ? ' · return' : ' · club page'}</span></li>)}</ul>
              </details>
            </Card>
          )}
          {mine.length > 1 && (
            <Card title="Your own trend (from your 990s)">
              <table className="w-full text-sm">
                <thead className="text-left text-[13px] text-[#6B675F]"><tr><th className="py-1">Year</th><th>Revenue</th><th>Expenses</th><th>Surplus</th><th>Salaries</th><th>Secured debt</th><th>Net assets</th></tr></thead>
                <tbody>{mine.map((m) => <tr key={m.tax_year} className="border-t border-[#F3EFE7] tabular-nums"><td className="py-1.5">{m.tax_year}</td><td>{f('usd', m.revenue)}</td><td>{f('usd', m.expenses)}</td><td className={(m.revenue ?? 0) - (m.expenses ?? 0) < 0 ? 'text-[#A24936]' : ''}>{f('usd', (m.revenue ?? 0) - (m.expenses ?? 0))}</td><td>{f('usd', m.salaries)}</td><td>{f('usd', m.mortgage)}</td><td>{f('usd', m.net_assets)}</td></tr>)}</tbody>
              </table>
            </Card>
          )}
        </>
      )}
      <Card title="About this data">
        <ul className="list-disc space-y-1 pl-5 text-[13px] text-[#5C5A55]">
          <li>{DATA_NOTES.source}</li>
          <li>{DATA_NOTES.latest} On file: {counts.filings.toLocaleString()} filings from {counts.clubsOnFile.toLocaleString()} clubs; {counts.usable.toLocaleString()} have a latest return with revenue.</li>
          <li>{DATA_NOTES.amended}</li>
          <li>{DATA_NOTES.forms}</li>
          <li>Public tax returns are kept separate from your own figures: the Treasurer’s Brief uses your club’s statements, this page uses filed returns.</li>
        </ul>
      </Card>
    </div>
  );
}

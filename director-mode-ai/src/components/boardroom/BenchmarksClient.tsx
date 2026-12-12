'use client';

import { useState } from 'react';
import { Card, Empty } from './kit';
import { ErrorLine } from './ui';
import { FIGURE_FIELDS, type BenchFilters, type BenchView, type Figures } from '@/lib/boardroom/benchmarksView';

/**
 * Benchmarks (review 9). Typed figures and the peer filters live in this component's state only: no query
 * string, no router push, nothing in the address bar or browser history, so a copied link carries no figures.
 * Each recompute is a POST to /api/boardroom/benchmarks, which neither stores nor logs them.
 */

const fmt = (kind: string, v: number | null) => (v == null ? '—' : kind === 'pct' ? `${(v * 100).toFixed(1)}%` : v >= 1e6 ? `$${(v / 1e6).toFixed(2)}M` : `$${Math.round(v / 1000)}k`);
const selectCls = 'min-h-[44px] rounded-lg border border-[#D9D1C2] bg-white px-3 py-2 text-sm';

export default function BenchmarksClient({ initial, initialFigures, noFilingText }: { initial: BenchView; initialFigures: Figures; noFilingText: string }) {
  const [view, setView] = useState(initial);
  const [figures, setFigures] = useState<Figures>(initialFigures);
  const [filters, setFilters] = useState<Required<BenchFilters>>(initial.filters);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function recompute(next: { figures?: Figures; filters?: Required<BenchFilters> }) {
    setBusy(true); setErr(null);
    try {
      const r = await fetch('/api/boardroom/benchmarks', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ filters: next.filters ?? filters, figures: view.hasOwn990 ? null : next.figures ?? figures }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || 'Something went wrong.');
      setView(j as BenchView);
      setFilters((j as BenchView).filters);
    } catch (e: any) { setErr(e.message); }
    finally { setBusy(false); }
  }

  const v = view;
  return (
    <div className="space-y-6">
      {!v.hasOwn990 && (
        <Card title={v.typed ? 'Your figures (not saved)' : 'No public 990 for this club'}>
          <p className="mb-3 text-sm text-[#5C5A55]">{noFilingText} Type last year’s figures from your audited statements to see where the club sits. Only revenue is required; add total expenses (including depreciation, as a 990 reports them) to get the surplus comparison. Nothing you type is stored or added to the page address.</p>
          <form onSubmit={(e) => { e.preventDefault(); recompute({ figures }); }} autoComplete="off" className="grid gap-x-3 gap-y-3 sm:grid-cols-3 lg:grid-cols-6">
            {FIGURE_FIELDS.map(([k, l]) => (
              // Labels that wrap to two lines push nothing out of line: the label text takes the free space and every input sits on the same baseline.
              <label key={k} className="flex h-full flex-col text-[13px] leading-snug text-[#6B675F]"><span className="flex flex-1 items-end pb-1">{l}</span><input value={figures[k] ?? ''} onChange={(e) => setFigures({ ...figures, [k]: e.target.value })} inputMode="numeric" autoComplete="off" placeholder="$" className="min-h-[44px] w-full rounded-lg border border-[#D9D1C2] bg-white px-2 py-1.5 text-base tabular-nums" /></label>
            ))}
            <div className="sm:col-span-3 lg:col-span-6"><button disabled={busy} className="inline-flex min-h-[44px] items-center rounded-lg bg-[#0B1B2B] px-4 text-[15px] font-semibold text-white hover:bg-[#1A2F45] disabled:opacity-60">{busy ? 'Comparing…' : 'Compare my figures'}</button></div>
          </form>
        </Card>
      )}
      <ErrorLine error={err} />
      {!v.club ? <Empty>Enter the club’s revenue above to see the peer comparison.</Empty> : (
        <>
          <form onSubmit={(e) => { e.preventDefault(); recompute({ filters }); }} className="flex flex-wrap items-end gap-3" aria-label="Peer group">
            <label className="flex flex-col text-[13px] text-[#6B675F]"><span className="pb-1">Club type</span>
              <select value={filters.type} onChange={(e) => setFilters({ ...filters, type: e.target.value })} className={selectCls}>{v.typeOptions.map((o) => <option key={o.key} value={o.key}>{o.label} ({o.count.toLocaleString()})</option>)}</select>
            </label>
            <label className="flex flex-col text-[13px] text-[#6B675F]"><span className="pb-1">Revenue range</span>
              <select value={filters.band} onChange={(e) => setFilters({ ...filters, band: e.target.value })} className={selectCls}><option value="half">Revenue ½× to 2× ours</option><option value="third">Revenue ⅓× to 3× ours</option><option value="all">Any size</option></select>
            </label>
            <label className="flex flex-col text-[13px] text-[#6B675F]"><span className="pb-1">Latest return</span>
              <select value={filters.recent} onChange={(e) => setFilters({ ...filters, recent: e.target.value })} className={selectCls}>{v.recentOptions.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select>
            </label>
            <label className="flex flex-col text-[13px] text-[#6B675F]"><span className="pb-1">Area</span>
              <select value={filters.area} onChange={(e) => setFilters({ ...filters, area: e.target.value })} className={selectCls}><option value="all">Nationwide</option>{v.myRegion && <option value="region">{v.myRegion} only</option>}{v.clubState && <option value="state">{v.clubState} only</option>}</select>
            </label>
            <button disabled={busy} className="inline-flex min-h-[44px] items-center rounded-lg border border-[#0B1B2B] bg-white px-4 text-[15px] font-semibold text-[#0B1B2B] hover:bg-[#F3EFE7] disabled:opacity-60">{busy ? 'Updating…' : 'Update peer group'}</button>
          </form>
          <div className="space-y-1 text-sm" aria-live="polite">
            <p><b>{v.club.name}</b>, {v.typed ? 'figures you entered' : <>tax year {v.club.tax_year}{v.ownLink && <> (<a className="underline" href={v.ownLink.url} target="_blank" rel="noreferrer">{v.ownLink.exact ? 'the return used' : 'filings'}</a>)</>}</>} · compared against <b>{v.unique}</b> unique peer clubs{v.statesLabel ? ` in ${v.statesLabel}` : ''}</p>
            <p className="text-[13px] text-[#6B675F]">How the {v.unique} were chosen: {v.universe.toLocaleString()} clubs with a usable return{v.excluded.self ? `, less this club` : ''}{v.excluded.old ? `, less ${v.excluded.old.toLocaleString()} whose latest return is older than ${v.minYear}` : ''}{v.excluded.type ? `, less ${v.excluded.type.toLocaleString()} of other club types` : ''}{v.excluded.area ? `, less ${v.excluded.area.toLocaleString()} outside the area` : ''}{v.excluded.size ? `, less ${v.excluded.size.toLocaleString()} outside the revenue range` : ''}. Tax years used: {v.years.map(([y, n]) => `${y} (${n})`).join(', ') || 'none'}.</p>
          </div>
          {v.suppressed ? <Empty>Fewer than {v.minCohort} clubs match these filters, so the comparison is hidden. Widen the peer group.</Empty> : (
            <Card title="Peer comparison">
              <div className="space-y-6">
                {v.stats.map((x) => {
                  const lo = Math.min(x.p25 ?? 0, x.club ?? Infinity), hi = Math.max(x.p75 ?? 0, x.club ?? -Infinity);
                  const pad = (hi - lo) * 0.25 || 1; const a = lo - pad, b = hi + pad;
                  const pos = (n: number) => `${((n - a) / (b - a)) * 100}%`;
                  return (
                    <div key={x.id}>
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <p className="font-semibold">{x.label}</p>
                        <p className="text-sm"><span className="font-br-serif text-lg font-semibold">{fmt(x.fmt, x.club)}</span>{x.percentile != null && <span className="ml-2 text-[13px] text-[#6B675F]">at or above {Math.round(x.percentile * 100)}% of peers</span>}</p>
                      </div>
                      {x.median != null && (
                        <div className="relative mt-2 h-8" aria-hidden>
                          <div className="absolute top-3.5 h-1 w-full rounded bg-[#EFE9DE]" />
                          <div className="absolute top-2 h-4 rounded bg-[#D9CBB0]" style={{ left: pos(x.p25!), width: `calc(${pos(x.p75!)} - ${pos(x.p25!)})` }} />
                          <div className="absolute top-1 h-6 w-0.5 bg-[#7A5C2E]" style={{ left: pos(x.median) }} />
                          {x.club != null && <div className="absolute top-1.5 h-5 w-5 -translate-x-1/2 rounded-full border-2 border-white bg-[#0B1B2B] shadow" style={{ left: pos(x.club) }} />}
                        </div>
                      )}
                      <p className="text-[13px] text-[#6B675F]">Middle half of peers {fmt(x.fmt, x.p25)} to {fmt(x.fmt, x.p75)} · median {fmt(x.fmt, x.median)} · {x.n} clubs{x.missing ? ` (${x.missing} left out: figure not reported)` : ''} · {x.note}</p>
                      <p className="mt-1 text-[13px] text-[#5C5A55]"><span className="font-semibold">How it’s calculated:</span> {x.definition}</p>
                      <p className="mt-0.5 text-[13px] text-[#5C5A55]"><span className="font-semibold">Reading it:</span> {x.context}</p>
                    </div>
                  );
                })}
              </div>
              <p className="mt-6 text-[13px] text-[#6B675F]">● your club · ▮ peer median · shaded band = middle 50% of peers. A percentile is a position, not a grade: “better” depends on what the club has chosen to do.</p>
              <details className="mt-4 text-[13px]">
                <summary className="cursor-pointer font-semibold text-[#7A5C2E]">The {v.peers.length} peer clubs, with links to their filings</summary>
                <p className="mt-1 text-[#6B675F]">Names and filings are public. Their figures aren’t shown here one by one; open a filing to see it. {v.exactLinks === v.peers.length ? 'Each link opens the exact return used in this comparison.' : `${v.exactLinks} of ${v.peers.length} links open the exact return used; for the rest ProPublica has no copy of that return on file, so the link opens the club’s ProPublica page, which lists each year’s return.`}</p>
                <ul className="mt-2 grid gap-x-4 gap-y-0.5 sm:grid-cols-2">{v.peers.map((p) => <li key={p.ein}><a className="underline" href={p.url} target="_blank" rel="noreferrer">{p.name}</a> <span className="text-[#6B675F]">{p.state ?? ''} · tax year {p.tax_year}{p.exact ? ' · return' : ' · club page'}</span></li>)}</ul>
              </details>
            </Card>
          )}
          {v.trend.length > 1 && (
            <Card title="Your own trend (from your 990s)">
              <table className="w-full text-sm">
                <thead className="text-left text-[13px] text-[#6B675F]"><tr><th className="py-1">Year</th><th>Revenue</th><th>Expenses</th><th>Surplus</th><th>Salaries</th><th>Secured debt</th><th>Net assets</th></tr></thead>
                <tbody>{v.trend.map((m) => <tr key={m.tax_year} className="border-t border-[#F3EFE7] tabular-nums"><td className="py-1.5">{m.tax_year}</td><td>{fmt('usd', m.revenue)}</td><td>{fmt('usd', m.expenses)}</td><td className={(m.revenue ?? 0) - (m.expenses ?? 0) < 0 ? 'text-[#A24936]' : ''}>{fmt('usd', (m.revenue ?? 0) - (m.expenses ?? 0))}</td><td>{fmt('usd', m.salaries)}</td><td>{fmt('usd', m.mortgage)}</td><td>{fmt('usd', m.net_assets)}</td></tr>)}</tbody>
              </table>
            </Card>
          )}
        </>
      )}
    </div>
  );
}

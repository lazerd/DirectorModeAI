import { redirect } from 'next/navigation';
import { getSession } from '@/lib/boardroom/access';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { CAT, CATS } from '@/lib/boardroom/usfrc';
import { METRIC_REFERENCE } from '@/lib/boardroom/finance';
import { Badge, Card, Disclosure, Empty, T, fmtDate, fmtDateTime, linkCls, sentence, usd } from '@/components/boardroom/kit';
import { SEVERITY, actionLabel, insightView, signedUsd } from '@/lib/boardroom/briefView';
import { BriefControls, FinImport, MappingTable, PeriodPicker } from '@/components/boardroom/FinanceClient';

export const dynamic = 'force-dynamic';

const fmt = (m: any) => {
  if (m.value == null) return m.state === 'undefined' ? 'n/a' : 'Missing';
  if (m.unit === 'USD' || m.unit === 'USD_per_unit') return usd(Math.round(m.value), { compact: true });
  if (m.unit === 'days') return `${Math.round(m.value)} days`;
  if (m.unit === 'ratio') return m.id === 'reinvestment' ? `${m.value.toFixed(2)}×` : `${(m.value * 100).toFixed(1)}%`;
  return String(m.value);
};
const ORDER = ['operating_result', 'operating_margin', 'cash_days', 'percent_funded', 'deferred_maintenance', 'payroll_ratio', 'payroll_variance', 'payroll_growth', 'dues_dependency', 'reinvestment', 'capital_income_ratio', 'initiation_dependency', 'debt_per_unit', 'nonmember_share', 'revenue_growth', 'net_to_gross_ppe', 'racquets_net', 'aquatics_net', 'fnb_net', 'payroll_to_dues'];

export default async function Financials({ searchParams }: { searchParams: { p?: string } }) {
  const s = await getSession();
  if (!s) return null;
  if (!s.can.finance) redirect('/boardroom/app');
  const db = getSupabaseAdmin();
  const { data: periods } = await db.from('br_fin_periods').select('*').eq('org_id', s.org.id).order('period_end', { ascending: false });
  const period = (periods ?? []).find((p) => p.id === searchParams.p) ?? periods?.[0];
  const [{ data: brief }, { data: lines }] = period
    ? await Promise.all([
        db.from('br_briefs').select('*, approver:br_people!br_briefs_approved_by_fkey(name)').eq('period_id', period.id).maybeSingle(),
        db.from('br_fin_lines').select('*').eq('period_id', period.id).order('statement').order('account'),
      ])
    : [{ data: null }, { data: [] as any[] }];
  const metrics = brief ? (Object.values(brief.metrics ?? {}) as any[]).sort((a, b) => (ORDER.indexOf(a.id) + 1 || 99) - (ORDER.indexOf(b.id) + 1 || 99)) : [];
  const canEdit = s.can.treasurer || s.can.manage;
  const unmapped = (lines ?? []).filter((l) => !l.category).length;
  const pl = (lines ?? []).filter((l) => l.statement === 'pl');
  const depts = ['racquets', 'aquatics', 'fnb'].map((d) => {
    const ls = pl.filter((l) => CAT[l.category ?? '']?.dept === d);
    const rev = ls.filter((l) => CAT[l.category!].kind === 'op_rev').reduce((a, l) => a + l.actual_cents, 0);
    const exp = ls.filter((l) => CAT[l.category!].kind === 'op_exp').reduce((a, l) => a + l.actual_cents, 0);
    return { d, rev, exp, net: rev - exp, n: ls.length };
  }).filter((x) => x.n);

  const byId: Record<string, any> = brief?.metrics ?? {};
  const op = byId.operating_result;
  const cash = byId.cash_days;
  const approver = (brief as any)?.approver?.name as string | undefined;
  const sourceName = period?.source_file || period?.source_note || '';
  const strip = op?.value != null ? [
    { label: `Operating ${op.value >= 0 ? 'surplus' : 'loss'}`, value: usd(Math.round(Math.abs(op.value))), tone: op.value < 0 ? 'red' : undefined },
    { label: 'vs. budget', value: op.budget != null ? signedUsd(Math.round(op.value - op.budget)) : 'No budget', tone: op.budget != null && op.value < op.budget ? 'red' : undefined },
    { label: 'vs. last year', value: op.prior != null ? signedUsd(Math.round(op.value - op.prior)) : 'Not imported', tone: op.prior != null && op.value < op.prior ? 'red' : undefined },
    { label: 'Cash coverage', value: cash?.value != null ? `${Math.round(cash.value)} days` : 'Missing' },
  ] : [];

  return (
    <div className="space-y-6 sm:space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-[#7A5C2E]">Financials</p>
          <h1 className={T.page}>Treasurer’s Brief</h1>
          {period && <p className="mt-1 text-lg text-[#0B1B2B]" title={`${fmtDate(period.period_start)} to ${fmtDate(period.period_end)}`}>{period.label}</p>}
          {period && (
            <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
              {brief?.status === 'approved' && brief.approved_at
                ? <span className="inline-flex items-center gap-1.5 font-semibold text-[#2F5D45]"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M3.5 8.5l3 3 6-7" /></svg>Approved{approver ? ` by ${approver}` : ''} · {fmtDate(brief.approved_at)}</span>
                : brief ? <Badge status={brief.status} /> : <Badge status="draft">Not built yet</Badge>}
              <a href="#source-statement" className={`${linkCls} inline-flex min-h-[44px] items-center`} title={sourceName || undefined}>View source statement</a>
            </div>
          )}
        </div>
        {(periods?.length ?? 0) > 1 && <PeriodPicker periods={(periods ?? []).map((p) => ({ id: p.id, label: p.label }))} current={period?.id} />}
      </div>
      {!period ? <Empty>No financials yet. Import the month-end package below.</Empty> : (
        <>
          {strip.length > 0 && (
            <dl className="divide-y divide-[#EFE9DE] rounded-xl border border-[#E4DDD0] bg-white sm:grid sm:grid-cols-2 sm:divide-y-0 lg:grid-cols-4">
              {strip.map((x, i) => (
                <div key={x.label} className={`flex items-baseline justify-between gap-3 px-4 py-3 sm:block sm:px-6 sm:py-4 ${i % 2 ? 'sm:border-l sm:border-[#EFE9DE]' : ''} ${i >= 2 ? 'sm:border-t sm:border-[#EFE9DE] lg:border-t-0' : ''} ${i === 2 ? 'lg:border-l' : ''}`}>
                  <dt className="text-sm text-[#55534E]">{x.label}</dt>
                  <dd className={`font-br-serif text-2xl font-semibold tabular-nums sm:mt-1 sm:text-[28px] ${x.tone === 'red' ? 'text-[#8E3A28]' : 'text-[#0B1B2B]'}`}>{x.value}</dd>
                </div>
              ))}
            </dl>
          )}

          {brief?.reopened && brief.status !== 'approved' && (
            <div className="rounded-lg border-l-4 border-[#C9962E] bg-[#FFFBF2] px-4 py-3 text-sm">
              <p className="font-semibold">This brief was {brief.reopened.previous_status === 'approved' ? 'approved' : 'in review'}, then the account mapping changed on {fmtDateTime(brief.reopened.at)}{brief.reopened.by ? ` (${brief.reopened.by})` : ''}. It has been rebuilt and needs the treasurer’s approval again.</p>
              <ul className="mt-1 text-[13px] text-[#55534E]">{(brief.reopened.changes ?? []).map((c: any) => <li key={c.id}>{c.account}: {c.from_label ?? 'Unmapped'} → {c.to_label ?? 'Unmapped'}</li>)}</ul>
              <p className="mt-1 text-[13px] text-[#6B675F]">Until then, directors, the board packet and AI assistants see the last approved brief for another period, or none.</p>
            </div>
          )}
          {brief && (
            <Card title="What the board should know">
              <ol className="divide-y divide-[#EFE9DE]">
                {((brief.insights as any[]) ?? []).map((i) => {
                  const v = insightView(i, byId);
                  const sev = SEVERITY[i.severity as 'act' | 'watch' | 'good'] ?? SEVERITY.watch;
                  const mt = byId[i.metric_id];
                  const ref = METRIC_REFERENCE[i.metric_id];
                  return (
                    <li key={i.id} className="py-6 first:pt-0 last:pb-0">
                      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
                        <h3 className="font-br-serif text-xl font-semibold leading-snug text-[#0B1B2B]">{v.headline}</h3>
                        <Badge tone={sev.tone}>{sev.label}</Badge>
                      </div>
                      {v.body && <p className="mt-2 max-w-[68ch] text-base leading-relaxed text-[#2A3340]">{v.body}</p>}
                      <div className="mt-4 max-w-[68ch] rounded-lg bg-[#FBF9F5] px-4 py-3">
                        <p className="text-sm font-semibold text-[#55534E]">{actionLabel(i.action)}</p>
                        <p className="mt-0.5 text-base text-[#0B1B2B]">{i.action}</p>
                      </div>
                      <Disclosure summary="View calculations and sources" className="mt-2">
                        <div className="space-y-2 pb-2 text-sm leading-relaxed text-[#3D3B37]">
                          {i.basis && <p><b>Why this is flagged:</b> {i.basis}</p>}
                          {mt && (
                            <p className="tabular-nums"><b>{mt.label}:</b> {fmt(mt)}{mt.budget != null && mt.value != null ? ` · budget ${fmt({ ...mt, value: mt.budget })}` : ''}{mt.prior != null && mt.value != null ? ` · last year ${fmt({ ...mt, value: mt.prior })}` : ''}. <span className="text-[#6B675F]">{mt.formula}</span></p>
                          )}
                          {ref && <p>{ref.text}{ref.url && <> <a className={linkCls} href={ref.url} target="_blank" rel="noreferrer">{ref.source}</a></>}</p>}
                          <p className="text-[#55534E]">From {sourceName ? <b>{sourceName}</b> : 'the imported statement'}. <a href="#source-statement" className={linkCls}>See every line and its category</a></p>
                        </div>
                      </Disclosure>
                    </li>
                  );
                })}
              </ol>
              {brief.gm_note && <div className="mt-6 rounded-lg border-l-4 border-[#B08D57] bg-[#FBF9F5] px-4 py-3 text-base"><p className="text-sm font-semibold text-[#6B4F22]">General Manager’s note</p><p className="mt-1 leading-relaxed">{brief.gm_note}</p></div>}
              <BriefControls brief={{ id: brief.id, status: brief.status, gm_note: brief.gm_note ?? '' }} periodId={period.id} can={{ edit: canEdit, gm: s.can.gm, approve: s.can.treasurer || s.can.owner }} />
            </Card>
          )}
          {!brief && canEdit && <BriefControls brief={null} periodId={period.id} can={{ edit: canEdit, gm: s.can.gm, approve: false }} />}

          {metrics.length > 0 && (
            <section className="space-y-3">
              <h2 className={T.section}>All measures</h2>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                {metrics.map((m) => (
                  <div key={m.id} className="rounded-xl border border-[#E4DDD0] bg-white p-4">
                    <p className="text-sm text-[#55534E]">{m.label}</p>
                    <p className={`mt-1 font-br-serif text-2xl font-semibold tabular-nums ${m.value == null ? 'text-[#8F8A80]' : ''}`}>{fmt(m)}</p>
                    {m.budget != null && m.value != null && <p className="text-[13px] tabular-nums text-[#55534E]">Budget {fmt({ ...m, value: m.budget })}</p>}
                    {m.prior != null && m.value != null && <p className="text-[13px] tabular-nums text-[#55534E]">Last year {fmt({ ...m, value: m.prior })}</p>}
                    <p className="mt-1 text-[13px] text-[#6B675F]">{m.formula}</p>
                    {METRIC_REFERENCE[m.id] && <p className="mt-1 text-[13px] text-[#55534E]">{METRIC_REFERENCE[m.id].text}{METRIC_REFERENCE[m.id].url && <> <a className={linkCls} href={METRIC_REFERENCE[m.id].url} target="_blank" rel="noreferrer">{METRIC_REFERENCE[m.id].source}</a></>}</p>}
                    {m.state !== 'verified' && <p className="mt-1 text-[13px] text-[#7A4F00]">{m.state === 'missing' ? 'Needs a mapped account' : sentence(m.state)}</p>}
                  </div>
                ))}
              </div>
            </section>
          )}

          {depts.length > 0 && (
            <Card title="Departments (direct revenue less direct expense)">
              <div className="grid gap-3 sm:grid-cols-3">
                {depts.map((x) => (
                  <div key={x.d} className="rounded-lg bg-[#FBF9F5] p-4">
                    <p className="text-[13px] text-[#6B675F]">{x.d === 'fnb' ? 'Food & beverage' : x.d === 'racquets' ? 'Racquets' : 'Aquatics'}</p>
                    <p className={`font-br-serif text-2xl font-semibold ${x.net < 0 ? 'text-[#8E3A28]' : ''}`}>{usd(x.net, { compact: true })}</p>
                    <p className="text-[13px] text-[#55534E]">{usd(x.rev, { compact: true })} in · {usd(x.exp, { compact: true })} out</p>
                  </div>
                ))}
              </div>
              <p className="mt-3 text-[13px] text-[#6B675F]">Department results before shared overhead. A department “losing money” is often a member amenity the dues pay for by design; the question is whether the subsidy is the one the board intends.</p>
            </Card>
          )}

          {period.import_report && <ImportCheck r={period.import_report} period={period} />}

          <Card id="source-statement" title={`Source statement and account mapping${unmapped ? ` · ${unmapped} unmapped` : ''}`}>
            <p className="mb-3 text-sm text-[#55534E]">Every line in your package mapped to a standard club category (aligned to the Uniform System of Financial Reporting for Clubs), so the ratios mean the same thing from club to club.</p>
            <MappingTable lines={(lines ?? []).map((l) => ({ id: l.id, account: l.account, statement: l.statement, category: l.category, actual: l.actual_cents, budget: l.budget_cents, prior: l.prior_cents, source_ref: l.source_ref, source_text: l.source_text, flags: l.flags }))} cats={CATS.map((c) => ({ key: c.key, label: c.label, kind: c.kind }))} canEdit={canEdit} periodId={period.id} briefStatus={brief?.status ?? null} />
          </Card>
        </>
      )}
      {canEdit && <Card title="Import a month-end package"><FinImport /></Card>}
    </div>
  );
}

/** What the importer did with the file: totals tied back, rows skipped, lines flagged, and what a revision changed. */
function ImportCheck({ r, period }: { r: any; period: any }) {
  const ties = (r.ties ?? []) as { label: string; ref: string; column: string; stated: number; computed: number; ok: boolean; lines: number }[];
  const skipped = (r.skipped ?? []) as { ref: string; text: string; reason: string }[];
  const flagged = (r.flagged ?? []) as { ref: string; account: string; flags: string[] }[];
  const rev = r.revision as { number: number; changed: { account: string; before: number; after: number }[]; added: string[]; removed: string[]; previous_status: string } | undefined;
  return (
    <Card title={`Import check${period.revision > 1 ? ` · revision ${period.revision}` : ''}`}>
      <div className="space-y-3 text-sm">
        <p className="text-[#55534E]">
          From <b>{period.source_file || period.source_note || 'the uploaded file'}</b>: {r.lines} lines imported.{' '}
          {ties.length ? (r.untied ? <span className="font-semibold text-[#8E3A28]">{r.untied} of {ties.length} subtotal{ties.length === 1 ? '' : 's'} in the file don’t match the lines above them.</span> : <span className="text-[#2F5D45]">All {ties.length} subtotals and totals in the file tie to the imported lines.</span>) : 'The file had no subtotal or total rows to check against, so compare the imported totals with the statement.'}
        </p>
        <p className="text-[13px] text-[#6B675F]">Imported totals: income statement {usd(r.totals?.pl?.actual)} across {r.totals?.pl?.lines ?? 0} lines{r.totals?.bs?.lines ? `; balance sheet ${usd(r.totals.bs.actual)} across ${r.totals.bs.lines} lines` : ''}.</p>
        {r.signNote && <p className="text-[13px] text-[#8A5A00]">{r.signNote}</p>}
        {rev && (
          <div className="rounded-lg border-l-4 border-[#C9962E] bg-[#FFFBF2] px-4 py-3">
            <p className="font-semibold">Revision {rev.number} replaced the earlier figures{rev.previous_status === 'approved' ? ', which had been approved' : ''}. The brief went back to draft and needs the treasurer’s approval again.</p>
            <p className="mt-1 text-[13px] text-[#55534E]">{rev.changed.length} line{rev.changed.length === 1 ? '' : 's'} changed{rev.added.length ? `, ${rev.added.length} added` : ''}{rev.removed.length ? `, ${rev.removed.length} removed` : ''}.</p>
            {rev.changed.length > 0 && <ul className="mt-1 text-[13px]">{rev.changed.slice(0, 12).map((c) => <li key={c.account}>{c.account}: {usd(c.before)} → {usd(c.after)}</li>)}</ul>}
          </div>
        )}
        {ties.length > 0 && (
          <div className="overflow-x-auto rounded-lg border border-[#EFE9DE]">
            <table className="w-full text-[13px]">
              <thead className="bg-[#FBF9F5] text-left text-[#6B675F]"><tr><th className="px-3 py-1.5">Total in the file</th><th className="px-3 py-1.5">Where</th><th className="px-3 py-1.5">Column</th><th className="px-3 py-1.5 text-right">File says</th><th className="px-3 py-1.5 text-right">Lines add up to</th><th className="px-3 py-1.5"></th></tr></thead>
              <tbody>{ties.map((t, i) => <tr key={i} className="border-t border-[#F3EFE7] tabular-nums"><td className="px-3 py-1">{t.label}</td><td className="px-3 py-1 text-[#6B675F]">{t.ref}</td><td className="px-3 py-1">{t.column}</td><td className="px-3 py-1 text-right">{usd(t.stated)}</td><td className="px-3 py-1 text-right">{usd(t.computed)}</td><td className={`px-3 py-1 font-semibold ${t.ok ? 'text-[#2F5D45]' : 'text-[#8E3A28]'}`}>{t.ok ? 'Ties' : `Off by ${usd(t.stated - t.computed)}`}</td></tr>)}</tbody>
            </table>
          </div>
        )}
        {flagged.length > 0 && (
          <details><summary className="cursor-pointer text-[13px] font-semibold text-[#7A5C2E]">{flagged.length} line{flagged.length === 1 ? '' : 's'} to look at</summary>
            <ul className="mt-1 space-y-0.5 text-[13px]">{flagged.map((x, i) => <li key={i}><b>{x.account}</b> <span className="text-[#6B675F]">({x.ref})</span>: {x.flags.join('; ')}</li>)}</ul>
          </details>
        )}
        {skipped.length > 0 && (
          <details><summary className="cursor-pointer text-[13px] font-semibold text-[#7A5C2E]">{skipped.length} row{skipped.length === 1 ? '' : 's'} not imported, and why</summary>
            <ul className="mt-1 space-y-0.5 text-[13px]">{skipped.map((x, i) => <li key={i}><span className="text-[#6B675F]">{x.ref}</span> {x.text || '(blank)'}: {x.reason}</li>)}</ul>
          </details>
        )}
      </div>
    </Card>
  );
}

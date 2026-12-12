import { redirect } from 'next/navigation';
import { getSession } from '@/lib/boardroom/access';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { CAT, CATS } from '@/lib/boardroom/usfrc';
import { METRIC_REFERENCE } from '@/lib/boardroom/finance';
import { Badge, Card, Empty, PageHead, STATUS_TONE, fmtDate, fmtDateTime, label, usd } from '@/components/boardroom/kit';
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

  return (
    <div className="space-y-6">
      <PageHead eyebrow="Financials" title="Treasurer’s Brief">
        {(periods?.length ?? 0) > 1 && <PeriodPicker periods={(periods ?? []).map((p) => ({ id: p.id, label: p.label }))} current={period?.id} />}
      </PageHead>
      {!period ? <Empty>No financials yet. Import the month-end package below.</Empty> : (
        <>
          <div className="flex flex-wrap items-center gap-3 text-sm text-[#5C5A55]">
            <span><b>{period.label}</b> · {fmtDate(period.period_start)} to {fmtDate(period.period_end)} · {period.source_note}</span>
            {brief && <Badge tone={STATUS_TONE[brief.status]}>{label(brief.status)}</Badge>}
            {brief?.approved_at && <span>Approved {fmtDateTime(brief.approved_at)}{(brief as any).approver?.name ? ` by ${(brief as any).approver.name}` : ''}</span>}
          </div>

          {brief?.reopened && brief.status !== 'approved' && (
            <div className="rounded-lg border-l-4 border-[#C9962E] bg-[#FFFBF2] px-4 py-3 text-sm">
              <p className="font-semibold">This brief was {brief.reopened.previous_status === 'approved' ? 'approved' : 'in review'}, then the account mapping changed on {fmtDateTime(brief.reopened.at)}{brief.reopened.by ? ` (${brief.reopened.by})` : ''}. It has been rebuilt and needs the treasurer’s approval again.</p>
              <ul className="mt-1 text-xs text-[#5C5A55]">{(brief.reopened.changes ?? []).map((c: any) => <li key={c.id}>{c.account}: {c.from_label ?? 'Unmapped'} → {c.to_label ?? 'Unmapped'}</li>)}</ul>
              <p className="mt-1 text-xs text-[#7A766C]">Until then, directors, the board packet and AI assistants see the last approved brief for another period, or none.</p>
            </div>
          )}
          {brief && (
            <Card title="What the board should know">
              <ol className="space-y-4">
                {((brief.insights as any[]) ?? []).map((i, n) => (
                  <li key={i.id} className="flex gap-4">
                    <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full font-br-serif text-sm font-semibold text-white ${i.severity === 'act' ? 'bg-[#A24936]' : i.severity === 'watch' ? 'bg-[#C9962E]' : 'bg-[#5B7B6A]'}`}>{n + 1}</span>
                    <div>
                      <p className="font-semibold">{i.finding}</p>
                      <p className="text-sm text-[#5C5A55]"><span className="font-semibold text-[#0B1B2B]">Question for the board:</span> {i.action}</p>
                      {i.basis && <p className="mt-0.5 text-xs text-[#8A857B]">Why this is flagged: {i.basis}</p>}
                    </div>
                  </li>
                ))}
              </ol>
              {brief.gm_note && <div className="mt-5 rounded-lg border-l-4 border-[#B08D57] bg-[#FBF9F5] px-4 py-3 text-sm"><p className="text-xs font-semibold text-[#7A5C2E]">General Manager’s note</p><p className="mt-1">{brief.gm_note}</p></div>}
              <BriefControls brief={{ id: brief.id, status: brief.status, gm_note: brief.gm_note ?? '' }} periodId={period.id} can={{ edit: canEdit, gm: s.can.gm, approve: s.can.treasurer || s.can.owner }} />
            </Card>
          )}
          {!brief && canEdit && <BriefControls brief={null} periodId={period.id} can={{ edit: canEdit, gm: s.can.gm, approve: false }} />}

          {metrics.length > 0 && (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {metrics.map((m) => (
                <div key={m.id} className="rounded-xl border border-[#E4DDD0] bg-white p-4">
                  <p className="text-xs text-[#7A766C]">{m.label}</p>
                  <p className={`mt-1 font-br-serif text-2xl font-semibold tabular-nums ${m.value == null ? 'text-[#B5AFA3]' : ''}`}>{fmt(m)}</p>
                  {m.budget != null && m.value != null && <p className="text-xs text-[#5C5A55]">Budget {fmt({ ...m, value: m.budget })}</p>}
                  {m.prior != null && m.value != null && <p className="text-xs text-[#5C5A55]">Last year {fmt({ ...m, value: m.prior })}</p>}
                  <p className="mt-1 text-[11px] text-[#8A857B]">{m.formula}</p>
                  {METRIC_REFERENCE[m.id] && <p className="mt-1 text-[11px] text-[#5C5A55]">{METRIC_REFERENCE[m.id].text}{METRIC_REFERENCE[m.id].url && <> <a className="underline" href={METRIC_REFERENCE[m.id].url} target="_blank" rel="noreferrer">{METRIC_REFERENCE[m.id].source}</a></>}</p>}
                  {m.state !== 'verified' && <p className="mt-1 text-[11px] text-[#8A5A00]">{m.state === 'missing' ? 'Needs a mapped account' : m.state}</p>}
                </div>
              ))}
            </div>
          )}

          {depts.length > 0 && (
            <Card title="Departments (direct revenue less direct expense)">
              <div className="grid gap-3 sm:grid-cols-3">
                {depts.map((x) => (
                  <div key={x.d} className="rounded-lg bg-[#FBF9F5] p-4">
                    <p className="text-xs text-[#7A766C]">{x.d === 'fnb' ? 'Food & beverage' : x.d === 'racquets' ? 'Racquets' : 'Aquatics'}</p>
                    <p className={`font-br-serif text-2xl font-semibold ${x.net < 0 ? 'text-[#A24936]' : ''}`}>{usd(x.net, { compact: true })}</p>
                    <p className="text-xs text-[#5C5A55]">{usd(x.rev, { compact: true })} in · {usd(x.exp, { compact: true })} out</p>
                  </div>
                ))}
              </div>
              <p className="mt-3 text-xs text-[#7A766C]">Department results before shared overhead. A department “losing money” is often a member amenity the dues pay for by design; the question is whether the subsidy is the one the board intends.</p>
            </Card>
          )}

          {period.import_report && <ImportCheck r={period.import_report} period={period} />}

          <Card title={`Account mapping${unmapped ? ` · ${unmapped} unmapped` : ''}`}>
            <p className="mb-3 text-sm text-[#5C5A55]">Every line in your package mapped to a standard club category (aligned to the Uniform System of Financial Reporting for Clubs), so the ratios mean the same thing from club to club.</p>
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
        <p className="text-[#5C5A55]">
          From <b>{period.source_file || period.source_note || 'the uploaded file'}</b>: {r.lines} lines imported.{' '}
          {ties.length ? (r.untied ? <span className="font-semibold text-[#A24936]">{r.untied} of {ties.length} subtotal{ties.length === 1 ? '' : 's'} in the file don’t match the lines above them.</span> : <span className="text-[#3E6B54]">All {ties.length} subtotals and totals in the file tie to the imported lines.</span>) : 'The file had no subtotal or total rows to check against, so compare the imported totals with the statement.'}
        </p>
        <p className="text-xs text-[#7A766C]">Imported totals: income statement {usd(r.totals?.pl?.actual)} across {r.totals?.pl?.lines ?? 0} lines{r.totals?.bs?.lines ? `; balance sheet ${usd(r.totals.bs.actual)} across ${r.totals.bs.lines} lines` : ''}.</p>
        {r.signNote && <p className="text-xs text-[#8A5A00]">{r.signNote}</p>}
        {rev && (
          <div className="rounded-lg border-l-4 border-[#C9962E] bg-[#FFFBF2] px-4 py-3">
            <p className="font-semibold">Revision {rev.number} replaced the earlier figures{rev.previous_status === 'approved' ? ', which had been approved' : ''}. The brief went back to draft and needs the treasurer’s approval again.</p>
            <p className="mt-1 text-xs text-[#5C5A55]">{rev.changed.length} line{rev.changed.length === 1 ? '' : 's'} changed{rev.added.length ? `, ${rev.added.length} added` : ''}{rev.removed.length ? `, ${rev.removed.length} removed` : ''}.</p>
            {rev.changed.length > 0 && <ul className="mt-1 text-xs">{rev.changed.slice(0, 12).map((c) => <li key={c.account}>{c.account}: {usd(c.before)} → {usd(c.after)}</li>)}</ul>}
          </div>
        )}
        {ties.length > 0 && (
          <div className="overflow-x-auto rounded-lg border border-[#EFE9DE]">
            <table className="w-full text-xs">
              <thead className="bg-[#FBF9F5] text-left text-[#7A766C]"><tr><th className="px-3 py-1.5">Total in the file</th><th className="px-3 py-1.5">Where</th><th className="px-3 py-1.5">Column</th><th className="px-3 py-1.5 text-right">File says</th><th className="px-3 py-1.5 text-right">Lines add up to</th><th className="px-3 py-1.5"></th></tr></thead>
              <tbody>{ties.map((t, i) => <tr key={i} className="border-t border-[#F3EFE7] tabular-nums"><td className="px-3 py-1">{t.label}</td><td className="px-3 py-1 text-[#7A766C]">{t.ref}</td><td className="px-3 py-1">{t.column}</td><td className="px-3 py-1 text-right">{usd(t.stated)}</td><td className="px-3 py-1 text-right">{usd(t.computed)}</td><td className={`px-3 py-1 font-semibold ${t.ok ? 'text-[#3E6B54]' : 'text-[#A24936]'}`}>{t.ok ? 'Ties' : `Off by ${usd(t.stated - t.computed)}`}</td></tr>)}</tbody>
            </table>
          </div>
        )}
        {flagged.length > 0 && (
          <details><summary className="cursor-pointer text-xs font-semibold text-[#7A5C2E]">{flagged.length} line{flagged.length === 1 ? '' : 's'} to look at</summary>
            <ul className="mt-1 space-y-0.5 text-xs">{flagged.map((x, i) => <li key={i}><b>{x.account}</b> <span className="text-[#7A766C]">({x.ref})</span>: {x.flags.join('; ')}</li>)}</ul>
          </details>
        )}
        {skipped.length > 0 && (
          <details><summary className="cursor-pointer text-xs font-semibold text-[#7A5C2E]">{skipped.length} row{skipped.length === 1 ? '' : 's'} not imported, and why</summary>
            <ul className="mt-1 space-y-0.5 text-xs">{skipped.map((x, i) => <li key={i}><span className="text-[#7A766C]">{x.ref}</span> {x.text || '(blank)'}: {x.reason}</li>)}</ul>
          </details>
        )}
      </div>
    </Card>
  );
}

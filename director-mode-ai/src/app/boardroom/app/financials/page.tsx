import { redirect } from 'next/navigation';
import { getSession } from '@/lib/boardroom/access';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { CAT, CATS } from '@/lib/boardroom/usfrc';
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

          {brief && (
            <Card title="What the board should know">
              <ol className="space-y-4">
                {((brief.insights as any[]) ?? []).map((i, n) => (
                  <li key={i.id} className="flex gap-4">
                    <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full font-br-serif text-sm font-semibold text-white ${i.severity === 'act' ? 'bg-[#A24936]' : i.severity === 'watch' ? 'bg-[#C9962E]' : 'bg-[#5B7B6A]'}`}>{n + 1}</span>
                    <div>
                      <p className="font-semibold">{i.finding}</p>
                      <p className="text-sm text-[#5C5A55]"><span className="font-semibold text-[#0B1B2B]">Question for the board:</span> {i.action}</p>
                    </div>
                  </li>
                ))}
              </ol>
              {brief.gm_note && <div className="mt-5 rounded-lg border-l-4 border-[#B08D57] bg-[#FBF9F5] px-4 py-3 text-sm"><p className="text-xs font-semibold uppercase tracking-wide text-[#7A5C2E]">General Manager’s note</p><p className="mt-1">{brief.gm_note}</p></div>}
              <BriefControls brief={{ id: brief.id, status: brief.status, gm_note: brief.gm_note ?? '' }} periodId={period.id} can={{ edit: canEdit, gm: s.can.gm, approve: s.can.treasurer || s.can.owner }} />
            </Card>
          )}
          {!brief && canEdit && <BriefControls brief={null} periodId={period.id} can={{ edit: canEdit, gm: s.can.gm, approve: false }} />}

          {metrics.length > 0 && (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {metrics.map((m) => (
                <div key={m.id} className="rounded-xl border border-[#E4DDD0] bg-white p-4" title={m.formula}>
                  <p className="text-xs text-[#7A766C]">{m.label}</p>
                  <p className={`mt-1 font-br-serif text-2xl font-semibold tabular-nums ${m.value == null ? 'text-[#B5AFA3]' : ''}`}>{fmt(m)}</p>
                  {m.budget != null && m.value != null && <p className="text-xs text-[#5C5A55]">Budget {fmt({ ...m, value: m.budget })}</p>}
                  {m.prior != null && m.value != null && <p className="text-xs text-[#5C5A55]">Last year {fmt({ ...m, value: m.prior })}</p>}
                  {m.healthy && <p className="mt-1 text-[11px] text-[#8A857B]">{m.healthy}</p>}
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
                    <p className="text-xs uppercase tracking-wide text-[#7A766C]">{x.d === 'fnb' ? 'Food & beverage' : x.d === 'racquets' ? 'Racquets' : 'Aquatics'}</p>
                    <p className={`font-br-serif text-2xl font-semibold ${x.net < 0 ? 'text-[#A24936]' : ''}`}>{usd(x.net, { compact: true })}</p>
                    <p className="text-xs text-[#5C5A55]">{usd(x.rev, { compact: true })} in · {usd(x.exp, { compact: true })} out</p>
                  </div>
                ))}
              </div>
              <p className="mt-3 text-xs text-[#7A766C]">Department results before shared overhead. A department “losing money” is often a member amenity the dues pay for by design; the question is whether the subsidy is the one the board intends.</p>
            </Card>
          )}

          <Card title={`Account mapping${unmapped ? ` · ${unmapped} unmapped` : ''}`}>
            <p className="mb-3 text-sm text-[#5C5A55]">Every line in your package mapped to a standard club category (aligned to the Uniform System of Financial Reporting for Clubs), so the ratios mean the same thing from club to club.</p>
            <MappingTable lines={(lines ?? []).map((l) => ({ id: l.id, account: l.account, statement: l.statement, category: l.category, actual: l.actual_cents, budget: l.budget_cents, prior: l.prior_cents }))} cats={CATS.map((c) => ({ key: c.key, label: c.label, kind: c.kind }))} canEdit={canEdit} periodId={period.id} />
          </Card>
        </>
      )}
      {canEdit && <Card title="Import a month-end package"><FinImport /></Card>}
    </div>
  );
}

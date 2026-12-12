import { redirect } from 'next/navigation';
import { getSession } from '@/lib/boardroom/access';
import { capitalSnapshot } from '@/lib/boardroom/brief';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { DUE_LABEL, dueStatus, remainingLife } from '@/lib/boardroom/reserve';
import { METRIC_REFERENCE } from '@/lib/boardroom/finance';
import { Badge, Card, PageHead, usd } from '@/components/boardroom/kit';
import { CapitalPlanner, ComponentEditor, ReserveSettingsForm } from '@/components/boardroom/CapitalClient';

export const dynamic = 'force-dynamic';

const DUE_TONE = { inspected_due: 'red', past_life_poor: 'red', past_life: 'amber', due_soon: 'amber', ok: 'green' } as const;

export default async function Capital() {
  const s = await getSession();
  if (!s) return null;
  if (!s.can.finance) redirect('/boardroom/app');
  const cap = await capitalSnapshot(s.org.id);
  const st = cap.settings;
  const plan = cap.plan;
  const canEdit = s.can.treasurer || s.can.gm || s.can.manage;
  const rows = cap.rows.slice(0, 20);
  const max = Math.max(1, st?.floor_cents ?? 0, ...rows.map((r) => Math.max(r.start, r.end, r.spend)));
  const minEnd = Math.min(0, ...rows.map((r) => r.end));
  const range = max - minEnd;
  const comps = [...cap.components].sort((a, b) => remainingLife(a, cap.year) - remainingLife(b, cap.year));
  const check = plan?.baseline.check;

  // The project to model first: an open spending motion if there is one, otherwise nothing.
  const { data: mo } = await getSupabaseAdmin().from('br_motions').select('amount_cents').eq('org_id', s.org.id).eq('category', 'spend').eq('status', 'open').not('amount_cents', 'is', null).order('created_at', { ascending: false }).limit(1).maybeSingle();
  const defaultQuote = Number((mo as any)?.amount_cents ?? 0) || 0;

  return (
    <div className="space-y-6">
      <PageHead eyebrow="Capital & Reserves" title="What the club owns, and what it will cost to keep" />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Reserve cash, after commitments" value={st ? usd(st.reserve_cents - st.committed_cents) : '—'} hint={st ? `${usd(st.reserve_cents)} less ${usd(st.committed_cents)} committed` : ''} />
        <Stat label="Lowest year-end balance (30 years)" value={check ? usd(check.minBalance) : '—'} hint={check ? `${check.worstYear}${check.gap ? `: ${usd(check.gap)} below the ${usd(st!.floor_cents)} floor` : ''}` : ''} tone={check && check.gap > 0 ? 'red' : undefined} />
        <Stat label="First year below the floor" value={check ? (check.firstShort ? String(check.firstShort) : 'None in 30 years') : '—'} hint={plan?.firstYearGap ? `${plan.planYear} alone is ${usd(plan.firstYearGap)} short` : st ? `Floor ${usd(st.floor_cents)}` : ''} tone={check?.firstShort ? 'red' : undefined} />
        <Stat label="Percent funded" value={cap.percentFunded != null ? `${Math.round(cap.percentFunded * 100)}%` : '—'} hint={`Cash after commitments ÷ fully funded balance. ${METRIC_REFERENCE.percent_funded.text}`} />
      </div>

      {st && plan && (
        <Card title={`Reserve balance at each year end, ${plan.planYear}–${plan.planYear + rows.length - 1}`} action={<span className="text-xs text-[#7A766C]">{st.inflation_pct}% inflation · {st.interest_pct}% interest · {usd(st.annual_contribution_cents)} a year contribution</span>}>
          <div className="relative flex h-56 items-end gap-1">
            <div className="absolute inset-x-0 border-t border-dashed border-[#A24936]" style={{ bottom: `${((st.floor_cents - minEnd) / range) * 100}%` }}><span className="absolute -top-4 right-0 text-[10px] text-[#A24936]">floor {usd(st.floor_cents)}</span></div>
            {minEnd < 0 && <div className="absolute inset-x-0 border-t border-[#0B1B2B]/30" style={{ bottom: `${((0 - minEnd) / range) * 100}%` }} />}
            {rows.map((r) => {
              const h = ((Math.abs(r.end) / range) * 100);
              const base = ((Math.min(r.end, 0) - minEnd) / range) * 100;
              return (
                <div key={r.year} className="group relative flex-1" style={{ height: '100%' }} title={`${r.year}: closes ${usd(r.end)}; spending ${usd(r.spend)}${r.items.length ? ` (${r.items.join(', ')})` : ''}`}>
                  <div className={`absolute inset-x-0 rounded-t ${r.end < st.floor_cents ? 'bg-[#C98A7B]' : 'bg-[#0B1B2B]'} ${r.year === check?.worstYear ? 'ring-2 ring-[#B08D57]' : ''}`} style={{ bottom: `${base}%`, height: `${Math.max(h, 0.5)}%` }} />
                </div>
              );
            })}
          </div>
          <div className="mt-1 flex gap-1 text-[10px] text-[#7A766C]">{rows.map((r) => <span key={r.year} className="flex-1 text-center">{r.year % 5 === 0 || r.year === rows[0].year ? r.year : ''}</span>)}</div>
          <p className="mt-3 text-sm text-[#5C5A55]">
            Each bar is the closing balance after that year’s scheduled replacements, at the current contribution. Red bars are below the board’s floor; the outlined bar is the lowest year.
            {check && <> Worst year: <b>{check.worstYear}</b>, closing at <b>{usd(check.minBalance)}</b>{check.gap ? <>, <b>{usd(check.gap)}</b> below the floor</> : null}.</>} Every figure is in the year-by-year table under question 2.
          </p>
        </Card>
      )}

      {plan ? (
        <CapitalPlanner plan={plan} components={comps.map((c) => ({ id: c.id, name: c.name, cost_cents: c.cost_cents }))} defaultQuote={defaultQuote} />
      ) : <Card title="Reserve plan"><p className="text-sm text-[#5C5A55]">Enter the reserve settings below to see the projection.</p></Card>}

      <Card title="Reserve settings">
        {canEdit ? <ReserveSettingsForm s={st} /> : <p className="text-sm text-[#5C5A55]">Set by the treasurer.</p>}
      </Card>

      <Card title={`Components (${comps.length})`} action={canEdit ? <ComponentEditor c={null} /> : null}>
        <p className="mb-3 text-sm text-[#5C5A55]">“Past rated life” means the install year plus the expected life has passed. That’s a calendar estimate, not proof the work is needed now: a component can outlast its rating, or fail early. Only an inspection (entered as “years left”) confirms it. The projection schedules past-life items in {cap.planYear} until someone records a condition check.</p>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-[#7A766C]"><tr><th className="py-2">Component</th><th>Installed</th><th>Life</th><th>Years left</th><th>Status</th><th>Condition</th><th className="text-right">Replacement cost</th><th></th></tr></thead>
            <tbody>
              {comps.map((c: any) => {
                const left = remainingLife(c, cap.year); const ds = dueStatus(c, cap.year);
                return (
                  <tr key={c.id} className="border-t border-[#F3EFE7]">
                    <td className="py-2"><p className="font-semibold">{c.name}</p><p className="text-xs text-[#7A766C]">{c.category}{c.cost_source ? ` · ${c.cost_source}` : ''}{c.cost_year ? ` · ${c.cost_year} dollars` : ''}</p></td>
                    <td>{c.install_year}</td><td>{c.useful_life} yrs</td>
                    <td>{c.remaining_life_override != null ? `${left} (inspected)` : left}</td>
                    <td><span className={`text-xs font-semibold ${DUE_TONE[ds] === 'red' ? 'text-[#A24936]' : DUE_TONE[ds] === 'amber' ? 'text-[#8A5A00]' : 'text-[#3E6B54]'}`}>{DUE_LABEL[ds]}</span></td>
                    <td><Badge tone={c.condition === 'critical' || c.condition === 'poor' ? 'red' : c.condition === 'fair' ? 'amber' : 'green'}>{c.condition}</Badge></td>
                    <td className="text-right tabular-nums">{usd(c.cost_cents)}</td>
                    <td className="text-right">{canEdit && <ComponentEditor c={c} />}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}

function Stat({ label, value, hint, tone }: { label: string; value: string; hint?: string; tone?: 'red' }) {
  return (
    <div className="rounded-xl border border-[#E4DDD0] bg-white p-4">
      <p className="text-xs text-[#7A766C]">{label}</p>
      <p className={`mt-1 font-br-serif text-2xl font-semibold tabular-nums ${tone === 'red' ? 'text-[#A24936]' : ''}`}>{value}</p>
      {hint && <p className="text-[11px] text-[#8A857B]">{hint}</p>}
    </div>
  );
}

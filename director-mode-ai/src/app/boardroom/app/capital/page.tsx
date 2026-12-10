import { redirect } from 'next/navigation';
import { getSession } from '@/lib/boardroom/access';
import { capitalSnapshot } from '@/lib/boardroom/brief';
import { isOverdue, remainingLife } from '@/lib/boardroom/reserve';
import { Badge, Card, PageHead, usd } from '@/components/boardroom/kit';
import { ComponentEditor, ReserveSettingsForm, ScenarioTool } from '@/components/boardroom/CapitalClient';

export const dynamic = 'force-dynamic';

export default async function Capital() {
  const s = await getSession();
  if (!s) return null;
  if (!s.can.finance) redirect('/boardroom/app');
  const cap = await capitalSnapshot(s.org.id);
  const st = cap.settings;
  const canEdit = s.can.treasurer || s.can.gm || s.can.manage;
  const rows = cap.rows.slice(0, 20);
  const max = Math.max(1, ...rows.map((r) => Math.max(r.start, r.end, r.spend)));
  const minEnd = Math.min(0, ...rows.map((r) => r.end));
  const range = max - minEnd;
  const comps = [...cap.components].sort((a, b) => remainingLife(a, cap.year) - remainingLife(b, cap.year));

  return (
    <div className="space-y-6">
      <PageHead eyebrow="Capital & Reserves" title="What the club owns, and what it will cost to keep" />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Reserve cash, after commitments" value={st ? usd(st.reserve_cents - st.committed_cents, { compact: true }) : '—'} />
        <Stat label="Percent funded" value={cap.percentFunded != null ? `${Math.round(cap.percentFunded * 100)}%` : '—'} hint="Reserve cash ÷ fully funded balance. 70%+ is strong." tone={cap.percentFunded != null && cap.percentFunded < 0.3 ? 'red' : undefined} />
        <Stat label="Deferred maintenance" value={usd(cap.deferred, { compact: true })} hint="Components already past their useful life" tone={cap.deferred > 0 ? 'red' : undefined} />
        <Stat label="Reserves fall below the floor" value={cap.firstShort ? String(cap.firstShort) : st ? 'Not in 30 yrs' : '—'} hint={st ? `Floor ${usd(st.floor_cents, { compact: true })}` : ''} tone={cap.firstShort ? 'red' : undefined} />
      </div>

      {st && (
        <Card title="Reserve balance, next 20 years" action={<span className="text-xs text-[#7A766C]">{st.inflation_pct}% inflation · {st.interest_pct}% interest · {usd(st.annual_contribution_cents, { compact: true })}/yr contribution</span>}>
          <div className="relative flex h-56 items-end gap-1">
            <div className="absolute inset-x-0 border-t border-dashed border-[#A24936]" style={{ bottom: `${((st.floor_cents - minEnd) / range) * 100}%` }}><span className="absolute -top-4 right-0 text-[10px] text-[#A24936]">floor</span></div>
            {minEnd < 0 && <div className="absolute inset-x-0 border-t border-[#0B1B2B]/30" style={{ bottom: `${((0 - minEnd) / range) * 100}%` }} />}
            {rows.map((r) => {
              const h = ((Math.abs(r.end) / range) * 100);
              const base = ((Math.min(r.end, 0) - minEnd) / range) * 100;
              return (
                <div key={r.year} className="group relative flex-1" style={{ height: '100%' }}>
                  <div className={`absolute inset-x-0 rounded-t ${r.end < st.floor_cents ? 'bg-[#C98A7B]' : 'bg-[#0B1B2B]'}`} style={{ bottom: `${base}%`, height: `${Math.max(h, 0.5)}%` }} />
                  <div className="pointer-events-none absolute bottom-full left-1/2 z-10 hidden w-48 -translate-x-1/2 rounded-lg bg-[#0B1B2B] p-2 text-[11px] text-white group-hover:block">
                    <b>{r.year}</b>: ends {usd(r.end, { compact: true })}<br />spend {usd(r.spend, { compact: true })}{r.items.length ? `: ${r.items.slice(0, 3).join(', ')}${r.items.length > 3 ? '…' : ''}` : ''}
                  </div>
                </div>
              );
            })}
          </div>
          <div className="mt-1 flex gap-1 text-[10px] text-[#7A766C]">{rows.map((r) => <span key={r.year} className="flex-1 text-center">{r.year % 5 === 0 || r.year === rows[0].year ? r.year : ''}</span>)}</div>
          <p className="mt-3 text-sm text-[#5C5A55]">Each bar is the projected year-end reserve balance after scheduled replacements. Red bars are below the board’s floor. Hover a year for what’s being replaced.</p>
        </Card>
      )}

      <div className="grid gap-6 lg:grid-cols-5">
        <Card title="Can we afford a project?" className="lg:col-span-2"><ScenarioTool /></Card>
        <Card title="Reserve settings" className="lg:col-span-3">
          {canEdit ? <ReserveSettingsForm s={st} /> : <p className="text-sm text-[#5C5A55]">Set by the treasurer.</p>}
        </Card>
      </div>

      <Card title={`Components (${comps.length})`} action={canEdit ? <ComponentEditor c={null} /> : null}>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-xs uppercase tracking-wide text-[#7A766C]"><tr><th className="py-2">Component</th><th>Installed</th><th>Life</th><th>Years left</th><th>Condition</th><th className="text-right">Replacement cost</th><th></th></tr></thead>
            <tbody>
              {comps.map((c: any) => {
                const left = remainingLife(c, cap.year); const over = isOverdue(c, cap.year);
                return (
                  <tr key={c.id} className="border-t border-[#F3EFE7]">
                    <td className="py-2"><p className="font-semibold">{c.name}</p><p className="text-xs text-[#7A766C]">{c.category}{c.cost_source ? ` · ${c.cost_source}` : ''}</p></td>
                    <td>{c.install_year}</td><td>{c.useful_life} yrs</td>
                    <td>{over ? <Badge tone="red">overdue</Badge> : left <= 2 ? <Badge tone="amber">{left}</Badge> : left}</td>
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
      <p className={`mt-1 font-br-serif text-2xl font-semibold ${tone === 'red' ? 'text-[#A24936]' : ''}`}>{value}</p>
      {hint && <p className="text-[11px] text-[#8A857B]">{hint}</p>}
    </div>
  );
}

import { redirect } from 'next/navigation';
import { getSession } from '@/lib/boardroom/access';
import { capitalSnapshot } from '@/lib/boardroom/brief';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { DUE_LABEL, dueStatus, knownPaymentMonths, parseMonthYear, remainingLife } from '@/lib/boardroom/reserve';
import { METRIC_REFERENCE } from '@/lib/boardroom/finance';
import { Badge, Card, Disclosure, PageHead, usd } from '@/components/boardroom/kit';
import { CapitalPlanner, ComponentEditor, ReserveSettingsForm, type Known } from '@/components/boardroom/CapitalClient';
import { orgRules } from '@/lib/boardroom/motions';
import { memberApprovalNote } from '@/lib/boardroom/preflight';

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
  const comps = [...cap.components].sort((a, b) => remainingLife(a, cap.year) - remainingLife(b, cap.year));

  // The project to model first: an open spending motion if there is one, otherwise nothing.
  const { data: mo } = await getSupabaseAdmin().from('br_motions').select('amount_cents, title, body').eq('org_id', s.org.id).eq('category', 'spend').eq('status', 'open').not('amount_cents', 'is', null).order('created_at', { ascending: false }).limit(1).maybeSingle();
  const defaultQuote = Number((mo as any)?.amount_cents ?? 0) || 0;
  // Payment months the club has written down: in a component's cost note ("bid for March 2027 work") or the spending motion.
  const known: Known = knownPaymentMonths(cap.components as any[]);
  const motionMonth = parseMonthYear((mo as any)?.body);
  // Who must approve each way of paying, from the club's own verified rules (generic only if none is on file).
  const rules = await orgRules(s.org.id);
  const approval = { assessment: memberApprovalNote(rules, 'assessment', s.org.name), borrowing: memberApprovalNote(rules, 'borrowing', s.org.name) };

  return (
    <div className="space-y-6">
      <PageHead eyebrow="Capital & reserves" title="What the club owns, and what it will cost to keep" />
      {plan ? (
        <CapitalPlanner plan={plan} components={comps.map((c) => ({ id: c.id, name: c.name, category: c.category, install_year: c.install_year, useful_life: c.useful_life, remaining_life_override: c.remaining_life_override, cost_cents: c.cost_cents, condition: c.condition ?? null, cost_year: c.cost_year ?? null }))} defaultQuote={defaultQuote} known={known} defaultPayMonth={motionMonth} approval={approval}
          settings={{ reserve_cents: st!.reserve_cents, committed_cents: st!.committed_cents, floor_cents: st!.floor_cents, annual_contribution_cents: st!.annual_contribution_cents, inflation_pct: Number(st!.inflation_pct), interest_pct: Number(st!.interest_pct), member_units: Number(st!.member_units) || 0, as_of: st!.as_of ?? null }}
          percentFunded={cap.percentFunded} percentFundedHint={`cash after commitments ÷ fully funded balance, today (the same in every scenario). ${METRIC_REFERENCE.percent_funded.text}`} />
      ) : <Card title="Reserve plan"><p className="text-base text-[#55534E]">Enter the reserve settings below to see the projection.</p></Card>}

      <Card title="Reserve settings">
        {canEdit ? <ReserveSettingsForm s={st} /> : <p className="text-base text-[#55534E]">Set by the treasurer.</p>}
      </Card>

      <Card title={`Components (${comps.length})`} action={canEdit ? <ComponentEditor c={null} /> : null}>
        <div className="mb-4">
          <p className="text-sm text-[#55534E]">Rated life is an estimate. Inspection determines actual condition.</p>
          <Disclosure summary="How useful life works">
            <p className="max-w-prose text-sm leading-relaxed text-[#55534E]">“Past rated life” means the install year plus the expected life has passed. That’s a calendar estimate, not proof the work is needed now: a component can outlast its rating, or fail early. Only an inspection (entered as “years left”) confirms it. The projection schedules past-life items in {cap.planYear} until someone records a condition check.</p>
          </Disclosure>
        </div>
        {/* Phones: one card per component instead of a sideways-scrolling table. */}
        <ul className="divide-y divide-[#EFE9DE] rounded-lg border border-[#EFE9DE] sm:hidden">
          {comps.map((c: any) => {
            const left = remainingLife(c, cap.year); const ds = dueStatus(c, cap.year);
            return (
              <li key={c.id} className="space-y-2 px-4 py-3">
                <div className="flex items-start justify-between gap-3">
                  <p className="min-w-0 font-semibold">{c.name}</p>
                  <p className="shrink-0 font-semibold tabular-nums">{usd(c.cost_cents)}</p>
                </div>
                <p className="text-[13px] text-[#6B675F]">{c.category}{c.cost_source ? ` · ${c.cost_source}` : ''}{c.cost_year ? ` · ${c.cost_year} dollars` : ''}</p>
                {/* One factual label when the status already names the condition ("Past rated life · Poor condition"); otherwise status and condition side by side. */}
                <div className="flex flex-wrap items-center gap-2"><Badge tone={DUE_TONE[ds]}>{DUE_LABEL[ds]}</Badge>{ds !== 'past_life_poor' && <Badge tone={c.condition === 'critical' || c.condition === 'poor' ? 'red' : c.condition === 'fair' ? 'amber' : 'green'}>{`${String(c.condition).charAt(0).toUpperCase()}${String(c.condition).slice(1)} condition`}</Badge>}</div>
                <p className="text-sm tabular-nums text-[#3F3D39]">Installed {c.install_year} · {c.useful_life}-year life · {c.remaining_life_override != null ? `${left} years left (inspected)` : `${left} years left`}</p>
                {canEdit && <ComponentEditor c={c} />}
              </li>
            );
          })}
        </ul>
        <div className="hidden overflow-x-auto sm:block">
          <table className="w-full min-w-[720px] text-[15px]">
            <thead className="text-left text-[13px] text-[#55534E]"><tr><th className="py-2">Component</th><th>Installed</th><th>Life</th><th>Years left</th><th>Status</th><th>Condition</th><th className="text-right">Replacement cost</th><th></th></tr></thead>
            <tbody>
              {comps.map((c: any) => {
                const left = remainingLife(c, cap.year); const ds = dueStatus(c, cap.year);
                return (
                  <tr key={c.id} className="border-t border-[#F3EFE7]">
                    <td className="py-3 pr-3"><p className="font-semibold">{c.name}</p><p className="text-[13px] text-[#6B675F]">{c.category}{c.cost_source ? ` · ${c.cost_source}` : ''}{c.cost_year ? ` · ${c.cost_year} dollars` : ''}</p></td>
                    <td>{c.install_year}</td><td>{c.useful_life} yrs</td>
                    <td>{c.remaining_life_override != null ? `${left} (inspected)` : left}</td>
                    <td className="pr-3"><Badge tone={DUE_TONE[ds]}>{DUE_LABEL[ds]}</Badge></td>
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

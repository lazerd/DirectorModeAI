import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { computeMetrics, briefInsights, type Line } from './finance';
import { reservePlan, deferredCents, fullyFundedBalance, type Component, type ReserveSettings } from './reserve';

/** Build (or rebuild) the draft Treasurer's Brief for a period from its mapped lines and the capital plan. */
export async function buildBrief(orgId: string, periodId: string) {
  const db = getSupabaseAdmin();
  const { data: period } = await db.from('br_fin_periods').select('*').eq('id', periodId).eq('org_id', orgId).single();
  const { data: lines } = await db.from('br_fin_lines').select('account, statement, category, actual_cents, budget_cents, prior_cents').eq('period_id', periodId);
  const cap = await capitalSnapshot(orgId);
  const days = Math.max(1, Math.round((new Date(period.period_end).getTime() - new Date(period.period_start).getTime()) / 86_400_000) + 1);
  const r = computeMetrics((lines ?? []) as Line[], { periodDays: days, memberUnits: cap.settings?.member_units ?? null });
  const insights = briefInsights(r.metrics, {
    balanced: r.balanced, unmapped: r.unmapped.length,
    reserveFirstShortYear: cap.firstShort, deferredCents: cap.deferred, percentFunded: cap.percentFunded,
    reserveWorstYear: cap.plan?.baseline.check.worstYear ?? null, reserveGapCents: cap.plan?.baseline.check.gap ?? null, reserveFirstYearGapCents: cap.plan?.firstYearGap ?? null,
  });
  const metrics = Object.fromEntries(r.metrics.map((m) => [m.id, m]));
  if (cap.percentFunded != null) metrics.percent_funded = { id: 'percent_funded', label: 'Reserve percent funded', value: cap.percentFunded, unit: 'ratio', state: 'verified', formula: 'Reserve cash after commitments ÷ fully funded balance (each component’s cost × elapsed share of its life)' } as any;
  if (cap.deferred) metrics.deferred_maintenance = { id: 'deferred_maintenance', label: 'Components past their rated life', value: cap.deferred, unit: 'USD', state: 'verified', formula: 'Replacement cost of components whose install year + useful life has passed. Elapsed life, not an inspection: confirm condition before treating it as overdue.' } as any;

  const { data: existing } = await db.from('br_briefs').select('id, status').eq('period_id', periodId).maybeSingle();
  if (existing && existing.status === 'approved') return existing.id;
  if (existing) {
    await db.from('br_briefs').update({ insights, metrics, status: 'draft' }).eq('id', existing.id);
    return existing.id;
  }
  const { data } = await db.from('br_briefs').insert({ org_id: orgId, period_id: periodId, insights, metrics }).select('id').single();
  return data!.id;
}

export async function capitalSnapshot(orgId: string) {
  const db = getSupabaseAdmin();
  const [{ data: comps }, { data: settings }] = await Promise.all([
    db.from('br_components').select('*').eq('org_id', orgId).order('install_year'),
    db.from('br_reserve_settings').select('*').eq('org_id', orgId).maybeSingle(),
  ]);
  const year = new Date().getFullYear();
  const cs = (comps ?? []) as (Component & Record<string, any>)[];
  const planYear = new Date().getMonth() >= 9 ? year + 1 : year;
  if (!settings) return { components: cs, settings: null, rows: [], plan: null, planYear, firstShort: null, deferred: deferredCents(cs, year), ffb: fullyFundedBalance(cs, year), percentFunded: null as number | null, year };
  const s = settings as ReserveSettings;
  // From October on, this year's remaining work can't realistically happen before year end, so the
  // projection starts with next year: overdue work lands there instead of in a year that's nearly over.
  // One plan (reserve.ts) feeds the chart, the reconciliation table, the brief, Ask and the AI connector.
  const plan = reservePlan(cs, s, planYear, { years: 30 });
  const rows = plan.baseline.rows;
  const ffb = fullyFundedBalance(cs, year);
  return {
    components: cs, settings: s, rows, year, planYear, plan,
    firstShort: plan.baseline.check.firstShort,
    deferred: deferredCents(cs, year), ffb,
    percentFunded: ffb > 0 ? (s.reserve_cents - s.committed_cents) / ffb : null,
  };
}

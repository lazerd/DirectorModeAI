import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { computeMetrics, briefInsights, type Line } from './finance';
import { CAT, mappingConflict } from './usfrc';
import { reservePlan, deferredCents, fullyFundedBalance, type Component, type ReserveSettings } from './reserve';

/** Build (or rebuild) the draft Treasurer's Brief for a period from its mapped lines and the capital plan. */
export async function buildBrief(orgId: string, periodId: string) {
  const db = getSupabaseAdmin();
  const { data: period } = await db.from('br_fin_periods').select('*').eq('id', periodId).eq('org_id', orgId).single();
  const { data: lines } = await db.from('br_fin_lines').select('account, statement, category, actual_cents, budget_cents, prior_cents').eq('period_id', periodId);
  const cap = await capitalSnapshot(orgId);
  const { data: org } = await db.from('br_orgs').select('settings').eq('id', orgId).maybeSingle();
  const target = Number((org?.settings as any)?.finance_targets?.operating_result_cents);
  const days = Math.max(1, Math.round((new Date(period.period_end).getTime() - new Date(period.period_start).getTime()) / 86_400_000) + 1);
  const r = computeMetrics((lines ?? []) as Line[], { periodDays: days, memberUnits: cap.settings?.member_units ?? null });
  const insights = briefInsights(r.metrics, {
    balanced: r.balanced, unmapped: r.unmapped.length, totals: r.totals,
    targets: Number.isFinite(target) && target !== 0 ? { operating_result_cents: target } : undefined,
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

export type MappingChange = { id: string; account: string; from: string | null; to: string | null; conflict: string | null };

/**
 * Change account mappings. Moving a line between categories changes what the brief and the AI see,
 * so: nothing changes without the caller's confirmation; any brief built on the old mapping that
 * was approved (or in review) goes back to draft with a record of what moved, and is rebuilt.
 * Directors and AI assistants only ever read approved briefs, so they see nothing until the
 * treasurer approves the new figures.
 */
export async function remapLines(orgId: string, who: string, mappings: { id: string; category: string | null }[], confirmed: boolean) {
  const db = getSupabaseAdmin();
  const ids = mappings.map((m) => m.id);
  if (!ids.length) return { changes: [] as MappingChange[], reopened: 0 };
  const { data: old } = await db.from('br_fin_lines').select('id, period_id, account, category').eq('org_id', orgId).in('id', ids);
  const byId = new Map((old ?? []).map((l) => [l.id, l]));
  const changes: (MappingChange & { period_id: string })[] = [];
  for (const m of mappings) {
    const o = byId.get(m.id);
    const to = m.category && CAT[m.category] ? m.category : null;
    if (!o || (o.category ?? null) === to) continue;
    changes.push({ id: o.id, period_id: o.period_id, account: o.account, from: o.category ?? null, to, conflict: mappingConflict(o.account, to) });
  }
  if (changes.length && !confirmed) throw new Error('Confirm the mapping change first: it sends an approved brief back for re-approval.');
  for (const m of mappings) if (byId.has(m.id)) {
    const c = changes.find((x) => x.id === m.id);
    await db.from('br_fin_lines').update(c ? { category: c.to, mapping_approved: true } : { mapping_approved: true }).eq('id', m.id).eq('org_id', orgId);
  }
  let reopened = 0;
  for (const periodId of Array.from(new Set(changes.map((c) => c.period_id)))) {
    const moved = changes.filter((c) => c.period_id === periodId).map(({ period_id, ...c }) => ({ ...c, from_label: c.from ? CAT[c.from]?.label ?? c.from : null, to_label: c.to ? CAT[c.to]?.label ?? c.to : null }));
    const { data: br } = await db.from('br_briefs').select('id, status').eq('period_id', periodId).eq('org_id', orgId).maybeSingle();
    if (br && br.status !== 'draft') {
      await db.from('br_briefs').update({ status: 'draft', approved_by: null, approved_at: null, reopened: { reason: 'mapping_changed', at: new Date().toISOString(), by: who, previous_status: br.status, changes: moved } }).eq('id', br.id);
      await db.from('br_fin_periods').update({ status: 'draft' }).eq('id', periodId).eq('org_id', orgId);
      reopened++;
    }
    await buildBrief(orgId, periodId);
  }
  return { changes: changes.map(({ period_id, ...c }) => c), reopened };
}

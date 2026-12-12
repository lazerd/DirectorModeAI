import 'server-only';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import type { Session } from './access';
import { activeRole, todayISO } from './boundary';
import { aiPolicy } from './aiPolicy';
import { accessReview, roleSurvivesRemoval, type PersonRow } from './security';
import { liveGrantEmails } from './accessOps';

/** Who may open Security & Access and change AI permissions: president, secretary, GM or administrator. */
export const canSeeSecurity = (s: Session) => s.can.manage || s.can.gm;
/** Who may remove someone's access or revoke a connector: president, secretary or administrator. */
export const canRemoveAccess = (s: Session) => s.can.manage;
/**
 * Who may open the screen at all (review 9): the officers above to change things; voting directors read-only, so
 * they can see who controls the club's records; on the sample club, any visitor (read-only unless they act as an
 * officer). The API checks every change separately (security.ts securityOpRefusal).
 */
export const canViewSecurity = (s: Session) => canSeeSecurity(s) || s.can.vote || s.org.is_demo;

/** Sample club only: the officer personas a visitor can switch to to try the controls. */
export async function demoOfficerPersonas(s: Session): Promise<{ id: string; name: string; role: string }[]> {
  if (!s.org.is_demo) return [];
  const { data } = await getSupabaseAdmin().from('br_people').select('id, name, br_roles(role)').eq('org_id', s.org.id).eq('is_demo_persona', true).order('name');
  const order = ['president', 'secretary', 'gm'];
  return ((data ?? []) as any[])
    .map((p) => ({ id: p.id as string, name: p.name as string, role: order.find((k) => (p.br_roles ?? []).some((r: any) => r.role === k)) ?? '' }))
    .filter((p) => p.role && p.id !== s.person.id)
    .sort((a, b) => order.indexOf(a.role) - order.indexOf(b.role));
}

/** Everything the Security & Access screen shows, read fresh. */
export async function securityOverview(s: Session) {
  const db = getSupabaseAdmin();
  const today = todayISO();
  const nowIso = new Date().toISOString();
  const since90 = new Date(Date.now() - 90 * 86400_000).toISOString();
  const [{ data: people }, { data: ops }, { data: lastExport }, { data: lastPolicy }, { data: removals }] = await Promise.all([
    db.from('br_people').select('id, name, email, is_demo_persona, access_removed_on, mcp_connected_at, mcp_first_connected_at, mcp_client, cal_token, br_roles(id, role, voting, committee, term_start, term_end)').eq('org_id', s.org.id).order('name'),
    db.from('br_operator_access').select('operator_email, operator_kind, path, action, reason, created_at').eq('org_id', s.org.id).gte('created_at', since90).order('created_at', { ascending: false }).limit(200),
    db.from('br_audit').select('created_at, detail').eq('org_id', s.org.id).eq('action', 'records_exported').order('created_at', { ascending: false }).limit(1).maybeSingle(),
    db.from('br_audit').select('created_at, detail').eq('org_id', s.org.id).eq('action', 'ai_permissions_set').order('created_at', { ascending: false }).limit(1).maybeSingle(),
    db.from('br_audit').select('created_at, detail').eq('org_id', s.org.id).in('action', ['access_removed', 'connector_revoked']).order('created_at', { ascending: false }).limit(10),
  ]);
  // Demo-board guests are prospects trying the product: never listed.
  const rows: PersonRow[] = (people ?? []).map((p: any) => ({ ...p, roles: (p.br_roles ?? []).filter((r: any) => r.role !== 'guest') })).filter((p) => p.roles.length);
  const live = await liveGrantEmails(db, rows.map((p) => p.email), nowIso);
  const review = accessReview(rows, today, live);
  return {
    today, review, policy: aiPolicy(s.org),
    operatorAccess: (ops ?? []) as { operator_email: string; operator_kind: string; path: string | null; action: string | null; reason: string | null; created_at: string }[],
    lastExport: lastExport ? { at: lastExport.created_at as string, by: (lastExport.detail as any)?.by ?? null } : null,
    lastPolicyChange: lastPolicy ? { at: lastPolicy.created_at as string, by: (lastPolicy.detail as any)?.by ?? null } : null,
    recentRemovals: (removals ?? []).map((r: any) => ({ at: r.created_at as string, person: r.detail?.person ?? null, by: r.detail?.by ?? null, kind: r.detail?.roles_ended ? 'access_removed' : 'connector_revoked' })),
    people: rows.map((p) => ({ id: p.id, name: p.name, current: p.roles.some((r) => activeRole(r, today) && roleSurvivesRemoval(r, p.access_removed_on)) })),
  };
}

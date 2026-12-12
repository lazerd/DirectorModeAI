import 'server-only';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { logPath, type OperatorKind } from './security';

/**
 * The operator-access log (br_operator_access, migration boardroom_021_security.sql): an application-level
 * record of ClubMode's own access to a real club's pages, API and AI connector. It records who, which club,
 * the path or action, the reason given and when. Never record contents.
 *
 * What it does NOT capture: anyone reading the database directly (Supabase dashboard, SQL, service-role
 * scripts). The public security page says so.
 */

export const OPERATOR_REASON_COOKIE = (orgId: string) => `br_opr_${orgId.replace(/-/g, '').slice(0, 16)}`;

// One serverless instance sees the same page load call getSession several times (layout, page, components):
// write one row per operator, club and path per minute.
const recent = new Map<string, number>();

export async function recordOperatorAccess(e: { orgId: string; email: string; kind: OperatorKind; path?: string | null; action?: string | null; reason?: string | null }) {
  const path = logPath(e.path);
  const key = `${e.orgId}|${e.email}|${path}|${e.action ?? ''}`;
  const now = Date.now();
  if ((recent.get(key) ?? 0) > now - 60_000) return;
  recent.set(key, now);
  if (recent.size > 500) for (const [k, t] of recent) if (t < now - 60_000) recent.delete(k);
  try {
    const { error } = await getSupabaseAdmin().from('br_operator_access').insert({
      org_id: e.orgId, operator_email: e.email, operator_kind: e.kind, path, action: e.action ?? null, reason: e.reason ?? null,
    });
    if (error) throw error;
  } catch (err: any) {
    // Never block the request on the log, but say so in the server log.
    console.error('[boardroom] operator access log failed', err?.message ?? err);
  }
}

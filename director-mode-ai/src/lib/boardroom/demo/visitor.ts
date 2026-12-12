import 'server-only';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { DEMO_VISITOR_COOKIE } from './sample';
import { DEMO_ROW_TTL_MS, overlayAssignments } from './visible';

/**
 * The demo visitor reading this request (cookie br_demo_visitor), or null. Used where there's no
 * session at hand (readiness). Outside a request (scripts, tests) there's no visitor.
 */
export async function currentDemoVisitor(): Promise<string | null> {
  try {
    const { cookies } = await import('next/headers');
    return (await cookies()).get(DEMO_VISITOR_COOKIE)?.value || null;
  } catch { return null; }
}

/** This visitor's own sample papers on a demo board (none on a real board, or for no visitor). */
export async function visitorPapers(orgId: string, visitor: string | null | undefined): Promise<{ motion_id: string | null; kind: string | null; title: string }[]> {
  if (!visitor) return [];
  const { data, error } = await getSupabaseAdmin().from('br_attachments').select('motion_id, kind, title').eq('org_id', orgId).eq('demo_visitor', visitor).eq('restricted', false);
  return error ? [] : data ?? [];
}

/** Assignments as this visitor sees them: their own sample papers close the matching ones. */
export async function assignmentsForVisitor<T extends { motion_id?: string | null; source_key?: string | null; status: string; notes?: string | null }>(orgId: string, isDemo: boolean, visitor: string | null | undefined, rows: T[]): Promise<T[]> {
  if (!isDemo || !visitor) return rows;
  return overlayAssignments(rows, await visitorPapers(orgId, visitor));
}

/** Clear visitors' sample papers older than a day. Cheap; run on demo entry and on each sample attach. */
export async function pruneDemoRows() {
  await getSupabaseAdmin().from('br_attachments').delete().not('demo_visitor', 'is', null).lt('created_at', new Date(Date.now() - DEMO_ROW_TTL_MS).toISOString());
}

/** "Reset sample": take this visitor's sample papers off. */
export async function resetDemoVisitor(visitor: string) {
  await getSupabaseAdmin().from('br_attachments').delete().eq('demo_visitor', visitor);
}

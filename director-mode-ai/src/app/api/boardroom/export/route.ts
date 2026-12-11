import { NextResponse } from 'next/server';
import { getSession } from '@/lib/boardroom/access';
import { getSupabaseAdmin } from '@/lib/supabase/admin';

/**
 * "Your board's records are yours. Export anytime." Everything the club has put into Boardroom, as one
 * JSON file, for the president, secretary or an administrator. Secret ballots stay unlinked from voters
 * in the export exactly as they are in the database.
 */
export const dynamic = 'force-dynamic';
export const maxDuration = 120;

const TABLES = [
  'br_people', 'br_roles', 'br_documents', 'br_doc_versions', 'br_sections', 'br_rules', 'br_meetings', 'br_agenda_items',
  'br_minutes', 'br_motions', 'br_decisions', 'br_action_items', 'br_conflicts', 'br_polls', 'br_fin_periods', 'br_fin_lines',
  'br_briefs', 'br_components', 'br_objectives', 'br_reserve_settings', 'br_audit',
];
/** Child tables with no org_id: fetched through their parent's ids. */
const CHILDREN: [string, string, string][] = [
  ['br_attendance', 'meeting_id', 'meetings'], ['br_motion_versions', 'motion_id', 'motions'], ['br_votes', 'motion_id', 'motions'],
  ['br_recusals', 'motion_id', 'motions'], ['br_ballots', 'motion_id', 'motions'], ['br_ballot_turnout', 'motion_id', 'motions'],
  ['br_poll_answers', 'poll_id', 'polls'], ['br_poll_turnout', 'poll_id', 'polls'],
];

export async function GET() {
  const s = await getSession();
  if (!s) return NextResponse.json({ error: 'Sign in first.' }, { status: 401 });
  if (!s.can.manage || s.org.is_demo) return NextResponse.json({ error: 'Only the president, secretary or an administrator can export the board’s records.' }, { status: 403 });
  const db = getSupabaseAdmin();
  const out: Record<string, unknown> = { club: s.org, exported_at: new Date().toISOString(), exported_by: s.email };
  for (const t of TABLES) {
    const rows: unknown[] = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await db.from(t).select('*').eq('org_id', s.org.id).range(from, from + 999);
      if (error) { out[`${t}_error`] = error.message; break; }
      rows.push(...(data ?? []));
      if ((data ?? []).length < 1000) break;
    }
    out[t.replace(/^br_/, '')] = rows;
  }
  for (const [t, key, parent] of CHILDREN) {
    const ids = ((out[parent] as any[]) ?? []).map((r) => r.id);
    const rows: unknown[] = [];
    for (let i = 0; i < ids.length; i += 200) {
      const { data, error } = await db.from(t).select('*').in(key, ids.slice(i, i + 200));
      if (error) { out[`${t}_error`] = error.message; break; }
      rows.push(...(data ?? []));
    }
    out[t.replace(/^br_/, '')] = rows;
  }
  await db.from('br_audit').insert({ org_id: s.org.id, person_id: s.realPerson?.id ?? null, action: 'records_exported', target: s.org.id, detail: { by: s.email } });
  const name = `${s.org.slug}-boardroom-export-${new Date().toISOString().slice(0, 10)}.json`;
  return new NextResponse(JSON.stringify(out, null, 1), { headers: { 'content-type': 'application/json; charset=utf-8', 'content-disposition': `attachment; filename="${name}"` } });
}

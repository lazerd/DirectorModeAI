/**
 * POST { host?, v?, kinds? } — a club computer asks for its next job: Sleepy Hollow's worker
 * (Bearer BRIDGE_SECRET) or a paired ClubMode Connector (Bearer its key). Only the caller's
 * club's jobs, and only kinds it may run (see kindFilter). Every call is also its heartbeat.
 * Jobs older than a day are left alone (stale). A job is handed out once: the claim is a
 * single conditional update, so two computers at one club can never both get it.
 */
import { NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { bridgeCaller, cleanHost, kindFilter } from '@/lib/bridge/auth';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  const caller = await bridgeCaller(req);
  if (!caller) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  const body = await req.json().catch(() => ({}));
  const filter = kindFilter(caller, body?.kinds);
  const db = getSupabaseAdmin();
  const club = caller.clubId;
  const v = typeof body?.v === 'string' || typeof body?.v === 'number' ? String(body.v).slice(0, 20) : null;
  await db.from('bridge_workers').upsert({ club_id: club, seen_at: new Date().toISOString(), info: { host: cleanHost(body?.host), v, connector: caller.connectorId, kinds: 'only' in filter ? filter.only : null } });
  if ('only' in filter && !filter.only.length) return NextResponse.json({ job: null });
  for (let i = 0; i < 3; i++) {
    let q = db.from('bridge_jobs').select('id').eq('status', 'queued').eq('club_id', club)
      .gte('created_at', new Date(Date.now() - 86_400_000).toISOString());
    q = 'only' in filter ? q.in('kind', filter.only) : q.not('kind', 'in', `(${filter.not.join(',')})`);
    const { data: next } = await q.order('created_at').limit(1).maybeSingle();
    if (!next) return NextResponse.json({ job: null });
    const { data: claimed } = await db.from('bridge_jobs').update({ status: 'running', claimed_at: new Date().toISOString() })
      .eq('id', (next as any).id).eq('club_id', club).eq('status', 'queued').select('id, kind, input').maybeSingle();
    if (claimed) return NextResponse.json({ job: claimed });
  }
  return NextResponse.json({ job: null });
}

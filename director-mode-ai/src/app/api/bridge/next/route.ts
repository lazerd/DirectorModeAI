/**
 * POST { host?, v?, kinds? } — a club computer asks for its next job: Sleepy Hollow's worker
 * (Bearer BRIDGE_SECRET) or a paired ClubMode Connector (Bearer its key). Only the caller's
 * club's jobs, and only kinds it says it can run. Every call is also its heartbeat.
 * Jobs older than a day are left alone (stale).
 */
import { NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { bridgeCaller } from '@/lib/bridge/auth';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  const caller = await bridgeCaller(req);
  if (!caller) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  const body = await req.json().catch(() => ({}));
  const kinds: string[] | null = Array.isArray(body?.kinds) && body.kinds.length ? body.kinds.map(String).slice(0, 60) : null;
  const db = getSupabaseAdmin();
  const club = caller.clubId;
  await db.from('bridge_workers').upsert({ club_id: club, seen_at: new Date().toISOString(), info: { host: String(body?.host ?? '').slice(0, 60), v: body?.v ?? null, connector: caller.connectorId, kinds } });
  for (let i = 0; i < 3; i++) {
    let q = db.from('bridge_jobs').select('id').eq('status', 'queued').eq('club_id', club)
      .gte('created_at', new Date(Date.now() - 86_400_000).toISOString());
    if (kinds) q = q.in('kind', kinds);
    const { data: next } = await q.order('created_at').limit(1).maybeSingle();
    if (!next) return NextResponse.json({ job: null });
    const { data: claimed } = await db.from('bridge_jobs').update({ status: 'running', claimed_at: new Date().toISOString() })
      .eq('id', (next as any).id).eq('status', 'queued').select('id, kind, input').maybeSingle();
    if (claimed) return NextResponse.json({ job: claimed });
  }
  return NextResponse.json({ job: null });
}

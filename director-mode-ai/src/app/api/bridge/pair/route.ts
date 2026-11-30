/**
 * ClubMode Connector pairing (11/29/26).
 * POST { host, kinds }       -> { key, code, textTo }   a new connector; no auth (the key is useless until paired)
 * GET  (Bearer <its key>)    -> { paired, club? }       the connector polls until the director texts CONNECT <code>
 * DELETE (Bearer <its key>)  -> { ok }                  the uninstaller turns its own key off for good
 */
import { NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { bearer, cleanKinds, hashKey, revokeConnector, startPairing } from '@/lib/bridge/auth';
import { SMS_NUMBER } from '@/lib/textstaff/channels';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  const b = await req.json().catch(() => ({}));
  try {
    const { key, code } = await startPairing(String(b?.host ?? ''), cleanKinds(b?.kinds));
    return NextResponse.json({ key, code, textTo: SMS_NUMBER, expiresMinutes: 30 });
  } catch (e) {
    const busy = (e as Error).message === 'busy';
    return NextResponse.json({ error: busy ? 'too many computers are connecting right now, try again in a few minutes' : 'could not make a pairing code' }, { status: busy ? 429 : 500 });
  }
}

export async function GET(req: Request) {
  const key = bearer(req);
  if (!key.startsWith('cmc_')) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  const db = getSupabaseAdmin();
  const { data } = await db.from('bridge_connectors').select('club_id, revoked_at, pair_expires').eq('token_hash', hashKey(key)).maybeSingle();
  const c = data as { club_id: string | null; revoked_at: string | null; pair_expires: string | null } | null;
  if (!c) return NextResponse.json({ error: 'unknown' }, { status: 404 });
  if (c.revoked_at) return NextResponse.json({ paired: false, revoked: true });
  if (!c.club_id) return NextResponse.json({ paired: false, expired: !!c.pair_expires && new Date(c.pair_expires) < new Date() });
  const { data: club } = await db.from('cc_clubs').select('name').eq('id', c.club_id).maybeSingle();
  return NextResponse.json({ paired: true, club: (club as { name?: string } | null)?.name ?? 'your club' });
}

export async function DELETE(req: Request) {
  const ok = await revokeConnector(bearer(req));
  return ok ? NextResponse.json({ ok: true }) : NextResponse.json({ error: 'unauthorized' }, { status: 401 });
}

/**
 * ClubMode Connector pairing (11/29/26).
 * POST { host, kinds }       -> { key, code, textTo }   a new connector; no auth (the key is useless until paired)
 * GET  (Bearer <its key>)    -> { paired, club? }       the connector polls until the director texts CONNECT <code>
 */
import { NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { hashKey, startPairing } from '@/lib/bridge/auth';
import { SMS_NUMBER } from '@/lib/textstaff/channels';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  const b = await req.json().catch(() => ({}));
  const kinds = Array.isArray(b?.kinds) ? b.kinds.map(String).filter((k: string) => /^[a-z0-9_]{2,40}$/.test(k)) : [];
  try {
    const { key, code } = await startPairing(String(b?.host ?? 'club computer'), kinds);
    return NextResponse.json({ key, code, textTo: SMS_NUMBER, expiresMinutes: 30 });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}

export async function GET(req: Request) {
  const key = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/, '');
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

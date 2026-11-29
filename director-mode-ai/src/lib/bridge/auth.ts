import { createHash, randomBytes, randomInt } from 'crypto';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { clubspotClubId } from './jobs';

/*
 * Who is calling the bridge API. Two kinds of caller:
 *  - Sleepy Hollow's original worker (court-booker/clubmode-bridge.js), Bearer BRIDGE_SECRET.
 *  - A ClubMode Connector installed at a club, Bearer <its own key>, bound to one club by pairing.
 * Every bridge route serves only the caller's club.
 */
export interface BridgeCaller { clubId: string; connectorId: string | null }

export const hashKey = (k: string) => createHash('sha256').update(k).digest('hex');

export async function bridgeCaller(req: Request): Promise<BridgeCaller | null> {
  const auth = req.headers.get('authorization') ?? '';
  const key = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  if (!key) return null;
  if (process.env.BRIDGE_SECRET && key === process.env.BRIDGE_SECRET) return { clubId: clubspotClubId(), connectorId: null };
  if (!key.startsWith('cmc_')) return null;
  const { data } = await getSupabaseAdmin().from('bridge_connectors').select('id, club_id, revoked_at').eq('token_hash', hashKey(key)).maybeSingle();
  const c = data as { id: string; club_id: string | null; revoked_at: string | null } | null;
  if (!c || !c.club_id || c.revoked_at) return null;
  return { clubId: c.club_id, connectorId: c.id };
}

/** A new connector asks to pair: it gets its key and a 6-digit code for the director to text. */
export async function startPairing(host: string, kinds: string[]) {
  const db = getSupabaseAdmin();
  const key = 'cmc_' + randomBytes(24).toString('base64url');
  for (let i = 0; i < 5; i++) {
    const code = String(randomInt(100000, 1000000));
    const { data: clash } = await db.from('bridge_connectors').select('id').eq('pair_code', code).gt('pair_expires', new Date().toISOString()).maybeSingle();
    if (clash) continue;
    const { error } = await db.from('bridge_connectors').insert({ token_hash: hashKey(key), pair_code: code, pair_expires: new Date(Date.now() + 30 * 60_000).toISOString(), host: host.slice(0, 60), kinds: kinds.slice(0, 60) });
    if (!error) return { key, code };
  }
  throw new Error('could not make a pairing code');
}

/** The director texted CONNECT <code>: bind that connector to their club (one connector per club stays live). */
export async function claimPairing(code: string, clubId: string, userId: string): Promise<{ ok: true; host: string } | { ok: false }> {
  const db = getSupabaseAdmin();
  const { data } = await db.from('bridge_connectors').select('id, host').eq('pair_code', code).is('club_id', null).gt('pair_expires', new Date().toISOString()).maybeSingle();
  const c = data as { id: string; host: string | null } | null;
  if (!c) return { ok: false };
  await db.from('bridge_connectors').update({ revoked_at: new Date().toISOString() }).eq('club_id', clubId).is('revoked_at', null);
  await db.from('bridge_connectors').update({ club_id: clubId, user_id: userId, paired_at: new Date().toISOString(), pair_code: null, pair_expires: null }).eq('id', c.id);
  return { ok: true, host: c.host || 'your computer' };
}

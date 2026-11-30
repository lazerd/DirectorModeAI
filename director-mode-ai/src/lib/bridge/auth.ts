import { createHash, randomBytes, randomInt, timingSafeEqual } from 'crypto';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { clubspotClubId } from './jobs';

/*
 * Who is calling the bridge API. Two kinds of caller:
 *  - Sleepy Hollow's original worker (court-booker/clubmode-bridge.js), Bearer BRIDGE_SECRET.
 *    It is bound to Sleepy Hollow's club id only, and never receives Connector-only job kinds.
 *  - A ClubMode Connector installed at a club, Bearer <its own key>, bound to one club by pairing.
 * Every bridge route serves only the caller's club.
 */
export interface BridgeCaller { clubId: string; connectorId: string | null }

/** Job kinds only an installed Connector runs. The legacy worker has no handler for them. */
export const CONNECTOR_KINDS = ['connector_status', 'connector_site_check', 'clubessential_import'] as const;
/** Pairing codes waiting to be texted, across all clubs. Past this, new requests are refused:
 *  it stops anyone from holding a large share of the 900,000 codes and catching a mistyped one. */
export const MAX_PENDING_PAIRINGS = 500;

const KEY_RE = /^cmc_[A-Za-z0-9_-]{20,80}$/;
export const hashKey = (k: string) => createHash('sha256').update(k).digest('hex');
export const isUuid = (s: unknown): s is string => typeof s === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);
/** A computer name as we store it and text it back: letters, digits, space, dot, dash, underscore. */
export const cleanHost = (h: unknown) => String(h ?? '').replace(/[^\w .-]/g, '').trim().slice(0, 60) || 'club computer';
export const cleanKinds = (k: unknown): string[] => (Array.isArray(k) ? k.map(String).filter((x) => /^[a-z0-9_]{2,40}$/.test(x)).slice(0, 60) : []);

export const bearer = (req: Request) => {
  const auth = req.headers.get('authorization') ?? '';
  return auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
};

/** The first club's shared secret. Never matches when the secret is not configured; compared in constant time. */
export function isLegacySecret(key: string): boolean {
  const secret = process.env.BRIDGE_SECRET;
  if (!secret || !key) return false;
  return timingSafeEqual(createHash('sha256').update(key).digest(), createHash('sha256').update(secret).digest());
}

export async function bridgeCaller(req: Request): Promise<BridgeCaller | null> {
  const key = bearer(req);
  if (!key) return null;
  if (isLegacySecret(key)) return { clubId: clubspotClubId(), connectorId: null };
  if (!KEY_RE.test(key)) return null;
  const { data } = await getSupabaseAdmin().from('bridge_connectors').select('id, club_id, revoked_at').eq('token_hash', hashKey(key)).maybeSingle();
  const c = data as { id: string; club_id: string | null; revoked_at: string | null } | null;
  if (!c || !c.club_id || c.revoked_at) return null;
  return { clubId: c.club_id, connectorId: c.id };
}

/**
 * Which job kinds a caller may be handed.
 *  - Legacy worker: everything for its club except the Connector-only kinds ("not"), so the two
 *    programs can run side by side at one club without taking each other's work.
 *  - Connector: only kinds it names; if it names none, the three it shipped with.
 */
export function kindFilter(caller: BridgeCaller, asked: unknown): { only: string[] } | { not: string[] } {
  const kinds = cleanKinds(asked);
  if (caller.connectorId === null) {
    return kinds.length ? { only: kinds.filter((k) => !(CONNECTOR_KINDS as readonly string[]).includes(k)) } : { not: [...CONNECTOR_KINDS] };
  }
  return { only: kinds.length ? kinds : [...CONNECTOR_KINDS] };
}

/** A new connector asks to pair: it gets its key and a 6-digit code for the director to text. */
export async function startPairing(host: string, kinds: string[]) {
  const db = getSupabaseAdmin();
  const now = () => new Date().toISOString();
  // Codes nobody texted in time are dead weight: their keys can never be paired. Clear them.
  await db.from('bridge_connectors').delete().is('club_id', null).lt('pair_expires', now());
  const { data: pending } = await db.from('bridge_connectors').select('id').is('club_id', null).gt('pair_expires', now()).limit(MAX_PENDING_PAIRINGS + 1);
  if (((pending as unknown[] | null) ?? []).length >= MAX_PENDING_PAIRINGS) throw new Error('busy');
  const key = 'cmc_' + randomBytes(24).toString('base64url');
  for (let i = 0; i < 5; i++) {
    const code = String(randomInt(100000, 1000000));
    const { data: clash } = await db.from('bridge_connectors').select('id').eq('pair_code', code).gt('pair_expires', now()).maybeSingle();
    if (clash) continue;
    const { error } = await db.from('bridge_connectors').insert({ token_hash: hashKey(key), pair_code: code, pair_expires: new Date(Date.now() + 30 * 60_000).toISOString(), host: cleanHost(host), kinds: cleanKinds(kinds) });
    if (!error) return { key, code };
  }
  throw new Error('could not make a pairing code');
}

/** The director texted CONNECT <code>: bind that connector to their club (one connector per club stays live). */
export async function claimPairing(code: string, clubId: string, userId: string): Promise<{ ok: true; host: string } | { ok: false }> {
  if (!/^\d{6}$/.test(String(code)) || !clubId) return { ok: false };
  const db = getSupabaseAdmin();
  const { data } = await db.from('bridge_connectors').select('id, host').eq('pair_code', code).is('club_id', null).gt('pair_expires', new Date().toISOString()).maybeSingle();
  const c = data as { id: string; host: string | null } | null;
  if (!c) return { ok: false };
  // Bind first, and only if nobody else got there: a code works once, for one club.
  const { data: bound } = await db.from('bridge_connectors')
    .update({ club_id: clubId, user_id: userId, paired_at: new Date().toISOString(), pair_code: null, pair_expires: null })
    .eq('id', c.id).is('club_id', null).select('id').maybeSingle();
  if (!bound) return { ok: false };
  // Then retire the club's previous connector(s).
  await db.from('bridge_connectors').update({ revoked_at: new Date().toISOString() }).eq('club_id', clubId).is('revoked_at', null).neq('id', c.id);
  const host = cleanHost(c.host);
  return { ok: true, host: host === 'club computer' ? 'your computer' : host };
}

/** Turn a connector's key off for good (uninstall, or a lost computer). */
export async function revokeConnector(key: string): Promise<boolean> {
  if (!KEY_RE.test(key)) return false;
  const { data } = await getSupabaseAdmin().from('bridge_connectors').update({ revoked_at: new Date().toISOString(), pair_code: null, pair_expires: null })
    .eq('token_hash', hashKey(key)).is('revoked_at', null).select('id').maybeSingle();
  return !!data;
}

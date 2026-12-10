/**
 * R4: the "I'm in" button in a game email. A signed token names one member and one game and
 * expires at the game's start. No login: whoever holds the link can join as that member, so
 * it only ever does that one thing (join, or the waitlist when full) and the page offers undo.
 * Pure: pass the secret in.
 */
import { createHmac, timingSafeEqual } from 'crypto';

const b64 = (b: Buffer | string) => Buffer.from(b).toString('base64url');
const mac = (secret: string, body: string) => createHmac('sha256', secret).update('rirl-in:' + body).digest().subarray(0, 18);

export function signInToken(secret: string, memberId: string, eventId: string, expiresAtMs: number): string {
  const body = b64(`${memberId}.${eventId}.${Math.floor(expiresAtMs / 1000)}`);
  return `${body}.${b64(mac(secret, body))}`;
}

export type InToken = { memberId: string; eventId: string; exp: number };
export function readInToken(secret: string, token: string, now = Date.now()): InToken | null {
  if (typeof token !== 'string' || token.length > 300) return null;
  const [body, sig, extra] = token.split('.');
  if (!body || !sig || extra !== undefined) return null;
  const want = mac(secret, body);
  const got = Buffer.from(sig, 'base64url');
  if (got.length !== want.length || !timingSafeEqual(got, want)) return null;
  const [memberId, eventId, exp] = Buffer.from(body, 'base64url').toString().split('.');
  const e = Number(exp) * 1000;
  if (!memberId || !eventId || !Number.isFinite(e) || now >= e) return null;
  return { memberId, eventId, exp: e };
}

/** The player key a member gets for one game: the same every tap, so a double tap is the same RSVP. */
export const memberPlayerKey = (secret: string, memberId: string, eventId: string) =>
  createHmac('sha256', secret).update(`rirl-pk:${memberId}:${eventId}`).digest('base64url').slice(0, 24);

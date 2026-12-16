import 'server-only';
import { createHash, randomInt } from 'crypto';
import { cookies } from 'next/headers';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { sendBilledEmail } from '@/lib/email';
import { forgetDevices } from './accessOps';
import {
  CODE_TTL_MIN, DEVICE_COOKIE, DEVICE_DAYS, MAX_ATTEMPTS, cleanCode, codeEmailText, deviceToken, deviceTokenValid, hashCode, sameHash, sendRefusal,
} from './signinCodePolicy';

/**
 * Two-step email verification (sign-in codes) (boardroom_024), server side. access.ts decides who needs a code (codeNeed) and
 * refuses every Boardroom page and API call until this device has passed one; the app layout shows the code screen.
 */

/** The signing key for codes and device cookies: its own setting if present, otherwise derived from the server key. */
function secret(): string {
  const own = process.env.BOARDROOM_SIGNIN_SECRET;
  if (own) return own;
  const base = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!base) throw new Error('Sign-in codes are not configured.');
  return createHash('sha256').update(`boardroom-signin:${base}`).digest('base64url');
}

/** Keyed by email (boardroom_025), so removing someone from a board can forget their devices without their login id. */
export async function userSecurity(email: string): Promise<{ epoch: number; optIn: boolean }> {
  const { data } = await getSupabaseAdmin().from('br_user_security').select('devices_epoch, code_opt_in').eq('email', email.trim().toLowerCase()).maybeSingle();
  return { epoch: data?.devices_epoch ?? 0, optIn: !!data?.code_opt_in };
}

/** Has this browser passed a code in the last 30 days (and not been signed out of all devices since)? */
export async function deviceRemembered(userId: string, epoch: number): Promise<boolean> {
  const jar = await cookies();
  return deviceTokenValid(secret(), jar.get(DEVICE_COOKIE)?.value, userId, epoch, Date.now());
}

const devTestAddress = (email: string) => process.env.NODE_ENV !== 'production' && /@example\.(com|org)$|\.test$/i.test(email);

export async function sendSigninCode(user: { id: string; email: string }, club: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const db = getSupabaseAdmin();
  const now = Date.now();
  const { data: recent } = await db.from('br_signin_codes').select('created_at').eq('user_id', user.id).gte('created_at', new Date(now - 3600_000).toISOString());
  const refused = sendRefusal((recent ?? []).map((r) => new Date(r.created_at).getTime()), now);
  if (refused) return { ok: false, error: refused };
  const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
  // A new code replaces any earlier one.
  await db.from('br_signin_codes').update({ used_at: new Date(now).toISOString() }).eq('user_id', user.id).is('used_at', null);
  const { error } = await db.from('br_signin_codes').insert({ user_id: user.id, email: user.email, code_hash: hashCode(secret(), user.id, code), expires_at: new Date(now + CODE_TTL_MIN * 60_000).toISOString() });
  if (error) return { ok: false, error: 'Couldn’t create a code. Please try again.' };
  const text = codeEmailText(code);
  if (devTestAddress(user.email)) {
    // Local testing only (never in production): a throwaway address gets no email, the code is printed to the dev server log.
    console.log(`[boardroom sign-in code, dev only] ${user.email}: ${code}`);
    return { ok: true };
  }
  const r = await sendBilledEmail(null, {
    to: user.email, platformPaid: true, operational: true, fromName: `${club} Boardroom`,
    subject: `Your Boardroom sign-in code: ${code}`,
    html: `<div style="font-family:Georgia,serif;max-width:520px;color:#1d1b18;font-size:16px"><p>${text}</p></div>`,
    text,
  } as any);
  if (!(r as any)?.sent) return { ok: false, error: 'We couldn’t send the email just now. Please try again in a minute.' };
  return { ok: true };
}

/** Check a code. On success the code is used up and this browser is remembered for 30 days. */
export async function verifySigninCode(user: { id: string; email: string }, raw: unknown): Promise<{ ok: true } | { ok: false; error: string }> {
  const code = cleanCode(raw);
  if (!code) return { ok: false, error: 'Enter the 6 digits from the email.' };
  const db = getSupabaseAdmin();
  const nowIso = new Date().toISOString();
  const { data: row } = await db.from('br_signin_codes').select('id, code_hash, attempts, expires_at').eq('user_id', user.id).is('used_at', null).gt('expires_at', nowIso).order('created_at', { ascending: false }).limit(1).maybeSingle();
  if (!row) return { ok: false, error: 'That code has expired. Ask for a new one.' };
  if (row.attempts >= MAX_ATTEMPTS) return { ok: false, error: 'Too many wrong tries. Ask for a new code.' };
  if (!sameHash(row.code_hash, hashCode(secret(), user.id, code))) {
    await db.from('br_signin_codes').update({ attempts: row.attempts + 1 }).eq('id', row.id);
    const left = MAX_ATTEMPTS - row.attempts - 1;
    return { ok: false, error: left > 0 ? `That code isn’t right. ${left} ${left === 1 ? 'try' : 'tries'} left.` : 'Too many wrong tries. Ask for a new code.' };
  }
  // Single use: only the first request that marks it used wins.
  const { data: used } = await db.from('br_signin_codes').update({ used_at: nowIso }).eq('id', row.id).is('used_at', null).select('id');
  if (!used?.length) return { ok: false, error: 'That code was already used. Ask for a new one.' };
  const { epoch } = await userSecurity(user.email);
  const exp = Date.now() + DEVICE_DAYS * 86400_000;
  (await cookies()).set(DEVICE_COOKIE, deviceToken(secret(), user.id, epoch, exp), {
    httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax', path: '/', maxAge: DEVICE_DAYS * 86400,
  });
  return { ok: true };
}

/** Forget every remembered device for this person (they'll need a code again everywhere) and clear this browser's. */
export async function forgetAllDevices(email: string): Promise<void> {
  await forgetDevices(getSupabaseAdmin(), email, new Date().toISOString());
  (await cookies()).delete(DEVICE_COOKIE);
}

export async function setCodeOptIn(email: string, on: boolean): Promise<void> {
  const e = email.trim().toLowerCase();
  const { epoch } = await userSecurity(e);
  await getSupabaseAdmin().from('br_user_security').upsert({ email: e, devices_epoch: epoch, code_opt_in: on, updated_at: new Date().toISOString() });
}

import { createHmac, timingSafeEqual } from 'crypto';

/**
 * Two-step email verification (sign-in codes) (boardroom_024): the rules, kept pure so they can be tested.
 * The server side (sending, checking, cookies) is signinCode.ts.
 */

export const CODE_TTL_MIN = 10;
export const MAX_ATTEMPTS = 5;
export const DEVICE_DAYS = 30;
export const SEND_GAP_SEC = 30;
export const SENDS_PER_HOUR = 5;
export const DEVICE_COOKIE = 'br_dev';

/** Roles that always need a sign-in code on a real club. */
export const CODE_ROLES = ['president', 'gm', 'admin'] as const;

export type CodeNeed = { required: boolean; why: 'role' | 'club' | 'self' | null };

/**
 * Does this person need a code for this club? Never on the sample club. Always for the president, GM and
 * administrators (including ClubMode's own administrator access). For everyone when the club requires it.
 * Otherwise only if the person turned it on for themselves.
 */
export function codeNeed(a: { isDemo: boolean; roles: { role: string }[]; requireAll: boolean; optIn: boolean }): CodeNeed {
  if (a.isDemo) return { required: false, why: null };
  if (a.roles.some((r) => (CODE_ROLES as readonly string[]).includes(r.role))) return { required: true, why: 'role' };
  if (a.requireAll) return { required: true, why: 'club' };
  if (a.optIn) return { required: true, why: 'self' };
  return { required: false, why: null };
}

export const requireAllSetting = (settings: Record<string, any> | null | undefined) => settings?.require_signin_code === true;

/** Only a hash of a code is ever stored, keyed to the person so a code can't be replayed for someone else. */
export const hashCode = (secret: string, userId: string, code: string) => createHmac('sha256', secret).update(`code:${userId}:${code}`).digest('base64url');

export const sameHash = (a: string, b: string) => {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

/** A plain 6-digit entry: spaces and dashes people type are ignored. */
export const cleanCode = (v: unknown) => { const c = String(v ?? '').replace(/[\s-]/g, ''); return /^\d{6}$/.test(c) ? c : null; };

/** The remembered-device cookie: user, the person's device epoch, expiry, signature. */
export function deviceToken(secret: string, userId: string, epoch: number, expiresAtMs: number): string {
  const body = `v1.${userId}.${epoch}.${expiresAtMs}`;
  return `${body}.${createHmac('sha256', secret).update(`device:${body}`).digest('base64url')}`;
}

/** True only for an untampered, unexpired token for this person at their current epoch. */
export function deviceTokenValid(secret: string, token: string | null | undefined, userId: string, epoch: number, nowMs: number): boolean {
  if (!token) return false;
  const parts = token.split('.');
  if (parts.length !== 5 || parts[0] !== 'v1') return false;
  const [, uid, ep, exp, sig] = parts;
  const want = createHmac('sha256', secret).update(`device:v1.${uid}.${ep}.${exp}`).digest('base64url');
  if (!sameHash(sig, want)) return false;
  return uid === userId && Number(ep) === epoch && Number(exp) > nowMs;
}

/** Sending limits: one code per 30 seconds, five per hour. Returns the message to show, or null to send. */
export function sendRefusal(recentSendTimesMs: number[], nowMs: number): string | null {
  if (recentSendTimesMs.some((t) => nowMs - t < SEND_GAP_SEC * 1000)) return 'We just sent a code. Please wait half a minute before asking for another.';
  if (recentSendTimesMs.filter((t) => nowMs - t < 3600_000).length >= SENDS_PER_HOUR) return 'Too many codes this hour. Please wait a while, then try again.';
  return null;
}

export const codeEmailText = (code: string) => `Your Boardroom sign-in code is ${code}. It expires in ${CODE_TTL_MIN} minutes. If you didn't try to sign in, you can ignore this email.`;

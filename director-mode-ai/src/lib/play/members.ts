/** R2: turning a game joiner into a nearby-games member. Pure: no DB. */
export const MEMBER_RADIUS_MI = 25;
export const MEMBER_WEEKLY_CAP = 3;

/** The member's area: the venue rounded to 2 decimals (about 0.7 mi). Never exact coordinates. */
export const roundArea = (n: number) => Math.round(n * 100) / 100;

export type OptIn = { email: string; optIn: unknown; adult: unknown; lat: number | null; lng: number | null };
export type OptInCheck = { ok: true; email: string; lat: number; lng: number } | { ok: false; error: string };

/** Both boxes must be ticked by the person (strictly true), the email must look right, and the game must be pinned. */
export function checkOptIn(a: OptIn): OptInCheck {
  if (a.optIn !== true) return { ok: false, error: 'Tick the box to get game emails.' };
  if (a.adult !== true) return { ok: false, error: 'Nearby-game emails are for players 18 and over.' };
  const email = String(a.email ?? '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) || email.length > 200) return { ok: false, error: 'That email doesn’t look right.' };
  if (a.lat == null || a.lng == null || !Number.isFinite(Number(a.lat)) || !Number.isFinite(Number(a.lng))) return { ok: false, error: 'This game has no pinned place yet.' };
  return { ok: true, email, lat: roundArea(Number(a.lat)), lng: roundArea(Number(a.lng)) };
}

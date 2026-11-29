/**
 * Pure rules for the two "the court fills itself" pieces (no DB, no email: tested in seriesPlan.test.ts).
 *
 *  - Standby: when a spot opens, who moves up from the waitlist (in the order they joined).
 *  - Regulars first: when a weekly game posts next week's, which of this week's players get the link first.
 */
import { cleanEmail, type OptOut } from './groups';

export type RsvpLite = { id: string; name: string; status: string; is_host?: boolean | null; email?: string | null; email_opt_in?: boolean | null; created_at?: string };

/** Waitlisted players who move up now: as many as there are open spots (all of them when there's no cap). */
export function planPromotion<R extends RsvpLite>(rs: R[], spots: number | null): R[] {
  const inN = rs.filter((r) => r.status === 'in').length;
  const waiting = rs.filter((r) => r.status === 'wait');
  const open = spots == null ? waiting.length : Math.max(0, spots - inN);
  return waiting.slice(0, open);
}

/**
 * This week's players who asked for the host's game emails, one per address, minus anyone who opted out
 * of everything (owner null, group null). The host is never emailed about their own game.
 */
export function regularsToInvite<R extends RsvpLite>(rs: R[], optouts: OptOut[]): (R & { email: string })[] {
  const seen = new Set<string>();
  const out: (R & { email: string })[] = [];
  for (const r of rs) {
    if (r.is_host || r.status !== 'in' || !r.email_opt_in) continue;
    const e = cleanEmail(r.email);
    if (!e || seen.has(e)) continue;
    if (optouts.some((o) => o.email.toLowerCase() === e && o.owner_user_id == null && o.group_id == null)) continue;
    seen.add(e);
    out.push({ ...r, email: e });
  }
  return out;
}

/** "Marina took Sam's spot" / "Marina moved up from the waitlist": what the host sees. */
export function moveLine(moved: string, leaver: string | null): string {
  return leaver ? `${moved} took ${leaver}'s spot` : `${moved} moved up from the waitlist`;
}

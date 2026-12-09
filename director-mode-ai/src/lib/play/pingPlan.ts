/**
 * R3: who gets a "game near you" email, and when. Pure: no DB, no clock reads.
 * Times are judged in Pacific (the metro we run in).
 */
import { levelFits } from './levels';

export type PingKind = 'new' | 'last_call';
export interface PingGame {
  id: string; sport: string; listed: boolean; status: string; starts_at: string | null;
  place_lat: number | null; place_lng: number | null; level_min: number | null; level_max: number | null; open: number;
}
export interface PingMember {
  id: string; email: string; sport: string; level: number | null; lat: number; lng: number; radius_mi: number;
  days_ok: number[] | null; digest: boolean; weekly_cap: number; stopped_at: string | null; last_sent_at: string | null;
}
export interface PingCtx {
  now: number;
  /** member ids already sent this game, by kind (a digest send counts as 'new'). */
  sent: Record<PingKind, Set<string>>;
  /** instant emails each member got in the last 7 days. */
  weekCount: Map<string, number>;
  /** lowercased emails already on this game's list. */
  rsvpEmails: Set<string>;
}

export const MAX_PER_SEND = 25;
const H = 3600e3;

export const milesApart = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) => {
  const R = 3958.8, r = (d: number) => (d * Math.PI) / 180;
  const x = Math.sin(r(b.lat - a.lat) / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(r(b.lng - a.lng) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
};

const DAY: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
/** Weekday (0 = Sunday) and hour in Pacific. */
export function pacific(ms: number): { day: number; hour: number } {
  const p = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', weekday: 'short', hour: 'numeric', hourCycle: 'h23' }).formatToParts(new Date(ms));
  return { day: DAY[p.find((x) => x.type === 'weekday')!.value], hour: Number(p.find((x) => x.type === 'hour')!.value) % 24 };
}
/** No instant pings 9pm–7am Pacific; the hourly sweep sends them after 7. */
export const isQuiet = (ms: number) => { const h = pacific(ms).hour; return h >= 21 || h < 7; };
/** Digests go Monday and Thursday at 8am Pacific. */
export const isDigestHour = (ms: number) => { const p = pacific(ms); return (p.day === 1 || p.day === 4) && p.hour === 8; };

/** Is this game worth an email right now? Listed, pinned, open spots, 2h–10d out; last call only inside 26h. */
export function gameDue(g: PingGame, now: number, kind: PingKind | 'digest'): boolean {
  if (!g.listed || g.status !== 'open' || g.place_lat == null || g.place_lng == null || !g.starts_at || g.open <= 0) return false;
  const lead = Date.parse(g.starts_at) - now;
  if (!(lead >= 2 * H) || lead > 10 * 24 * H) return false;
  return kind === 'last_call' ? lead <= 26 * H : true;
}

/** Does this member want this game at all (ignoring timing and caps)? */
export function memberFits(m: PingMember, g: PingGame): boolean {
  if (m.stopped_at || m.sport !== g.sport) return false;
  if (milesApart({ lat: g.place_lat!, lng: g.place_lng! }, m) > Number(m.radius_mi)) return false;
  if (!levelFits({ min: g.level_min, max: g.level_max }, m.level, g.sport)) return false;
  if (m.days_ok && m.days_ok.length && !m.days_ok.includes(pacific(Date.parse(g.starts_at!)).day)) return false;
  return true;
}

/** Instant emails for one game: nearest first, capped per send, per week, never twice, never at night. */
export function pickInstant(g: PingGame, members: PingMember[], ctx: PingCtx, kind: PingKind): PingMember[] {
  if (!gameDue(g, ctx.now, kind) || isQuiet(ctx.now)) return [];
  const here = { lat: g.place_lat!, lng: g.place_lng! };
  return members
    .filter((m) => !m.digest && memberFits(m, g)
      && !ctx.sent[kind].has(m.id) && !(kind === 'new' && ctx.sent.last_call.has(m.id))
      && !ctx.rsvpEmails.has(m.email.toLowerCase())
      && (ctx.weekCount.get(m.id) ?? 0) < (m.weekly_cap || 3)
      && (!m.last_sent_at || Date.parse(m.last_sent_at) <= ctx.now - 3 * H))
    .map((m) => ({ m, mi: milesApart(here, m) }))
    .sort((a, b) => a.mi - b.mi)
    .slice(0, MAX_PER_SEND)
    .map((x) => x.m);
}

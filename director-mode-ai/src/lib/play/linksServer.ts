import 'server-only';
import { randomBytes } from 'crypto';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { buildFunnel, parseRef, type Channel, type Funnel } from './links';
import { linkSecret } from './near';
import { signInToken } from './oneTap';

const B62 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
const rand = (n: number) => Array.from(randomBytes(n), (b) => B62[b % 62]).join('');

/** One tracked link per game email (knows the member, so the click can still be a one-tap join). */
export async function emailLink(app: string, eventId: string, alertId: string): Promise<string> {
  const ref = 'e' + rand(10);
  await getSupabaseAdmin().from('play_links').insert({ ref, event_id: eventId, alert_id: alertId, channel: 'e' });
  return `${app}/r/${ref}`;
}

/** Resolve a click: record it once per visitor (bots don't count), and say where to send them. */
export async function resolveClick(ref: string, visitor: string, bot: boolean): Promise<{ to: string; code: string; ch: Channel } | null> {
  const p = parseRef(ref);
  if (!p) return null;
  const db = getSupabaseAdmin();
  let ev: { id: string; code: string; starts_at: string | null; status: string } | null = null;
  let to = '', ch: Channel;
  if (p.kind === 'share') {
    const { data } = await db.from('play_events').select('id, code, starts_at, status').eq('code', p.code).maybeSingle();
    ev = data; ch = p.ch;
    if (ev) to = `/p/${ev.code}${ch === 'h' ? '?here=1' : ''}`;
  } else {
    const { data: l } = await db.from('play_links').select('event_id, alert_id').eq('ref', p.ref).maybeSingle();
    if (!l) return null;
    const { data } = await db.from('play_events').select('id, code, starts_at, status').eq('id', l.event_id).maybeSingle();
    ev = data; ch = 'e';
    if (ev) {
      const live = ev.status === 'open' && ev.starts_at && Date.parse(ev.starts_at) > Date.now() && l.alert_id;
      to = live ? `/play/in/${signInToken(linkSecret(), l.alert_id!, ev.id, Date.parse(ev.starts_at!))}` : `/p/${ev.code}`;
    }
  }
  if (!ev) return null;
  if (!bot) await db.from('play_link_clicks').upsert({ ref, event_id: ev.id, channel: ch, visitor }, { onConflict: 'ref,visitor', ignoreDuplicates: true });
  return { to, code: ev.code, ch };
}

/** The host's funnel for one game: counts only. */
export async function funnelFor(eventId: string): Promise<Funnel> {
  const db = getSupabaseAdmin();
  const [{ data: sends }, { data: clicks }, { data: joins }] = await Promise.all([
    db.from('play_alert_sends').select('opened_at').eq('event_id', eventId),
    db.from('play_link_clicks').select('visitor').eq('event_id', eventId).limit(5000),
    db.from('play_rsvps').select('src').eq('event_id', eventId).eq('is_host', false).neq('status', 'out'),
  ]);
  return buildFunnel({ sends: sends ?? [], clicks: clicks ?? [], joins: joins ?? [] });
}

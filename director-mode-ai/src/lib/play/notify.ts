import 'server-only';
import { createHash, randomInt } from 'crypto';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { sendBilledEmail } from '@/lib/email';
import { placeSlug } from './crown';
import { miles } from './near';
import { levelFits, levelLabel } from './levels';
import { SPORT_LABEL, whenLine } from './core';

/**
 * CourtConnect email: crown alerts (opt-in) and pass-restore codes. ClubMode pays
 * (platformPaid); nobody's meter is touched. Plain, short, one link.
 */
const APP = process.env.NEXT_PUBLIC_RIRL_URL || 'https://racquetsirl.com';
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
const okEmail = (e: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e) && e.length <= 200;

function shell(title: string, body: string, cta?: { href: string; label: string }) {
  return `<div style="font-family:-apple-system,Segoe UI,sans-serif;max-width:520px;margin:0 auto;color:#103c32">
  <div style="font-size:12px;letter-spacing:2px;text-transform:uppercase;color:#6a7b71">Racquets IRL</div>
  <h1 style="font-size:26px;line-height:1.15;margin:8px 0 12px">${esc(title)}</h1>
  <div style="font-size:16px;line-height:1.5">${body}</div>
  ${cta ? `<p style="margin:22px 0"><a href="${cta.href}" style="background:#d4ff49;color:#103c32;text-decoration:none;font-weight:700;padding:13px 20px;border-radius:12px;display:inline-block">${esc(cta.label)}</a></p>` : ''}
</div>`;
}

export async function watchCrown(location: string | null, name: string, email: string): Promise<boolean> {
  const slug = placeSlug(location);
  const e = email.trim().toLowerCase();
  if (!slug || !name.trim() || !okEmail(e)) return false;
  await getSupabaseAdmin().from('play_crown_watch').upsert({ place_slug: slug, name_key: name.trim().toLowerCase(), email: e }, { onConflict: 'place_slug,name_key,email' });
  return true;
}

/** After a night ends: tell the dethroned king (and the new one) if they opted in. */
export async function crownChanged(place: string, before: string | null, after: string | null) {
  if (!after || !before || before.toLowerCase() === after.toLowerCase()) return;
  const slug = placeSlug(place);
  const db = getSupabaseAdmin();
  const { data } = await db.from('play_crown_watch').select('name_key, email').eq('place_slug', slug).in('name_key', [before.toLowerCase(), after.toLowerCase()]);
  const back = `${APP}/play/new?q=${encodeURIComponent(`Doubles at ${place}`)}`;
  for (const w of data ?? []) {
    const lost = w.name_key === before.toLowerCase();
    await sendBilledEmail(null, {
      platformPaid: true, fromName: 'Racquets IRL', to: w.email,
      subject: lost ? `👑 ${after} just took your ${place} crown` : `👑 You're the King of the Court at ${place}`,
      html: lost
        ? shell(`${after} took your crown at ${place}.`, `<p>You held King of the Court at ${esc(place)}. After tonight's results, ${esc(after)} has more wins there over the last 30 days.</p><p>Get a game together there and take it back.</p>`, { href: back, label: 'Start a game at ' + place })
        : shell(`You took the crown at ${place}.`, `<p>Most wins at ${esc(place)} over the last 30 days. ${esc(before)} held it before tonight, and they've been told.</p>`, { href: `${APP}/court/${slug}`, label: 'See the ladder' }),
    } as Parameters<typeof sendBilledEmail>[1]);
  }
}

/* ---------- "a game near me needs one" ---------- */
/**
 * A listed game with open spots tells nearby players who asked to hear about
 * their sport at their level. One email per game per person, at most one every
 * three hours per person, 25 people per send. ClubMode pays.
 */
export async function nearbyNeedOne(code: string) {
  const db = getSupabaseAdmin();
  const { data: ev } = await db.from('play_events').select('id, code, title, sport, format, starts_at, when_text, location, place_address, place_lat, place_lng, level, level_min, level_max, spots, listed, status').eq('code', code).maybeSingle();
  if (!ev || !ev.listed || ev.status !== 'open' || ev.place_lat == null || !ev.starts_at) return;
  const start = Date.parse(ev.starts_at);
  if (start < Date.now() + 30 * 60e3 || start > Date.now() + 10 * 864e5) return;
  const { count } = await db.from('play_rsvps').select('id', { count: 'exact', head: true }).eq('event_id', ev.id).eq('status', 'in');
  const open = ev.spots == null ? 1 : Math.max(0, ev.spots - (count ?? 0)); // no cap: always room for one more
  if (!open) return;
  const here = { lat: Number(ev.place_lat), lng: Number(ev.place_lng) };
  const d = 50 / 69;
  const { data: alerts } = await db.from('play_alerts').select('id, token, email, level, lat, lng, radius_mi, last_sent_at').eq('sport', ev.sport)
    .gte('lat', here.lat - d).lte('lat', here.lat + d).limit(2000);
  const { data: sent } = await db.from('play_alert_sends').select('alert_id').eq('event_id', ev.id);
  const done = new Set((sent ?? []).map((x) => x.alert_id));
  const range = { min: ev.level_min == null ? null : Number(ev.level_min), max: ev.level_max == null ? null : Number(ev.level_max) };
  const due = (alerts ?? []).map((a) => ({ ...a, mi: miles(here, { lat: a.lat, lng: a.lng }) }))
    .filter((a) => !done.has(a.id) && a.mi <= Number(a.radius_mi) && levelFits(range, a.level == null ? null : Number(a.level), ev.sport)
      && (!a.last_sent_at || Date.parse(a.last_sent_at) < Date.now() - 3 * 3600e3))
    .sort((x, y) => x.mi - y.mi).slice(0, 25);
  if (!due.length) return;
  const when = whenLine(ev as never, 'America/Los_Angeles') ?? '';
  const lvl = levelLabel(range, ev.sport);
  const sport = SPORT_LABEL[ev.sport as keyof typeof SPORT_LABEL] ?? 'Tennis';
  for (const a of due) {
    const mi = a.mi < 1 ? 'under a mile' : `${a.mi.toFixed(1)} mi`;
    await sendBilledEmail(null, {
      platformPaid: true, fromName: 'Racquets IRL', to: a.email,
      subject: `${sport}: need ${open} · ${ev.title} · ${when}`.slice(0, 120),
      html: shell(`${ev.title} needs ${open} more.`,
        `<p><b>${esc(when)}</b><br>${esc(ev.location ?? '')}${ev.place_address ? `<br><span style="color:#6a7b71">${esc(ev.place_address)}</span>` : ''}<br><span style="color:#6a7b71">${esc(mi)} from you · ${esc(lvl)}</span></p><p>First to tap gets the spot. No app, no account.</p>
        <p style="color:#6a7b71;font-size:13px;margin-top:28px">You asked to hear about ${esc(sport.toLowerCase())} games near you that need a player. <a href="${APP}/play/alerts/off?t=${a.token}" style="color:#6a7b71">Stop these</a>.</p>`,
        { href: `${APP}/p/${ev.code}`, label: "I'm in" }),
    } as Parameters<typeof sendBilledEmail>[1]).catch(() => null);
    await db.from('play_alert_sends').insert({ alert_id: a.id, event_id: ev.id });
    await db.from('play_alerts').update({ last_sent_at: new Date().toISOString() }).eq('id', a.id);
  }
}

/* ---------- restore a pass on another phone ---------- */
const hash = (s: string) => createHash('sha256').update(s).digest('hex');

export async function sendRestoreCode(email: string, hostId: string): Promise<'sent' | 'none'> {
  const e = email.trim().toLowerCase();
  if (!okEmail(e)) return 'none';
  const db = getSupabaseAdmin();
  const { data: passes } = await db.from('play_passes').select('id, kind, status, club_name').ilike('email', e).order('created_at', { ascending: false });
  const pass = (passes ?? []).find((p) => ['active', 'on_trial', 'past_due', 'cancelled'].includes(p.status));
  if (!pass) return 'none';
  const code = String(randomInt(100000, 1000000));
  await db.from('play_pass_codes').insert({ pass_id: pass.id, host_id: hostId, code_hash: hash(code + hostId), expires_at: new Date(Date.now() + 15 * 60e3).toISOString() });
  await sendBilledEmail(null, {
    platformPaid: true, operational: true, fromName: 'Racquets IRL', to: e,
    subject: `Your Racquets IRL code: ${code}`,
    html: shell(`Your code is ${code}`, `<p>Enter it on the phone you want to host from to move your ${pass.kind === 'club' ? `${esc(pass.club_name ?? 'Club')} Club Pass` : 'Host Pass'} there. It works for 15 minutes.</p><p style="color:#6a7b71;font-size:14px">Didn't ask for this? Ignore it; nothing changes.</p>`),
  } as Parameters<typeof sendBilledEmail>[1]);
  return 'sent';
}

export async function confirmRestoreCode(email: string, hostId: string, code: string): Promise<boolean> {
  const e = email.trim().toLowerCase();
  const db = getSupabaseAdmin();
  const { data: passes } = await db.from('play_passes').select('id, extra_host_ids').ilike('email', e);
  const ids = (passes ?? []).map((p) => p.id);
  if (!ids.length) return false;
  const { data: codes } = await db.from('play_pass_codes').select('id, pass_id, code_hash, tries, expires_at').in('pass_id', ids).eq('host_id', hostId).gt('expires_at', new Date().toISOString()).order('created_at', { ascending: false }).limit(1);
  const c = codes?.[0];
  if (!c || c.tries >= 5) return false;
  if (c.code_hash !== hash(code.trim() + hostId)) { await db.from('play_pass_codes').update({ tries: c.tries + 1 }).eq('id', c.id); return false; }
  const pass = passes!.find((p) => p.id === c.pass_id)!;
  const extra = Array.from(new Set([...(pass.extra_host_ids ?? []), hostId])).slice(-10);
  await db.from('play_passes').update({ extra_host_ids: extra }).eq('id', pass.id);
  await db.from('play_pass_codes').delete().eq('id', c.id);
  return true;
}

/* ---------- host emails: your private link at create, and one reminder the morning of ---------- */

type HostMail = { code: string; title: string; hostKey: string; name: string | null; email: string; when: string | null; location: string | null };
const hostUrl = (m: { code: string; hostKey: string }) => `${APP}/p/${m.code}?host=${m.hostKey}`;
const bare = (u: string) => u.replace(/^https?:\/\//, '');
const hostFoot = `<p style="color:#6a7b71;font-size:13px;margin-top:28px">You asked for this when you made the game. The button above is your private host link: keep it to yourself. Players use the other link.</p>`;

/** Sent once, right after the game is made, only if the host left an email. */
export async function hostLinkEmail(m: HostMail): Promise<boolean> {
  if (!okEmail(m.email)) return false;
  const share = `${APP}/p/${m.code}`;
  await sendBilledEmail(null, {
    platformPaid: true, operational: true, fromName: 'Racquets IRL', to: m.email,
    subject: `Your host link: ${m.title}`.slice(0, 120),
    html: shell(`${m.name ? `${m.name}, your` : 'Your'} game is ready.`,
      `<p><b>${esc(m.title)}</b>${m.when ? `<br>${esc(m.when)}` : ''}${m.location ? `<br>${esc(m.location)}` : ''}</p>
      <p><b>1. Send this to your group:</b><br><a href="${share}" style="color:#103c32">${bare(share)}</a></p>
      <p><b>2. Run the night from the button below.</b> It works on any phone, so you can't lose it.</p>${hostFoot}`,
      { href: hostUrl(m), label: 'Open my host page' }),
  } as Parameters<typeof sendBilledEmail>[1]);
  return true;
}

/** The morning of: who's in, and the taps that run the night. */
export async function hostReminderEmail(m: HostMail & { inCount: number; spots: number | null }): Promise<boolean> {
  if (!okEmail(m.email)) return false;
  const share = `${APP}/p/${m.code}`;
  const who = m.inCount === 0 ? 'Nobody has joined yet.' : `${m.inCount} ${m.inCount === 1 ? 'person is' : 'people are'} in${m.spots != null ? ` of ${m.spots}` : ''}.`;
  const nudge = m.spots == null || m.inCount < m.spots ? `<p>Want more players? Drop the link in your group once more:<br><a href="${share}" style="color:#103c32">${bare(share)}</a></p>` : '';
  await sendBilledEmail(null, {
    platformPaid: true, operational: true, fromName: 'Racquets IRL', to: m.email,
    subject: `Today: ${m.title}${m.when ? ` · ${m.when}` : ''}`.slice(0, 120),
    html: shell(`${m.title} is today.`,
      `<p>${esc(who)}${m.when ? `<br>${esc(m.when)}` : ''}${m.location ? `<br>${esc(m.location)}` : ''}</p>${nudge}
      <p><b>At the courts:</b> open your host page, check people in as they arrive (or tap Check in everyone), then tap Start. The courts are made for you.</p>${hostFoot}`,
      { href: hostUrl(m), label: 'Open my host page' }),
  } as Parameters<typeof sendBilledEmail>[1]);
  return true;
}

/**
 * Daily: one reminder to each host who left an email, for open games starting in the next 24 hours.
 * Marked before sending, so a re-run (or a crash mid-send) never emails a host twice.
 */
export async function sendHostReminders(now = new Date()): Promise<{ due: number; sent: number }> {
  const db = getSupabaseAdmin();
  const until = new Date(now.getTime() + 24 * 3600_000).toISOString();
  const { data } = await db.from('play_events')
    .select('id, code, title, host_key, host_name, host_email, starts_at, when_text, location, spots, sport')
    .eq('status', 'open').not('host_email', 'is', null).is('host_reminded_at', null)
    .gte('starts_at', now.toISOString()).lte('starts_at', until).limit(500);
  let sent = 0;
  for (const ev of data ?? []) {
    const { data: took } = await db.from('play_events').update({ host_reminded_at: new Date().toISOString() }).eq('id', ev.id).is('host_reminded_at', null).select('id');
    if (!took?.length) continue;
    const { count } = await db.from('play_rsvps').select('id', { count: 'exact', head: true }).eq('event_id', ev.id).eq('status', 'in');
    try {
      if (await hostReminderEmail({ code: ev.code, title: ev.title, hostKey: ev.host_key, name: ev.host_name, email: ev.host_email, when: whenLine(ev as never, 'America/Los_Angeles') ?? null, location: ev.location, inCount: count ?? 0, spots: ev.spots })) sent++;
    } catch (e) { console.error('[play] host reminder failed', ev.code, e instanceof Error ? e.message : e); }
  }
  return { due: (data ?? []).length, sent };
}

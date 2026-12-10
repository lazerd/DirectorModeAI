import 'server-only';
import { createHash, randomInt } from 'crypto';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { sendBilledEmail } from '@/lib/email';
import { placeSlug } from './crown';
import { miles } from './near';
import { emailLink } from './linksServer';
import { levelLabel } from './levels';
import { gameDue, isDigestHour, memberFits, pickInstant, type PingGame, type PingKind, type PingMember } from './pingPlan';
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

/* ---------- "a game near me needs one" (R3: matched, capped) ---------- */
/**
 * Listed games with open spots email nearby members who match sport, level, distance
 * and days. Rules live in pingPlan.ts (tested): one email per member per game (plus one
 * last call inside 26h), at most weekly_cap a week, none 9pm–7am Pacific, never under 2h
 * before start. Digest members get one Mon/Thu email instead. The send row is written
 * BEFORE the email so a re-run never doubles. ClubMode pays.
 */
/** Game pings send from racquetsirl.com (open tracking on there only, for the host funnel); ClubMode mail is untouched. */
const PING_FROM = 'Racquets IRL <games@racquetsirl.com>';
const GAME_COLS = 'id, code, title, sport, format, starts_at, when_text, location, place_address, place_lat, place_lng, level, level_min, level_max, spots, listed, status';
const MEMBER_COLS = 'id, token, email, sport, level, lat, lng, radius_mi, days_ok, digest, weekly_cap, stopped_at, last_sent_at';
type GameRow = { id: string; code: string; title: string; sport: string; starts_at: string | null; location: string | null; place_address: string | null;
  place_lat: number | null; place_lng: number | null; level_min: number | null; level_max: number | null; spots: number | null; listed: boolean; status: string };
type MemberRow = PingMember & { token: string };

/** R4 + R5: a tracked link per email; the click becomes a one-tap join as this member until start. */
const inLink = (memberId: string, ev: { id: string; code: string }) => emailLink(APP, ev.id, memberId).catch(() => `${APP}/p/${ev.code}`);
const num = (v: unknown) => (v == null ? null : Number(v));
async function asPingGame(ev: GameRow): Promise<PingGame> {
  const { count } = await getSupabaseAdmin().from('play_rsvps').select('id', { count: 'exact', head: true }).eq('event_id', ev.id).eq('status', 'in');
  return { id: ev.id, sport: ev.sport, listed: !!ev.listed, status: ev.status, starts_at: ev.starts_at, place_lat: num(ev.place_lat), place_lng: num(ev.place_lng),
    level_min: num(ev.level_min), level_max: num(ev.level_max), open: ev.spots == null ? 1 : Math.max(0, ev.spots - (count ?? 0)) };
}
const asMember = (a: Record<string, unknown>): MemberRow => ({ ...(a as unknown as MemberRow), level: num(a.level), lat: Number(a.lat), lng: Number(a.lng), radius_mi: Number(a.radius_mi),
  weekly_cap: Number(a.weekly_cap ?? 3), days_ok: (a.days_ok as number[] | null) ?? null, digest: !!a.digest });

async function membersNear(sport: string, lat: number) {
  const d = 50 / 69;
  const { data } = await getSupabaseAdmin().from('play_alerts').select(MEMBER_COLS).eq('sport', sport).is('stopped_at', null)
    .gte('lat', lat - d).lte('lat', lat + d).limit(2000);
  return (data ?? []).map(asMember);
}

const footer = (sport: string, token: string) => `<p style="color:#6a7b71;font-size:13px;margin-top:28px">You asked to hear about ${esc(sport.toLowerCase())} games near you. Up to 3 a week, never at night.
  <a href="${APP}/play/alerts/prefs?t=${token}" style="color:#6a7b71">Pick days or get a twice-a-week digest</a> · <a href="${APP}/play/alerts/off?t=${token}" style="color:#6a7b71">Stop these</a>.</p>`;

async function pingGame(ev: GameRow, kind: PingKind, now: number): Promise<number> {
  const g = await asPingGame(ev);
  if (!gameDue(g, now, kind)) return 0;
  const db = getSupabaseAdmin();
  const members = await membersNear(ev.sport, g.place_lat!);
  if (!members.length) return 0;
  const [{ data: sentRows }, { data: rs }, { data: week }] = await Promise.all([
    db.from('play_alert_sends').select('alert_id, kind').eq('event_id', ev.id),
    db.from('play_rsvps').select('email').eq('event_id', ev.id).neq('status', 'out'),
    db.from('play_alert_sends').select('alert_id').in('alert_id', members.map((m) => m.id)).in('kind', ['new', 'last_call']).gte('sent_at', new Date(now - 7 * 864e5).toISOString()),
  ]);
  const sent = { new: new Set<string>(), last_call: new Set<string>() };
  for (const r of sentRows ?? []) (r.kind === 'last_call' ? sent.last_call : sent.new).add(r.alert_id);
  const weekCount = new Map<string, number>();
  for (const r of week ?? []) weekCount.set(r.alert_id, (weekCount.get(r.alert_id) ?? 0) + 1);
  const rsvpEmails = new Set((rs ?? []).map((r) => String(r.email ?? '').toLowerCase()).filter(Boolean));
  const due = pickInstant(g, members, { now, sent, weekCount, rsvpEmails }, kind) as MemberRow[];
  const when = whenLine(ev as never, 'America/Los_Angeles') ?? '';
  const range = { min: g.level_min, max: g.level_max };
  const lvl = levelLabel(range, ev.sport);
  const sport = SPORT_LABEL[ev.sport as keyof typeof SPORT_LABEL] ?? 'Tennis';
  let n = 0;
  for (const a of due) {
    const { error } = await db.from('play_alert_sends').insert({ alert_id: a.id, event_id: ev.id, kind });
    if (error) continue; // someone else's run already claimed it
    await db.from('play_alerts').update({ last_sent_at: new Date(now).toISOString() }).eq('id', a.id);
    const mi = miles({ lat: g.place_lat!, lng: g.place_lng! }, a);
    const far = mi < 1 ? 'under a mile' : `${mi.toFixed(1)} mi`;
    const href = await inLink(a.id, ev);
    const res = await sendBilledEmail(null, {
      platformPaid: true, from: PING_FROM, to: a.email,
      subject: `${kind === 'last_call' ? 'Last call · ' : ''}${sport}: need ${g.open} · ${ev.title} · ${when}`.slice(0, 120),
      html: shell(kind === 'last_call' ? `Last call: ${ev.title} still needs ${g.open}.` : `${ev.title} needs ${g.open} more.`,
        `<p><b>${esc(when)}</b><br>${esc(ev.location ?? '')}${ev.place_address ? `<br><span style="color:#6a7b71">${esc(ev.place_address)}</span>` : ''}<br><span style="color:#6a7b71">${esc(far)} from your area · ${esc(lvl)}</span></p><p>One tap puts you on the list. No app, no account.</p>${footer(sport, a.token)}`,
        { href, label: "I'm in" }),
    } as Parameters<typeof sendBilledEmail>[1]).catch(() => null);
    if (res && res.sent && res.messageId) await db.from('play_alert_sends').update({ resend_id: res.messageId }).eq('alert_id', a.id).eq('event_id', ev.id).eq('kind', kind);
    n++;
  }
  return n;
}

/** Right after a game is made, listed, or loses a player. Quiet hours wait for the hourly sweep. */
export async function nearbyNeedOne(code: string) {
  const { data: ev } = await getSupabaseAdmin().from('play_events').select(GAME_COLS).eq('code', code).maybeSingle();
  if (ev) await pingGame(ev as GameRow, 'new', Date.now());
}

/** Hourly (pg_cron): catch up on night-time games, send 24h last calls, and Mon/Thu digests. */
export async function sweepPings(now = Date.now()): Promise<{ games: number; instant: number; lastCall: number; digests: number }> {
  const db = getSupabaseAdmin();
  const { data } = await db.from('play_events').select(GAME_COLS).eq('listed', true).eq('status', 'open').not('place_lat', 'is', null)
    .gte('starts_at', new Date(now + 2 * 3600e3).toISOString()).lte('starts_at', new Date(now + 10 * 864e5).toISOString()).order('starts_at').limit(300);
  const games = (data ?? []) as GameRow[];
  let instant = 0, lastCall = 0;
  for (const ev of games) {
    instant += await pingGame(ev, 'new', now).catch(() => 0);
    lastCall += await pingGame(ev, 'last_call', now).catch(() => 0);
  }
  const digests = isDigestHour(now) ? await sendDigests(games, now) : 0;
  return { games: games.length, instant, lastCall, digests };
}

async function sendDigests(games: GameRow[], now: number): Promise<number> {
  const db = getSupabaseAdmin();
  const { data } = await db.from('play_alerts').select(MEMBER_COLS).eq('digest', true).is('stopped_at', null).limit(5000);
  const members = (data ?? []).map(asMember);
  if (!members.length || !games.length) return 0;
  const pg = await Promise.all(games.map(async (ev) => ({ ev, g: await asPingGame(ev) })));
  const live = pg.filter((x) => gameDue(x.g, now, 'digest'));
  const { data: sentRows } = await db.from('play_alert_sends').select('alert_id, event_id').in('event_id', live.map((x) => x.ev.id));
  const sent = new Set((sentRows ?? []).map((r) => `${r.alert_id}:${r.event_id}`));
  let n = 0;
  for (const m of members) {
    const mine = live.filter((x) => memberFits(m, x.g) && !sent.has(`${m.id}:${x.ev.id}`)).slice(0, 6);
    if (!mine.length) continue;
    const { error } = await db.from('play_alert_sends').insert(mine.map((x) => ({ alert_id: m.id, event_id: x.ev.id, kind: 'new' })));
    if (error) continue;
    const sport = SPORT_LABEL[m.sport as keyof typeof SPORT_LABEL] ?? 'Tennis';
    const hrefs = await Promise.all(mine.map(({ ev }) => inLink(m.id, ev)));
    const rows = mine.map(({ ev, g }, i) => `<p style="margin:0 0 14px"><a href="${APP}/p/${ev.code}" style="color:#103c32;font-weight:700">${esc(ev.title)}</a> · <a href="${hrefs[i]}" style="color:#103c32">I'm in</a><br>${esc(whenLine(ev as never, 'America/Los_Angeles') ?? '')} · ${esc(ev.location ?? '')}<br><span style="color:#6a7b71">needs ${g.open} · ${esc(levelLabel({ min: g.level_min, max: g.level_max }, ev.sport))}</span></p>`).join('');
    await sendBilledEmail(null, {
      platformPaid: true, from: PING_FROM, to: m.email,
      subject: `${mine.length} ${sport.toLowerCase()} game${mine.length > 1 ? 's' : ''} near you need players`,
      html: shell(`${sport} games near you this week`, `${rows}<p>Tap “I'm in” and you're on the list. No app, no account.</p>${footer(sport, m.token)}`),
    } as Parameters<typeof sendBilledEmail>[1]).catch(() => null);
    n++;
  }
  return n;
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

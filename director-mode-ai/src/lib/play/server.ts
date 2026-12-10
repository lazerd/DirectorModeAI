import 'server-only';
import { randomBytes } from 'crypto';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { cleanPlan, defaultPlan } from '@/lib/mixer/roundStyleInfo';
import { generateRound, newMixer, roundComplete, cannotGenerate, type GuestMixer, type GuestRound } from '@/lib/mixer/guestMixer';
import { crownFor } from './crown';
import { hostingAllowed, passCheckoutUrl } from './passes';
import { callTheGame, hypeJoin, hypePreview, softenLine, type Spice } from './recap';
import { formatLabel, whenLine } from './core';
import { DrawError, addLateEntry, buildDraw, fillCourts, isDrawFormat, matchEntries, moveMatch, type Draw, type DrawFormat, type DrawHow } from './draw';
import { MAX_POOLS, isQuadsScoring } from './drawGroups';
import { cleanPairs, scoreDraw, scoreOnly } from './drawScore';
import { crownChanged, hostLinkEmail, nearbyNeedOne, watchCrown } from './notify';
import { checkOptIn, MEMBER_RADIUS_MI } from './members';
import { linkSecret, subscribeAlert } from './near';
import { memberPlayerKey, readInToken } from './oneTap';
import { isChannel } from './links';
import { funnelFor } from './linksServer';
import { pinFor } from './place';
import { LEVEL_SCALE, levelNum, type LevelSport } from './levels';
import { standings } from '@/lib/mixer/guestMixer';
import { normalizeDraft, type PlayDraft, type PlayEvent, type PlayRsvp, type PlayState } from './core';
import { cleanEmail } from './groups';
import { inviteRegulars, youreIn } from './series';
import { moveLine, planPromotion } from './seriesPlan';
import { scoreBlock } from './scoreGuard';

const ALPHA = 'abcdefghjkmnpqrstuvwxyz23456789';
const code = (n = 6) => [...randomBytes(n)].map((b) => ALPHA[b % ALPHA.length]).join('');
export const newKey = () => randomBytes(18).toString('base64url');

export class PlayError extends Error { constructor(msg: string, public status = 400) { super(msg); } }

type Row = PlayDraft & { id: string; code: string; host_key: string; host_name: string | null; status: PlayEvent['status']; state: PlayState; version: number; created_at: string; parent_id: string | null };

export async function loadRow(c: string): Promise<Row | null> {
  const { data } = await getSupabaseAdmin().from('play_events').select('*').eq('code', c.toLowerCase()).maybeSingle();
  return (data as Row) ?? null;
}
async function loadRsvps(eventId: string) {
  const { data } = await getSupabaseAdmin().from('play_rsvps').select('*').eq('event_id', eventId).order('created_at');
  return (data ?? []) as (PlayRsvp & { player_key: string; event_id: string })[];
}

/** The page's view of an event for whoever holds `key` (host key or a player key). */
export async function view(c: string, key?: string | null): Promise<PlayEvent | null> {
  let row = await loadRow(c);
  if (!row) return null;
  if (weeklyDue(row)) { await makeNext(row, await loadRsvps(row.id), true).catch(async (x) => {
    const msg = x instanceof Error ? x.message : String(x);
    if (msg === 'paywall') { if (!row!.state?.weeklyPaywall) await mutate(row!, (r) => ({ state: { ...r.state, weeklyPaywall: true } })); }
    else console.error('[play] weekly next failed', row!.code, msg);
    return null;
  }); row = (await loadRow(c)) ?? row; }
  const rs = await loadRsvps(row.id);
  const me = key ? rs.find((r) => r.player_key === key && r.status !== 'out') ?? null : null;
  let prevCode: string | null = null;
  if (row.parent_id) {
    const { data } = await getSupabaseAdmin().from('play_events').select('code').eq('id', row.parent_id).maybeSingle();
    prevCode = data?.code ?? null;
  }
  // host_email / host_reminded_at are private to us: strip them before anything goes to a browser
  const { host_key, id, parent_id, host_email: _he, host_reminded_at: _hr, ...pub } = row as Row & { source_text?: string; updated_at?: string; host_email?: string | null; host_reminded_at?: string | null };
  void _he; void _hr;
  delete (pub as Record<string, unknown>).source_text;
  const cr = row.location ? await crownFor(row.location, { excludeCode: row.status === 'done' ? undefined : row.code }).catch(() => null) : null;
  const slim = (r: { name: string; wins: number } | null | undefined) => (r ? { name: r.name, wins: r.wins } : null);
  return {
    ...(pub as Omit<Row, 'host_key' | 'id' | 'parent_id'>),
    crown: cr ? { slug: cr.slug, place: cr.place, king: slim(cr.king), queen: slim(cr.queen) } : null,
    rsvps: rs.filter((r) => r.status !== 'out').map(({ id, name, gender, level, level_num, status, is_host, created_at, team, checked_in_at }) => ({ id, name, gender, level, level_num: level_num == null ? null : Number(level_num), status, is_host, created_at, team: team ?? null, checked_in_at: checked_in_at ?? null })),
    level_min: row.level_min == null ? null : Number(row.level_min),
    level_max: row.level_max == null ? null : Number(row.level_max),
    season: await seasonFor(row).catch(() => null),
    isHost: !!key && key === host_key,
    // R5: the host sees reach counts (never names).
    funnel: !!key && key === host_key ? await funnelFor(id).catch(() => null) : null,
    me: me?.id ?? null,
    prevCode,
  };
}

export async function createEvent(d: Partial<PlayDraft>, host: { name?: string | null; playing?: boolean; gender?: 'male' | 'female' | null; email?: string | null }, opts: { source?: string; parentId?: string; hostId?: string | null; clubCode?: string | null; drawFormat?: DrawFormat | null; near?: { lat: number; lng: number } | null } = {}) {
  const db = getSupabaseAdmin();
  // A typed place with no pin (picked no suggestion, or made from ChatGPT/Claude): pin it, so the game can be listed nearby.
  if (d.listed !== false && d.place_lat == null && typeof d.location === 'string' && d.location.trim()) {
    const pin = await pinFor(d.location, opts.near ?? null).catch(() => null);
    if (pin) d = { ...d, ...pin };
  }
  const draft = normalizeDraft(d);
  // A tournament remembers its draw type until the start (round robin singles unless picked).
  const state: PlayState = draft.format === 'tournament' ? { drawFormat: isDrawFormat(opts.drawFormat) ? opts.drawFormat : 'rr-singles' } : {};
  const hostKey = newKey();
  const hostEmail = cleanEmail(host.email ?? null);
  for (let i = 0; i < 5; i++) {
    const c = code();
    const { data, error } = await db.from('play_events').insert({
      ...draft, code: c, host_key: hostKey, host_name: host.name?.trim().slice(0, 40) || null,
      source_text: opts.source?.slice(0, 500) ?? null, parent_id: opts.parentId ?? null, state,
      host_id: opts.hostId?.slice(0, 64) ?? null, club_code: opts.clubCode?.slice(0, 20) ?? null,
      ...(hostEmail ? { host_email: hostEmail } : {}),
    }).select('id, code').single();
    if (error?.code === '23505') continue;
    if (error) throw new PlayError(error.message, 500);
    let playerKey: string | null = null;
    if (host.playing && host.name?.trim()) {
      playerKey = hostKey; // the host's own RSVP answers to the host key
      await db.from('play_rsvps').insert({ event_id: data.id, name: host.name.trim().slice(0, 40), gender: host.gender ?? null, player_key: hostKey, is_host: true, status: 'in', team: draft.format === 'team-battle' ? 'A' : null });
    }
    if (hostEmail) await hostLinkEmail({ code: data.code as string, title: draft.title, hostKey, name: host.name ?? null, email: hostEmail, when: whenLine(draft as never, 'America/Los_Angeles') ?? null, location: draft.location ?? null }).catch(() => {});
    return { code: data.code as string, hostKey, playerKey };
  }
  throw new PlayError('Could not make a link, try again.', 500);
}

/** Read-modify-write on the event row, retried when someone else wrote first. */
async function mutate(row: Row, fn: (r: Row) => Partial<Row> | null) {
  const db = getSupabaseAdmin();
  let cur = row;
  for (let i = 0; i < 5; i++) {
    const patch = fn(cur);
    if (!patch) return;
    const { data } = await db.from('play_events').update({ ...patch, version: cur.version + 1, updated_at: new Date().toISOString() })
      .eq('id', cur.id).eq('version', cur.version).select('id');
    if (data?.length) return;
    const fresh = await loadRow(cur.code);
    if (!fresh) throw new PlayError('Event not found', 404);
    cur = fresh;
  }
  throw new PlayError('Busy, try again.', 409);
}

const mixerOf = (r: Row): GuestMixer => {
  if (r.format === 'tournament') throw new PlayError('A tournament runs on its draw, not rounds.');
  return r.state?.mixer ?? { ...newMixer(), name: r.title, courts: r.courts, format: r.format };
};

/** Draw rules speak DrawError; the page gets a plain 400 with the same words. */
function onDraw<T>(f: () => T): T {
  try { return f(); } catch (x) { if (x instanceof DrawError) throw new PlayError(x.message); throw x; }
}
const drawOf = (r: Row): Draw => {
  if (r.format !== 'tournament') throw new PlayError('This event isn’t a tournament.');
  if (!r.state?.draw) throw new PlayError('Start the tournament first.');
  return r.state.draw;
};
const side = (v: unknown): 'a' | 'b' | null => (v === 'a' || v === 'b' ? v : null);

/** Fill open spots from the waitlist, in join order. Whoever moves up and left an email is told; the host sees who took whose spot. */
async function promoteWaitlist(row: Row, leaver: string | null = null) {
  const db = getSupabaseAdmin();
  const rs = await loadRsvps(row.id);
  const up = planPromotion(rs, row.spots ?? null);
  if (!up.length) return;
  for (const w of up) await db.from('play_rsvps').update({ status: 'in' }).eq('id', w.id);
  const lines = up.map((w, i) => ({ line: moveLine(w.name, i === 0 ? leaver : null), at: nowIso() }));
  await mutate(row, (r) => ({ state: { ...r.state, moves: [...(r.state?.moves ?? []), ...lines].slice(-10) } })).catch(() => {});
  for (const w of up) {
    const e = cleanEmail((w as { email?: string | null }).email);
    if (e) await youreIn(row as never, { name: w.name, email: e }).catch((x) => console.error('[play] youreIn failed', row.code, x));
  }
}

/** A newcomer during a live event joins the rotation from the next round. */
async function addToMixer(row: Row, p: { id: string; name: string; gender: 'male' | 'female' | null; team?: 'A' | 'B' | null; level?: number | null }) {
  await mutate(row, (r) => {
    if (r.status !== 'live' || !r.state?.mixer) return null;
    const m = r.state.mixer;
    if (m.players.some((x) => x.id === p.id && !x.out)) return null;
    const players = m.players.some((x) => x.id === p.id)
      ? m.players.map((x) => (x.id === p.id ? { ...x, out: false } : x))
      : [...m.players, { id: p.id, name: p.name, ...(p.gender ? { gender: p.gender } : {}), ...(p.team ? { team: p.team } : {}), ...(p.level != null ? { level: p.level } : {}) }];
    return { state: { ...r.state, mixer: { ...m, players } } };
  });
}

type Body = Record<string, unknown>;
const s = (v: unknown, n = 40) => (typeof v === 'string' ? v.trim().slice(0, n) : '');
const gender = (v: unknown) => (v === 'male' || v === 'female' ? v : null);
/** The host's preview seed (round styles, 12/10/26): makes exactly the round the host was shown. */
const seedOf = (v: unknown): { seed?: number } => (Number.isSafeInteger(Number(v)) && v != null && v !== '' ? { seed: Number(v) } : {});
const lvl = (v: unknown) => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
const nowIso = () => new Date().toISOString();
/** Mark one player out of the live rotation (left, removed or checked out). */
const outOfMixer = (id: string) => (r: Row) => r.state?.mixer ? { state: { ...r.state, mixer: { ...r.state.mixer, players: r.state.mixer.players.map((p) => p.id === id ? { ...p, out: true } : p) } } } : null;
/** A court list typed by the host: "5,6,7,8" or "5-8" or "Center, 2, 3". */
function parseLabels(v: unknown): string[] | null {
  const raw = String(v ?? '').trim();
  if (!raw) return null;
  const range = raw.match(/^(\d{1,3})\s*[-–]\s*(\d{1,3})$/);
  if (range) { const a = +range[1], b = +range[2]; if (b >= a && b - a < 24) return Array.from({ length: b - a + 1 }, (_, i) => String(a + i)); }
  const parts = raw.split(/[,;\n]+|\s+(?=\d)/).map((x) => x.trim().slice(0, 12)).filter(Boolean).slice(0, 24);
  return parts.length ? parts : null;
}
/** Swap two players' places in a round (on a court or sitting out). Scores on touched courts are cleared. */
function swapIn(r: GuestRound, a: string, b: string): GuestRound {
  if (a === b) return r;
  const put = (id: string) => (id === a ? b : id === b ? a : id);
  const touched = new Set<number>();
  const matches = r.matches.map((x) => {
    const has = [...x.teamA, ...x.teamB].some((id) => id === a || id === b);
    if (!has) return x;
    touched.add(x.court);
    return { ...x, teamA: x.teamA.map(put), teamB: x.teamB.map(put), scoreA: null, scoreB: null, tiebreak: null };
  });
  return { ...r, matches, sittingOut: r.sittingOut.map(put) };
}

/** Steps worth counting in the funnel (Admin → /play scorecard). One row per step, written after it succeeds. */
const STEP_EVENT: Record<string, string> = {
  join: 'play_join', checkin: 'play_checkin', checkin_all: 'play_checkin', start: 'play_start',
  score: 'play_score', draw_score: 'play_score', end: 'play_end', runback: 'play_run_it_back',
};
const STEP_TEST_HOST = /(test|demo|qa|e2e)/i;

export async function act(c: string, key: string | null, body: Body): Promise<{ playerKey?: string; code?: string }> {
  const out = await actInner(c, key, body);
  const name = STEP_EVENT[String(body.action || '')];
  if (name) {
    // tracking must never break a game (awaited: a serverless function can stop right after it answers)
    await (async () => {
      try {
        const row = await loadRow(c);
        if (!row || STEP_TEST_HOST.test(row.host_name ?? '')) return;
        await getSupabaseAdmin().from('analytics_events').insert({
          event_type: 'feature_use', event_name: name, product: 'courtconnect',
          metadata: { code: c, sport: row.sport, format: row.format, by_host: !!key && key === row.host_key, ...(out.code ? { next_code: out.code } : {}) },
        });
      } catch { /* tracking only */ }
    })();
  }
  return out;
}

async function actInner(c: string, key: string | null, body: Body): Promise<{ playerKey?: string; code?: string }> {
  const db = getSupabaseAdmin();
  const row = await loadRow(c);
  if (!row) throw new PlayError('Event not found', 404);
  const isHost = !!key && key === row.host_key;
  const rs = await loadRsvps(row.id);
  const mine = key ? rs.find((r) => r.player_key === key) : undefined;
  const action = String(body.action || '');
  const hostOnly = () => { if (!isHost) throw new PlayError('Only the host can do that.', 403); };

  switch (action) {
    case 'join': {
      const name = s(body.name);
      if (!name) throw new PlayError('Add your name.');
      if (row.status === 'done') throw new PlayError('This one is over.');
      if (mine && mine.status !== 'out') return { playerKey: mine.player_key };
      const dupe = rs.find((r) => r.status !== 'out' && r.name.toLowerCase() === name.toLowerCase());
      if (dupe) throw new PlayError(`${name} is already in. Add a last initial so we can tell you apart.`);
      const inN = rs.filter((r) => r.status === 'in').length;
      const status = row.status === 'live' || row.spots == null || inN < row.spots ? 'in' : 'wait';
      // Joining at the courts (live, or the court QR's ?here) also checks you in.
      const here = row.status === 'live' || body.here === true;
      // A caller-held key that matches nobody (the email one-tap derives one per member + game) becomes this RSVP's key, so a repeat tap finds it.
      const pk = mine?.player_key ?? (key && !isHost && /^[A-Za-z0-9_-]{20,40}$/.test(key) ? key : newKey());
      let team: 'A' | 'B' | null = body.team === 'A' || body.team === 'B' ? body.team : null;
      if (row.format === 'team-battle' && !team) {
        const live = rs.filter((r) => r.status === 'in');
        team = live.filter((r) => r.team === 'A').length <= live.filter((r) => r.team === 'B').length ? 'A' : 'B';
      }
      const sc = LEVEL_SCALE[(row.sport as LevelSport) in LEVEL_SCALE ? (row.sport as LevelSport) : 'tennis'];
      const ln = Number(body.level_num);
      const level_num = body.level_num != null && body.level_num !== '' && Number.isFinite(ln) && ln >= sc.min && ln <= sc.max ? Math.round(ln * 100) / 100 : null;
      const levelText = level_num != null ? `${levelNum(level_num)} ${sc.short}` : s(body.level, 20) || null;
      // Someone who left (or was removed) and comes back keeps their row, so their rounds still count.
      const back = mine && mine.status === 'out' ? mine : !mine ? rs.find((r) => r.status === 'out' && r.name.toLowerCase() === name.toLowerCase()) : undefined;
      const fields = { name, gender: gender(body.gender), level: levelText, level_num, player_key: pk, status, team, ...(isChannel(body.src) ? { src: body.src } : {}), ...(here ? { checked_in_at: nowIso(), checked_in_by: 'self' } : {}) };
      // Groups: "Email me when <host> posts a game". Only stored when ticked; never sent back to other players (view() lists rsvp fields explicitly).
      const optIn = body.email_opt_in === true ? cleanEmail(body.email) : null;
      if (optIn) Object.assign(fields, { email: optIn, email_opt_in: true });
      // Waitlist: an email just to hear if a spot opens. Not a host-email opt-in (groups only take opted-in emails).
      else if (status === 'wait' && cleanEmail(body.email)) Object.assign(fields, { email: cleanEmail(body.email) });
      const { data, error } = back
        ? await db.from('play_rsvps').update(fields).eq('id', back.id).select('id').single()
        : await db.from('play_rsvps').insert({ event_id: row.id, ...fields }).select('id').single();
      if (error) throw new PlayError(error.message, 500);
      if (row.status === 'live') await addToMixer(row, { id: data.id, name, gender: gender(body.gender), team, level: level_num });
      if (row.status === 'open' && status === 'in') await hype(c, { id: data.id, name }).catch(() => {});
      return { playerKey: pk };
    }
    case 'leave': {
      if (!mine) throw new PlayError('You are not on this one.');
      await db.from('play_rsvps').update({ status: 'out', checked_in_at: null, checked_in_by: null }).eq('id', mine.id);
      if (row.status === 'open') { await promoteWaitlist(row, mine.status === 'in' ? mine.name : null); await nearbyNeedOne(row.code).catch(() => {}); }
      if (row.status === 'live') await mutate(row, outOfMixer(mine.id));
      return {};
    }
    case 'add': { // walk-ups, pasted lists: host only
      hostOnly();
      const names = String(body.names ?? '').split(/[\n,;]+/).map((x) => x.replace(/^\s*\d+[.)]\s*/, '').trim().slice(0, 40)).filter(Boolean).slice(0, 60);
      const have = new Set(rs.filter((r) => r.status !== 'out').map((r) => r.name.toLowerCase()));
      // The host typing names = these people are at the courts: they're checked in.
      const checkin = body.checkin !== false;
      for (const name of names) {
        if (have.has(name.toLowerCase())) continue; have.add(name.toLowerCase());
        const back = rs.find((r) => r.status === 'out' && r.name.toLowerCase() === name.toLowerCase());
        const fields = { name, status: 'in', ...(checkin ? { checked_in_at: nowIso(), checked_in_by: 'host' } : {}) };
        const { data } = back
          ? await db.from('play_rsvps').update(fields).eq('id', back.id).select('id, gender, level_num, team').single()
          : await db.from('play_rsvps').insert({ event_id: row.id, player_key: newKey(), ...fields }).select('id, gender, level_num, team').single();
        if (data && row.status === 'live' && checkin) await addToMixer((await loadRow(c))!, { id: data.id, name, gender: gender(data.gender), team: data.team ?? null, level: lvl(data.level_num) });
      }
      if (row.status === 'open' && row.spots != null) {
        const n = (await loadRsvps(row.id)).filter((r) => r.status === 'in').length;
        if (n > row.spots) await mutate(row, () => ({ spots: Math.min(96, n) }));
      }
      return {};
    }
    case 'remove': {
      hostOnly();
      const id = s(body.id, 60);
      await db.from('play_rsvps').update({ status: 'out', checked_in_at: null, checked_in_by: null }).eq('id', id).eq('event_id', row.id);
      if (row.status === 'open') await nearbyNeedOne(row.code).catch(() => {});
      if (row.status === 'live') await mutate(row, outOfMixer(id));
      else { const gone = rs.find((r) => r.id === id); await promoteWaitlist(row, gone?.status === 'in' ? gone.name : null); }
      return {};
    }
    case 'checkin':
    case 'checkout': { // the host checks anyone in/out; a player only themselves ("I'm here")
      const id = s(body.id, 60) || mine?.id || '';
      if (!id) throw new PlayError('Join first, then check in.', 403);
      if (!isHost && mine?.id !== id) throw new PlayError('Only the host can check someone else in.', 403);
      const r0 = rs.find((r) => r.id === id && r.status !== 'out');
      if (!r0) throw new PlayError('That player isn’t on this one.');
      if (row.status === 'done') throw new PlayError('This one is over.');
      if (action === 'checkin') {
        // Waitlisted but here: they play. A cap is a sign-up limit, not a reason to bench someone who showed.
        await db.from('play_rsvps').update({ checked_in_at: r0.checked_in_at ?? nowIso(), checked_in_by: isHost ? 'host' : 'self', status: 'in' }).eq('id', id);
        if (row.status === 'live') await addToMixer(row, { id, name: r0.name, gender: gender(r0.gender), team: r0.team ?? null, level: lvl(r0.level_num) });
      } else {
        await db.from('play_rsvps').update({ checked_in_at: null, checked_in_by: null }).eq('id', id);
        if (row.status === 'live') await mutate(row, outOfMixer(id));
      }
      return {};
    }
    case 'checkin_all':
    case 'checkin_clear': {
      hostOnly();
      if (row.status !== 'open') throw new PlayError('Check people in or out one at a time once you’ve started.');
      const ids = rs.filter((r) => r.status === 'in').map((r) => r.id);
      if (ids.length) await db.from('play_rsvps').update(action === 'checkin_all' ? { checked_in_at: nowIso(), checked_in_by: 'host' } : { checked_in_at: null, checked_in_by: null }).in('id', ids).eq('event_id', row.id);
      return {};
    }
    case 'gender': { // mixed doubles needs M/W: the player or the host sets it
      const id = s(body.id, 60);
      if (!isHost && mine?.id !== id) throw new PlayError('Not allowed.', 403);
      const g = gender(body.gender);
      await db.from('play_rsvps').update({ gender: g }).eq('id', id).eq('event_id', row.id);
      await mutate(row, (r) => r.state?.mixer ? { state: { ...r.state, mixer: { ...r.state.mixer, players: r.state.mixer.players.map((p) => p.id === id ? { ...p, gender: g ?? undefined } : p) } } } : null);
      return {};
    }
    case 'edit': {
      hostOnly();
      const patch = { ...(body.draft as Partial<PlayDraft>) };
      // A new place name without a new pin: re-pin it (or drop the old pin), so "near me" never points at the old place.
      if (typeof patch.location === 'string' && patch.location.trim() !== (row.location ?? '') && patch.place_lat == null) {
        const pin = await pinFor(patch.location).catch(() => null);
        Object.assign(patch, pin ?? { place_address: null, place_lat: null, place_lng: null });
      }
      const d = normalizeDraft({ ...row, ...patch });
      // Mixer <-> tournament is a different event once it's running.
      if (row.status !== 'open' && (d.format === 'tournament') !== (row.format === 'tournament')) throw new PlayError('A tournament and a social can’t switch once it has started.');
      // A live night can switch format (people didn't show: doubles -> Optimize Courts); it applies from the next round.
      await mutate(row, (r) => ({ ...d, state: r.state?.mixer && d.format !== 'tournament' ? { ...r.state, mixer: { ...r.state.mixer, courts: d.courts, format: d.format, name: d.title } }
        : d.format === 'tournament' && !r.state?.drawFormat ? { ...r.state, drawFormat: 'rr-singles' } : r.state }));
      if (row.status === 'open') await promoteWaitlist({ ...row, spots: d.spots });
      return {};
    }
    case 'team': { // Team Battle: a player picks their side, or the host moves anyone
      const id = s(body.id, 60) || mine?.id || '';
      if (!isHost && mine?.id !== id) throw new PlayError('Not allowed.', 403);
      const t = body.team === 'A' || body.team === 'B' ? body.team : null;
      await db.from('play_rsvps').update({ team: t }).eq('id', id).eq('event_id', row.id);
      await mutate(row, (r) => r.state?.mixer ? { state: { ...r.state, mixer: { ...r.state.mixer, players: r.state.mixer.players.map((p) => p.id === id ? { ...p, team: t ?? undefined } : p) } } } : null);
      return {};
    }
    case 'weekly': {
      hostOnly();
      await mutate(row, () => ({ repeat_weekly: body.on === true }));
      return {};
    }
    case 'list': {
      hostOnly();
      let pin: Awaited<ReturnType<typeof pinFor>> = null;
      if (body.on === true && row.place_lat == null) {
        pin = await pinFor(row.location).catch(() => null);
        if (!pin) throw new PlayError('Pin the place on the map first, so nearby players can find it.');
      }
      await mutate(row, () => ({ listed: body.on === true, ...(pin ?? {}) }));
      if (body.on === true) await nearbyNeedOne(row.code).catch(() => {});
      return {};
    }
    case 'teamnames': {
      hostOnly();
      const A = s(body.A, 24) || 'Team A', B = s(body.B, 24) || 'Team B';
      await mutate(row, (r) => ({ state: { ...r.state, teamNames: { A, B } } }));
      return {};
    }
    case 'watch': {
      if (!mine) throw new PlayError('Join first, then you can get crown alerts.', 403);
      if (!row.location) throw new PlayError('This game has no place, so there is no crown to watch.');
      const ok = await watchCrown(row.location, mine.name, String(body.email ?? ''));
      if (!ok) throw new PlayError('That email doesn’t look right.');
      return {};
    }
    case 'nearby': {
      // R2: a joiner asks for games like this near the venue. Area = venue rounded; 18+ only; never shown to hosts.
      if (!mine) throw new PlayError('Join first, then you can get nearby games.', 403);
      const v = checkOptIn({ email: String(body.email ?? ''), optIn: body.opt_in, adult: body.adult, lat: row.place_lat ?? null, lng: row.place_lng ?? null });
      if (!v.ok) throw new PlayError(v.error);
      const ok = await subscribeAlert({ email: v.email, sport: row.sport, level: mine.level_num == null ? null : Number(mine.level_num), lat: v.lat, lng: v.lng,
        radius: MEMBER_RADIUS_MI, label: row.location ?? null, name: mine.name, adult: true, source: 'game', eventId: row.id });
      if (!ok) throw new PlayError('That email doesn’t look right.');
      return {};
    }
    case 'hype': {
      hostOnly();
      await hype(c, null);
      return {};
    }
    case 'start': {
      hostOnly();
      if (row.status !== 'open') throw new PlayError('Already started.');
      // Only people who are actually here play (MixerMode's check-in). Signed up but not here = sits until checked in.
      // The host pressing Start is at the courts: their own spot (if they're playing) counts as checked in.
      for (const r of rs.filter((x) => x.is_host && x.status === 'in' && !x.checked_in_at)) { r.checked_in_at = nowIso(); await db.from('play_rsvps').update({ checked_in_at: r.checked_in_at, checked_in_by: 'host' }).eq('id', r.id); }
      const here = rs.filter((r) => r.status !== 'out' && r.checked_in_at);
      if (!here.length) throw new PlayError('Nobody is checked in yet. Check people in as they arrive, or tap “Check in everyone”.');
      for (const r of here.filter((x) => x.status === 'wait')) { r.status = 'in'; await db.from('play_rsvps').update({ status: 'in' }).eq('id', r.id); }
      if (row.format === 'team-battle') { // anyone without a side goes to the smaller team
        const ins = here;
        for (const r of ins.filter((x) => !x.team)) {
          const t = ins.filter((x) => x.team === 'A').length <= ins.filter((x) => x.team === 'B').length ? 'A' : 'B';
          r.team = t; await db.from('play_rsvps').update({ team: t }).eq('id', r.id);
        }
      }
      if (row.format === 'tournament') {
        // The draw: checked-in players in signup order, seeded by level, pairs from the host (doubles).
        const ps = here.map((r) => ({ id: r.id, name: r.name, level: lvl(r.level_num) }));
        await mutate(row, (r) => {
          if (r.status !== 'open') throw new PlayError('Already started.');
          const fmt = isDrawFormat(body.format) ? body.format : r.state?.drawFormat ?? 'rr-singles';
          const now = nowIso();
          const draw = onDraw(() => fillCourts(buildDraw(fmt, ps, r.courts, { pairs: r.state?.drawPairs ?? null, seeds: r.state?.drawSeeds ?? null, courtLabels: r.state?.courtLabels ?? null, pools: r.state?.drawPools ?? null, scoring: r.state?.drawScoring ?? null, now }), now));
          return { status: 'live', state: { ...r.state, drawFormat: fmt, draw } };
        });
        return {};
      }
      const players = here.map((r) => ({ id: r.id, name: r.name, ...(r.gender ? { gender: r.gender } : {}), ...(r.team ? { team: r.team } : {}), ...(lvl(r.level_num) != null ? { level: lvl(r.level_num) } : {}) }));
      await mutate(row, (r) => {
        if (r.format === 'tournament') throw new PlayError('A tournament runs on its draw, not rounds.');
        const m: GuestMixer = { ...newMixer(), name: r.title, courts: r.courts, format: r.format, players, rounds: [],
          pairing: body.pairing === 'random' || r.state?.pairingPref === 'random' ? 'random' : 'smart',
          courtLabels: r.state?.courtLabels ?? null, teamSplit: r.state?.teamSplit ?? null,
          roundStyles: r.state?.roundStyles ?? defaultPlan(body.pairing === 'random' || r.state?.pairingPref === 'random' ? 'random' : 'smart') };
        const why = cannotGenerate(m);
        if (why) throw new PlayError(why);
        m.rounds = [generateRound(m, seedOf(body.seed))];
        return { status: 'live', state: { ...r.state, mixer: m, roundStartedAt: nowIso(), pausedAt: null } };
      });
      return {};
    }
    case 'next':
    case 'reshuffle': {
      hostOnly();
      await mutate(row, (r) => {
        const m0 = mixerOf(r);
        const m = { ...m0, roundStyles: r.state?.roundStyles ?? m0.roundStyles ?? defaultPlan(m0.pairing) };
        const replace = action === 'reshuffle' && m.rounds.length > 0;
        const why = cannotGenerate(replace ? { ...m, rounds: m.rounds.slice(0, -1) } : m);
        if (why) throw new PlayError(why);
        const round = generateRound(m, { replaceLast: replace, ...seedOf(action === 'next' ? body.seed : null) });
        const rounds = replace ? [...m.rounds.slice(0, -1), round] : [...m.rounds, round];
        return { state: { ...r.state, mixer: { ...m, rounds }, roundStartedAt: nowIso(), pausedAt: null } };
      });
      return {};
    }
    case 'courts': {
      hostOnly();
      const n = Math.min(24, Math.max(1, Math.round(Number(body.courts))));
      await mutate(row, (r) => ({ courts: n, state: r.state?.mixer ? { ...r.state, mixer: { ...r.state.mixer, courts: n } }
        // A tournament: matches already on a court past the new count finish where they are; new ones use 1..n.
        : r.state?.draw ? { ...r.state, draw: r.status === 'live' ? fillCourts({ ...r.state.draw, courts: n }) : { ...r.state.draw, courts: n } } : r.state }));
      return {};
    }
    case 'score': {
      if (!isHost && !mine) throw new PlayError('Join first, then you can enter scores.', 403);
      const rn = Number(body.round), ct = Number(body.court);
      const num = (v: unknown) => (v === null || v === '' || v === undefined || !Number.isFinite(Number(v)) ? null : Math.min(99, Math.max(0, Math.round(Number(v)))));
      const a = num(body.a), b = num(body.b);
      if ((a == null) !== (b == null)) throw new PlayError('Enter both scores.');
      if (a != null && a === 0 && b === 0) throw new PlayError('0–0 isn’t a score. Enter the games each side won.');
      const tb: 'A' | 'B' | null = body.tiebreak === 'A' || body.tiebreak === 'B' ? body.tiebreak : null;
      if (a != null && a === b && !tb) throw new PlayError(`Tied ${a}–${b}. Who won the tiebreak?`);
      await mutate(row, (r) => {
        const m = r.state?.mixer; if (!m) throw new PlayError('Not started yet.');
        // Players score the current round while it's live, and can't overwrite another court's score; past rounds and finished nights are the host's to fix.
        const no = scoreBlock(m, { isHost, playerId: mine && mine.status !== 'out' ? mine.id : null, live: r.status === 'live' }, rn, ct);
        if (no) throw new PlayError(no, /isn’t in this round/.test(no) ? 400 : 403);
        const rounds = m.rounds.map((x) => x.number !== rn ? x : { ...x, matches: x.matches.map((y) => y.court !== ct ? y : { ...y, scoreA: a, scoreB: b, tiebreak: a != null && a === b ? tb : null }) });
        return { state: { ...r.state, mixer: { ...m, rounds } } };
      });
      return {};
    }
    case 'swap': { // host: swap two players in the current round (or pull a sit-out onto a court)
      hostOnly();
      const a = s(body.a, 60), b = s(body.b, 60);
      await mutate(row, (r) => {
        const m = r.state?.mixer; if (!m?.rounds.length) throw new PlayError('Start first.');
        const last = m.rounds[m.rounds.length - 1];
        const inRound = (id: string) => last.sittingOut.includes(id) || last.matches.some((x) => [...x.teamA, ...x.teamB].includes(id));
        if (!inRound(a) || !inRound(b)) throw new PlayError('Both players need to be in this round.');
        return { state: { ...r.state, mixer: { ...m, rounds: [...m.rounds.slice(0, -1), swapIn(last, a, b)] } } };
      });
      return {};
    }
    case 'undo_round':
    case 'reset_rounds': { // host: take back the last round, or start the rounds over (players stay)
      hostOnly();
      await mutate(row, (r) => {
        const m = r.state?.mixer; if (!m) throw new PlayError('Start first.');
        const rounds = action === 'reset_rounds' ? [] : m.rounds.slice(0, -1);
        return { state: { ...r.state, mixer: { ...m, rounds }, roundStartedAt: rounds.length ? r.state.roundStartedAt : null, pausedAt: null } };
      });
      return {};
    }
    case 'timer': { // host: pause / resume / +N minutes / restart the round clock
      hostOnly();
      const op = s(body.op, 10);
      await mutate(row, (r) => {
        const st = r.state ?? {};
        const start = st.roundStartedAt ? Date.parse(st.roundStartedAt) : null;
        if (op === 'restart') return { state: { ...st, roundStartedAt: nowIso(), pausedAt: null } };
        if (start == null) throw new PlayError('No round clock running.');
        if (op === 'pause') return st.pausedAt ? null : { state: { ...st, pausedAt: nowIso() } };
        if (op === 'resume') return st.pausedAt ? { state: { ...st, roundStartedAt: new Date(start + (Date.now() - Date.parse(st.pausedAt))).toISOString(), pausedAt: null } } : null;
        if (op === 'extend') { const min = Math.min(30, Math.max(1, Math.round(Number(body.min) || 5))); return { state: { ...st, roundStartedAt: new Date(start + min * 60e3).toISOString() } }; }
        throw new PlayError('Unknown timer action');
      });
      return {};
    }
    case 'labels': { // host: the club's court numbers ("5-8", "5,6,7,8", "Center, 2, 3")
      hostOnly();
      const labels = parseLabels(body.labels);
      await mutate(row, (r) => ({ state: { ...r.state, courtLabels: labels, ...(r.state?.mixer ? { mixer: { ...r.state.mixer, courtLabels: labels } } : {}), ...(r.state?.draw ? { draw: { ...r.state.draw, courtLabels: labels } } : {}) } }));
      return {};
    }
    case 'round-styles': { // host: how each round is made (12/10/26), index 0 = round 1
      hostOnly();
      const plan = cleanPlan(body.styles);
      await mutate(row, (r) => ({ state: { ...r.state, roundStyles: plan, ...(r.state?.mixer ? { mixer: { ...r.state.mixer, roundStyles: plan } } : {}) } }));
      return {};
    }
    case 'pairing': { // host: smart (balanced by level, then by standings) or random shuffle
      hostOnly();
      const mode = body.mode === 'random' ? 'random' : 'smart';
      await mutate(row, (r) => r.state?.mixer ? { state: { ...r.state, mixer: { ...r.state.mixer, pairing: mode } } } : { state: { ...r.state, pairingPref: mode } });
      return {};
    }
    case 'teamsplit': { // host: Team Battle court split (how many singles vs doubles courts)
      hostOnly();
      const auto = body.auto === true;
      const split = auto ? null : { singles: Math.max(0, Math.min(24, Math.round(Number(body.singles) || 0))), doubles: Math.max(0, Math.min(24, Math.round(Number(body.doubles) || 0))) };
      if (split && split.singles + split.doubles < 1) throw new PlayError('Use at least one court.');
      await mutate(row, (r) => r.state?.mixer ? { state: { ...r.state, mixer: { ...r.state.mixer, teamSplit: split } } } : { state: { ...r.state, teamSplit: split } });
      return {};
    }
    case 'end':
    case 'recap': {
      hostOnly();
      if (action === 'end') {
        await mutate(row, (r) => ({ status: 'done', state: { ...r.state, mixer: r.state?.mixer ? { ...r.state.mixer, rounds: r.state.mixer.rounds.filter((x, i, all) => i < all.length - 1 || x.matches.some((y) => y.scoreA != null)) } : r.state?.mixer } }));
      }
      const fresh = (await loadRow(c))!;
      const m = fresh.state?.mixer;
      const dr = fresh.format === 'tournament' ? fresh.state?.draw ?? null : null;
      if (!m && !dr) return {};
      const spice: Spice = body.spice === 'mild' || body.spice === 'locker' || body.spice === 'club' ? body.spice : fresh.sport === 'pickleball' ? 'club' : 'mild';
      let crown = null;
      if (fresh.location) {
        const [before, after] = await Promise.all([crownFor(fresh.location, { excludeCode: fresh.code }), crownFor(fresh.location)]);
        if (after) crown = { place: after.place, before: before?.king?.name ?? null, after: after.king?.name ?? null };
      }
      const named = dr ?? (fresh.state?.teamNames ? ({ ...m!, teamNames: fresh.state.teamNames } as GuestMixer) : m!);
      const recap = await callTheGame(named, fresh.title, spice, crown).catch((e) => { console.error('[play] recap failed', e); return null; });
      if (recap) await mutate(fresh, (r) => ({ state: { ...r.state, recap } }));
      if (action === 'end' && crown) await crownChanged(crown.place, crown.before, crown.after).catch((e) => console.error('[play] crown alert failed', e));
      // A weekly game posts next week's the moment it ends (and emails last week's regulars first).
      if (action === 'end' && fresh.repeat_weekly) await autoNext((await loadRow(c))!);
      return {};
    }
    case 'recap_me': {
      if (!mine) throw new PlayError('Not allowed.', 403);
      const mode = body.mode === 'skip' ? 'skip' : body.mode === 'show' ? 'show' : 'soften';
      const cur = row.state?.recap;
      const ln = cur?.lines.find((l) => l.id === mine.id);
      const src = row.state?.mixer ?? (row.format === 'tournament' ? row.state?.draw : null);
      if (!cur || !ln || !src) return {};
      let text = ln.line;
      if (mode === 'soften') text = (await softenLine(src, row.title, ln).catch(() => null)) ?? ln.line;
      await mutate(row, (r) => r.state?.recap ? { state: { ...r.state, recap: { ...r.state.recap, lines: r.state.recap.lines.map((l) => l.id !== mine.id ? l : { ...l, line: text, skipped: mode === 'skip' }) } } } : null);
      return {};
    }
    case 'reopen': {
      hostOnly();
      await mutate(row, (r) => ({ status: r.state?.mixer || r.state?.draw ? 'live' : 'open' }));
      return {};
    }
    /* ---------------- tournaments (state.draw) ---------------- */
    case 'draw_format': { // host, before the start: which draw (round robin, elimination, consolation, compass; singles or doubles)
      hostOnly();
      if (row.format !== 'tournament') throw new PlayError('This event isn’t a tournament.');
      if (row.status !== 'open') throw new PlayError('The draw is already made.');
      if (!isDrawFormat(body.format)) throw new PlayError('That tournament format isn’t ready yet.');
      const f = body.format;
      await mutate(row, (r) => ({ state: { ...r.state, drawFormat: f } }));
      return {};
    }
    case 'draw_pairs': { // host, before the start: doubles pairs (rsvp ids). Anyone unpaired is auto-paired at the start.
      hostOnly();
      if (row.format !== 'tournament') throw new PlayError('This event isn’t a tournament.');
      if (row.status !== 'open') throw new PlayError('The draw is already made.');
      const pairs = onDraw(() => cleanPairs(body.pairs, new Set(rs.filter((r) => r.status !== 'out').map((r) => r.id))));
      await mutate(row, (r) => ({ state: { ...r.state, drawPairs: pairs.length ? pairs : null } }));
      return {};
    }
    case 'draw_options': { // host, before the start: pools (2-4, or auto) and the quads scoring format
      hostOnly();
      if (row.format !== 'tournament') throw new PlayError('This event isn’t a tournament.');
      if (row.status !== 'open') throw new PlayError('The draw is already made.');
      const patch: Partial<PlayState> = {};
      if ('pools' in body) {
        const n = body.pools == null || body.pools === 'auto' ? null : Math.round(Number(body.pools));
        if (n != null && !(n >= 2 && n <= MAX_POOLS)) throw new PlayError(`Pick 2 to ${MAX_POOLS} pools.`);
        patch.drawPools = n;
      }
      if ('scoring' in body) {
        if (!isQuadsScoring(body.scoring)) throw new PlayError('Pick one of the scoring formats.');
        patch.drawScoring = body.scoring;
      }
      await mutate(row, (r) => ({ state: { ...r.state, ...patch } }));
      return {};
    }
    case 'draw_seeds': { // host, before the start: seed order (rsvp ids, best first). Anyone not listed follows by level.
      hostOnly();
      if (row.format !== 'tournament') throw new PlayError('This event isn’t a tournament.');
      if (row.status !== 'open') throw new PlayError('The draw is already made.');
      const known = new Set(rs.filter((r) => r.status !== 'out').map((r) => r.id));
      const raw = Array.isArray(body.seeds) ? body.seeds : [];
      const seeds = [...new Set(raw.filter((x): x is string => typeof x === 'string').map((x) => x.trim().slice(0, 60)))].filter((x) => known.has(x)).slice(0, 96);
      await mutate(row, (r) => ({ state: { ...r.state, drawSeeds: seeds.length ? seeds : null } }));
      return {};
    }
    case 'draw_add_entry': { // host, live round robin: a late arrival (a pair in doubles) joins while no match is finished
      hostOnly();
      const ids = (Array.isArray(body.ids) ? body.ids : []).filter((x): x is string => typeof x === 'string').map((x) => x.trim().slice(0, 60)).slice(0, 2);
      const group = ids.map((id) => rs.find((r) => r.id === id && r.status !== 'out'));
      if (!group.length || group.some((g) => !g)) throw new PlayError('That player isn’t on this one.');
      const ps = group.map((g) => ({ id: g!.id, name: g!.name, level: lvl(g!.level_num) }));
      await mutate(row, (r) => {
        const d = drawOf(r);
        if (r.status !== 'live') throw new PlayError('The tournament isn’t running.');
        return { state: { ...r.state, draw: onDraw(() => addLateEntry(d, ps, nowIso())) } };
      });
      // In the draw = here.
      for (const g of group) if (!g!.checked_in_at || g!.status !== 'in') await db.from('play_rsvps').update({ checked_in_at: g!.checked_in_at ?? nowIso(), checked_in_by: 'host', status: 'in' }).eq('id', g!.id);
      return {};
    }
    case 'draw_score':
    case 'draw_walkover': { // a player in the match (or the host) enters the score; W/O, RET and DEF are the host's
      if (action === 'draw_walkover') hostOnly();
      if (!isHost && !mine) throw new PlayError('Join first, then you can enter scores.', 403);
      const k = s(body.key, 40);
      const w = side(body.winner);
      if (!w) throw new PlayError('Pick who won.');
      const how: DrawHow | null = action === 'draw_walkover' ? (body.how === 'RET' || body.how === 'DEF' ? body.how : 'W/O') : null;
      const raw = typeof body.score === 'string' ? body.score.slice(0, 60) : null;
      await mutate(row, (r) => {
        const d = drawOf(r);
        const m = d.matches.find((x) => x.key === k);
        if (!m) throw new PlayError('That match isn’t in the draw.');
        if (!isHost) {
          if (r.status !== 'live') throw new PlayError('Scores are locked. Ask the host to fix it.', 403);
          const inIt = matchEntries(m).some((id) => d.entries.find((e) => e.id === id)?.rsvpIds.includes(mine!.id));
          if (!inIt) throw new PlayError('Only the players in that match (or the host) can score it.', 403);
          if (m.status === 'done') throw new PlayError('That one is already scored. Ask the host to fix it.', 403);
        }
        const now = nowIso();
        // Live: the freed court takes the next match. Ended: a fix changes the result only.
        const next = onDraw(() => (r.status === 'live' ? scoreDraw(d, k, w, raw, how, now) : scoreOnly(d, k, w, raw, how, now)));
        return { state: { ...r.state, draw: next } };
      });
      return {};
    }
    case 'draw_court': { // host: put a match on a court, take it off (it waits), or 'auto' (back in line)
      hostOnly();
      const k = s(body.key, 40);
      const c: number | null | 'auto' = body.court === 'auto' ? 'auto' : body.court == null || body.court === '' ? null : Number(body.court);
      await mutate(row, (r) => {
        const d = drawOf(r);
        if (r.status !== 'live') throw new PlayError('The tournament isn’t running.');
        const now = nowIso();
        return { state: { ...r.state, draw: onDraw(() => fillCourts(moveMatch(d, k, c, now), now)) } };
      });
      return {};
    }
    case 'runback': {
      hostOnly();
      return { code: await makeNext(row, rs, false) };
    }
    default:
      throw new PlayError('Unknown action');
  }
}

/** Next week's game in the series (Run it back, or automatic for a weekly series). */
async function makeNext(row: Row, rs: Awaited<ReturnType<typeof loadRsvps>>, auto: boolean): Promise<string> {
  if (row.state?.nextCode) return row.state.nextCode;
  const db = getSupabaseAdmin();
  const next = row.starts_at ? new Date(Date.parse(row.starts_at) + 7 * 864e5).toISOString() : null;
  const host = rs.find((r) => r.is_host && r.status === 'in');
  const r2 = row as Row & { host_id?: string | null; club_code?: string | null };
  const gate = await hostingAllowed(r2.host_id ?? null, r2.club_code ?? null, { runback: true });
  if (!gate.ok && passCheckoutUrl('host', r2.host_id ?? 'x')) { if (auto) throw new Error('paywall'); throw new PlayError('PAYWALL', 402); }
  const made = await createEvent({ ...row, starts_at: next, when_text: next ? null : row.when_text }, { name: row.host_name, playing: !!host, gender: host?.gender ?? null, email: (row as Row & { host_email?: string | null }).host_email ?? null }, { parentId: row.id, hostId: r2.host_id, clubCode: r2.club_code });
  // the new event answers to the same host key
  await db.from('play_events').update({ host_key: row.host_key }).eq('code', made.code);
  if (host) await db.from('play_rsvps').update({ player_key: row.host_key }).eq('player_key', made.hostKey);
  await mutate(row, (r) => ({ state: { ...r.state, nextCode: made.code, weeklyPaywall: false } }));
  if (row.listed) await nearbyNeedOne(made.code).catch(() => {});
  // Regulars first: this week's players who asked for the host's game emails get next week's link.
  if (!next || Date.parse(next) > Date.now()) {
    const n = await inviteRegulars({ code: made.code, title: row.title, sport: row.sport, location: row.location ?? null, host_name: row.host_name, starts_at: next, when_text: next ? null : row.when_text }, rs)
      .catch((x) => { console.error('[play] inviteRegulars failed', row.code, x); return 0; });
    if (n) await mutate((await loadRow(row.code))!, (r) => ({ state: { ...r.state, regularsInvited: n } })).catch(() => {});
  }
  return made.code;
}

/** Weekly series: make next week's game; a needed pass shows as a host notice instead of an error. */
async function autoNext(row: Row) {
  if (!row.repeat_weekly || row.state?.nextCode) return;
  await makeNext(row, await loadRsvps(row.id), true).catch(async (x) => {
    const msg = x instanceof Error ? x.message : String(x);
    if (msg === 'paywall') { if (!row.state?.weeklyPaywall) await mutate(row, (r) => ({ state: { ...r.state, weeklyPaywall: true } })); }
    else console.error('[play] weekly next failed', row.code, msg);
  });
}

/** A weekly game makes next week's once it's been played (ended, or 4 hours past its start). */
function weeklyDue(row: Row): boolean {
  if (!row.repeat_weekly || row.state?.nextCode || !row.starts_at) return false;
  return row.status === 'done' || Date.parse(row.starts_at) + 4 * 3600e3 < Date.now();
}

/** The running table for a weekly series: every night's mixer, added up by name. */
async function seasonFor(row: Row): Promise<PlayEvent['season']> {
  if (!row.parent_id && !row.repeat_weekly && !row.state?.nextCode) return null;
  const { data } = await getSupabaseAdmin().from('play_events').select('id, parent_id, state').eq('host_key', row.host_key).order('created_at').limit(200);
  const all = (data ?? []) as { id: string; parent_id: string | null; state: PlayState }[];
  const byId = new Map(all.map((x) => [x.id, x]));
  let first = byId.get(row.id); let guard = 0;
  while (first?.parent_id && byId.has(first.parent_id) && guard++ < 100) first = byId.get(first.parent_id);
  const chain: typeof all = []; let cur = first; guard = 0;
  while (cur && guard++ < 100) { chain.push(cur); const id = cur.id; cur = all.find((x) => x.parent_id === id); }
  const played = chain.filter((x) => x.state?.mixer?.rounds?.some((r) => r.matches.some((m) => m.scoreA != null)));
  if (played.length < 2) return null;
  const tab = new Map<string, { name: string; nights: number; wins: number; losses: number; games: number }>();
  for (const night of played) {
    for (const st of standings(night.state.mixer!)) {
      if (!st.played) continue;
      const k = st.name.trim().toLowerCase();
      const t = tab.get(k) ?? { name: st.name, nights: 0, wins: 0, losses: 0, games: 0 };
      t.nights++; t.wins += st.wins; t.losses += st.losses; t.games += st.gamesFor;
      tab.set(k, t);
    }
  }
  const rows = [...tab.values()].sort((a, b) => b.wins - a.wins || a.losses - b.losses || b.games - a.games).slice(0, 30);
  return { nights: played.length, rows };
}

/** Pre-game hype: a whole preview, or one new line for a player who just joined. */
async function hype(c: string, joined: { id: string; name: string } | null) {
  const row = await loadRow(c);
  if (!row || row.status !== 'open') return;
  const rs = (await loadRsvps(row.id)).filter((r) => r.status === 'in');
  const ev = { title: row.title, when: whenLine(row, 'America/Los_Angeles'), location: row.location, level: row.level, spots: row.spots ?? 0, sport: row.sport, format: formatLabel(row) };
  const cur = row.state?.preview;
  if (joined && cur) {
    const line = await hypeJoin(ev, joined.name, rs.filter((r) => r.id !== joined.id).map((r) => r.name));
    if (!line) return;
    await mutate(row, (r) => r.state?.preview ? { state: { ...r.state, preview: { ...r.state.preview, lines: [...r.state.preview.lines.filter((l) => l.id !== joined.id), { id: joined.id, name: joined.name, line }] } } } : null);
    return;
  }
  if (!rs.length) return;
  const p = await hypePreview(ev, rs.map((r) => ({ id: r.id, name: r.name })));
  if (p) await mutate(row, (r) => ({ state: { ...r.state, preview: p } }));
}

export { roundComplete };

/* ---------- R4: one-tap "I'm in" from a game email ---------- */
/**
 * The token names a member and a game and dies at start time. Joins under the name they
 * played under (waitlist when full). The player key is derived from member + game, so a
 * double tap lands on the same RSVP. No name on file → the page asks for one.
 */
export async function oneTapJoin(token: string): Promise<{ code: string; playerKey?: string; status?: 'in' | 'wait'; needName?: boolean; error?: string }> {
  const secret = linkSecret();
  const t = readInToken(secret, token);
  if (!t) throw new PlayError('This link has expired or isn’t valid.', 400);
  const db = getSupabaseAdmin();
  const [{ data: m }, { data: ev }] = await Promise.all([
    db.from('play_alerts').select('id, email, name, level, stopped_at').eq('id', t.memberId).maybeSingle(),
    db.from('play_events').select('id, code, status').eq('id', t.eventId).maybeSingle(),
  ]);
  if (!ev) throw new PlayError('That game is gone.', 404);
  if (!m) return { code: ev.code, needName: true };
  if (ev.status !== 'open') return { code: ev.code, error: ev.status === 'done' ? 'This one is over.' : 'This one already started. Ask the host.' };
  if (!m.name) return { code: ev.code, needName: true };
  const pk = memberPlayerKey(secret, m.id, ev.id);
  try {
    await act(ev.code, pk, { action: 'join', src: 'e', name: m.name, level_num: m.level == null ? null : Number(m.level) });
  } catch (e) {
    return { code: ev.code, error: e instanceof PlayError ? e.message : 'Couldn’t join. Try from the game page.' };
  }
  // Keep the member's email on the RSVP (not a host opt-in) so we never ping them for a game they're in.
  const { data: r } = await db.from('play_rsvps').update({ email: m.email }).eq('event_id', ev.id).eq('player_key', pk).is('email', null).select('status');
  const { data: me } = r?.length ? { data: r[0] } : await db.from('play_rsvps').select('status').eq('event_id', ev.id).eq('player_key', pk).neq('status', 'out').maybeSingle();
  return { code: ev.code, playerKey: pk, status: me?.status === 'wait' ? 'wait' : 'in' };
}

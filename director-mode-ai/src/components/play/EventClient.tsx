'use client';

import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { RoundStyle } from '@/lib/advancedMatchGeneration';
import { STYLE_INFO, STYLE_ORDER, STYLED_FORMATS, defaultPlan, planWith, styleFor } from '@/lib/mixer/roundStyleInfo';
import { rankExample, seedFor } from '@/lib/mixer/roundPlan';
import Link from 'next/link';
import QRCode from 'qrcode';
import {
  ArrowLeftRight, Calendar, Check, ChevronDown, Clock, Copy, Loader2, MapPin, MessageCircle, Minus, Pause, Play, Plus, QrCode, RefreshCw,
  Share2, Shuffle, Square, Trophy, Undo2, UserPlus, X,
} from 'lucide-react';
import { standings, teamScore, winnerOf, isScored, courtLabel, generateRound, type GuestMatch, type GuestFormat } from '@/lib/mixer/guestMixer';
import { Directions, PlaceMap, PlacePicker, type Place } from './PlacePicker';
import { FORMAT_NAME, directionsUrl, awards, perCourt, spotsLine, whenLine, checkedIn, formatLabel, type PlayEvent } from '@/lib/play/core';
import { DrawDone, DrawHostControls, DrawLive } from './DrawViews';
import { BrandContext, C, PlayHeader, api, getKey, getName, setKey, setName } from './shared';
import { getMyLevel, levelLabel, levelNote, levelNum, setMyLevel } from '@/lib/play/levels';
import { LevelChips } from './Levels';
import { WeatherCard } from './Weather';
import { ClubGamesLink } from './ClubGamesLink';
import { trackEvent } from '@/lib/analytics';
import { HostGroups } from './Groups';
import { trackedUrl, type Channel } from '@/lib/play/links';

/** R5: every share goes through a tracked link, one per channel. */
const track = (code: string, ch: Channel) => trackedUrl(location.origin, code, ch);

/** A folded group of rows inside a card (the create page's "More options", as a settings row). */
function Fold({ title, sub, open, onToggle, children }: { title: string; sub?: string; open: boolean; onToggle: () => void; children: React.ReactNode }) {
  return (
    <div className="border-t" style={{ borderColor: '#eef1e8' }}>
      <button type="button" aria-expanded={open} onClick={onToggle} className="flex w-full items-center justify-between gap-3 py-3 text-left">
        <span className="min-w-0"><span className="block text-[15px] font-semibold">{title}</span>{sub && <span className="block truncate text-[12px]" style={{ color: C.muted }}>{sub}</span>}</span>
        <ChevronDown className={`h-5 w-5 shrink-0 transition-transform ${open ? 'rotate-180' : ''}`} style={{ color: C.muted }} />
      </button>
      {open && <div className="grid grid-cols-[minmax(0,1fr)] gap-2 pb-4">{children}</div>}
    </div>
  );
}

/** A small text disclosure ("Add your level (optional) ⌄"). */
function MiniToggle({ open, onClick, children }: { open: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" aria-expanded={open} onClick={onClick} className="flex min-h-[40px] items-center gap-1 text-[14px] font-semibold" style={{ color: open ? C.ink : '#4f6157' }}>
      {children}<ChevronDown className={`h-3.5 w-3.5 transition-transform ${open ? 'rotate-180' : ''}`} />
    </button>
  );
}

export type Res = { event: PlayEvent; playerKey?: string; code?: string };

export default function EventClient({ code, initial }: { code: string; initial: PlayEvent }) {
  const [e, setE] = useState<PlayEvent>(initial);
  const [key, setK] = useState<string | null>(null);
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  const [tab, setTab] = useState<'courts' | 'table'>('courts');
  const [isNew, setIsNew] = useState(false);
  const [fromEmail, setFromEmail] = useState(false);
  const [sheet, setSheet] = useState(false);
  const [moving, setMoving] = useState(false);
  const [hereLink, setHereLink] = useState(false);
  const lastRound = useRef<number>(0);
  const autoHere = useRef(false);

  const refresh = useCallback(async (k = key) => {
    try { setE(await api<PlayEvent>(`/api/p/${code}`, undefined, k)); } catch { /* keep last */ }
  }, [code, key]);

  useEffect(() => {
    const q = new URLSearchParams(location.search);
    const hk = q.get('host');
    if (hk && /^[A-Za-z0-9_-]{8,80}$/.test(hk)) { setKey(code, hk); q.delete('host'); history.replaceState(null, '', location.pathname + (q.toString() ? '?' + q : '')); }
    const k = getKey(code);
    setK(k);
    setIsNew(new URLSearchParams(location.search).has('new'));
    setFromEmail(new URLSearchParams(location.search).get('in') === 'email');
    setHereLink(new URLSearchParams(location.search).get('here') === '1');
    refresh(k);
    // A fresh invite open: this phone has no host/player key for the game yet. Count once per phone.
    try {
      const seen = `cc_open_${code}`;
      if (!k && !hk && !localStorage.getItem(seen)) { localStorage.setItem(seen, '1'); trackEvent('feature_use', 'play_link_open', 'courtconnect', { code }); }
    } catch { /* private mode */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code]);

  // Server time costs money (free plan), so poll gently: live 10s, open 60s, done never.
  // Open but people are arriving (this is the host's phone, someone is checked in, or it starts within 45 min / started under 3 h ago): 12s,
  // so the host sees "I'm here" taps and players see their court when Start is pressed.
  const startMs = e.starts_at ? Date.parse(e.starts_at) - Date.now() : NaN;
  const atCourts = e.status === 'open' && (e.isHost || e.rsvps.some((r) => r.status !== 'out' && !!r.checked_in_at) || (startMs < 45 * 60000 && startMs > -3 * 3600000));
  // Pause when the tab is hidden, and stop after 10 idle minutes until the person touches the page.
  useEffect(() => {
    if (e.status === 'done') return;
    const ms = e.status === 'live' ? 10000 : atCourts ? 12000 : 60000;
    let last = Date.now();
    const poke = () => { const idle = Date.now() - last > 10 * 60000; last = Date.now(); if (idle) refresh(); };
    const id = setInterval(() => { if (!document.hidden && Date.now() - last < 10 * 60000) refresh(); }, ms);
    const vis = () => { if (!document.hidden) { last = Date.now(); refresh(); } };
    document.addEventListener('visibilitychange', vis);
    for (const ev of ['pointerdown', 'keydown', 'scroll'] as const) window.addEventListener(ev, poke, { passive: true });
    return () => {
      clearInterval(id); document.removeEventListener('visibilitychange', vis);
      for (const ev of ['pointerdown', 'keydown', 'scroll'] as const) window.removeEventListener(ev, poke);
    };
  }, [e.status, atCourts, refresh]);

  // a new round: buzz the phone
  const rounds = e.state.mixer?.rounds ?? [];
  useEffect(() => {
    if (rounds.length > lastRound.current && lastRound.current > 0) { try { navigator.vibrate?.([200, 100, 200]); } catch { /* */ } }
    lastRound.current = rounds.length;
  }, [rounds.length]);

  async function act(body: Record<string, unknown>, label = String(body.action)) {
    setBusy(label); setErr('');
    try {
      const r = await api<Res>(`/api/p/${code}`, body, key);
      if (r.playerKey) { setKey(code, r.playerKey); setK(r.playerKey); }
      // Run it back: next week's game answers to the same host key, so this phone keeps hosting it.
      if (body.action === 'runback' && r.code && key) setKey(r.code, key);
      if (r.event) setE(r.event);
      return r;
    } catch (x) {
      if (x instanceof Error && x.message === 'PAYWALL') { location.href = '/play/pass'; return; }
      setErr(x instanceof Error ? x.message : 'Something went wrong');
    }
    finally { setBusy(''); }
  }

  // Next week's game (run it back, or the weekly series) uses this game's host key: carry it over.
  const nextCode = e.state.nextCode;
  useEffect(() => { if (e.isHost && key && nextCode && !getKey(nextCode)) setKey(nextCode, key); }, [e.isHost, key, nextCode]);

  const meR = e.rsvps.find((r) => r.id === e.me);
  // Scanned the court QR (?here=1) and already on the list: that's a check-in.
  useEffect(() => {
    if (hereLink && meR && !meR.checked_in_at && e.status !== 'done' && !autoHere.current) { autoHere.current = true; act({ action: 'checkin' }, 'checkin'); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hereLink, meR?.id, meR?.checked_in_at, e.status]);
  // Times and the share link depend on this phone's clock and address: render after mount only.
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  if (!mounted) return (
    <div className="min-h-screen" style={{ background: C.paper, color: C.ink }}>
      <PlayHeader />
      <main className="mx-auto w-full max-w-xl px-4">
        <section className="rounded-3xl p-5 text-white shadow-lg" style={{ background: C.ink }}>
          <div className="text-[12px] font-semibold uppercase tracking-[1.5px]" style={{ color: '#bccdbb' }}>{initial.sport}</div>
          <h1 className="mt-2 text-[28px] font-medium leading-[1.05] tracking-tight">{initial.title}</h1>
          <div className="mt-3 grid gap-1.5 text-[15px]">
            {initial.location && <div>{initial.location}</div>}
            {initial.host_name && <div className="text-[13px]" style={{ color: '#bccdbb' }}>Hosted by {initial.host_name}</div>}
          </div>
        </section>
        <p className="mt-6 flex items-center justify-center gap-2 text-[15px]" style={{ color: C.muted }}><Loader2 className="h-4 w-4 animate-spin" />Loading the game…</p>
      </main>
    </div>
  );
  const hostPanel = e.isHost ? <HostPanel e={e} busy={busy} act={act} hostKey={key} onMove={() => { setMoving(true); scrollTo({ top: 0, behavior: 'smooth' }); }} /> : null;
  return (
    <div className="min-h-screen pb-24" style={{ background: C.paper, color: C.ink }}>
      <PlayHeader right={e.isHost ? <span className="rounded-full px-3 py-1 text-[11px] font-semibold" style={{ background: C.lime }}>You&apos;re hosting</span> : null} />
      <main className="mx-auto w-full max-w-xl px-4">
        {/* Just made (or run back) and nobody else is in yet: the one job is sending the link. Once people join it gets out of the way. */}
        {isNew && e.isHost && e.status === 'open' && !e.rsvps.some((r) => !r.is_host && r.status !== 'out') && (
          <div className="mb-3 rounded-2xl p-4 text-[14px]" style={{ background: C.lime }}>
            <b>{e.prevCode == null ? 'Your link is ready.' : 'Next week’s game is ready, with a new link.'}</b> Send it to your group chat. Players tap it, type a name, and they&apos;re in.
            <div className="mt-3"><GroupChatButtons text={(ch) => groupText(e, track(code, ch))} onLime /></div>
            {key && e.prevCode == null && (
              <div className="mt-3 border-t pt-3" style={{ borderColor: '#103c3226' }}>
                <div className="text-[13px]"><b>You run the night from this page on this phone.</b> Want it on another phone too? Send yourself the private host link. Don&apos;t post that one in the group.</div>
                <HostLinkButtons code={code} hostKey={key} />
              </div>
            )}
          </div>
        )}
        <EventCard e={e} onStatus={() => setSheet(true)} compact={e.status !== 'open'} />
        {e.status === 'open' && <CrownStrip e={e} />}
        {moving && e.isHost && e.status === 'open' && <MoveGame e={e} busy={busy} act={act} onDone={() => setMoving(false)} />}
        {err && <p className="mt-3 rounded-xl bg-[#fbe9e5] px-4 py-3 text-[14px] text-[#9c3a25]">{err}</p>}

        {/* Host first: status, check-in, Start (open) or Next round (live). Everything else folds inside. */}
        {e.status === 'open' && e.isHost && hostPanel}
        {e.status === 'open' && <OpenView e={e} meName={meR?.name} busy={busy} act={act} code={code} hereLink={hereLink} fromEmail={fromEmail} />}
        {e.status === 'live' && e.format === 'tournament' && <DrawLive e={e} busy={busy} act={act} hostSlot={e.isHost ? hostPanel : null} />}
        {e.status === 'live' && e.format !== 'tournament' && <LiveView e={e} tab={tab} setTab={setTab} busy={busy} act={act} canScore={e.isHost || !!e.me} code={code} hereLink={hereLink} hostSlot={e.isHost ? hostPanel : null} />}
        {e.status === 'done' && e.format === 'tournament' && <><SportsDesk e={e} act={act} busy={busy} code={code} /><DrawDone e={e} busy={busy} act={act} />{e.state.draw && <ResultLinks code={code} />}</>}
        {e.status === 'done' && e.format !== 'tournament' && <DoneView e={e} busy={busy} act={act} code={code} myName={meR?.name} />}

        {e.status !== 'open' && <CrownStrip e={e} />}
        {e.season && <SeasonTable e={e} />}
        {e.status === 'open' && <WeatherCard e={e} isHost={e.isHost} onRainCheck={() => { setMoving(true); scrollTo({ top: 0, behavior: 'smooth' }); }} />}
        {e.status !== 'done' && <PlaceMap e={e} className="mt-4" />}
        {e.isHost && e.status === 'done' && hostPanel}
        {sheet && <StatusSheet e={e} busy={busy} act={act} hostKey={e.isHost ? key : null} onClose={() => setSheet(false)} />}

        <div className="mt-10 text-center text-[13px]" style={{ color: C.muted }}>
          <Link href="/play/new" className="font-semibold underline underline-offset-4" style={{ color: C.ink }}>Host your own game in 60 seconds</Link>
          <span className="mx-2">·</span>
          <Link href={`/play/near?sport=${e.sport}`} className="font-semibold underline underline-offset-4" style={{ color: C.ink }}>Find a game near me</Link>
          <div className="mt-2">Run your own: <Link href="/play/ai" className="font-semibold underline underline-offset-4" style={{ color: C.ink }}>just ask ChatGPT or Claude</Link></div>
          <div className="mt-2">Racquets IRL · no app, no account</div>
          <ClubGamesLink className="mt-2" />
        </div>
      </main>
    </div>
  );
}

/* ------------------------------------------------------------------ */
export function EventCard({ e, onStatus, compact }: { e: PlayEvent; onStatus: () => void; compact?: boolean }) {
  const when = whenLine(e);
  const n = e.rsvps.filter((r) => r.status === 'in').length;
  const kicker = `${e.sport} · ${formatLabel(e)}${e.level_min != null || e.level_max != null ? ` · ${levelLabel({ min: e.level_min ?? null, max: e.level_max ?? null }, e.sport)}` : e.level ? ` · ${e.level}` : ''}`;
  const pill = (
    <button type="button" onClick={onStatus} aria-label="Game status" className="flex min-h-[40px] shrink-0 items-center gap-1 rounded-full px-3.5 py-2 text-[12px] font-semibold uppercase tracking-[1.5px]" style={e.status === 'live' ? { background: C.lime, color: C.ink } : { background: '#ffffff24', color: '#fff' }}>
      {e.status === 'open' ? 'Open' : e.status === 'live' ? '● Live' : 'Final'} <span aria-hidden>›</span>
    </button>
  );
  // Live and done: one slim bar, so the court (or the recap) is what fills the screen.
  if (compact) return (
    <section className="flex items-center justify-between gap-3 rounded-3xl px-5 py-3.5 text-white shadow-sm" style={{ background: C.ink }}>
      <div className="min-w-0">
        <div className="truncate text-[11px] font-semibold uppercase tracking-[1.5px]" style={{ color: '#bccdbb' }}>{kicker}</div>
        <h1 className="truncate text-[19px] font-medium leading-tight tracking-tight">{e.title}</h1>
        {e.location && (
          <a className="flex min-w-0 items-center gap-1 text-[13px] underline-offset-4 hover:underline" style={{ color: '#dfe8dc' }} target="_blank" rel="noreferrer" href={directionsUrl(e) ?? '#'}>
            <MapPin className="h-3.5 w-3.5 shrink-0" style={{ color: C.lime }} /><span className="truncate">{e.location}</span>
          </a>
        )}
      </div>
      {pill}
    </section>
  );
  return (
    <section className="rounded-3xl p-5 text-white shadow-lg" style={{ background: C.ink }}>
      <div className="flex items-center justify-between gap-3 text-[11px] font-semibold uppercase tracking-[1.5px]" style={{ color: '#bccdbb' }}>
        <span className="min-w-0 truncate">{kicker}</span>
        {pill}
      </div>
      <h1 className="mt-2 text-[28px] font-medium leading-[1.05] tracking-tight">{e.title}</h1>
      <div className="mt-3 grid gap-1.5 text-[15px]">
        {when && <div className="flex items-center gap-2"><Clock className="h-4 w-4" style={{ color: C.lime }} />{when}</div>}
        {e.location && (
          <div className="flex items-center justify-between gap-3">
            <a className="flex min-w-0 items-center gap-2 underline-offset-4 hover:underline" target="_blank" rel="noreferrer" href={directionsUrl(e) ?? '#'}>
              <MapPin className="h-4 w-4 shrink-0" style={{ color: C.lime }} /><span className="min-w-0">{e.location}{e.place_address && <span className="block truncate text-[12px]" style={{ color: '#bccdbb' }}>{e.place_address}</span>}</span>
            </a>
            {e.place_lat == null && <Directions e={e} light />}
          </div>
        )}
        {e.host_name && <div className="text-[13px]" style={{ color: '#bccdbb' }}>Hosted by {e.host_name}</div>}
      </div>
      {e.status === 'open' && (
        <button type="button" onClick={onStatus} className="block w-full text-left">
          {e.spots != null && <div className="mt-4 h-2 overflow-hidden rounded-full bg-white/15"><div className="h-full rounded-full" style={{ width: `${Math.min(100, (n / e.spots) * 100)}%`, background: C.lime }} /></div>}
          <div className="mt-2 flex justify-between text-[13px]" style={{ color: '#dfe8dc' }}><span>{spotsLine(e)}</span><span className="font-semibold" style={{ color: C.lime }}>Status ›</span></div>
        </button>
      )}
      {e.notes && <p className="mt-3 text-[14px]" style={{ color: '#dfe8dc' }}>{e.notes}</p>}
    </section>
  );
}

/* ------------------------------------------------------------------ */
function JoinBox({ e, act, busy, here }: { e: PlayEvent; act: (b: Record<string, unknown>) => Promise<Res | undefined>; busy: string; here?: boolean }) {
  const [name, setN] = useState('');
  const [g, setG] = useState<'male' | 'female' | ''>('');
  const [team, setTeam] = useState<'A' | 'B' | ''>('');
  const [lvl, setLvl] = useState<number | null>(null);
  // Groups: optional "email me when the host posts a game". Private to the host's server side.
  const [email, setEmail] = useState('');
  const [optIn, setOptIn] = useState(false);
  useEffect(() => { try { setEmail(localStorage.getItem('cc_email') || ''); } catch { /* */ } }, []);
  useEffect(() => { setN(getName()); setLvl(getMyLevel(e.sport)); }, [e.sport]);
  const range = { min: e.level_min ?? null, max: e.level_max ?? null };
  const note = levelNote(range, lvl, e.sport);
  const full = e.spots != null && e.rsvps.filter((r) => r.status === 'in').length >= e.spots && e.status === 'open';
  const go = async () => {
    if (!name.trim()) return;
    setName(name.trim());
    setMyLevel(e.sport, lvl);
    if ((optIn || full) && email.trim()) { try { localStorage.setItem('cc_email', email.trim()); } catch { /* */ } }
    // Waitlist: an email (if given) is only to say "you're in" when a spot opens, unless they also ticked game emails.
    const mail = optIn && email.trim() ? { email: email.trim(), email_opt_in: true } : full && email.trim() ? { email: email.trim() } : {};
    await act({ action: 'join', name: name.trim(), gender: g || null, team: team || null, level_num: lvl, here: !!here, ...mail });
  };
  const [more, setMore] = useState<'' | 'level' | 'email'>('');
  const off = note === 'below' || note === 'above';
  const noteText = note === 'below' ? `This one is ${levelLabel(range, e.sport)}. You can still join; the host sees your level.`
    : note === 'above' ? `This one is ${levelLabel(range, e.sport)}, a step below you. Still welcome; the host sees your level.`
    : note === 'fits' ? 'Right in range.' : 'It helps the host balance the courts.';
  const levelBtn = lvl != null ? `Level ${levelNum(lvl)}${e.format === 'team-battle' && team ? ` · ${teamName(e, team)}` : e.format === 'mixed-doubles' && g ? ` · ${g === 'male' ? 'M' : 'W'}` : ''}`
    : e.format === 'team-battle' ? 'Level & team (optional)' : e.format === 'mixed-doubles' ? 'Level & M/W (optional)' : 'Add your level (optional)';
  return (
    <section className="mt-4 rounded-3xl bg-white p-5 shadow-sm">
      <div className="text-[20px] font-semibold leading-tight">{e.status === 'live' || here ? 'Just got here? Check in' : full ? 'It’s full. Get on the waitlist' : 'You in?'}</div>
      <p className="mt-1 text-[14px]" style={{ color: C.muted }}>
        {e.status === 'live' ? 'Add your name and you’re in the next round.' : here ? 'Add your name and you’re checked in for tonight.' : full ? 'If someone drops, you move up automatically.' : 'Just your name. No app, no account.'}
      </p>
      <form className="mt-3 grid gap-2" onSubmit={(x) => { x.preventDefault(); go(); }}>
        <input value={name} onChange={(x) => setN(x.target.value)} placeholder="First name + last initial" aria-label="Your name" maxLength={40} autoComplete="given-name" autoCapitalize="words" autoCorrect="off" enterKeyHint="go"
          className="w-full rounded-xl border bg-white px-3 py-3 text-[16px] outline-none" style={{ borderColor: C.line }} />
        {full && !optIn && (
          <input type="email" value={email} onChange={(x) => setEmail(x.target.value)} placeholder="Email me if a spot opens (optional)" aria-label="Email if a spot opens" autoComplete="email" maxLength={200}
            className="w-full rounded-xl border bg-white px-3 py-3 text-[16px] outline-none" style={{ borderColor: C.line }} />
        )}
        <button disabled={!!busy || !name.trim()} className="flex h-14 items-center justify-center rounded-2xl text-[17px] font-semibold disabled:opacity-50" style={{ background: C.lime, color: C.ink }}>
          {busy === 'join' ? <Loader2 className="h-5 w-5 animate-spin" /> : here || e.status === 'live' ? 'I’m here' : full ? 'Waitlist' : 'I’m in'}
        </button>
      </form>
      {off && more !== 'level' && <p className="mt-2 text-[12px]" style={{ color: '#9c5a12' }}>{noteText}</p>}
      <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1">
        <MiniToggle open={more === 'level'} onClick={() => setMore(more === 'level' ? '' : 'level')}>{levelBtn}</MiniToggle>
        <MiniToggle open={more === 'email'} onClick={() => setMore(more === 'email' ? '' : 'email')}>{optIn ? 'Game emails on' : 'Get game emails'}</MiniToggle>
      </div>
      {more === 'level' && <div className="mt-3">
        <LevelChips sport={e.sport} value={lvl} onChange={setLvl} size="sm" />
        <div className="mt-1 text-[12px]" style={{ color: off ? '#9c5a12' : C.muted }}>{noteText}</div>
      {e.format === 'team-battle' && (
        <div className="mt-2 flex flex-wrap items-center gap-2 text-[13px]">
          {(['A', 'B'] as const).map((t) => (
            <button key={t} type="button" onClick={() => setTeam(team === t ? '' : t)} className="rounded-lg border px-3 py-1.5 font-semibold"
              style={team === t ? { background: t === 'A' ? C.lime : '#ff9fc4', color: C.ink, borderColor: 'transparent' } : { borderColor: C.line }}>{teamName(e, t)}</button>
          ))}
          <span style={{ color: C.muted }}>{team ? '' : 'or we’ll even out the teams'}</span>
        </div>
      )}
      {e.format === 'mixed-doubles' && (
        <div className="mt-2 flex gap-2 text-[13px]">
          {(['male', 'female'] as const).map((x) => (
            <button key={x} type="button" onClick={() => setG(x)} className="rounded-lg border px-3 py-1.5" style={g === x ? { background: C.ink, color: '#fff' } : { borderColor: C.line }}>{x === 'male' ? 'M' : 'W'}</button>
          ))}
          <span className="self-center" style={{ color: C.muted }}>for mixed pairings</span>
        </div>
      )}
      </div>}
      {more === 'email' && <>
        <label className="mt-3 flex items-start gap-2 text-[13px]">
          <input type="checkbox" checked={optIn} onChange={(x) => setOptIn(x.target.checked)} className="mt-0.5 h-4 w-4 shrink-0 accent-[#103c32]" />
          <span>Email me when {e.host_name || 'this host'} posts a game <span style={{ color: C.muted }}>(optional; only the host&apos;s invites, unsubscribe anytime)</span></span>
        </label>
        {optIn && (
          <input type="email" value={email} onChange={(x) => setEmail(x.target.value)} placeholder="you@email.com" aria-label="Your email" autoComplete="email" maxLength={200}
            className="mt-2 w-full rounded-xl border bg-white px-3 py-2.5 text-[16px] outline-none" style={{ borderColor: C.line }} />
        )}
      </>}
      <p className="mt-3 text-[12px]" style={{ color: C.muted }}>
        Only your first name is shown to the group. Under 13? Ask a parent to add you. <a href="/privacy" className="underline">Privacy</a> · <a href="/terms" className="underline">Terms</a>
      </p>
    </section>
  );
}

/** The message a group chat gets: several lines, link last so WhatsApp previews it. */
function groupText(e: PlayEvent, url: string) {
  const when = whenLine(e);
  return [
    `🎾 ${e.title}`,
    [when, e.location, e.level].filter(Boolean).join(' · '),
    `${formatLabel(e)} · ${spotsLine(e)}`,
    `Tap to join: ${url}`,
  ].filter(Boolean).join('\n');
}

/** WhatsApp with the message filled in, or copy it to paste anywhere (falls back to selected text). */
function GroupChatButtons({ text, extra, onLime }: { text: (ch: Channel) => string; compact?: boolean; extra?: React.ReactNode; onLime?: boolean }) {
  const [copied, setCopied] = useState(false);
  const [shown, setShown] = useState<string | null>(null);
  const copy = async () => {
    const t = text('c');
    try { await navigator.clipboard.writeText(t); setCopied(true); setShown(null); setTimeout(() => setCopied(false), 2500); }
    catch { setShown(t); }
  };
  const b = 'flex min-w-0 items-center justify-center gap-1.5 rounded-xl py-3 text-[14px] font-semibold';
  return (
    <div className="grid gap-2">
      <div className={`grid gap-2 ${extra ? 'grid-cols-3' : 'grid-cols-2'}`}>
        <a href={`https://wa.me/?text=${encodeURIComponent(text('w'))}`} target="_blank" rel="noopener noreferrer" className={`${b} text-white`} style={{ background: '#15803d' }}>
          <MessageCircle className="h-4 w-4 shrink-0" />WhatsApp
        </a>
        <button type="button" onClick={copy} className={b} style={{ background: onLime ? '#ffffffd9' : '#eef1e8', color: C.ink }}>
          {copied ? <Check className="h-4 w-4 shrink-0" /> : <Copy className="h-4 w-4 shrink-0" />}{copied ? 'Copied!' : onLime ? 'Copy invite' : 'Copy'}
        </button>
        {extra}
      </div>
      {shown && <textarea readOnly value={shown} rows={5} autoFocus onFocus={(x) => x.currentTarget.select()} className="w-full rounded-xl border bg-white p-3 text-[15px]" style={{ borderColor: C.line }} />}
    </div>
  );
}

/** Invite: one row (WhatsApp · Copy · More). Text, the share sheet, the QR and the link sit behind More. */
function ShareBox({ e, code, bare }: { e: PlayEvent; code: string; bare?: boolean }) {
  const [qr, setQr] = useState('');
  const [more, setMore] = useState(false);
  const [showQr, setShowQr] = useState(false);
  const url = `${location.origin}/p/${code}`;
  const msg = (ch: Channel) => groupText(e, track(code, ch));
  useEffect(() => { if (showQr && !qr) QRCode.toDataURL(track(code, 'q'), { margin: 1, width: 480, color: { dark: '#103c32', light: '#ffffff' } }).then(setQr).catch(() => {}); }, [showQr, qr, url]);
  const share = async () => {
    try { if (navigator.share) { await navigator.share({ title: e.title, text: msg('s') }); return; } } catch { return; }
    await navigator.clipboard?.writeText(msg('c'));
  };
  const body = (
    <>
      <div className="mb-2.5 flex items-baseline justify-between gap-2">
        <div className="text-[15px] font-semibold">Invite people</div>
        <div className="truncate text-[12px]" style={{ color: C.muted }}>No app needed to join</div>
      </div>
      <GroupChatButtons text={msg} extra={
        <button type="button" aria-expanded={more} onClick={() => setMore((v) => !v)} className="flex items-center justify-center gap-1 rounded-xl py-3 text-[14px] font-semibold" style={{ background: '#eef1e8' }}>
          More<ChevronDown className={`h-4 w-4 transition-transform ${more ? 'rotate-180' : ''}`} />
        </button>} />
      {more && (
        <>
          <div className="mt-2 grid grid-cols-3 gap-2 text-[13px] font-semibold">
            <a href={`sms:?&body=${encodeURIComponent(msg('t'))}`} className="flex items-center justify-center gap-1.5 rounded-xl py-2.5" style={{ background: '#eef1e8' }}><MessageCircle className="h-4 w-4" />Text</a>
            <button onClick={share} className="flex items-center justify-center gap-1.5 rounded-xl py-2.5" style={{ background: '#eef1e8' }}><Share2 className="h-4 w-4" />Share…</button>
            <button onClick={() => setShowQr((v) => !v)} className="flex items-center justify-center gap-1.5 rounded-xl py-2.5" style={{ background: showQr ? C.ink : '#eef1e8', color: showQr ? '#fff' : C.ink }}><QrCode className="h-4 w-4" />QR</button>
          </div>
          <p className="mt-2 text-center text-[13px]" style={{ color: C.muted }}>{url.replace(/^https?:\/\//, '')}</p>
          {showQr && qr && (
            <div className="mt-2 text-center">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={qr} alt="QR code to join" className="mx-auto w-56 rounded-xl" />
              <p className="mt-1 text-[13px]" style={{ color: C.muted }}>At the courts, people scan this and they&apos;re in.</p>
            </div>
          )}
        </>
      )}
    </>
  );
  if (bare) return <div className="rounded-2xl border p-3" style={{ borderColor: '#eef1e8' }}>{body}</div>;
  return <section className="mt-4 rounded-3xl bg-white p-4 shadow-sm">{body}</section>;
}

function icsHref(e: PlayEvent, code: string) {
  if (!e.starts_at) return null;
  const s = new Date(e.starts_at), en = new Date(s.getTime() + 2 * 3600e3);
  const f = (d: Date) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const body = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//ClubMode//CourtConnect//EN', 'BEGIN:VEVENT', `UID:${code}@clubmode.ai`, `DTSTAMP:${f(new Date())}`,
    `DTSTART:${f(s)}`, `DTEND:${f(en)}`, `SUMMARY:${e.title}`, `LOCATION:${e.location ?? ''}`, `URL:https://racquetsirl.com/p/${code}`, `DESCRIPTION:https://racquetsirl.com/p/${code}`, 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
  return `data:text/calendar;charset=utf-8,${encodeURIComponent(body)}`;
}

export function OpenView({ e, meName, busy, act, code, hereLink, fromEmail }: { e: PlayEvent; meName?: string; busy: string; act: (b: Record<string, unknown>) => Promise<Res | undefined>; code: string; hereLink?: boolean; fromEmail?: boolean }) {
  const ins = e.rsvps.filter((r) => r.status === 'in'), waits = e.rsvps.filter((r) => r.status === 'wait');
  const me = e.rsvps.find((r) => r.id === e.me);
  const ics = icsHref(e, code);
  return (
    <>
      {/* The host checks in from the check-in list above; their calendar link sits in Share & tools. */}
      {me && e.isHost ? null : me ? (
        <section className="mt-4 rounded-3xl p-5 shadow-sm" style={{ background: C.lime }}>
          <div className="flex items-center gap-2 text-[19px] font-semibold leading-tight"><Check className="h-5 w-5 shrink-0" />{me.status === 'wait' ? `You're on the waitlist, ${meName}` : `You're in, ${meName}!`}</div>
          {fromEmail && !me.checked_in_at && <p className="mt-1 text-[13px] font-semibold">Added from your email{me.status === 'wait' ? ' (the game was full)' : ''}. Tapped by mistake? Undo below.</p>}
          <p className="mt-1 text-[14px]">{me.checked_in_at ? 'You’re checked in. Your court and partner show up here when it starts.' : me.status === 'wait' ? 'If a spot opens you move up automatically, and we email you if you left an address.' : 'At the courts, tap “I’m here”. This page then shows your court and partner.'}</p>
          {me.checked_in_at
            ? <button onClick={() => act({ action: 'checkout' })} className="mt-3 flex items-center gap-1.5 rounded-xl bg-white px-3 py-2 text-[13px] font-semibold"><Check className="h-4 w-4" />Checked in <span className="font-normal" style={{ color: C.muted }}>· undo</span></button>
            : me.status !== 'wait' && <button disabled={!!busy} onClick={() => act({ action: 'checkin' })} className="mt-3 flex h-12 w-full items-center justify-center gap-2 rounded-2xl text-[16px] font-semibold text-white disabled:opacity-60" style={{ background: C.ink }}>{busy === 'checkin' ? <Loader2 className="h-5 w-5 animate-spin" /> : <Check className="h-5 w-5" />}I’m here</button>}
          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] font-semibold">
            {me.status === 'wait' && !me.checked_in_at && <button disabled={!!busy} onClick={() => act({ action: 'checkin' })} className="underline underline-offset-4">I’m here</button>}
            {ics && <a href={ics} download={`${code}.ics`} className="flex items-center gap-1 underline underline-offset-4"><Calendar className="h-3.5 w-3.5" />Add to calendar</a>}
            {!me.is_host && <button onClick={() => act({ action: 'leave' })} className="underline underline-offset-4" style={{ color: '#3d5a4c' }}>{fromEmail ? 'Undo' : 'Can’t make it'}</button>}
          </div>
          {!me.is_host && <NearbyOptIn e={e} act={act} />}
          <CrownAlert e={e} act={act} />
        </section>
      ) : (
        <JoinBox e={e} act={act} busy={busy} here={hereLink} />
      )}
      <section className="mt-4 rounded-3xl bg-white p-4 shadow-sm">
        <div className="flex items-baseline justify-between"><div className="text-[15px] font-semibold">Who&apos;s in <span className="font-normal" style={{ color: C.muted }}>· {e.spots != null ? `${ins.length}/${e.spots}` : ins.length}</span></div>
          {checkedIn(e).length > 0 && <div className="text-[13px] font-semibold" style={{ color: '#2f7a4f' }}>✓ {checkedIn(e).length} here</div>}</div>
        {e.format === 'team-battle' && (
          <div className="mt-3 grid grid-cols-2 gap-2">
            {(['A', 'B'] as const).map((t) => (
              <div key={t} className="rounded-2xl p-3" style={{ background: t === 'A' ? '#f1ffc8' : '#ffe4ef' }}>
                <div className="text-[13px] font-bold">{teamName(e, t)} · {ins.filter((r) => r.team === t).length}</div>
                <div className="mt-1 text-[14px]">{ins.filter((r) => r.team === t).map((r) => r.name).join(', ') || '—'}</div>
              </div>
            ))}
          </div>
        )}
        <div className="mt-2.5 flex flex-wrap gap-1.5">
          {ins.map((r) => <span key={r.id} className="rounded-full px-2.5 py-1 text-[14px]" style={{ background: r.id === e.me ? C.lime : '#eef1e8' }}>{r.checked_in_at && <span className="mr-1 font-bold" style={{ color: '#2f7a4f' }} title="Here">✓</span>}{r.name}{r.level_num != null && <span className="ml-1 text-[12px] font-semibold tabular-nums" style={{ color: C.muted }}>{levelNum(r.level_num)}</span>}{r.is_host ? ' · host' : ''}</span>)}
          {Array.from({ length: e.spots == null ? 0 : Math.max(0, e.spots - ins.length) }).slice(0, 8).map((_, i) => <span key={i} className="rounded-full border border-dashed px-2.5 py-1 text-[14px]" style={{ borderColor: '#b9c4b5', color: '#9aa79c' }}>open</span>)}
          {e.spots != null && e.spots - ins.length > 8 && <span className="self-center text-[13px]" style={{ color: C.muted }}>+{e.spots - ins.length - 8} open</span>}
        </div>
        {!ins.length && e.spots == null && <p className="mt-1 text-[13px]" style={{ color: C.muted }}>Nobody yet. Be the first.</p>}
        {waits.length > 0 && <p className="mt-3 text-[13px]" style={{ color: C.muted }}>Waitlist: {waits.map((w) => w.name).join(', ')}</p>}
      </section>
      <TaleOfTheTape e={e} act={act} busy={busy} />
      <ShareBox e={e} code={code} />
    </>
  );
}

/* ------------------------------------------------------------------ */
function useClock(startIso: string | null | undefined, minutes: number, pausedIso?: string | null) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const id = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(id); }, []);
  if (!startIso) return null;
  const at = pausedIso ? Date.parse(pausedIso) : now; // a paused clock stands still
  return Date.parse(startIso) + minutes * 60e3 - at;
}

export function LiveView({ e, tab, setTab, busy, act, canScore, hereLink, hostSlot }: { e: PlayEvent; tab: 'courts' | 'table'; setTab: (t: 'courts' | 'table') => void; busy: string; act: (b: Record<string, unknown>, l?: string) => Promise<Res | undefined>; canScore: boolean; code: string; hereLink?: boolean; hostSlot?: React.ReactNode }) {
  const m = e.state.mixer!;
  const round = m.rounds[m.rounds.length - 1];
  const name = (id: string) => m.players.find((p) => p.id === id)?.name ?? '?';
  const left = useClock(e.state.roundStartedAt, e.round_minutes, e.state.pausedAt);
  const [pick, setPick] = useState<string | null>(null); // host swap: first player tapped
  const [swapping, setSwapping] = useState(false);
  const tap = e.isHost && swapping ? (id: string) => {
    if (!pick) { setPick(id); return; }
    if (pick !== id) act({ action: 'swap', a: pick, b: id }, 'swap');
    setPick(null);
  } : undefined;
  const inRotation = !!e.me && m.players.some((p) => p.id === e.me && !p.out);
  const mine = round?.matches.find((x) => [...x.teamA, ...x.teamB].includes(e.me ?? '-'));
  const sitting = round?.sittingOut.includes(e.me ?? '-');
  const st = standings(m);
  const mm = left == null ? '' : left <= 0 ? 'Time!' : `${Math.floor(left / 60000)}:${String(Math.floor((left % 60000) / 1000)).padStart(2, '0')}`;
  const paused = !!e.state.pausedAt;
  const late = left != null && left <= 0;
  const clockLine = round ? <span className="tabular-nums">Round {round.number}{mm ? <> · <span style={late || paused ? { color: '#b4432f' } : undefined}>{paused ? `paused ${mm}` : late ? 'Time!' : `${mm} left`}</span></> : ''}</span> : null;
  const myCard = !!(e.me && inRotation && round);
  // Someone left (or was taken off the list) while their court is still playing: the host needs a sub.
  const active = new Set(m.players.filter((p) => !p.out).map((p) => p.id));
  const gaps = !round ? [] : round.matches.filter((x) => !isScored(x)).flatMap((x) => [...x.teamA, ...x.teamB].filter((id) => !active.has(id)).map((id) => ({ id, court: courtLabel(m, x.court) })));
  const bench = !round ? [] : round.sittingOut.filter((id) => active.has(id));
  const maxPick = e.sport === 'pickleball' ? 11 : 7;
  return (
    <>
      {/* Where do I play now: the player's court, first and biggest, with the round clock on it. */}
      {myCard && (
        <section className="mt-4 rounded-3xl p-5 shadow-sm" style={{ background: sitting ? '#e9eae3' : C.lime }}>
          <div className="flex items-center justify-between gap-2 text-[12px] font-semibold uppercase tracking-[1.5px]">
            <span>{mine ? 'You’re on' : 'This round'}</span>{clockLine}
          </div>
          {mine ? (
            <>
              <div className="mt-1 text-[52px] font-semibold leading-none tracking-tight">Court {courtLabel(m, mine.court)}</div>
              <div className="mt-2 text-[17px] leading-snug">
                {mine.teamA.includes(e.me!) ? <><b>{mine.teamA.map((i) => i === e.me ? 'You' : name(i)).join(' & ')}</b> vs {mine.teamB.map(name).join(' & ')}</>
                  : <><b>{mine.teamB.map((i) => i === e.me ? 'You' : name(i)).join(' & ')}</b> vs {mine.teamA.map(name).join(' & ')}</>}
              </div>
            </>
          ) : <div className="mt-1 text-[22px] font-semibold leading-tight">You sit this round. You&apos;re in the next one.</div>}
        </section>
      )}
      {e.me && !inRotation && (
        <section className="mt-4 rounded-3xl p-5 shadow-sm" style={{ background: C.lime }}>
          <div className="text-[19px] font-semibold">You&apos;re signed up. Here now?</div>
          <p className="mt-1 text-[14px]">Check in and you&apos;re in the next round.</p>
          <button disabled={!!busy} onClick={() => act({ action: 'checkin' }, 'checkin')} className="mt-3 flex h-12 w-full items-center justify-center gap-2 rounded-2xl text-[16px] font-semibold text-white" style={{ background: C.ink }}>
            {busy === 'checkin' ? <Loader2 className="h-5 w-5 animate-spin" /> : <Check className="h-5 w-5" />}I&apos;m here
          </button>
        </section>
      )}
      {!e.me && !e.isHost && <JoinBox e={e} act={act} busy={busy} here={hereLink} />}
      {!myCard && (
        <section className="mt-4 flex items-center justify-between rounded-3xl bg-white px-5 py-4 shadow-sm">
          <div><div className="text-[12px] font-semibold uppercase tracking-[1.5px]" style={{ color: C.muted }}>Round</div><div className="text-[32px] font-semibold leading-none">{round?.number ?? '–'}</div></div>
          <div className="text-right"><div className="text-[12px] font-semibold uppercase tracking-[1.5px]" style={{ color: paused ? '#b4432f' : C.muted }}>{paused ? 'Clock paused' : `${e.round_minutes} min rounds`}</div>
            <div className={`text-[32px] font-semibold leading-none tabular-nums ${late ? 'text-[#b4432f]' : ''}`}>{mm}</div></div>
        </section>
      )}
      {hostSlot}
      {e.format === 'team-battle' && <TeamBoard e={e} />}
      {!round && <p className="mt-4 rounded-2xl bg-white px-4 py-3 text-[15px] shadow-sm">Rounds were reset. {e.isHost ? 'Tap “Next round” to make round 1.' : 'The host is making the next round.'}</p>}

      <div role="tablist" aria-label="Courts or leaderboard" className="mt-4 flex gap-2 rounded-2xl bg-white p-1 text-[14px] font-semibold">
        {(['courts', 'table'] as const).map((t) => (
          <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)} className="h-11 flex-1 rounded-xl" style={tab === t ? { background: C.ink, color: '#fff' } : {}}>{t === 'courts' ? 'Courts' : 'Leaderboard'}</button>
        ))}
      </div>

      {tab === 'courts' && round && e.isHost && (
        <div className="mt-3 flex items-center gap-2">
          <button onClick={() => { setSwapping((v) => !v); setPick(null); }} className="flex h-11 shrink-0 items-center gap-1.5 rounded-xl px-3.5 text-[14px] font-semibold" style={swapping ? { background: C.ink, color: '#fff' } : { background: '#fff' }}>
            <ArrowLeftRight className="h-4 w-4" />{swapping ? 'Done swapping' : 'Swap players'}
          </button>
          {swapping && <span className="text-[13px]" style={{ color: C.muted }}>{pick ? `Now tap who ${name(pick)} trades places with` : 'Tap a player, then who they trade places with (sit-outs too).'}</span>}
        </div>
      )}
      {tab === 'courts' && e.isHost && gaps.map((g, i) => (
        <div key={g.id} className="mt-3 rounded-2xl p-4 text-[15px]" style={{ background: '#fff7d6' }}>
          <b>{name(g.id)} left, and Court {g.court} is a player short.</b>
          {bench[i] ? (
            <button disabled={!!busy} onClick={() => act({ action: 'swap', a: g.id, b: bench[i] }, 'swap')} className="mt-2 flex h-12 w-full items-center justify-center gap-2 rounded-xl text-[15px] font-semibold text-white disabled:opacity-60" style={{ background: C.ink }}>
              {busy === 'swap' ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowLeftRight className="h-4 w-4" />}Put {name(bench[i])} on Court {g.court}
            </button>
          ) : <div className="mt-1 text-[14px]">Nobody is sitting out. Tap <b>Swap players</b> to move someone over, or <b>Reshuffle</b> to redo this round.</div>}
        </div>
      ))}
      {tab === 'courts' && round && (
        <section className="mt-3 grid gap-3">
          {round.matches.map((x) => <CourtCard key={x.court} x={x} label={courtLabel(m, x.court)} name={name} me={e.me} canScore={canScore} onTap={tap} picked={pick} maxPick={maxPick}
            save={(a, b, tiebreak) => act({ action: 'score', round: round.number, court: x.court, a, b, tiebreak }, `score${x.court}`)} saving={busy === `score${x.court}`} />)}
          {(tap ? round.sittingOut : bench).length > 0 && (
            <p className="px-2 text-[15px]" style={{ color: '#4f6157' }}>Sitting out:{' '}
              {(tap ? round.sittingOut : bench).map((id, i) => tap
                ? <button key={id} onClick={() => tap(id)} className="mb-1 mr-1.5 min-h-[40px] rounded-lg px-3 py-2 font-semibold" style={{ background: pick === id ? C.lime : '#fff', color: C.ink }}>{name(id)}</button>
                : <span key={id}>{i ? ', ' : ''}{name(id)}</span>)}
            </p>
          )}
        </section>
      )}
      {tab === 'table' && (
        <section className="mt-3 rounded-3xl bg-white p-4 shadow-sm">
          {st.length === 0 ? <p className="p-2 text-[14px]" style={{ color: C.muted }}>Scores show up here as courts finish.</p> : (
            <table className="w-full text-[15px]"><thead><tr className="text-left text-[12px] uppercase" style={{ color: C.muted }}><th className="py-1">#</th><th>Player</th><th className="text-right">W–L</th><th className="text-right">Games</th></tr></thead>
              <tbody>{st.map((s) => <tr key={s.id} className="border-t" style={{ borderColor: '#eef1e8', fontWeight: s.id === e.me ? 700 : 400 }}><td className="py-2">{s.rank}</td><td>{s.name}</td><td className="text-right">{s.wins}–{s.losses}</td><td className="text-right">{s.gamesFor}–{s.gamesAgainst}</td></tr>)}</tbody></table>
          )}
        </section>
      )}
    </>
  );
}

function CourtCard({ x, label, name, me, canScore, save, saving, onTap, picked, maxPick = 7 }: { x: GuestMatch; label: string; name: (id: string) => string; me: string | null; canScore: boolean; save: (a: number | null, b: number | null, tiebreak: 'A' | 'B' | null) => void; saving: boolean; onTap?: (id: string) => void; picked?: string | null; maxPick?: number }) {
  const [a, setA] = useState<number | null>(x.scoreA ?? null);
  const [b, setB] = useState<number | null>(x.scoreB ?? null);
  const [tb, setTb] = useState<'A' | 'B' | null>(x.tiebreak ?? null);
  const [editing, setEditing] = useState(false);
  useEffect(() => { if (!editing) { setA(x.scoreA ?? null); setB(x.scoreB ?? null); setTb(x.tiebreak ?? null); } }, [x.scoreA, x.scoreB, x.tiebreak, editing]);
  const mineHere = !!me && [...x.teamA, ...x.teamB].includes(me);
  const done = isScored(x);
  const w = winnerOf(x);
  const tied = a != null && b != null && a === b && a > 0;
  const who = (ids: string[]) => ids.map((i) => (i === me ? 'You' : name(i))).join(' & ');
  // Called as a function (not <Side/>), so the buttons keep their place while the score changes.
  const side = ({ ids, v, setV, won }: { ids: string[]; v: number | null; setV: (n: number | null) => void; won: boolean }) => (
    <div className="py-1.5">
      <div className="flex items-center justify-between gap-2">
        <div className={`min-w-0 text-[17px] ${won ? 'font-bold' : ''}`}>{onTap
          ? ids.map((i, k) => <button key={i} onClick={() => onTap(i)} className="mb-1 mr-1 min-h-[40px] rounded-lg px-2.5 py-1.5" style={{ background: picked === i ? C.lime : '#eef1e8' }}>{k ? '& ' : ''}{name(i)}</button>)
          : who(ids)}{won && x.scoreA === x.scoreB ? <span className="ml-1 text-[12px] font-semibold" style={{ color: C.muted }}>(tiebreak)</span> : null}</div>
        {editing ? (
          <div className="flex shrink-0 items-center gap-1.5">
            <button aria-label={`One fewer for ${who(ids)}`} onClick={() => setV(Math.max(0, (v ?? 0) - 1))} className="grid h-10 w-10 place-items-center rounded-lg" style={{ background: '#eef1e8' }}><Minus className="h-4 w-4" /></button>
            <b className="w-8 text-center text-[24px] tabular-nums">{v ?? '–'}</b>
            <button aria-label={`One more for ${who(ids)}`} onClick={() => setV(Math.min(99, (v ?? 0) + 1))} className="grid h-10 w-10 place-items-center rounded-lg" style={{ background: '#eef1e8' }}><Plus className="h-4 w-4" /></button>
          </div>
        ) : <b className="text-[24px] tabular-nums">{v ?? '–'}</b>}
      </div>
      {editing && (
        <div className="mt-1.5 grid gap-1" style={{ gridTemplateColumns: `repeat(${maxPick > 7 ? 6 : maxPick + 1}, minmax(0, 1fr))` }}>
          {Array.from({ length: maxPick + 1 }, (_, n) => (
            <button key={n} type="button" aria-label={`${n} for ${who(ids)}`} aria-pressed={v === n} onClick={() => setV(n)} className="h-11 rounded-lg text-[18px] font-semibold tabular-nums"
              style={v === n ? { background: C.ink, color: '#fff' } : { background: '#eef1e8', color: C.ink }}>{n}</button>
          ))}
        </div>
      )}
    </div>
  );
  return (
    <div className="rounded-3xl bg-white p-4 shadow-sm" style={mineHere ? { outline: `3px solid ${C.lime}` } : {}}>
      <div className="mb-1 flex items-center justify-between text-[12px] font-semibold uppercase tracking-[1.5px]" style={{ color: C.muted }}>
        <span>Court {label}</span>{done && !editing ? <span className="text-[#2f7a4f]">✓ in</span> : null}
      </div>
      {editing && <div className="mb-1 text-[13px]" style={{ color: '#4f6157' }}>Tap the games each side won.</div>}
      {side({ ids: x.teamA, v: a, setV: setA, won: !editing && w === 'A' })}
      <div className="border-t" style={{ borderColor: '#eef1e8' }} />
      {side({ ids: x.teamB, v: b, setV: setB, won: !editing && w === 'B' })}
      {canScore && editing && tied && (
        <div className="mt-2 rounded-xl p-2 text-[13px]" style={{ background: '#fff7d6' }}>
          <div className="mb-1.5 font-semibold">Tied {a}–{b}. Who won the tiebreak?</div>
          <div className="grid grid-cols-2 gap-2">
            {(['A', 'B'] as const).map((t) => (
              <button key={t} onClick={() => setTb(t)} className="h-11 truncate rounded-lg px-2 font-semibold" style={tb === t ? { background: C.ink, color: '#fff' } : { background: '#fff' }}>{who(t === 'A' ? x.teamA : x.teamB)}</button>
            ))}
          </div>
        </div>
      )}
      {canScore && (editing ? (
        <div className="mt-2 flex gap-2">
          <button disabled={a == null || b == null || (a === 0 && b === 0) || (tied && !tb)} onClick={() => { save(a ?? 0, b ?? 0, tied ? tb : null); setEditing(false); }} className="h-12 flex-1 rounded-xl text-[16px] font-semibold disabled:opacity-40" style={{ background: C.ink, color: '#fff' }}>{a == null || b == null ? 'Pick both scores' : a === 0 && b === 0 ? '0–0 isn’t a score' : tied && !tb ? 'Pick the tiebreak winner' : `Save ${a}–${b}`}</button>
          <button onClick={() => setEditing(false)} className="h-12 rounded-xl px-4 text-[15px]" style={{ background: '#eef1e8' }}>Cancel</button>
        </div>
      ) : (
        <button onClick={() => { setA(x.scoreA ?? null); setB(x.scoreB ?? null); setEditing(true); }} className="mt-2 h-12 w-full rounded-xl text-[15px] font-semibold" style={mineHere && !done ? { background: C.ink, color: '#fff' } : { background: '#eef1e8' }}>
          {saving ? 'Saving…' : done ? 'Fix score' : 'Enter score'}
        </button>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ */
export function DoneView({ e, busy, act, code, myName }: { e: PlayEvent; busy: string; act: (b: Record<string, unknown>, l?: string) => Promise<Res | undefined>; code: string; myName?: string }) {
  const m = e.state.mixer;
  const aw = useMemo(() => (m ? awards(m) : []), [m]);
  const st = m ? standings(m) : [];
  const [joinedNext, setJoinedNext] = useState(false);
  const next = e.state.nextCode;
  const url = typeof window !== 'undefined' ? track(code, 's') : '';
  const share = async () => {
    const text = `${e.title}: ${aw[0] ? `${aw[0].who} took it (${aw[0].why}).` : 'done!'} Full recap:`;
    try { if (navigator.share) { await navigator.share({ title: e.title, text, url }); return; } } catch { return; }
    await navigator.clipboard?.writeText(`${text} ${url}`);
  };
  const joinNext = async () => {
    if (!next) return;
    const name = myName || getName();
    if (!name) { location.href = `/p/${next}`; return; }
    try {
      const r = await api<{ playerKey?: string }>(`/api/p/${next}`, { action: 'join', name }, getKey(next));
      if (r.playerKey) setKey(next, r.playerKey);
      setJoinedNext(true);
    } catch { location.href = `/p/${next}`; }
  };
  return (
    <>
      {e.format === 'team-battle' && <TeamBoard e={e} final />}
      <SportsDesk e={e} act={act} busy={busy} code={code} />
      {/* Next: run it back (host) or get in on next week (player), then one share row. */}
      <div className="mt-3 grid gap-2">
        {e.isHost ? (
          <button disabled={!!busy} onClick={async () => { const r = await act({ action: 'runback' }); if (r?.code) location.href = `/p/${r.code}?new=1`; }}
            className="flex h-14 items-center justify-center gap-2 rounded-2xl text-[17px] font-semibold disabled:opacity-60" style={{ background: C.lime, color: C.ink }}>
            <RefreshCw className="h-5 w-5" />Run it back next week
          </button>
        ) : next ? (
          <button onClick={joinNext} disabled={joinedNext} className="flex h-14 items-center justify-center gap-2 rounded-2xl text-[17px] font-semibold" style={{ background: C.lime, color: C.ink }}>
            {joinedNext ? <><Check className="h-5 w-5" />In for next week</> : <>I&apos;m in next week</>}
          </button>
        ) : (
          <Link href="/play/new" className="flex h-14 items-center justify-center rounded-2xl text-[17px] font-semibold" style={{ background: C.lime, color: C.ink }}>Host your own</Link>
        )}
        <GroupChatButtons text={(ch) => `🏆 ${e.title}: ${aw[0] ? `${aw[0].who} took it (${aw[0].why}).` : 'final results are in.'}${e.state.recap ? '\n🎙️ ' + e.state.recap.headline : ''}\nFull recap: ${track(code, ch)}`}
          extra={<button onClick={share} className="flex items-center justify-center gap-1.5 rounded-xl py-3 text-[14px] font-semibold" style={{ background: '#eef1e8' }}><Share2 className="h-4 w-4" />Share…</button>} />
        {joinedNext && next && <p className="text-center text-[13px]"><Link className="underline" href={`/p/${next}`}>See next week&apos;s game</Link></p>}
      </div>
      {aw.length > 0 && (
        <section className="mt-4 overflow-hidden rounded-3xl shadow-sm" style={{ background: C.lime }}>
          <div className="p-6 text-center">
            <Trophy className="mx-auto h-8 w-8" />
            <div className="mt-2 text-[12px] font-semibold uppercase tracking-[2px]">Champion</div>
            <div className="text-[40px] font-semibold leading-tight tracking-tight">{aw[0].who}</div>
            <div className="text-[15px]">{aw[0].why}</div>
          </div>
          <div className="grid grid-cols-2 gap-px bg-[#103c3222]">
            {aw.slice(1).map((a, i, all) => (
              <div key={a.title} className={`bg-white/85 p-4 ${all.length % 2 && i === all.length - 1 ? 'col-span-2' : ''}`}>
                <div className="text-[22px]">{a.emoji}</div>
                <div className="text-[12px] font-semibold uppercase tracking-[1px]" style={{ color: C.muted }}>{a.title}</div>
                <div className="text-[16px] font-semibold leading-tight">{a.who}</div>
                <div className="text-[13px]" style={{ color: C.muted }}>{a.why}</div>
              </div>
            ))}
          </div>
        </section>
      )}
      {st.length > 0 && (
        <section className="mt-4 rounded-3xl bg-white p-4 shadow-sm">
          <div className="mb-2 px-1 text-[16px] font-semibold">Final standings</div>
          <table className="w-full text-[15px]"><tbody>{st.map((s) => <tr key={s.id} className="border-t" style={{ borderColor: '#eef1e8', fontWeight: s.id === e.me ? 700 : 400 }}><td className="py-2 pl-1">{s.rank}</td><td>{s.name}</td><td className="text-right">{s.wins}–{s.losses}</td><td className="pr-1 text-right" style={{ color: C.muted }}>{s.gamesFor}–{s.gamesAgainst}</td></tr>)}</tbody></table>
        </section>
      )}
      {!e.me && !e.isHost && <YourGroup />}
      {e.me && <CrownAlert e={e} act={act} boxed />}
      {m && <ResultLinks code={code} />}
      {!m && <p className="mt-4 text-center text-[15px]" style={{ color: C.muted }}>This one is over.</p>}
    </>
  );
}

/* ------------------------------------------------------------------ */
function Toggle({ on, disabled, onChange, title, sub }: { on: boolean; disabled?: boolean; onChange: (v: boolean) => void; title: string; sub: string }) {
  return (
    <button type="button" role="switch" aria-checked={on} disabled={disabled} onClick={() => onChange(!on)}
      className="flex items-center gap-3 rounded-2xl p-3 text-left disabled:opacity-60" style={{ background: '#eef1e8' }}>
      <span className="min-w-0 flex-1"><span className="block text-[14px] font-semibold">{title}</span><span className="block text-[12px]" style={{ color: C.muted }}>{sub}</span></span>
      <span className="relative h-7 w-12 shrink-0 rounded-full transition-colors" style={{ background: on ? C.ink : '#c9d1c4' }}>
        <span className="absolute top-1 h-5 w-5 rounded-full bg-white transition-all" style={{ left: on ? 24 : 4 }} />
      </span>
    </button>
  );
}

/** Rain check: pick a new time, then tell the group. Everyone already in stays in. */
function MoveGame({ e, busy, act, onDone }: { e: PlayEvent; busy: string; act: (b: Record<string, unknown>, l?: string) => Promise<Res | undefined>; onDone: () => void }) {
  const base = e.starts_at ? new Date(Date.parse(e.starts_at) + 864e5) : new Date(Date.now() + 864e5);
  const p2 = (n: number) => String(n).padStart(2, '0');
  const [v, setV] = useState(`${base.getFullYear()}-${p2(base.getMonth() + 1)}-${p2(base.getDate())}T${p2(base.getHours())}:${p2(base.getMinutes())}`);
  const [moved, setMoved] = useState<string | null>(null);
  const url = `${location.origin}/p/${e.code}`;
  if (moved) return (
    <section className="mt-4 rounded-3xl p-5 shadow-sm" style={{ background: C.lime }}>
      <div className="text-[17px] font-semibold">Moved to {moved}. Now tell the group.</div>
      <p className="mt-1 text-[14px]">Same link. Everyone who was in is still in.</p>
      <div className="mt-3"><GroupChatButtons text={(ch) => `🌧️ Rain check: ${e.title} is moved to ${moved}.\nSame link, you're still in. Can't make the new time? Tap "Can't make it" so a sub gets your spot.\n${track(e.code, ch)}`} /></div>
      <button onClick={onDone} className="mt-3 text-[14px] font-semibold underline underline-offset-4">Done</button>
    </section>
  );
  return (
    <section className="mt-4 rounded-3xl bg-white p-5 shadow-sm">
      <div className="text-[17px] font-semibold">Move the game</div>
      <p className="mt-1 text-[14px]" style={{ color: C.muted }}>Pick the new time. Everyone stays in, and you get a message for the group.</p>
      <input type="datetime-local" value={v} onChange={(x) => setV(x.target.value)} aria-label="New time" className="mt-3 w-full rounded-xl border px-3 py-3 text-[16px]" style={{ borderColor: C.line }} />
      <div className="mt-3 grid grid-cols-2 gap-2">
        <button onClick={onDone} className="rounded-xl py-3 text-[15px] font-semibold" style={{ background: '#eef1e8' }}>Cancel</button>
        <button disabled={!!busy || !v} onClick={async () => {
          const iso = new Date(v).toISOString();
          const r = await act({ action: 'edit', draft: { starts_at: iso, when_text: null } }, 'move');
          if (r) setMoved(whenLine({ starts_at: iso, when_text: null }) ?? 'the new time');
        }} className="flex items-center justify-center gap-2 rounded-xl py-3 text-[15px] font-semibold text-white disabled:opacity-50" style={{ background: C.ink }}>
          {busy === 'move' ? <Loader2 className="h-4 w-4 animate-spin" /> : null}Move it
        </button>
      </div>
    </section>
  );
}

/** A weekly series: the running table across nights. */
function SeasonTable({ e }: { e: PlayEvent }) {
  const s = e.season!;
  const meName = e.rsvps.find((r) => r.id === e.me)?.name.toLowerCase();
  return (
    <section className="mt-4 rounded-3xl bg-white p-5 shadow-sm">
      <div className="flex items-baseline justify-between">
        <div className="text-[16px] font-semibold">Season table</div>
        <div className="text-[12px]" style={{ color: C.muted }}>{s.nights} nights</div>
      </div>
      <table className="mt-2 w-full text-[14px] tabular-nums">
        <thead><tr className="text-left text-[11px] uppercase tracking-[1px]" style={{ color: C.muted }}><th className="py-1">#</th><th>Player</th><th className="text-right">Nights</th><th className="text-right">W–L</th><th className="text-right">Games</th></tr></thead>
        <tbody>
          {s.rows.slice(0, 12).map((r, i) => (
            <tr key={r.name} className="border-t" style={{ borderColor: '#eef1e8', background: r.name.toLowerCase() === meName ? '#f1ffc8' : undefined }}>
              <td className="py-1.5 font-semibold">{i + 1}</td><td className="font-semibold">{r.name}</td><td className="text-right">{r.nights}</td><td className="text-right">{r.wins}–{r.losses}</td><td className="text-right">{r.games}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

/** Host fixes or pins the place after the game is made. */
function ChangePlace({ e, busy, act }: { e: PlayEvent; busy: string; act: (b: Record<string, unknown>, l?: string) => Promise<Res | undefined> }) {
  const [open, setOpen] = useState(false);
  const [p, setP] = useState<Place>({ location: e.location, place_address: e.place_address ?? null, place_lat: e.place_lat ?? null, place_lng: e.place_lng ?? null });
  if (!open) return (
    <button type="button" onClick={() => { setP({ location: e.location, place_address: e.place_address ?? null, place_lat: e.place_lat ?? null, place_lng: e.place_lng ?? null }); setOpen(true); }}
      className="flex items-center justify-center gap-2 rounded-2xl py-3 text-[14px] font-semibold" style={{ background: '#eef1e8' }}>
      <MapPin className="h-4 w-4" />{e.place_lat != null ? 'Change the place' : e.location ? 'Pin the place on the map' : 'Add the place'}
    </button>
  );
  return (
    <div className="rounded-2xl p-3" style={{ background: '#eef1e8' }}>
      <div className="rounded-xl bg-white px-3 py-2.5 text-[15px]"><PlacePicker value={p} onChange={setP} dark={false} autoFocus /></div>
      <div className="mt-1.5 text-[12px]" style={{ color: C.muted }}>Pick a suggestion to pin it on the map. Everyone’s page updates.</div>
      <div className="mt-2 grid grid-cols-2 gap-2">
        <button type="button" onClick={() => setOpen(false)} className="rounded-xl bg-white py-2.5 text-[14px] font-semibold">Cancel</button>
        <button type="button" disabled={!!busy || !p.location?.trim()} onClick={async () => { const r = await act({ action: 'edit', draft: { ...p, location: p.location?.trim() || null } }, 'edit'); if (r) setOpen(false); }}
          className="flex items-center justify-center gap-1.5 rounded-xl py-2.5 text-[14px] font-semibold text-white disabled:opacity-50" style={{ background: C.ink }}>
          {busy === 'edit' ? <Loader2 className="h-4 w-4 animate-spin" /> : null}Save place
        </button>
      </div>
    </div>
  );
}

/** R5: who your links reached. Counts only, never names. */
function ReachCard({ e }: { e: PlayEvent }) {
  const f = e.funnel;
  if (!f || (!f.notified && !f.clicked && !f.joined)) return null;
  const cell = (n: number, l: string) => <div className="text-center"><div className="text-[22px] font-semibold tabular-nums leading-none">{n}</div><div className="mt-1 text-[11px] font-semibold uppercase tracking-[1px]" style={{ color: C.muted }}>{l}</div></div>;
  return (
    <div className="rounded-2xl p-3" style={{ background: '#eef1e8' }}>
      <div className="text-[13px] font-semibold">Reach</div>
      <div className="mt-2 grid grid-cols-4 gap-1">{cell(f.notified, 'Emailed')}{cell(f.opened, 'Opened')}{cell(f.clicked, 'Clicked')}{cell(f.joined, 'Joined')}</div>
      {f.byChannel.length > 0 && <p className="mt-2 text-[12px]" style={{ color: C.muted }}>Joins by link: {f.byChannel.map((c) => `${c.label} ${c.n}`).join(' · ')}</p>}
      <p className="mt-1 text-[11px]" style={{ color: C.muted }}>Emailed = nearby players we told about this game. Clicked = people who opened any of your links.</p>
    </div>
  );
}

export function HostPanel({ e, busy, act, hostKey, onMove }: { e: PlayEvent; busy: string; act: (b: Record<string, unknown>, l?: string) => Promise<Res | undefined>; hostKey: string | null; onMove?: () => void }) {
  const [names, setNames] = useState('');
  const [open, setOpen] = useState(false);
  const [addHere, setAddHere] = useState(e.status === 'live');
  const [settings, setSettings] = useState(false);
  const [tools, setTools] = useState(false);
  // Back from /play/new with a group picked, or from the sign-in link: open the tools so the group block shows.
  useEffect(() => { try { const q = new URLSearchParams(location.search); if (q.get('group') || q.get('savegroup') === '1') setTools(true); } catch { /* */ } }, []);
  const m = e.state.mixer;
  const ins = e.rsvps.filter((r) => r.status === 'in');
  const here = checkedIn(e);
  const need = perCourt(e.format);
  const round = m?.rounds[m.rounds.length - 1];
  const unscored = round ? round.matches.filter((x) => !isScored(x)).length : 0;
  const inMixer = new Set((m?.players ?? []).filter((p) => !p.out).map((p) => p.id));
  const isHere = (id: string) => (e.status === 'live' && e.format !== 'tournament' ? inMixer.has(id) : !!e.rsvps.find((r) => r.id === id)?.checked_in_at);
  const pairing = m?.pairing ?? e.state.pairingPref ?? 'smart';
  const social = e.format !== 'tournament';
  const [styleBump, setStyleBump] = useState(0);
  const Btn = ({ onClick, children, primary, disabled }: { onClick: () => void; children: React.ReactNode; primary?: boolean; disabled?: boolean }) => (
    <button onClick={onClick} disabled={!!busy || disabled} className={`flex items-center justify-center gap-2 rounded-2xl font-semibold disabled:opacity-50 ${primary ? 'h-14 text-[17px]' : 'py-3 text-[14px]'}`}
      style={primary ? { background: C.lime, color: C.ink } : { background: '#eef1e8' }}>{children}</button>
  );
  const ics = icsHref(e, e.code);

  /* Share & tools: invite / sub call, the TV board, paper + exports, the host link, groups. */
  const toolsFold = (
    <Fold title={e.status === 'done' ? 'Host tools' : 'Share & tools'} open={tools} onToggle={() => setTools((v) => !v)}
      sub={e.status === 'done' ? 'Reopen, print sheets, results, save as a group' : e.status === 'open' ? 'Sub call, TV board, print sheets, host link, groups' : 'Invite, TV board, print sheets, host link, groups'}>
      <ReachCard e={e} />
      {e.status === 'done' && <button className="rounded-2xl py-3 text-[14px] font-semibold" style={{ background: '#eef1e8' }} onClick={() => act({ action: 'reopen' })}>Reopen this event</button>}
      {e.status === 'open' && <SubButton e={e} />}
      {e.status === 'live' && <ShareBox e={e} code={e.code} bare />}
      {e.status !== 'done' && <a href={`/p/${e.code}/tv`} target="_blank" rel="noopener" className="flex items-center justify-center gap-2 rounded-2xl py-3 text-[14px] font-semibold" style={{ background: '#eef1e8' }}>TV / projector board ↗</a>}
      {e.status === 'open' && ics && <a href={ics} download={`${e.code}.ics`} className="flex items-center justify-center gap-2 rounded-2xl py-3 text-[14px] font-semibold" style={{ background: '#eef1e8' }}><Calendar className="h-4 w-4" />Add to calendar</a>}
      <ResultLinks code={e.code} />
      {e.status !== 'done' && (
        <div className="rounded-2xl p-3" style={{ background: '#eef1e8' }}>
          <div className="text-[13px] font-semibold">Run it from another phone too</div>
          <p className="text-[12px]" style={{ color: C.muted }}>Send yourself the host link. Don&apos;t post that one in the group.</p>
          {hostKey && <HostLinkButtons code={e.code} hostKey={hostKey} />}
        </div>
      )}
      {hostKey && <HostGroups e={e} hostKey={hostKey} />}
      {e.crown && e.location && <CrownAlert e={e} act={act} boxed />}
    </Fold>
  );

  if (e.status === 'done') return <section className="mt-6 rounded-3xl bg-white px-4 shadow-sm [&>div:first-child]:border-t-0">{toolsFold}</section>;

  return (
    <section className="mt-4 rounded-3xl bg-white px-4 pt-4 shadow-sm" style={{ outline: `2px solid ${C.ink}`, outlineOffset: -2 }}>
      <div className="flex items-baseline justify-between gap-2">
        <div className="text-[12px] font-semibold uppercase tracking-[1.5px]" style={{ color: C.muted }}>You&apos;re hosting</div>
        {e.status === 'live' && social && round && <div className="text-[13px] font-semibold" style={{ color: C.muted }}>{unscored ? `${unscored} court${unscored > 1 ? 's' : ''} to score` : 'All scores in'}</div>}
      </div>
      {e.status === 'open' && (
        <div className="mt-0.5 text-[26px] font-semibold leading-tight tracking-tight">
          {e.spots != null ? `${ins.length}/${e.spots}` : ins.length} in <span style={{ color: C.muted }}>·</span> {here.length} here
        </div>
      )}

      <div className="mt-3 grid grid-cols-[minmax(0,1fr)] gap-2">
        {e.format === 'tournament' && <DrawHostControls e={e} busy={busy} act={act} checkIn={e.status === 'open' ? <CheckInList e={e} busy={busy} act={act} /> : null} />}
        {social && e.status === 'open' && <CheckInList e={e} busy={busy} act={act} />}
        {social && STYLED_FORMATS.has(e.format) && (e.status === 'open' || e.status === 'live') && (
          <NextRoundPicker e={e} pairing={pairing} busy={busy} act={act} bump={styleBump} onBump={() => setStyleBump((b) => b + 1)} />
        )}
        {social && e.status === 'open' && (
          <span data-demo="start" className="grid">
            <Btn primary onClick={() => act({ action: 'start', seed: seedFor(e.code, 1, styleBump) })} disabled={here.length < need}>
              {busy === 'start' ? <Loader2 className="h-5 w-5 animate-spin" /> : <Play className="h-5 w-5" />}
              {here.length < need ? (here.length ? `${here.length} checked in · need ${need - here.length} more` : 'Check people in to start') : `Start with ${here.length} checked in`}
            </Btn>
          </span>
        )}
        {e.status === 'live' && social && (
          <>
            <Btn primary onClick={() => { if (unscored && !confirm(`${unscored} court${unscored > 1 ? 's have' : ' has'} no score yet. Start the next round anyway?`)) return; act({ action: 'next', seed: seedFor(e.code, (m?.rounds.length ?? 0) + 1, styleBump) }); setStyleBump(0); }}>
              {busy === 'next' ? <Loader2 className="h-5 w-5 animate-spin" /> : <Play className="h-5 w-5" />}Next round
            </Btn>
            <div className="grid grid-cols-2 gap-2">
              <Btn onClick={() => { if (round && round.matches.some(isScored) && !confirm('Reshuffle this round? Its scores are cleared.')) return; act({ action: 'reshuffle' }); }}><Shuffle className="h-4 w-4" />Reshuffle</Btn>
              <Btn onClick={() => { if (confirm('End the night and show the recap?')) act({ action: 'end' }); }}><Square className="h-4 w-4" />End + recap</Btn>
            </div>
            <ClockControls e={e} busy={busy} act={act} />
          </>
        )}
        <button onClick={() => setOpen((v) => !v)} aria-expanded={open} className="flex min-h-[44px] items-center justify-center gap-1.5 py-2 text-[14px] font-semibold" style={{ color: '#4f6157' }}>
          <UserPlus className="h-4 w-4" />Add players or manage the list<ChevronDown className={`h-3.5 w-3.5 transition-transform ${open ? 'rotate-180' : ''}`} />
        </button>
        {open && (
          <div className="grid gap-2">
            <textarea value={names} onChange={(x) => setNames(x.target.value)} rows={3} placeholder="Walk-ups or a pasted list: one name per line or commas"
              className="rounded-xl border bg-white p-3 text-[16px] outline-none" style={{ borderColor: C.line }} />
            <label className="flex items-center gap-2 text-[13px]"><input type="checkbox" checked={addHere} onChange={(x) => setAddHere(x.target.checked)} className="h-4 w-4 accent-[#103c32]" />They&apos;re here now (check them in)</label>
            <Btn onClick={async () => { await act({ action: 'add', names, checkin: addHere }); setNames(''); }} disabled={!names.trim()}>Add</Btn>
            <div className="flex flex-wrap gap-2 pt-1">
              {e.rsvps.filter((r) => r.status !== 'out').map((r) => (
                <span key={r.id} className="inline-flex items-center gap-1.5 rounded-full py-1 pl-1 pr-1 text-[14px]" style={{ background: '#eef1e8' }}>
                  <button aria-label={isHere(r.id) ? `Check ${r.name} out` : `Check ${r.name} in`} title={isHere(r.id) ? 'Here (tap to check out)' : 'Not here (tap to check in)'}
                    onClick={() => act({ action: isHere(r.id) ? 'checkout' : 'checkin', id: r.id })}
                    className="grid h-9 w-9 place-items-center rounded-full border" style={isHere(r.id) ? { background: C.ink, color: '#fff', borderColor: C.ink } : { background: '#fff', borderColor: '#b9c4b5' }}>
                    {isHere(r.id) ? <Check className="h-4 w-4" /> : null}
                  </button>
                  {r.name}{r.status === 'wait' ? ' (waitlist)' : ''}
                  {e.format === 'team-battle' && (
                    <button onClick={() => act({ action: 'team', id: r.id, team: r.team === 'A' ? 'B' : 'A' })} className="rounded-full px-1.5 text-[11px] font-bold" style={{ background: r.team === 'B' ? '#ff9fc4' : r.team === 'A' ? C.lime : '#fff' }}>{r.team ? teamName(e, r.team).slice(0, 10) : 'Team?'}</button>
                  )}
                  {e.format === 'mixed-doubles' && (
                    <button onClick={() => act({ action: 'gender', id: r.id, gender: r.gender === 'male' ? 'female' : 'male' })} className="rounded-full bg-white px-1.5 text-[11px] font-bold">{r.gender === 'male' ? 'M' : r.gender === 'female' ? 'W' : 'M/W?'}</button>
                  )}
                  {!r.is_host && <button aria-label={`Remove ${r.name}`} onClick={() => { if (confirm(e.status === 'live' ? `Take ${r.name} off the list? They are out of the rotation from the next round.` : `Take ${r.name} off the list?`)) act({ action: 'remove', id: r.id }); }} className="ml-1 grid h-9 w-9 place-items-center rounded-full bg-white"><X className="h-4 w-4" /></button>}
                </span>
              ))}
            </div>
          </div>
        )}
      </div>

      <div className="mt-3">
        <Fold title="Game settings" open={settings} onToggle={() => setSettings((v) => !v)}
          sub={[`${e.courts} court${e.courts === 1 ? '' : 's'}`, formatLabel(e), e.listed ? 'listed nearby' : null, e.repeat_weekly ? 'every week' : null].filter(Boolean).join(' · ')}>
          <div className="flex items-center justify-between rounded-2xl px-3 py-2 text-[14px]" style={{ background: '#eef1e8' }}>
            <span className="font-semibold">Courts</span>
            <span className="flex items-center gap-2">
              <button aria-label="Fewer courts" onClick={() => act({ action: 'courts', courts: e.courts - 1 })} className="grid h-8 w-8 place-items-center rounded-lg bg-white"><Minus className="h-4 w-4" /></button>
              <b className="w-5 text-center tabular-nums">{e.courts}</b>
              <button aria-label="More courts" onClick={() => act({ action: 'courts', courts: e.courts + 1 })} className="grid h-8 w-8 place-items-center rounded-lg bg-white"><Plus className="h-4 w-4" /></button>
            </span>
          </div>
          <CourtNumbers e={e} busy={busy} act={act} />
          {e.status === 'live' && social && (
            <div className="grid grid-cols-2 gap-2">
              <Btn onClick={() => { if (confirm(`Take back round ${round?.number ?? ''}? Its pairings and scores are removed.`)) act({ action: 'undo_round' }); }} disabled={!round}><Undo2 className="h-4 w-4" />Undo last round</Btn>
              <Btn onClick={() => { if (confirm('Start the rounds over from round 1? Every round and score so far is removed; players stay checked in.')) act({ action: 'reset_rounds' }); }} disabled={!m?.rounds.length}><RefreshCw className="h-4 w-4" />Start rounds over</Btn>
            </div>
          )}
          {e.status === 'live' && social && <FormatSwitch e={e} busy={busy} act={act} />}
          {social && !STYLED_FORMATS.has(e.format) && <Toggle on={pairing === 'smart'} disabled={!!busy} onChange={(v) => act({ action: 'pairing', mode: v ? 'smart' : 'random' }, 'pairing')}
            title="Balance courts by level"
            sub={pairing === 'smart' ? 'Round 1 puts strong and newer players on every court (by the levels people picked). Then courts are grouped by how people are doing. Partners still rotate.' : 'Random shuffle each round (still no repeat partners and fair sit-outs).'} />}
          {e.format === 'team-battle' && <TeamNames e={e} act={act} />}
          {e.format === 'team-battle' && <TeamSplit e={e} busy={busy} act={act} />}
          <ChangePlace e={e} busy={busy} act={act} />
          {e.status === 'open' && onMove && <Btn onClick={onMove}><Clock className="h-4 w-4" />Move the game (rain check)</Btn>}
          <Toggle on={!!e.listed} disabled={!!busy || (!e.listed && e.place_lat == null && !e.location)} onChange={(v) => act({ action: 'list', on: v }, 'list')}
            title="Let nearby players find it" sub={e.place_lat == null ? (e.location ? 'Turn on and we’ll find the place on the map, then nearby players at this level can find it and tap in.' : 'Add a place first. Then players near you at this level can find it and tap in.') : 'Shows on “Games near me” while it needs players, and pings nearby players at this level.'} />
          <Toggle on={!!e.repeat_weekly} disabled={!!busy} onChange={(v) => act({ action: 'weekly', on: v }, 'weekly')}
            title="Every week" sub="When this one ends, next week’s game posts itself and this week’s players get the link first (the ones who asked for game emails). A season table keeps score across nights." />
          {e.repeat_weekly && e.state.weeklyPaywall && !e.state.nextCode && (
            <a href="/play/pass" className="rounded-2xl p-3 text-[14px] font-semibold" style={{ background: C.lime }}>Next week’s game is waiting on a Host Pass. Get one and it’s made right away ›</a>
          )}
        </Fold>
        {e.state.nextCode && <Link href={`/p/${e.state.nextCode}`} className="mb-3 block rounded-2xl p-3 text-center text-[14px] font-semibold" style={{ background: '#eef1e8' }}>Next week’s game is up{e.state.regularsInvited ? ` · ${e.state.regularsInvited} regular${e.state.regularsInvited === 1 ? '' : 's'} emailed first` : ''} ›</Link>}
        {e.status === 'open' && (e.state.moves?.length ?? 0) > 0 && (
          <div className="mb-3 rounded-2xl p-3 text-[14px]" style={{ background: '#eef1e8' }}>
            {e.state.moves!.slice(-3).reverse().map((m) => <div key={m.at + m.line}>↑ {m.line}</div>)}
          </div>
        )}
        {toolsFold}
      </div>
    </section>
  );
}

/* ---------- Check-in (MixerMode's "who's here"): only checked-in players go on courts ---------- */
function CheckInList({ e, busy, act }: { e: PlayEvent; busy: string; act: (b: Record<string, unknown>, l?: string) => Promise<Res | undefined> }) {
  const list = e.rsvps.filter((r) => r.status !== 'out');
  // The playing host presses Start at the courts, so they count as here (same rule as the Start button).
  const hostHere = (r: PlayEvent['rsvps'][number]) => r.is_host && r.status === 'in';
  const isHere = (r: PlayEvent['rsvps'][number]) => !!r.checked_in_at || hostHere(r);
  const here = list.filter(isHere).length;
  const [qr, setQr] = useState('');
  const [showQr, setShowQr] = useState(false);
  const url = track(e.code, 'h');
  useEffect(() => { if (showQr && !qr) QRCode.toDataURL(url, { margin: 1, width: 520, color: { dark: '#103c32', light: '#ffffff' } }).then(setQr).catch(() => {}); }, [showQr, qr, url]);
  return (
    <div className="rounded-2xl p-3" style={{ background: '#eef1e8' }}>
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5">
        <div className="whitespace-nowrap text-[14px] font-semibold">Check-in · {here} of {list.length} here</div>
        <div className="flex gap-1.5 text-[12px] font-semibold">
          <button disabled={!!busy || !list.length} onClick={() => act({ action: 'checkin_all' }, 'checkin_all')} className="whitespace-nowrap rounded-lg bg-white px-3 py-2.5">Check in everyone</button>
          {list.some((r) => r.checked_in_at) && <button disabled={!!busy} onClick={() => { if (confirm('Clear every check-in?')) act({ action: 'checkin_clear' }, 'checkin_clear'); }} className="rounded-lg bg-white/60 px-3 py-2.5">Clear</button>}
        </div>
      </div>
      <p className="mt-1 text-[13px]" style={{ color: '#4f6157' }}>Tap names as people arrive, or they tap “I’m here” on the link (or scan the court QR). Only checked-in players get courts.</p>
      <div className="mt-2 flex flex-wrap gap-2">
        {list.map((r) => (
          <button key={r.id} disabled={!!busy || (hostHere(r) && !r.checked_in_at)} aria-pressed={isHere(r)} onClick={() => act({ action: r.checked_in_at ? 'checkout' : 'checkin', id: r.id }, 'ci' + r.id)}
            className="inline-flex min-h-[42px] items-center gap-1 rounded-full px-3.5 py-2 text-[15px]" style={isHere(r) ? { background: C.ink, color: '#fff' } : { background: '#fff' }}>
            {isHere(r) ? <Check className="h-4 w-4" /> : null}{r.name}{hostHere(r) ? ' (you)' : ''}{r.status === 'wait' ? ' (wait)' : ''}
          </button>
        ))}
        {!list.length && <span className="text-[13px]" style={{ color: C.muted }}>Nobody has tapped in yet.</span>}
      </div>
      <button onClick={() => setShowQr((v) => !v)} className="mt-1 flex items-center gap-1.5 py-2.5 text-[13px] font-semibold" style={{ color: '#4f6157' }}><QrCode className="h-4 w-4" />{showQr ? 'Hide' : 'Show'} the check-in QR for the courts</button>
      {showQr && qr && (
        <div className="mt-2 text-center">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={qr} alt="Scan to check in" className="mx-auto w-64 rounded-xl" />
          <p className="mt-1 text-[12px]" style={{ color: C.muted }}>Players scan this at the courts: it signs them up if needed and checks them in.</p>
        </div>
      )}
    </div>
  );
}

/* Round clock: pause / resume / add time / restart (MixerMode's RoundTimer controls). */
function ClockControls({ e, busy, act }: { e: PlayEvent; busy: string; act: (b: Record<string, unknown>, l?: string) => Promise<Res | undefined> }) {
  const paused = !!e.state.pausedAt;
  const b = 'flex items-center justify-center gap-1 rounded-xl py-2.5 text-[13px] font-semibold disabled:opacity-50';
  return (
    <div className="grid grid-cols-4 gap-1.5">
      <button disabled={!!busy} onClick={() => act({ action: 'timer', op: paused ? 'resume' : 'pause' }, 'timer')} className={b} style={{ background: paused ? C.lime : '#eef1e8' }}>{paused ? <Play className="h-4 w-4" /> : <Pause className="h-4 w-4" />}{paused ? 'Resume' : 'Pause'}</button>
      <button disabled={!!busy} onClick={() => act({ action: 'timer', op: 'extend', min: 2 }, 'timer')} className={b} style={{ background: '#eef1e8' }}>+2 min</button>
      <button disabled={!!busy} onClick={() => act({ action: 'timer', op: 'extend', min: 5 }, 'timer')} className={b} style={{ background: '#eef1e8' }}>+5 min</button>
      <button disabled={!!busy} onClick={() => act({ action: 'timer', op: 'restart' }, 'timer')} className={b} style={{ background: '#eef1e8' }}><RefreshCw className="h-3.5 w-3.5" />Restart</button>
    </div>
  );
}

/* People didn't show (or more did): switch the format mid-night; it applies from the next round. */
/**
 * Round styles (12/10/26, v2): how the NEXT round is made, with what each choice means, a rank
 * example, and (once the game is live) the next round with real names. "Next round" sends the
 * preview's seed, so the round made is exactly the one shown.
 */
function NextRoundPicker({ e, pairing, busy, act, bump, onBump }: { e: PlayEvent; pairing: 'smart' | 'random'; busy: string; act: (b: Record<string, unknown>, l?: string) => Promise<Res | undefined>; bump: number; onBump: () => void }) {
  const [open, setOpen] = useState(false);
  const plan = (e.state.roundStyles?.length ? e.state.roundStyles : defaultPlan(pairing)) as RoundStyle[];
  const m = e.state.mixer;
  const n = (m?.rounds.length ?? 0) + 1;
  const style = styleFor(plan, n);
  const count = m ? m.players.filter((p) => !p.out).length : checkedIn(e).length;
  const preview = useMemo(() => {
    if (!m) return null;
    try { return generateRound({ ...m, roundStyles: plan }, { seed: seedFor(e.code, n, bump) }); } catch { return null; }
  }, [m, plan, n, bump, e.code]);
  const name = (id: string) => m?.players.find((p) => p.id === id)?.name ?? '?';
  const pick = (st: RoundStyle) => { act({ action: 'round-styles', styles: planWith(plan, n, st) }, 'round-styles'); setOpen(false); };
  return (
    <div className="rounded-2xl p-3 text-[14px]" style={{ background: '#eef1e8' }}>
      <button onClick={() => setOpen((v) => !v)} className="flex w-full items-center justify-between gap-2 text-left">
        <span><span className="opacity-70">Round {n}:</span> <b>{STYLE_INFO[style].label}</b></span>
        <span className="flex items-center gap-1 text-[13px] font-semibold">{open ? 'Done' : 'Change'}<ChevronDown className={`h-3.5 w-3.5 transition-transform ${open ? 'rotate-180' : ''}`} /></span>
      </button>
      {open ? (
        <div className="mt-2 grid gap-1.5">
          {STYLE_ORDER.map((st) => (
            <button key={st} disabled={!!busy} onClick={() => pick(st)} className="rounded-xl bg-white p-2.5 text-left" style={st === style ? { outline: `2px solid ${C.ink}` } : undefined}>
              <div className="flex items-center justify-between font-semibold">{STYLE_INFO[st].label}{st === style && <Check className="h-4 w-4" />}</div>
              <div className="mt-0.5 text-[12px] leading-snug opacity-75">{STYLE_INFO[st].how}</div>
              <div className="mt-1 rounded-md px-1.5 py-0.5 font-mono text-[11px]" style={{ background: '#eef1e8' }}>{rankExample(st, count)}</div>
            </button>
          ))}
          <p className="text-[11px] opacity-70">#1 = the highest level people picked, then sign-up order.</p>
        </div>
      ) : preview ? (
        <div className="mt-2 grid gap-1 rounded-xl bg-white p-2.5 text-[13px]">
          {preview.matches.map((x) => (
            <div key={x.court} className="flex gap-2">
              <span className="w-14 shrink-0 font-semibold opacity-60">{x.teamA.length === 1 ? 'Singles' : `Court ${courtLabel(m!, x.court)}`}</span>
              <span>{x.teamA.map(name).join(' & ')} <span className="opacity-50">vs</span> {x.teamB.map(name).join(' & ')}</span>
            </div>
          ))}
          {preview.sittingOut.length > 0 && <div className="opacity-70">Sitting out: {preview.sittingOut.map(name).join(', ')}</div>}
          <button onClick={onBump} className="mt-1 flex items-center gap-1 self-start text-[12px] font-semibold"><Shuffle className="h-3.5 w-3.5" />Try another</button>
        </div>
      ) : (
        <p className="mt-1 text-[12px] opacity-75">{STYLE_INFO[style].how} {e.status === 'open' ? 'You’ll see the courts after Start (Reshuffle tries another).' : ''}</p>
      )}
    </div>
  );
}

function FormatSwitch({ e, busy, act }: { e: PlayEvent; busy: string; act: (b: Record<string, unknown>, l?: string) => Promise<Res | undefined> }) {
  const opts: GuestFormat[] = ['maximize-courts', 'doubles', 'mixed-doubles', 'singles', 'king-of-court', 'team-battle'];
  return (
    <label className="flex items-center justify-between gap-2 rounded-2xl px-3 py-2.5 text-[14px]" style={{ background: '#eef1e8' }}>
      <span className="font-semibold">Format <span className="font-normal" style={{ color: C.muted }}>(from the next round)</span></span>
      <select value={e.format} disabled={!!busy} onChange={(x) => act({ action: 'edit', draft: { format: x.target.value } }, 'edit')} className="rounded-lg bg-white px-2 py-1.5 text-[14px]">
        {opts.map((f) => <option key={f} value={f}>{FORMAT_NAME[f]}</option>)}
      </select>
    </label>
  );
}

/* The club's own court numbers (MixerMode's court names): "5-8" or "5, 6, Center". */
function CourtNumbers({ e, busy, act }: { e: PlayEvent; busy: string; act: (b: Record<string, unknown>, l?: string) => Promise<Res | undefined> }) {
  const cur = (e.state.mixer?.courtLabels ?? e.state.courtLabels ?? []).join(', ');
  const [v, setV] = useState(cur);
  useEffect(() => setV(cur), [cur]);
  return (
    <form className="flex items-center gap-2 rounded-2xl px-3 py-2" style={{ background: '#eef1e8' }} onSubmit={(x) => { x.preventDefault(); act({ action: 'labels', labels: v }, 'labels'); }}>
      <span className="shrink-0 text-[14px] font-semibold">Court numbers</span>
      <input value={v} onChange={(x) => setV(x.target.value)} placeholder={`1–${e.courts} (e.g. 5-8)`} aria-label="Court numbers" className="min-w-0 flex-1 rounded-lg bg-white px-2 py-1.5 text-[15px] outline-none" />
      <button disabled={!!busy || v === cur} className="rounded-lg px-3 py-1.5 text-[13px] font-semibold text-white disabled:opacity-40" style={{ background: C.ink }}>Save</button>
    </form>
  );
}

/* Team Battle: how many singles vs doubles courts (MixerMode's TeamBattleTab setting). */
function TeamSplit({ e, busy, act }: { e: PlayEvent; busy: string; act: (b: Record<string, unknown>, l?: string) => Promise<Res | undefined> }) {
  const cur = e.state.mixer?.teamSplit ?? e.state.teamSplit ?? null;
  const [d, setD] = useState(cur?.doubles ?? Math.max(1, e.courts - 1));
  const [sg, setSg] = useState(cur?.singles ?? (e.courts > 1 ? 1 : 0));
  const step = (v: number, set: (n: number) => void, delta: number) => set(Math.max(0, Math.min(e.courts, v + delta)));
  return (
    <div className="rounded-2xl p-3 text-[14px]" style={{ background: '#eef1e8' }}>
      <div className="flex items-center justify-between">
        <span className="font-semibold">Court split</span>
        <span style={{ color: C.muted }}>{cur ? `${cur.doubles} doubles + ${cur.singles} singles` : 'Auto (as many doubles as fit)'}</span>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        {([['Doubles', d, setD], ['Singles', sg, setSg]] as const).map(([lab, v, set]) => (
          <span key={lab} className="inline-flex items-center gap-1 rounded-lg bg-white px-2 py-1">{lab}
            <button type="button" aria-label={`Fewer ${lab}`} onClick={() => step(v, set, -1)} className="px-1">−</button><b>{v}</b>
            <button type="button" aria-label={`More ${lab}`} onClick={() => step(v, set, 1)} className="px-1">+</button></span>
        ))}
        <button disabled={!!busy || d + sg < 1} onClick={() => act({ action: 'teamsplit', doubles: d, singles: sg }, 'split')} className="rounded-lg px-3 py-1.5 text-[13px] font-semibold text-white disabled:opacity-40" style={{ background: C.ink }}>Use this split</button>
        {cur && <button disabled={!!busy} onClick={() => act({ action: 'teamsplit', auto: true }, 'split')} className="text-[13px] underline">Auto</button>}
      </div>
      <p className="mt-1 text-[12px]" style={{ color: C.muted }}>Lines line up by level, strongest on court 1, like team tennis.</p>
    </div>
  );
}

/* "Your game always happens": one tap drafts the urgent ask for open spots. */
function SubButton({ e }: { e: PlayEvent }) {
  if (e.spots == null) return null; // no cap: nothing to fill
  const open = e.spots - e.rsvps.filter((r) => r.status === 'in').length;
  if (open <= 0) return null;
  const url = `${location.origin}/p/${e.code}`;
  const soon = e.starts_at && Date.parse(e.starts_at) - Date.now() < 18 * 3600e3;
  const when = whenLine(e) ?? '';
  const msg = (ch: Channel = 'c') => `Need ${open} for ${e.format === 'singles' ? 'singles' : e.sport === 'pickleball' ? 'pickleball' : 'doubles'}${soon ? ' — ' + (when.toUpperCase() || 'SOON') : when ? ' ' + when : ''}${e.location ? ', ' + e.location : ''}${e.level ? ', ' + e.level : ''}. First to tap gets it: ${track(e.code, ch)}`;
  return (
    <div className="rounded-2xl border p-3" style={{ borderColor: '#eef1e8' }}>
      <div className="mb-2 text-[14px] font-semibold">Need {open} more? Send the sub call</div>
      <GroupChatButtons text={msg} compact />
    </div>
  );
}

/* King of the Court: the stakes, before, during and after. */
function CrownStrip({ e }: { e: PlayEvent }) {
  const c = e.crown;
  if (!e.location || !c) return null;
  const k = c.king, q = c.queen;
  const holder = [k && `${k.name} (${k.wins} W)`, q && `Queen ${q.name} (${q.wins} W)`].filter(Boolean).join(' · ');
  const line = e.status === 'done'
    ? (holder ? `Crown at ${c.place}: ${holder}` : `Results count toward the crown at ${c.place}`)
    : holder ? `${holder} holds the crown at ${c.place}. Win tonight and take it.` : `The crown at ${c.place} is up for grabs. Win tonight and it's yours.`;
  return (
    <Link href={`/court/${c.slug}`} title={line} className="mt-3 flex items-center gap-2 rounded-full border bg-white px-3.5 py-2 text-[13px]" style={{ borderColor: '#e7d58a' }}>
      <span aria-hidden="true" className="text-[16px] leading-none">👑</span>
      <span className="min-w-0 flex-1 truncate"><b style={{ color: '#8a6d00' }}>King of the Court</b> · {line}</span>
      <span aria-hidden="true" style={{ color: '#8a6d00' }}>›</span>
    </Link>
  );
}

/* ---------- "Call the game": the AI sportscaster recap ---------- */
function SportsDesk({ e, act, busy, code }: { e: PlayEvent; act: (b: Record<string, unknown>, l?: string) => Promise<Res | undefined>; busy: string; code: string }) {
  const r = e.state.recap;
  const brand = useContext(BrandContext);
  const [sharing, setSharing] = useState(false);
  if (!r) {
    if (!e.state.mixer && !e.state.draw) return null;
    if (!e.isHost) return <p className="mt-4 rounded-2xl bg-white px-4 py-3 text-[14px] shadow-sm">🎙️ The sportscaster&apos;s write-up of tonight lands here in a moment, with a line about you.</p>;
    return (
      <section className="mt-4 rounded-3xl bg-white p-5 shadow-sm">
        <div className="text-[18px] font-semibold">🎙️ Call the game</div>
        <p className="mt-1 text-[14px]" style={{ color: C.muted }}>Our sportscaster writes up tonight from the real scores, with a line for every player.</p>
        <div className="mt-3 grid grid-cols-3 gap-2 text-[14px] font-semibold">
          {(['mild', 'club', 'locker'] as const).map((sp) => (
            <button key={sp} disabled={!!busy} onClick={() => act({ action: 'recap', spice: sp }, 'recap')} className="rounded-xl py-3 disabled:opacity-50" style={{ background: sp === 'club' ? C.lime : '#eef1e8' }}>
              {busy === 'recap' ? '…' : sp === 'mild' ? 'Mild' : sp === 'club' ? 'Club' : 'Locker room'}
            </button>
          ))}
        </div>
      </section>
    );
  }
  const mine = r.lines.find((l) => l.id === e.me);
  const shareMine = async () => {
    if (!mine) return;
    setSharing(true);
    const url = track(code, 's');
    const text = `${mine.tag}: ${mine.line} ${url}`;
    try {
      const blob = await fetch(`/p/${code}/card/${mine.id}`).then((x) => x.blob());
      const file = new File([blob], 'courtconnect.png', { type: 'image/png' });
      const nav = navigator as Navigator & { canShare?: (d: unknown) => boolean };
      if (nav.canShare?.({ files: [file] })) await navigator.share({ files: [file], text });
      else if (navigator.share) await navigator.share({ text, url });
      else window.open(`/p/${code}/card/${mine.id}`, '_blank');
    } catch { /* cancelled */ }
    setSharing(false);
  };
  return (
    <section className="mt-4 overflow-hidden rounded-3xl bg-white shadow-sm">
      <div className="border-b-4 px-5 pb-3 pt-4" style={{ borderColor: C.ink }}>
        <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-[2px]" style={{ color: C.muted }}>
          <span>🎙️ The {brand} Daily</span><span>{r.spice === 'locker' ? 'Locker room edition' : r.spice === 'mild' ? 'Family edition' : 'Club edition'}</span>
        </div>
        <h2 className="mt-2 font-serif text-[28px] font-bold leading-[1.1]">{r.headline}</h2>
      </div>
      <div className="px-5 py-4">
        {r.crown && <p className="mb-3 rounded-xl px-3 py-2 text-[15px] font-semibold" style={{ background: '#fff7d6' }}>{r.crown}</p>}
        <p className="font-serif text-[16px] leading-relaxed">{r.story}</p>
      </div>
      {mine && !mine.skipped && (
        <div className="mx-4 mb-4 rounded-2xl p-4" style={{ background: C.lime }}>
          <div className="text-[12px] font-semibold uppercase tracking-[1.5px]">You, tonight · {mine.tag}</div>
          <p className="mt-1 text-[17px] font-medium leading-snug">{mine.line}</p>
          <div className="mt-3 flex flex-wrap gap-2 text-[13px] font-semibold">
            <button onClick={shareMine} className="rounded-xl px-4 py-2 text-white" style={{ background: C.ink }}>{sharing ? 'Opening…' : 'Share my card'}</button>
            <button disabled={!!busy} onClick={() => act({ action: 'recap_me', mode: 'soften' }, 'soften')} className="rounded-xl bg-white/70 px-3 py-2">{busy === 'soften' ? 'Softening…' : 'Soften it'}</button>
            <button disabled={!!busy} onClick={() => act({ action: 'recap_me', mode: 'skip' })} className="rounded-xl bg-white/40 px-3 py-2">Leave me out</button>
          </div>
        </div>
      )}
      {mine?.skipped && (
        <p className="mx-5 mb-4 text-[13px]" style={{ color: C.muted }}>You&apos;re left out of the write-up. <button className="underline" onClick={() => act({ action: 'recap_me', mode: 'show' })}>Put me back</button></p>
      )}
      <div className="grid gap-px border-t bg-[#eef1e8]" style={{ borderColor: '#eef1e8' }}>
        {r.lines.filter((l) => !l.skipped && l.id !== e.me).map((l) => (
          <div key={l.id} className="bg-white px-5 py-3">
            <div className="text-[13px] font-semibold">{l.name} <span className="font-normal" style={{ color: C.muted }}>· {l.tag}</span></div>
            <p className="text-[15px] leading-snug">{l.line}</p>
          </div>
        ))}
      </div>
      {e.isHost && (
        <div className="flex items-center justify-between border-t px-5 py-3 text-[13px]" style={{ borderColor: '#eef1e8', color: C.muted }}>
          <span>Call it again:</span>
          <span className="flex gap-2">{(['mild', 'club', 'locker'] as const).map((sp) => <button key={sp} disabled={!!busy} onClick={() => act({ action: 'recap', spice: sp }, 'recap')} className="rounded-lg px-2 py-1 font-semibold" style={{ background: '#eef1e8' }}>{busy === 'recap' ? '…' : sp === 'locker' ? 'Locker' : sp[0].toUpperCase() + sp.slice(1)}</button>)}</span>
        </div>
      )}
    </section>
  );
}

/* ---------- Pre-game "Tale of the Tape": the invite is the entertainment ---------- */
function TaleOfTheTape({ e, act, busy }: { e: PlayEvent; act: (b: Record<string, unknown>, l?: string) => Promise<Res | undefined>; busy: string }) {
  const p = e.state.preview;
  const asked = useRef(false);
  useEffect(() => {
    if (!p && e.isHost && !asked.current && e.rsvps.some((r) => r.status === 'in')) { asked.current = true; act({ action: 'hype' }, 'hype'); }
  }, [p, e.isHost, e.rsvps, act]);
  if (!p) return busy === 'hype' ? <p className="mt-4 text-center text-[14px]" style={{ color: C.muted }}>🎙️ The announcer is warming up…</p> : null;
  const ins = new Set(e.rsvps.filter((r) => r.status === 'in').map((r) => r.id));
  return (
    <section data-demo="tape" className="mt-4 overflow-hidden rounded-3xl text-white shadow-sm" style={{ background: '#1d1d1b' }}>
      <div className="px-4 pt-3.5 text-[11px] font-semibold uppercase tracking-[2px]" style={{ color: C.lime }}>🎙️ Tale of the tape</div>
      <h2 className="px-4 pb-2.5 pt-0.5 text-[18px] font-bold uppercase leading-[1.1] tracking-tight">{p.headline}</h2>
      <div className="grid gap-px bg-white/10">
        {p.lines.filter((l) => ins.has(l.id)).map((l) => (
          <div key={l.id} className="px-4 py-2 text-[13px] leading-snug" style={{ background: '#1d1d1b' }}>
            <span className="font-semibold" style={{ color: l.id === e.me ? C.lime : '#fff' }}>{l.name}</span>
            <span style={{ color: '#d6d6cf' }}> · {l.line}</span>
          </div>
        ))}
        {e.spots != null && e.spots - ins.size > 0 && <div className="px-4 py-2 text-[13px]" style={{ background: '#1d1d1b', color: '#9b9b93' }}>{e.spots - ins.size} spot{e.spots - ins.size === 1 ? '' : 's'} open. Your line is waiting.</div>}
      </div>
      {e.isHost && <button disabled={!!busy} onClick={() => act({ action: 'hype' }, 'hype')} className="w-full py-2 text-[12px] font-semibold" style={{ color: C.lime }}>{busy === 'hype' ? 'Re-hyping…' : '↻ Re-hype with everyone who’s in'}</button>}
    </section>
  );
}

/* A friend's recap is a dead end unless the viewer can start their own. */
function YourGroup() {
  const [q, setQ] = useState('');
  return (
    <section className="mt-4 rounded-3xl p-5 text-white shadow-sm" style={{ background: C.ink }}>
      <div className="text-[20px] font-semibold leading-tight">Your group deserves a sportscaster.</div>
      <p className="mt-1 text-[14px]" style={{ color: '#bccdbb' }}>Say when and where you play. You get the link, the hype, and the write-up. Your first one is free.</p>
      <form className="mt-3 flex gap-2" onSubmit={(x) => { x.preventDefault(); location.href = `/play/new?q=${encodeURIComponent(q.trim() || 'Doubles this weekend')}`; }}>
        <input value={q} onChange={(x) => setQ(x.target.value)} placeholder="Doubles Sat 8am at Orinda CC" aria-label="Your game" className="min-w-0 flex-1 rounded-xl bg-white px-3 py-3 text-[16px] outline-none" style={{ color: C.ink }} />
        <button className="rounded-xl px-4 font-semibold" style={{ background: C.lime, color: C.ink }}>Go</button>
      </form>
    </section>
  );
}

/* "Email me if my crown changes": the only thing we ask for, and only if they want it. */
/** R2: after joining, one unchecked box to hear about games like this nearby. 18+ only. */
function NearbyOptIn({ e, act }: { e: PlayEvent; act: (b: Record<string, unknown>, l?: string) => Promise<Res | undefined> }) {
  const [on, setOn] = useState(false);
  const [adult, setAdult] = useState(false);
  const [email, setEmail] = useState('');
  const [done, setDone] = useState(false);
  useEffect(() => { try { setDone(localStorage.getItem('rirl_near_' + e.sport) === '1'); setEmail(localStorage.getItem('cc_email') || ''); } catch { /* */ } }, [e.sport]);
  if (e.place_lat == null || !e.location) return null;
  const sport = e.sport === 'pickleball' ? 'pickleball' : e.sport === 'padel' ? 'padel' : 'tennis';
  if (done) return <p className="mt-3 text-[13px]">📍 You&apos;ll get {sport} games near {e.location}. Every email has a one-tap stop.</p>;
  return (
    <form className="mt-3 rounded-2xl bg-white px-4 py-3" onSubmit={async (x) => {
      x.preventDefault();
      const r = await act({ action: 'nearby', email: email.trim(), opt_in: on, adult }, 'nearby');
      if (r) { setDone(true); try { localStorage.setItem('rirl_near_' + e.sport, '1'); localStorage.setItem('cc_email', email.trim()); } catch { /* */ } }
    }}>
      <label className="flex items-start gap-2 text-[14px] font-semibold">
        <input type="checkbox" checked={on} onChange={(x) => setOn(x.target.checked)} className="mt-1 h-4 w-4 shrink-0" />
        Email me {sport} games like this near {e.location}, up to 3 a week
      </label>
      {on && (
        <>
          <input type="email" required value={email} onChange={(x) => setEmail(x.target.value)} placeholder="you@email.com" aria-label="Email for nearby games"
            className="mt-2 w-full rounded-xl border bg-white px-3 py-2 text-[16px] outline-none" style={{ borderColor: C.line }} />
          <label className="mt-2 flex items-center gap-2 text-[13px]">
            <input type="checkbox" required checked={adult} onChange={(x) => setAdult(x.target.checked)} className="h-4 w-4 shrink-0" />I&apos;m 18 or older
          </label>
          <button className="mt-2 h-11 w-full rounded-xl text-[15px] font-semibold text-white" style={{ background: C.ink }}>Send me games</button>
          <p className="mt-1 text-[11px]" style={{ color: C.muted }}>Hosts never see your email. One tap to stop.</p>
        </>
      )}
    </form>
  );
}

function CrownAlert({ e, act, boxed }: { e: PlayEvent; act: (b: Record<string, unknown>, l?: string) => Promise<Res | undefined>; boxed?: boolean }) {
  const [email, setEmail] = useState('');
  const [done, setDone] = useState(false);
  const [show, setShow] = useState(false);
  useEffect(() => { try { setDone(localStorage.getItem('cc_watch_' + (e.crown?.slug ?? '')) === '1'); setEmail(localStorage.getItem('cc_email') || ''); } catch { /* */ } }, [e.crown?.slug]);
  if (!e.location || !e.crown) return null;
  const box = (n: React.ReactNode) => (boxed ? <div className="mt-3 rounded-2xl bg-white px-4 py-3 shadow-sm">{n}</div> : n);
  if (done) return box(<p className={`${boxed ? '' : 'mt-3 '}text-[13px]`}>👑 Crown alerts on for {e.crown.place}.</p>);
  if (!show) return box(
    <button type="button" aria-expanded={false} onClick={() => setShow(true)} className={`${boxed ? '' : 'mt-3 '}flex items-center gap-1 text-left text-[13px] font-semibold`}>
      👑 Email me if the crown at {e.crown.place} changes hands<ChevronDown className="h-3.5 w-3.5 shrink-0" />
    </button>,
  );
  return box(
    <form className={boxed ? '' : 'mt-3'} onSubmit={async (x) => {
      x.preventDefault();
      const r = await act({ action: 'watch', email: email.trim() }, 'watch');
      if (r) { setDone(true); try { localStorage.setItem('cc_watch_' + e.crown!.slug, '1'); localStorage.setItem('cc_email', email.trim()); } catch { /* */ } }
    }}>
      <div className="text-[13px] font-semibold">👑 Email me if the crown at {e.crown.place} changes hands</div>
      <div className="mt-1.5 flex gap-2">
        <input type="email" required value={email} onChange={(x) => setEmail(x.target.value)} placeholder="you@email.com" aria-label="Email for crown alerts"
          className="min-w-0 flex-1 rounded-xl border bg-white px-3 py-2 text-[16px] outline-none" style={{ borderColor: C.line }} />
        <button className="rounded-xl px-3 text-[14px] font-semibold text-white" style={{ background: C.ink }}>Alert me</button>
      </div>
      <p className="mt-1 text-[11px]" style={{ color: C.muted }}>Only crown news. One tap to unsubscribe.</p>
    </form>
  );
}

/* ---------- Team Battle ---------- */
function teamName(e: PlayEvent, t: 'A' | 'B') { return e.state.teamNames?.[t] || (t === 'A' ? 'Team A' : 'Team B'); }

function TeamBoard({ e, final }: { e: PlayEvent; final?: boolean }) {
  const m = e.state.mixer;
  if (!m) return null;
  const sc = teamScore(m);
  const lead = sc.A === sc.B ? null : sc.A > sc.B ? 'A' : 'B';
  return (
    <section className="mt-3 overflow-hidden rounded-3xl shadow-sm" style={{ background: C.ink }}>
      <div className="px-5 pt-4 text-[11px] font-semibold uppercase tracking-[2px]" style={{ color: '#bccdbb' }}>{final ? 'Final · courts won' : 'Team score · courts won'}</div>
      <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3 px-5 pb-4 pt-1 text-white">
        <div><div className="truncate text-[15px] font-semibold" style={{ color: C.lime }}>{teamName(e, 'A')}</div><div className="text-[48px] font-bold leading-none tabular-nums">{sc.A}</div></div>
        <div className="text-[20px]" style={{ color: '#9fb3a6' }}>vs</div>
        <div className="text-right"><div className="truncate text-[15px] font-semibold" style={{ color: '#ff9fc4' }}>{teamName(e, 'B')}</div><div className="text-[48px] font-bold leading-none tabular-nums">{sc.B}</div></div>
      </div>
      {final && <div className="px-5 pb-4 text-[16px] font-semibold" style={{ color: C.lime }}>{lead ? `🏆 ${teamName(e, lead)} wins it` : 'All square. Run it back.'} <span className="font-normal" style={{ color: '#bccdbb' }}>· games {sc.gamesA}–{sc.gamesB}</span></div>}
    </section>
  );
}

function TeamNames({ e, act }: { e: PlayEvent; act: (b: Record<string, unknown>, l?: string) => Promise<Res | undefined> }) {
  const [A, setA] = useState(teamName(e, 'A'));
  const [B, setB] = useState(teamName(e, 'B'));
  return (
    <form className="flex gap-2" onSubmit={(x) => { x.preventDefault(); act({ action: 'teamnames', A, B }); }}>
      <input value={A} onChange={(x) => setA(x.target.value)} aria-label="Team A name" className="min-w-0 flex-1 rounded-xl border bg-white px-3 py-2 text-[15px]" style={{ borderColor: C.line }} />
      <input value={B} onChange={(x) => setB(x.target.value)} aria-label="Team B name" className="min-w-0 flex-1 rounded-xl border bg-white px-3 py-2 text-[15px]" style={{ borderColor: C.line }} />
      <button className="rounded-xl px-3 text-[13px] font-semibold" style={{ background: '#eef1e8' }}>Name teams</button>
    </form>
  );
}

/* ---------- Status: who's in, who we're still waiting on, what to do next ---------- */
/** Names the host typed into the notes ("Players: Kevin & Dana, Lawrence & Haley"). */
function expectedNames(notes: string | null | undefined): string[] {
  if (!notes) return [];
  const body = notes.replace(/^[^:]{0,24}:\s*/, (m) => (/player|who|roster|group|list|invite|crew/i.test(m) ? '' : m));
  const parts = body.split(/\s*(?:,|;|&|\+|\/|\n|\band\b)\s*/i).map((x) => x.trim().replace(/[.!?]+$/, ''));
  const ok = parts.filter((x) => /^[A-Z][a-zA-Z'’.-]{1,20}( [A-Z][a-zA-Z'’.-]{0,20})?$/.test(x));
  return ok.length >= 2 ? Array.from(new Set(ok)).slice(0, 40) : [];
}
const firstName = (n: string) => n.trim().split(/\s+/)[0].toLowerCase();

function HostLinkButtons({ code, hostKey }: { code: string; hostKey: string }) {
  const [copied, setCopied] = useState(false);
  const url = `${location.origin}/p/${code}?host=${hostKey}`;
  const msg = `My Racquets IRL host link (don't share it): ${url}`;
  return (
    <div className="mt-2 grid grid-cols-2 gap-2 text-[13px] font-semibold">
      <a href={`sms:?&body=${encodeURIComponent(msg)}`} className="flex items-center justify-center gap-1.5 rounded-xl bg-white/80 py-2.5" style={{ color: C.ink }}><MessageCircle className="h-4 w-4" />Text me my host link</a>
      <button type="button" onClick={async () => { try { await navigator.clipboard.writeText(url); setCopied(true); setTimeout(() => setCopied(false), 2500); } catch { window.prompt('Your host link', url); } }}
        className="flex items-center justify-center gap-1.5 rounded-xl bg-white/80 py-2.5" style={{ color: C.ink }}>{copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}{copied ? 'Copied' : 'Copy host link'}</button>
    </div>
  );
}

export function StatusSheet({ e, busy, act, hostKey, onClose }: { e: PlayEvent; busy: string; act: (b: Record<string, unknown>, l?: string) => Promise<Res | undefined>; hostKey: string | null; onClose: () => void }) {
  const ins = e.rsvps.filter((r) => r.status === 'in');
  const wait = e.rsvps.filter((r) => r.status === 'wait');
  const have = new Set(e.rsvps.map((r) => firstName(r.name)));
  const missing = expectedNames(e.notes).filter((n) => !have.has(firstName(n)));
  const open = e.spots == null ? 0 : Math.max(0, e.spots - ins.length);
  const here = checkedIn(e).length;
  const need = perCourt(e.format);
  const when = whenLine(e);
  const ms = e.starts_at ? Date.parse(e.starts_at) - Date.now() : NaN;
  const until = Number.isFinite(ms) && ms > 0 ? (ms > 36 * 3600e3 ? `in ${Math.round(ms / 86400e3)} days` : ms > 3600e3 ? `in ${Math.round(ms / 3600e3)} hours` : `in ${Math.max(1, Math.round(ms / 60e3))} min`) : '';
  const url = `${location.origin}/p/${e.code}`;
  const nudge = (ch: Channel = 'c') => [
    `🏓 ${e.title}${when ? ' · ' + when : ''}`,
    `In so far: ${ins.map((r) => r.name.split(' ')[0]).join(', ') || 'nobody yet'}.`,
    missing.length ? `Still need a tap from ${missing.join(', ')} 👀` : open ? `${open} spot${open === 1 ? '' : 's'} left.` : 'Full. Waitlist is open.',
    `Tap "I'm in" (5 seconds, no app): ${track(e.code, ch)}`,
  ].join('\n');
  const isHost = !!hostKey;
  const plan = here >= need ? `${here} checked in, ready to start` : here ? `${here} checked in, need ${need - here} more to start` : `${ins.length} signed up · check people in as they arrive`;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/45" onClick={onClose}>
      <div role="dialog" aria-label="Game status" className="max-h-[88vh] w-full max-w-xl overflow-y-auto rounded-t-3xl p-5 pb-8 shadow-2xl" style={{ background: C.paper, color: C.ink }} onClick={(x) => x.stopPropagation()}>
        <div className="flex items-center justify-between">
          <div className="text-[12px] font-semibold uppercase tracking-[1.5px]" style={{ color: C.muted }}>Game status</div>
          <button aria-label="Close" onClick={onClose} className="grid h-9 w-9 place-items-center rounded-full" style={{ background: '#eef1e8' }}><X className="h-4 w-4" /></button>
        </div>
        <div className="mt-2 text-[30px] font-semibold leading-tight tracking-tight">{e.status === 'open' ? (e.spots != null ? `${ins.length} of ${e.spots} in` : `${ins.length} in`) : e.status === 'live' ? 'Playing now' : 'Final'}</div>
        <div className="text-[14px]" style={{ color: C.muted }}>{[when, until, e.status === 'open' ? plan : ''].filter(Boolean).join(' · ')}</div>

        <div className="mt-4 rounded-2xl bg-white p-4">
          <div className="text-[13px] font-semibold">✅ In ({ins.length}){here ? ` · ${here} here` : ''}</div>
          <div className="mt-1 text-[15px]">{ins.map((r) => (r.checked_in_at ? '✓' : '') + r.name).join(', ') || '—'}</div>
          {wait.length > 0 && <><div className="mt-3 text-[13px] font-semibold">⏳ Waitlist ({wait.length})</div><div className="mt-1 text-[15px]">{wait.map((r) => r.name).join(', ')}</div></>}
          {missing.length > 0 && (
            <>
              <div className="mt-3 text-[13px] font-semibold">👀 Haven&apos;t tapped in ({missing.length})</div>
              <div className="mt-1 text-[15px]">{missing.join(', ')}</div>
              <div className="mt-1 text-[12px]" style={{ color: C.muted }}>From the names in the game notes.</div>
            </>
          )}
        </div>

        {e.status === 'open' && (
          <div className="mt-4 grid gap-2">
            {isHost && missing.length > 0 && (
              <button disabled={!!busy} onClick={() => act({ action: 'add', names: missing.join(', '), checkin: false }, 'add')} className="flex items-center justify-center gap-2 rounded-2xl py-3.5 text-[15px] font-semibold disabled:opacity-60" style={{ background: C.lime }}>
                {busy === 'add' ? <Loader2 className="h-5 w-5 animate-spin" /> : <UserPlus className="h-5 w-5" />}They&apos;re coming. Add all {missing.length}
              </button>
            )}
            <div className="mt-1 text-[13px] font-semibold">{missing.length ? 'Nudge the group' : open ? `Fill the last ${open}` : 'Tell the group'}</div>
            <GroupChatButtons text={nudge} />
            {isHost && (
              <button disabled={!!busy || here < need} onClick={async () => { const r = await act({ action: 'start' }, 'start'); if (r) onClose(); }} className="mt-1 flex items-center justify-center gap-2 rounded-2xl py-3.5 text-[15px] font-semibold text-white disabled:opacity-50" style={{ background: C.ink }}>
                {busy === 'start' ? <Loader2 className="h-5 w-5 animate-spin" /> : <Play className="h-5 w-5" />}{here < need ? (here ? `${here} checked in · need ${need - here} more` : 'Check people in to start') : `Start with ${here} checked in`}
              </button>
            )}
          </div>
        )}

        {isHost ? (
          <div className="mt-5 rounded-2xl p-4" style={{ background: '#eef1e8' }}>
            <div className="text-[13px] font-semibold">Run this game from another phone</div>
            <HostLinkButtons code={e.code} hostKey={hostKey!} />
          </div>
        ) : (
          <p className="mt-5 text-[13px]" style={{ color: C.muted }}>
            Hosting this one{e.host_name ? `, ${e.host_name.split(' ')[0]}` : ''}? Open your <b>host link</b> on this phone to get the controls. On the phone you made the game on, tap “Open ›” then “Copy host link”.
          </p>
        )}
      </div>
    </div>
  );
}

/** Paper and exports, like MixerMode's print sheets and results export. */
function ResultLinks({ code }: { code: string }) {
  return (
    <div className="mt-3 flex flex-wrap justify-center gap-x-4 gap-y-1 text-[13px] font-semibold" style={{ color: C.muted }}>
      <a className="underline underline-offset-4" href={`/p/${code}/print`} target="_blank" rel="noopener">Print sheets</a>
      <a className="underline underline-offset-4" href={`/p/${code}/results.png`} target="_blank" rel="noopener">Results image</a>
      <a className="underline underline-offset-4" href={`/p/${code}/results.csv`} download>Download CSV</a>
    </div>
  );
}

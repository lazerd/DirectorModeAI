'use client';

/**
 * CourtConnect — the member's board.
 *
 * One page, top to bottom, no tabs: post a game, your games, games you're in,
 * games looking for players, then your settings. Tabs hide things, and this is
 * for members who should not have to hunt for the button they came for.
 *
 * Used on /member/games and, for a signed-in member, on the club site's
 * /c/[slug]/play. Data comes from /api/play/board; every change goes through
 * the API and the board reloads, so what's on screen is what the club has.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { CalendarPlus, Loader2 } from 'lucide-react';
import type { Board, BoardGame } from '@/lib/partnerFinder/server';
import {
  DURATIONS,
  FORMATS,
  FORMAT_LABEL,
  MAX_SPOTS,
  durationLabel,
  gameKind,
  needsLabel,
  ratingLabel,
  shareText,
  courtLabel,
  VISIBILITIES,
  visibilityChoice,
  visibilityHint,
  type GameFormat,
  type Visibility,
} from '@/lib/partnerFinder/format';
import { levelOptions, levelValue, optionLine, type LevelScale } from '@/lib/levels';
import { duprOf, personLevel, usesDupr } from '@/lib/levels/dupr';
import {
  LevelPicker,
  Notice,
  PeopleList,
  ShareGame,
  dangerBtn,
  postJson,
  primaryBtn,
  secondaryBtn,
} from './ui';

type Msg = { tone: 'good' | 'info' | 'bad'; text: string } | null;

/* ------------------------------------------------------------ date helpers */

/** Today's date at the club, as [y, m, d]. */
function clubToday(tz: string): [number, number, number] {
  const s = new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit', timeZone: tz }).format(new Date());
  const [y, m, d] = s.split('-').map(Number);
  return [y, m, d];
}

function dayOptions(tz: string, count = 30) {
  const [y, m, d] = clubToday(tz);
  return Array.from({ length: count }, (_, i) => {
    // Noon UTC on a pure calendar date, formatted in UTC: no zone can shift the day.
    const dt = new Date(Date.UTC(y, m - 1, d + i, 12));
    const value = dt.toISOString().slice(0, 10);
    const label = new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC' }).format(dt);
    return { value, label: i === 0 ? `Today, ${label}` : i === 1 ? `Tomorrow, ${label}` : label };
  });
}

const TIME_OPTIONS = Array.from({ length: 31 }, (_, i) => {
  const mins = 6 * 60 + i * 30; // 6:00am to 9:00pm
  const h = Math.floor(mins / 60);
  const mm = mins % 60;
  const value = `${String(h).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
  const label = `${h % 12 === 0 ? 12 : h % 12}:${String(mm).padStart(2, '0')}${h >= 12 ? 'pm' : 'am'}`;
  return { value, label };
});

/* --------------------------------------------------------- level helpers */

/**
 * A step up or down this club's ladder from wherever a member sits.
 *
 * Works on whatever the scale offers — 0.5 apart on NTRP, four named tiers at
 * Rossmoor Pickleball — so "a level either side of mine" means the same thing
 * at both, without anyone doing arithmetic on a rating.
 */
function step(scale: LevelScale, n: number, by: number): number {
  const vals = levelOptions(scale).map((o) => o.value);
  const nearest = vals.reduce((best, v) => (Math.abs(v - n) < Math.abs(best - n) ? v : best), vals[0]);
  const i = vals.indexOf(nearest);
  return vals[Math.min(Math.max(i + by, 0), vals.length - 1)];
}

/* ------------------------------------------------------------------ board */

export default function GamesBoard({ clubId }: { clubId: string }) {
  const [board, setBoard] = useState<Board | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [msg, setMsg] = useState<Msg>(null);
  const [posting, setPosting] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/play/board?club=${encodeURIComponent(clubId)}`, { cache: 'no-store' });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error || 'Could not load games.');
      setBoard(j as Board);
      setLoadError(null);
    } catch (e) {
      setLoadError((e as Error).message);
    }
  }, [clubId]);

  useEffect(() => {
    load();
  }, [load]);

  const say = (m: Msg) => {
    setMsg(m);
    if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  if (loadError) return <Notice tone="bad">{loadError}</Notice>;
  if (!board) {
    return (
      <div className="flex items-center gap-3 py-10 text-lg text-slate-600">
        <Loader2 className="h-6 w-6 animate-spin" /> Loading games…
      </div>
    );
  }

  return (
    <div className="space-y-8 text-lg text-slate-900">
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}

      {board.me.ntrp == null && !posting && (
        <LevelPrompt clubId={board.club.id} scale={board.levels} onSaved={(m) => { say(m); load(); }} />
      )}

      {posting ? (
        <PostForm
          board={board}
          onCancel={() => setPosting(false)}
          onPosted={(text) => {
            setPosting(false);
            say({ tone: 'good', text });
            load();
          }}
        />
      ) : (
        <div className="space-y-2">
          <button
            onClick={() => {
              setMsg(null);
              setPosting(true);
            }}
            disabled={board.postsLeftToday === 0}
            className={`${primaryBtn} w-full text-2xl`}
          >
            <CalendarPlus className="h-7 w-7" /> Post a game that needs players
          </button>
          {board.postsLeftToday === 0 && (
            <p className="text-center text-slate-600">You&rsquo;ve posted the most games allowed today. You can post again tomorrow.</p>
          )}
        </div>
      )}

      {board.mine.length > 0 && (
        <Section title="Your games">
          {board.mine.map((g) => (
            <GameCard key={g.id} game={g} club={board.club} onDone={(m) => { say(m); load(); }} />
          ))}
        </Section>
      )}

      {board.joined.length > 0 && (
        <Section title="Games you're in">
          {board.joined.map((g) => (
            <GameCard key={g.id} game={g} onDone={(m) => { say(m); load(); }} />
          ))}
        </Section>
      )}

      <Section title="Games looking for players">
        {board.open.length === 0 ? (
          <div className="rounded-3xl border border-slate-200 bg-white p-6 text-slate-600">
            No games need players right now. Post one, and we&rsquo;ll email members at your level.
          </div>
        ) : (
          board.open.map((g) => (
            <GameCard key={g.id} game={g} myLevelKnown={board.me.ntrp != null} onDone={(m) => { say(m); load(); }} />
          ))
        )}
      </Section>

      <Settings board={board} onSaved={(m) => { say(m); load(); }} />
    </div>
  );
}

/**
 * First visit with no level on file. Asked up front because a member without a
 * level can't join games that set one, and would otherwise only find out on
 * tapping "I'm in".
 */
function LevelPrompt({ clubId, scale, onSaved }: { clubId: string; scale: LevelScale; onSaved: (m: Msg) => void }) {
  const [busy, setBusy] = useState(false);
  const [hidden, setHidden] = useState(false);
  if (hidden) return null;

  async function pick(n: number | null) {
    if (n == null) return setHidden(true);
    setBusy(true);
    const r = await postJson('/api/play/prefs', { club_id: clubId, ntrp: n });
    setBusy(false);
    onSaved(r.error ? { tone: 'bad', text: r.error } : { tone: 'good', text: `Thanks. Your level is ${levelValue(scale, n)}.` });
  }

  return (
    <section className="rounded-3xl border-2 border-emerald-300 bg-white p-5 sm:p-6">
      <h2 className="text-2xl font-bold">What&rsquo;s your level?</h2>
      <p className="mb-4 mt-1 text-slate-700">
        Pick your {scale.noun} so we can match you with the right games. You can change it later.
      </p>
      <LevelPicker scale={scale} value={null} onPick={pick} busy={busy} allowNotSure />
    </section>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section>
      <h2 className="mb-3 text-2xl font-bold">{title}</h2>
      <div className="space-y-3">{children}</div>
    </section>
  );
}

/* ------------------------------------------------------------------- card */

function GameCard({
  game: g,
  club,
  myLevelKnown = true,
  onDone,
}: {
  game: BoardGame;
  /** Only on the poster's own games: it's what the share message names and links to. */
  club?: Board['club'];
  myLevelKnown?: boolean;
  onDone: (m: Msg) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);

  async function act(action: 'join' | 'leave' | 'cancel' | 'ask') {
    setBusy(true);
    const r = await postJson<{ ok: boolean; result: string; message: string }>(`/api/play/games/${g.id}`, { action });
    setBusy(false);
    setConfirm(false);
    if (r.error) return onDone({ tone: 'bad', text: r.error });
    onDone({ tone: r.ok ? 'good' : 'info', text: r.message });
  }

  const facts = [
    // A full game already wears the "Full" badge.
    ...(g.status === 'full' ? [] : [needsLabel(g.spotsLeft)]),
    // "Level 3.0–3.5" where the numbers need naming, "Intermediate" where they don't.
    g.ratingFact || 'Any level',
    g.duration,
    g.court || 'Court to be decided',
    // Club games are the usual kind and need no label.
    ...(g.visibility === 'public' ? ['Open to everyone'] : g.visibility === 'private' ? ['Invite only'] : []),
  ];

  return (
    <article className="rounded-3xl border border-slate-200 bg-white p-5 sm:p-6">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h3 className="text-2xl font-bold leading-tight">
          {g.day.split(',')[0]} {g.clock} {g.formatLabel}
        </h3>
        {g.status === 'full' && (
          <span className="rounded-full bg-emerald-100 px-3 py-1 text-base font-semibold text-emerald-900">Full</span>
        )}
      </div>
      <p className="mt-1 text-slate-600">{g.day}</p>
      <p className="mt-2 font-semibold text-slate-800">{facts.join(' · ')}</p>
      {g.note && <p className="mt-3 border-l-4 border-emerald-600 pl-4 italic text-slate-700">&ldquo;{g.note}&rdquo;</p>}
      {!g.isMine && <p className="mt-2 text-slate-600">Posted by {g.poster}</p>}

      {(g.isMine || g.imIn) && (
        <div className="mt-4 rounded-2xl bg-slate-50 p-4">
          <p className="font-semibold">{g.players.length ? 'Playing:' : 'Nobody has joined yet.'}</p>
          {g.players.length > 0 && (
            <div className="mt-1">
              <PeopleList
                people={[
                  { name: g.isMine ? 'You' : g.poster, note: 'posted the game' },
                  ...g.players.map((n) => ({ name: n })),
                ]}
              />
            </div>
          )}
        </div>
      )}

      {g.isMine && g.requests > 0 && (
        <p className="mt-3 rounded-2xl bg-amber-50 px-4 py-3 font-semibold text-amber-900">
          {g.requests === 1 ? '1 person is' : `${g.requests} people are`} asking to join. Open your game to answer.
        </p>
      )}

      {g.isMine && g.answers && g.answers.emailed > 0 && (
        <div className="mt-3 rounded-2xl bg-slate-50 p-4 text-slate-800">
          <p className="font-semibold">
            We emailed {g.answers.emailed} {g.answers.emailed === 1 ? 'member' : 'members'}.
          </p>
          {g.answers.waiting.length > 0 && <p className="mt-1">In line if a spot opens: {g.answers.waiting.join(', ')}</p>}
          {g.answers.no.length > 0 && <p className="mt-1">Said no: {g.answers.no.join(', ')}</p>}
          {g.answers.noReply.length > 0 && (
            <p className="mt-1 text-slate-600">No answer yet: {g.answers.noReply.join(', ')}</p>
          )}
        </div>
      )}

      {g.isMine && club && g.status === 'open' && g.spotsLeft > 0 && (
        <div className="mt-4">
          <ShareGame
            text={() =>
              shareText({
                title: `${g.day.split(',')[0]} ${g.clock} ${g.formatLabel}`,
                clubName: club.name,
                facts: [needsLabel(g.spotsLeft), g.ratingFact, g.duration, courtLabel(g.court)],
                note: g.note,
                url: `${window.location.origin}/c/${club.slug}/play`,
              })
            }
          />
        </div>
      )}

      <div className="mt-4">
        {g.isMine ? (
          confirm ? (
            <div className="flex flex-col gap-3 sm:flex-row">
              <button onClick={() => act('cancel')} disabled={busy} className={`${dangerBtn} flex-1`}>
                Yes, cancel the game
              </button>
              <button onClick={() => setConfirm(false)} className={`${secondaryBtn} flex-1`}>
                Keep it
              </button>
            </div>
          ) : (
            <div className="flex flex-col gap-3 sm:flex-row">
              {/* The poster's page: add someone who said yes, invite your own friends, message the players. */}
              <a href={`/api/play/games/${g.id}/manage`} className={`${secondaryBtn} w-full text-center sm:w-auto`}>
                Add players or invite friends
              </a>
              <button onClick={() => setConfirm(true)} className={`${secondaryBtn} w-full sm:w-auto`}>
                Cancel this game
              </button>
            </div>
          )
        ) : g.imIn ? (
          confirm ? (
            <div className="flex flex-col gap-3 sm:flex-row">
              <button onClick={() => act('leave')} disabled={busy} className={`${dangerBtn} flex-1`}>
                Yes, I can&rsquo;t make it
              </button>
              <button onClick={() => setConfirm(false)} className={`${secondaryBtn} flex-1`}>
                Keep my spot
              </button>
            </div>
          ) : (
            <button onClick={() => setConfirm(true)} className={`${secondaryBtn} w-full sm:w-auto`}>
              I can&rsquo;t make it
            </button>
          )
        ) : g.fitsMe ? (
          /* A full game takes the answer as a place in line — see pf_claim_spot. */
          <button onClick={() => act('join')} disabled={busy} className={`${primaryBtn} w-full sm:w-auto sm:min-w-[200px]`}>
            {busy ? 'One moment…' : g.status === 'full' ? 'Put me in line' : "I'm in"}
          </button>
        ) : !g.wrongGender && myLevelKnown && g.myRequest === 'asked' ? (
          <p className="rounded-2xl bg-slate-50 px-4 py-3 text-slate-700">
            You asked to join. We&rsquo;ll email you when the host answers.
          </p>
        ) : !g.wrongGender && myLevelKnown && g.myRequest === 'refused' ? (
          <p className="rounded-2xl bg-slate-50 px-4 py-3 text-slate-700">The host said not this time.</p>
        ) : !g.wrongGender && myLevelKnown ? (
          /* Outside the range: no spot straight away, but the host can say yes. */
          <div className="space-y-2">
            <p className="text-slate-700">This game is for {g.rating} players.</p>
            <button onClick={() => act('ask')} disabled={busy} className={`${secondaryBtn} w-full sm:w-auto`}>
              {busy ? 'One moment…' : 'Ask to join'}
            </button>
          </div>
        ) : (
          <p className="rounded-2xl bg-slate-50 px-4 py-3 text-slate-700">
            {g.wrongGender
              ? `This game is for ${g.gender === 'male' ? 'men' : 'women'}.`
              : 'Pick your level at the top of this page to join this game.'}
          </p>
        )}
      </div>
    </article>
  );
}

/* ------------------------------------------------------------------- post */

function Choice<T extends string | number>({
  options,
  value,
  onChange,
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <div className="flex flex-wrap gap-2">
      {options.map((o) => (
        <button
          key={String(o.value)}
          type="button"
          onClick={() => onChange(o.value)}
          aria-pressed={value === o.value}
          className={`min-h-[52px] rounded-xl border-2 px-5 text-lg font-semibold transition ${
            value === o.value
              ? 'border-emerald-700 bg-emerald-700 text-white'
              : 'border-slate-300 bg-white text-slate-800 hover:border-emerald-600'
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

const selectCls =
  'min-h-[52px] w-full rounded-xl border-2 border-slate-300 bg-white px-4 text-lg text-slate-900 focus:border-emerald-600 focus:outline-none';

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="mb-2 text-lg font-bold">{label}</p>
      {hint && <p className="-mt-1 mb-2 text-base text-slate-600">{hint}</p>}
      {children}
    </div>
  );
}

function PostForm({
  board,
  onCancel,
  onPosted,
}: {
  board: Board;
  onCancel: () => void;
  onPosted: (text: string) => void;
}) {
  const tz = board.club.timezone;
  const days = useMemo(() => dayOptions(tz), [tz]);
  const my = board.me.ntrp;
  const scale = board.levels;
  const levelChoices = useMemo(() => levelOptions(scale), [scale]);

  const [date, setDate] = useState(days[1].value);
  const [time, setTime] = useState('09:00');
  const [duration, setDuration] = useState<number>(90);
  const [format, setFormat] = useState<GameFormat>('doubles');
  const [spots, setSpots] = useState<number>(1);
  /** '' = anyone. Mixed doubles never asks. */
  const [gender, setGender] = useState<'' | 'male' | 'female'>('');
  /*
   * Who is already playing with the poster: a member (by PlayerVault id) or a
   * guest's name. They are seated before anyone is emailed.
   */
  const [partners, setPartners] = useState<{ personId: string | null; name: string }[]>([]);
  const [partnerText, setPartnerText] = useState('');
  const [members, setMembers] = useState<{ id: string; name: string }[]>([]);
  useEffect(() => {
    fetch(`/api/play/members?club=${encodeURIComponent(board.club.id)}`, { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : { members: [] }))
      .then((d: { members?: { id: string; name: string }[] }) => setMembers(d.members ?? []))
      .catch(() => {});
  }, [board.club.id]);
  const maxMore = Math.max(MAX_SPOTS - partners.length, 1);
  useEffect(() => {
    if (spots > maxMore) setSpots(maxMore);
  }, [maxMore, spots]);
  function addPartner() {
    const typed = partnerText.trim();
    if (!typed || partners.length >= MAX_SPOTS - 1) return;
    const hit = members.find((m) => m.name.toLowerCase() === typed.toLowerCase());
    if (hit && partners.some((p) => p.personId === hit.id)) return setPartnerText('');
    setPartners([...partners, hit ? { personId: hit.id, name: hit.name } : { personId: null, name: typed }]);
    setPartnerText('');
  }
  /*
   * "Any level" is the default and it means any level: null/null is what gets
   * saved. A range is only ever what the poster can see in From/To — it starts
   * around their own level the moment they choose "Choose a range".
   */
  const [anyLevel, setAnyLevel] = useState(true);
  // Mid-ladder when nothing better is known: 3.0–3.5 on NTRP, the top pair of a
  // short list of tiers. The poster changes it the moment they open the range.
  const mid = Math.min(2, levelChoices.length - 1);
  const [min, setMin] = useState<number>(levelChoices[mid].value);
  const [max, setMax] = useState<number>(levelChoices[Math.min(mid + 1, levelChoices.length - 1)].value);
  const chooseLevelMode = (v: string) => {
    if (v === 'range' && anyLevel && my != null) {
      setMin(step(scale, my, -1));
      setMax(step(scale, my, +1));
    }
    setAnyLevel(v === 'any');
  };
  const [includeUnrated, setIncludeUnrated] = useState(true);
  /*
   * A club player list ("Pickleball Players"). Ticked, the game goes to
   * everyone on that list instead of the level-matched roster, so the level
   * question goes away — the list is the filter.
   */
  const lists = board.lists ?? [];
  const [listId, setListId] = useState<string | null>(null);
  const list = lists.find((l) => l.id === listId) ?? null;
  const [court, setCourt] = useState('');
  const [note, setNote] = useState('');
  const [visibility, setVisibility] = useState<Visibility>('club');
  const [myLevel, setMyLevel] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const dayLabel = days.find((d) => d.value === date)?.label.replace(/^(Today|Tomorrow), /, '') ?? '';
  const timeLabel = TIME_OPTIONS.find((t) => t.value === time)?.label ?? '';
  const level = anyLevel || list ? '' : ratingLabel(min, max, scale);
  const preview = `${dayLabel.split(',')[0]} ${timeLabel} ${gameKind(format, gender || null, list?.sport)} ${needsLabel(spots)}${level ? ` (${level})` : ''}`;

  async function submit() {
    if (!list && !anyLevel && min > max) return setError('The lowest level must be at or below the highest.');
    setBusy(true);
    setError(null);
    const r = await postJson<{ ok: boolean; notified: number; demo?: boolean; list?: string | null }>('/api/play/games', {
      club_id: board.club.id,
      date,
      time,
      duration,
      format,
      spots,
      gender: format === 'mixed' ? null : gender || null,
      partners: partners.map((p) => (p.personId ? { person_id: p.personId } : { guest_name: p.name })),
      rating_min: anyLevel ? null : min,
      rating_max: anyLevel ? null : max,
      include_unrated: anyLevel ? true : includeUnrated,
      list_id: list?.id ?? null,
      visibility,
      court,
      note,
      my_ntrp: my == null ? myLevel : undefined,
    });
    setBusy(false);
    if (r.error) return setError(r.error);
    onPosted(
      r.demo
        ? `Your game is posted. Demo: email not sent (would go to ${r.notified} ${r.notified === 1 ? 'person' : 'people'}).`
        : r.list && r.notified > 0
        ? `Your game is posted. We're emailing ${r.notified} ${r.notified === 1 ? 'person' : 'people'} on the ${r.list} list, and we'll email you when someone joins.`
        : r.notified > 0
        ? `Your game is posted. We're emailing ${r.notified} ${r.notified === 1 ? 'member' : 'members'} who might want to play, and we'll email you when someone joins.`
        : "Your game is posted on the club's board. We didn't find members to email at that level yet, so others can join from the board.",
    );
  }

  return (
    <section className="space-y-6 rounded-3xl border-2 border-emerald-200 bg-white p-5 sm:p-7">
      <h2 className="text-2xl font-bold">Post a game</h2>

      <Field label="Which day?">
        <select value={date} onChange={(e) => setDate(e.target.value)} className={selectCls}>
          {days.map((d) => (
            <option key={d.value} value={d.value}>
              {d.label}
            </option>
          ))}
        </select>
      </Field>

      <Field label="What time?">
        <select value={time} onChange={(e) => setTime(e.target.value)} className={selectCls}>
          {TIME_OPTIONS.map((t) => (
            <option key={t.value} value={t.value}>
              {t.label}
            </option>
          ))}
        </select>
      </Field>

      <Field label="How long?">
        <Choice options={DURATIONS.map((d) => ({ value: d as number, label: durationLabel(d) }))} value={duration} onChange={setDuration} />
      </Field>

      <Field label="What kind of game?">
        <Choice
          options={FORMATS.map((f) => ({ value: f, label: FORMAT_LABEL[f][0].toUpperCase() + FORMAT_LABEL[f].slice(1) }))}
          value={format}
          onChange={setFormat}
        />
      </Field>

      {format !== 'mixed' && (
        <Field label="Who can play?" hint="We only email members who fit.">
          <Choice
            options={[
              { value: '' as const, label: 'Anyone' },
              { value: 'male' as const, label: 'Men only' },
              { value: 'female' as const, label: 'Women only' },
            ]}
            value={gender}
            onChange={setGender}
          />
        </Field>
      )}

      <Field
        label="Who's already playing with you?"
        hint="Optional. Pick a member or type a guest's name. They won't get the email."
      >
        {partners.length > 0 && (
          <ul className="mb-3 flex flex-wrap gap-2">
            {partners.map((p, i) => (
              <li key={`${p.name}-${i}`} className="flex items-center gap-2 rounded-full bg-emerald-50 py-2 pl-4 pr-2 text-lg">
                {p.name}
                {!p.personId && <span className="text-base text-slate-500">(guest)</span>}
                <button
                  type="button"
                  onClick={() => setPartners(partners.filter((_, j) => j !== i))}
                  aria-label={`Remove ${p.name}`}
                  className="flex h-8 w-8 items-center justify-center rounded-full text-slate-500 hover:bg-emerald-100"
                >
                  ×
                </button>
              </li>
            ))}
          </ul>
        )}
        {partners.length < MAX_SPOTS - 1 && (
          <div className="flex gap-2">
            <input
              value={partnerText}
              onChange={(e) => setPartnerText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  addPartner();
                }
              }}
              list="cc-partner-names"
              maxLength={60}
              placeholder="Start typing a name"
              className={selectCls}
            />
            <datalist id="cc-partner-names">
              {members
                .filter((m) => !partners.some((p) => p.personId === m.id))
                .map((m) => (
                  <option key={m.id} value={m.name} />
                ))}
            </datalist>
            <button type="button" onClick={addPartner} className={`${secondaryBtn} shrink-0`}>
              Add
            </button>
          </div>
        )}
      </Field>

      <Field label={partners.length ? 'How many more players do you need?' : 'How many players do you need?'}>
        <Choice
          options={Array.from({ length: maxMore }, (_, i) => ({ value: i + 1, label: String(i + 1) }))}
          value={spots}
          onChange={setSpots}
        />
      </Field>

      {lists.length > 0 && (
        <Field label="Send it to a player list?" hint="Optional. Tick a list and we email everyone on it, any level.">
          <div className="space-y-2">
            {lists.map((l) => (
              <label key={l.id} className="flex min-h-[52px] cursor-pointer items-center gap-3">
                <input
                  type="checkbox"
                  checked={listId === l.id}
                  onChange={(e) => setListId(e.target.checked ? l.id : null)}
                  className="h-7 w-7 accent-emerald-700"
                />
                <span>
                  Email everyone on the <strong>{l.name}</strong> list ({l.count} {l.count === 1 ? 'person' : 'people'})
                </span>
              </label>
            ))}
          </div>
        </Field>
      )}

      {!list && (
      <Field label="What level?" hint="We only email members whose level fits. Anyone else can ask, and you decide.">
        <Choice
          options={[
            { value: 'any', label: 'Any level' },
            { value: 'range', label: 'Choose a range' },
          ]}
          value={anyLevel ? 'any' : 'range'}
          onChange={chooseLevelMode}
        />
        {!anyLevel && (
          <div className="mt-4 space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                <span className="mb-1 block text-base text-slate-600">From</span>
                <select value={min} onChange={(e) => setMin(Number(e.target.value))} className={selectCls}>
                  {levelChoices.map((o) => (
                    <option key={o.value} value={o.value}>{optionLine(o)}</option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className="mb-1 block text-base text-slate-600">To</span>
                <select value={max} onChange={(e) => setMax(Number(e.target.value))} className={selectCls}>
                  {levelChoices.map((o) => (
                    <option key={o.value} value={o.value}>{optionLine(o)}</option>
                  ))}
                </select>
              </label>
            </div>
            <label className="flex min-h-[52px] cursor-pointer items-center gap-3">
              <input
                type="checkbox"
                checked={includeUnrated}
                onChange={(e) => setIncludeUnrated(e.target.checked)}
                className="h-7 w-7 accent-emerald-700"
              />
              <span>Also invite members whose level we don&rsquo;t know</span>
            </label>
          </div>
        )}
      </Field>
      )}

      {my == null && (
        <Field label="And your own level?" hint="Optional. It helps us send you games that suit you.">
          <LevelPicker scale={scale} value={myLevel} onPick={setMyLevel} allowNotSure />
        </Field>
      )}

      <Field label="Who can find this game?" hint={visibilityHint(visibility, board.club.name, board.guestFeeCents)}>
        <Choice
          options={VISIBILITIES.map((v) => ({ value: v, label: visibilityChoice(v, board.club.name) }))}
          value={visibility}
          onChange={setVisibility}
        />
      </Field>

      <Field label="Court" hint="Leave blank if it's not decided yet.">
        <input value={court} onChange={(e) => setCourt(e.target.value)} maxLength={60} placeholder="Court to be decided" className={selectCls} />
      </Field>

      <Field label="Anything else? (optional)">
        <textarea
          value={note}
          onChange={(e) => setNote(e.target.value)}
          maxLength={500}
          rows={3}
          placeholder="For example: friendly game, bring a can of balls"
          className="w-full rounded-xl border-2 border-slate-300 bg-white px-4 py-3 text-lg focus:border-emerald-600 focus:outline-none"
        />
      </Field>

      <div className="rounded-2xl bg-slate-50 p-4">
        <p className="text-base text-slate-600">{visibility === 'public' ? 'People will see:' : 'Members will see:'}</p>
        <p className="mt-1 text-xl font-bold">{preview}</p>
      </div>

      {error && <Notice tone="bad">{error}</Notice>}

      <div className="flex flex-col gap-3 sm:flex-row">
        <button onClick={submit} disabled={busy} className={`${primaryBtn} flex-1`}>
          {busy ? 'Posting…' : 'Post the game'}
        </button>
        <button onClick={onCancel} disabled={busy} className={`${secondaryBtn} sm:w-40`}>
          Back
        </button>
      </div>
    </section>
  );
}

/* --------------------------------------------------------------- settings */

function Settings({ board, onSaved }: { board: Board; onSaved: (m: Msg) => void }) {
  const [busy, setBusy] = useState(false);
  const [phone, setPhone] = useState(board.me.phone ?? '');
  const [changingLevel, setChangingLevel] = useState(false);
  const clubRated = board.me.ntrpSource === 'club';
  const scale = board.levels;
  /*
   * A member with a real DUPR reads as that number and cannot change it here:
   * DUPR comes from results, not from a picker. Everyone else picks from the
   * club's own ladder, which is the usual case and the only one at a club that
   * has never heard of DUPR.
   */
  const person = { ntrp: board.me.ntrp, dupr_singles: board.me.duprSingles, dupr_doubles: board.me.duprDoubles };
  const duprRated = usesDupr(scale) && duprOf(person) != null;

  async function save(patch: Record<string, unknown>, text: string) {
    setBusy(true);
    const r = await postJson('/api/play/prefs', { club_id: board.club.id, ...patch });
    setBusy(false);
    onSaved(r.error ? { tone: 'bad', text: r.error } : { tone: 'good', text });
  }

  return (
    <section className="space-y-6 rounded-3xl border border-slate-200 bg-white p-5 sm:p-7">
      <h2 className="text-2xl font-bold">Your settings</h2>

      {/* One line, not a second picker: the level is asked for once, at the top of the page. */}
      <div>
        <p className="flex min-h-[44px] flex-wrap items-center gap-x-3 text-lg">
          <span>
            <span className="font-bold">Your level:</span> {personLevel(scale, person)}
          </span>
          {duprRated ? (
            <span className="text-base text-slate-600">from your DUPR rating.</span>
          ) : clubRated ? (
            <span className="text-base text-slate-600">set by the club. Ask {scale.staff} to change it.</span>
          ) : (
            board.me.ntrp != null && (
              <button
                type="button"
                onClick={() => setChangingLevel((v) => !v)}
                className="min-h-[44px] px-1 font-semibold text-emerald-800 underline"
              >
                {changingLevel ? 'close' : 'change'}
              </button>
            )
          )}
        </p>
        {changingLevel && !clubRated && !duprRated && (
          <div className="mt-2">
            <LevelPicker
              scale={scale}
              value={board.me.ntrp}
              busy={busy}
              onPick={(n) => {
                if (n == null) return;
                setChangingLevel(false);
                save({ ntrp: n }, `Saved. Your level is ${levelValue(scale, n)}.`);
              }}
            />
          </div>
        )}
      </div>

      <label className="flex min-h-[56px] cursor-pointer items-center justify-between gap-4">
        <span>
          <span className="block text-lg font-bold">Email me when a game needs players</span>
          <span className="block text-base text-slate-600">Only games at your level.</span>
        </span>
        <input
          type="checkbox"
          checked={board.me.notifyGames}
          disabled={busy}
          onChange={(e) =>
            save(
              { notify_games: e.target.checked },
              e.target.checked ? "Game emails are on." : "Game emails are off. You'll still hear about games you're in.",
            )
          }
          className="h-8 w-8 shrink-0 accent-emerald-700"
        />
      </label>

      <div className="space-y-3">
        <label className="flex min-h-[56px] cursor-pointer items-center justify-between gap-4">
          <span>
            <span className="block text-lg font-bold">Share my phone number with my group</span>
            <span className="block text-base text-slate-600">Only the people playing in a game with you see it.</span>
          </span>
          <input
            type="checkbox"
            checked={board.me.sharePhone}
            disabled={busy}
            onChange={(e) =>
              save(
                { share_phone: e.target.checked, phone },
                e.target.checked ? 'Your group will see your phone number.' : "Your phone number won't be shared.",
              )
            }
            className="h-8 w-8 shrink-0 accent-emerald-700"
          />
        </label>
        <div className="flex flex-col gap-3 sm:flex-row">
          <input
            type="tel"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="Your phone number"
            maxLength={30}
            className={selectCls}
          />
          <button onClick={() => save({ phone }, 'Phone number saved.')} disabled={busy} className={`${secondaryBtn} sm:w-40`}>
            Save
          </button>
        </div>
      </div>
    </section>
  );
}

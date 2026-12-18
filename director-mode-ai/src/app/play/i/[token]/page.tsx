import type { Metadata } from 'next';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import {
  clubRoster,
  gameGroup,
  gameGuestLinks,
  gameRequests,
  guestContacts,
  levelFits,
  linkByToken,
  loadClub,
  loadGame,
  releaseUnpaid,
} from '@/lib/partnerFinder/server';
import {
  clockLabel,
  courtLabel,
  durationLabel,
  editFormValues,
  firstName,
  gameKind,
  longDay,
  maxSpotsFor,
  ratingLabel,
} from '@/lib/partnerFinder/format';
import LinkClient from './LinkClient';

/**
 * The page behind every CourtConnect email button. No login: the token in
 * the URL names one game and one person.
 *
 * Opening it never changes anything. The "I'm in" tap is a button on this
 * page, because mail scanners follow links, and a scanner must not take a spot
 * on somebody's behalf. `?a=yes` / `?a=no` (the email's two buttons) only
 * point at the matching button on the page; they never act.
 */
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Racquets IRL', robots: { index: false, follow: false } };

function Shell({ title, body }: { title: string; body: string }) {
  return (
    <main className="min-h-screen bg-slate-50 px-5 py-12 text-slate-900">
      <div className="mx-auto max-w-xl">
        <h1 className="text-3xl font-bold">{title}</h1>
        <p className="mt-3 text-lg text-slate-600">{body}</p>
      </div>
    </main>
  );
}

export default async function GameLinkPage({
  params,
  searchParams,
}: {
  params: { token: string };
  searchParams?: { a?: string | string[] };
}) {
  const a = Array.isArray(searchParams?.a) ? searchParams?.a[0] : searchParams?.a;
  const emailAnswer = a === 'yes' || a === 'no' ? a : null;
  const db = getSupabaseAdmin();
  const link = await linkByToken(db, params.token);
  if (!link) return <Shell title="Link not recognized" body="This link may be mistyped. Open Racquets IRL in your club's app to see what's on." />;

  const [game, club] = await Promise.all([loadGame(db, link.game_id), loadClub(db, link.club_id)]);
  if (!game || !club) return <Shell title="Game not found" body="This game is no longer on the board." />;

  // A seat held for a guest fee that was never paid is given back first.
  await releaseUnpaid(db, { gameId: game.id });
  const roster = await clubRoster(db, club.id);
  const me = roster.find((r) => r.person_id === link.person_id) ?? null;
  if (!me) return <Shell title="Members only" body={`This game is for members of ${club.name}.`} />;

  const group = await gameGroup(db, game, roster);
  // posted_by is an account; compare people to people.
  const isPoster = roster.find((r) => r.user_id === game.posted_by)?.person_id === link.person_id;
  const imIn = group.some((m) => !m.isPoster && m.personId === link.person_id);
  const spotsLeft = Math.max(game.spots_needed - (group.length - 1), 0);

  // A full game still takes answers — they go in line (pf_claim_spot).
  const { data: waitRows } = await db
    .from('pf_game_players')
    .select('person_id, joined_at')
    .eq('game_id', game.id)
    .eq('status', 'wait')
    .order('joined_at');
  const waiting = (waitRows as { person_id: string }[] | null) ?? [];
  const myWaitPlace = waiting.findIndex((w) => w.person_id === link.person_id) + 1; // 0 = not waiting
  // Taken off by the host or the club (pf_member_removed_by_host.sql): no one-tap way back in.
  const { data: mySeat } = await db
    .from('pf_game_players')
    .select('removed_by_host')
    .eq('game_id', game.id)
    .eq('person_id', link.person_id)
    .eq('status', 'out')
    .maybeSingle();
  const removedByHost = !!(mySeat as { removed_by_host: boolean } | null)?.removed_by_host;
  const tz = club.timezone;
  const started = new Date(game.starts_at).getTime() <= Date.now();

  /*
   * Who the host can seat by hand. Anyone already in, in line, or the host
   * themselves is off the list; the level filter is the same one the emails
   * used, so the host is not offered somebody the game was never for. Only
   * ever built for the host — nobody else needs the club's roster.
   */
  const inGame = new Set(group.map((m) => m.personId));
  // A men's or women's game only offers the host people who fit it.
  const { data: genderRows } = isPoster && game.gender
    ? await db.from('cc_vault_players').select('id, gender').eq('club_id', club.id)
    : { data: [] };
  const genders = new Map(
    ((genderRows as { id: string; gender: string | null }[] | null) ?? []).map((r) => [r.id, (r.gender ?? '').toLowerCase()]),
  );
  const inLine = new Set(waiting.map((w) => w.person_id));
  /*
   * The line, for the host only, in tap order. Nobody is promoted on their own
   * (the whole line is emailed and the first tap takes it), but the host can
   * seat someone from it — they're the one who knows who called back.
   */
  const line = isPoster
    ? waiting.map((w) => ({ id: w.person_id, name: roster.find((r) => r.person_id === w.person_id)?.full_name || 'A member' }))
    : [];
  const addable = isPoster
    ? roster
        .filter((r) => !inGame.has(r.person_id) && !inLine.has(r.person_id))
        .filter((r) => levelFits(game, r.ntrp))
        .filter((r) => !game.gender || (genders.get(r.person_id) ?? '') === game.gender)
        .map((r) => ({ id: r.person_id, name: r.full_name || 'A member' }))
        .sort((a, b) => a.name.localeCompare(b.name))
    : [];

  /*
   * The poster's own outside friends (pf_guest_invites.sql) with what each has
   * said about THIS game. Only ever loaded for the poster: it is their list.
   */
  const [contacts, guestLinks] = isPoster
    ? await Promise.all([guestContacts(db, link.person_id), gameGuestLinks(db, game.id)])
    : [[], []];
  const answer = new Map(guestLinks.map((l) => [l.contact_id, l.status]));
  const friends = contacts.map((c) => ({ id: c.id, name: c.name, email: c.email, status: answer.get(c.id) ?? null }));
  const requests = isPoster ? await gameRequests(db, game, club, roster) : [];

  const level = ratingLabel(game.rating_min, game.rating_max, club.levels);
  const rows: [string, string][] = [
    ['When', `${longDay(game.starts_at, tz)}, ${clockLabel(game.starts_at, tz)}`],
    ['How long', durationLabel(game.duration_min)],
    ['Game', gameKind(game.format, game.gender, game.sport)],
    ...(level ? ([['Level', level]] as [string, string][]) : []),
    ['Court', game.court || 'To be decided'],
    ['Posted by', group[0]?.short || 'A member'],
  ];

  return (
    <LinkClient
      token={link.token}
      clubName={club.name}
      clubSlug={club.slug}
      myFirstName={firstName(me.full_name)}
      myName={me.full_name || firstName(me.full_name)}
      emailAnswer={emailAnswer}
      title={`${longDay(game.starts_at, tz).split(',')[0]} ${clockLabel(game.starts_at, tz)} ${gameKind(game.format, game.gender, game.sport)}`}
      rows={rows}
      shareFacts={[level ? `Level ${level}` : '', durationLabel(game.duration_min), courtLabel(game.court)].filter(Boolean)}
      note={game.note}
      status={started && game.status !== 'cancelled' ? 'past' : game.status}
      spotsLeft={spotsLeft}
      isPoster={isPoster}
      imIn={imIn}
      myWaitPlace={myWaitPlace}
      removedByHost={removedByHost}
      waitingCount={waiting.length}
      /*
       * Everyone invited sees WHO is playing — that is what turns "a game needs
       * players" into a reason to say yes. Phone numbers are the line that does
       * not move: they reach only the people actually in the game, and only
       * from members who chose to share them.
       */
      group={group.map((m) => ({
        name: m.short,
        note: m.isPoster ? 'posted the game' : m.paying ? 'spot held until they pay' : null,
        phone: isPoster || imIn ? m.phone : null,
        // Only the host gets seat ids — it is what their Remove button sends.
        seatId: isPoster ? m.seatId ?? null : null,
      }))}
      nudged={!!game.nudged_at}
      /* The host's "Edit game" form starts from what is posted now. */
      edit={
        isPoster
          ? { ...editFormValues(game, tz), seated: group.length - 1, maxSpots: maxSpotsFor(game.format) }
          : null
      }
      addable={addable}
      line={line}
      friends={friends}
      requests={requests}
      myLevel={me.ntrp}
      scale={club.levels}
    />
  );
}

/**
 * CourtConnect — reads and writes. (Partner Finder = CourtConnect: it was built
 * under that name, hence lib/partnerFinder and the pf_* tables.)
 *
 * Everything here takes the ADMIN client and does its own club check, because
 * almost every question it answers is about somebody else's row: who is in
 * this game, what is their level, may this person claim that spot. A session
 * client would read nothing back (pf_* tables only expose a few columns to
 * sessions) and quietly decide wrong.
 *
 * The race-sensitive writes are Postgres functions — see
 * supabase/migrations/partner_finder.sql. This file never counts spots and
 * then inserts.
 */
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { normalizeTimeZone } from '@/lib/captain/clubTime';
import { pickPrimaryClub, type Membership } from '@/lib/clubRoles';
import { clubLevelScale } from '@/lib/clubLevels';
import { levelFact, levelValue, type LevelScale } from '@/lib/levels';
import {
  FORMAT_LABEL,
  isFormat,
  ratingLabel,
  shortName,
  gameTitle,
  gameKind,
  clockLabel,
  longDay,
  durationLabel,
  type GameStatus,
  type Visibility,
} from './format';

export type Db = ReturnType<typeof getSupabaseAdmin>;

export type Game = {
  id: string;
  club_id: string;
  posted_by: string;
  starts_at: string;
  duration_min: number;
  format: string;
  spots_needed: number;
  rating_min: number | null;
  rating_max: number | null;
  include_unrated: boolean;
  court: string | null;
  note: string | null;
  /** 'male' / 'female' for a men's or women's game; null = anyone. */
  gender: string | null;
  /** 'pickleball' when posted to a pickleball list; null = the club's usual game. */
  sport: string | null;
  /** The player list this game was emailed to, if any (pf_lists). */
  list_id: string | null;
  status: GameStatus;
  notified_count: number;
  filled_at: string | null;
  cancelled_at: string | null;
  reminder_sent_at: string | null;
  /** The host's one re-send to everyone who never answered (pf_host_remove.sql). */
  nudged_at: string | null;
  /** Who can find it: 'private' | 'club' | 'public' (pf_public_games.sql). */
  visibility: Visibility;
  created_at: string;
};

/**
 * A club, with the scale its members read levels on. `levels` rides along on
 * the club because everything that shows a level already has one — the board,
 * the emails, the emailed-link page, the director's table — and threading a
 * scale through each of them separately is how one of them gets forgotten and
 * shows a pickleball club an NTRP decimal.
 */
export type Club = {
  id: string;
  name: string;
  slug: string;
  timezone: string;
  owner_id: string;
  sports: string[];
  levels: LevelScale;
  /**
   * Where a member's reply should land. The club's own address when it has set
   * one, otherwise null — and never a made-up noreply, because a message no
   * human can answer is both rude and a filtering signal.
   */
  contactEmail: string | null;
};

export type RosterRow = {
  /**
   * WHO THIS IS. The PlayerVault row id — the person, not their login.
   *
   * CourtConnect used to key on the account, which meant a club member with no
   * account did not exist to it, and two people sharing an inbox could not
   * both exist (courtconnect_reads_people.sql). Everything CourtConnect
   * remembers about somebody hangs off this.
   */
  person_id: string;
  /** Their account, when they have one. Most club members never will. */
  user_id: string | null;
  email: string | null;
  full_name: string | null;
  role: string;
  ntrp: number | null;
  /** 'club' = the club's PlayerVault rating; 'self' = what they told us. */
  ntrp_source: 'club' | 'self' | 'director' | 'usta' | null;
  notify_games: boolean;
  share_phone: boolean;
  phone: string | null;
  stop_token: string | null;
  /** Pickleball's own rating, where a member has one. Shown, never matched on. */
  dupr_singles: number | null;
  dupr_doubles: number | null;
};

export const GAME_COLS =
  'id, club_id, posted_by, starts_at, duration_min, format, spots_needed, rating_min, rating_max, include_unrated, court, note, gender, sport, list_id, status, notified_count, filled_at, cancelled_at, reminder_sent_at, nudged_at, visibility, created_at';

const num = (v: unknown) => (v == null ? null : Number(v));

function toGame(row: Record<string, unknown>): Game {
  return {
    ...(row as unknown as Game),
    rating_min: num(row.rating_min),
    rating_max: num(row.rating_max),
    spots_needed: Number(row.spots_needed),
    // Before pf_public_games.sql every game was on the club board.
    visibility: (row.visibility as Visibility | undefined) ?? 'club',
  };
}

export async function loadClub(db: Db, clubId: string): Promise<Club | null> {
  const { data } = await db
    .from('cc_clubs')
    .select('id, name, slug, timezone, owner_id, sports, email')
    .eq('id', clubId)
    .maybeSingle();
  if (!data) return null;
  const row = data as Omit<Club, 'levels' | 'contactEmail'> & { email: string | null };
  const { email, ...c } = row;
  const sports = c.sports ?? ['tennis'];
  return {
    ...c,
    contactEmail: email?.trim() ? email.trim() : null,
    sports,
    timezone: normalizeTimeZone(c.timezone),
    levels: await clubLevelScale(db, { id: c.id, sports }),
  };
}

export async function loadGame(db: Db, gameId: string): Promise<Game | null> {
  const { data } = await db.from('pf_games').select(GAME_COLS).eq('id', gameId).maybeSingle();
  return data ? toGame(data as Record<string, unknown>) : null;
}

/**
 * The club a signed-in person plays at.
 *
 * A requested club is honoured only if they are a playing member there; else
 * the same primary-club rule /member uses, so the board and the clubhouse
 * never disagree about which club they are looking at. The maintenance crew is
 * not a playing member.
 */
export async function resolvePlayingClub(
  db: Db,
  userId: string,
  requestedClubId?: string | null,
): Promise<{ club: Club; role: string } | null> {
  const { data } = await db
    .from('cc_club_members')
    .select('club_id, role, created_at')
    .eq('user_id', userId)
    .neq('role', 'maintenance');
  const rows = (data as Membership[] | null) ?? [];
  if (!rows.length) return null;

  const pick =
    (requestedClubId && rows.find((r) => r.club_id === requestedClubId)?.club_id) ||
    pickPrimaryClub(rows, null);
  if (!pick) return null;
  const club = await loadClub(db, pick);
  if (!club) return null;
  return { club, role: rows.find((r) => r.club_id === pick)?.role || 'member' };
}

export async function clubRoster(
  db: Db,
  clubId: string,
  userId?: string,
  personId?: string,
): Promise<RosterRow[]> {
  const { data, error } = await db.rpc('pf_member_roster', {
    p_club: clubId,
    p_user: userId ?? null,
    p_person: personId ?? null,
  });
  if (error) throw new Error(`pf_member_roster: ${error.message}`);
  return ((data as RosterRow[] | null) ?? []).map((r) => ({
    ...r,
    ntrp: num(r.ntrp),
    dupr_singles: num(r.dupr_singles),
    dupr_doubles: num(r.dupr_doubles),
  }));
}

export async function memberRow(db: Db, clubId: string, userId: string): Promise<RosterRow | null> {
  return (await clubRoster(db, clubId, userId))[0] ?? null;
}

/** The same row, found by the person rather than by a session. */
export async function personRow(db: Db, clubId: string, personId: string): Promise<RosterRow | null> {
  return (await clubRoster(db, clubId, undefined, personId))[0] ?? null;
}

/** Does this level fit the game? Unrated fits only when the poster allowed it. */
export function levelFits(
  g: Pick<Game, 'rating_min' | 'rating_max' | 'include_unrated'>,
  ntrp: number | null,
): boolean {
  if (g.rating_min == null && g.rating_max == null) return true;
  if (ntrp == null) return g.include_unrated;
  return ntrp >= (g.rating_min ?? 1) && ntrp <= (g.rating_max ?? 7);
}

/** Does this person fit a men's or women's game? Unknown gender fits only an open one. */
export function genderFits(g: Pick<Game, 'gender'>, gender: string | null | undefined): boolean {
  if (!g.gender) return true;
  return (gender || '').toLowerCase() === g.gender;
}

/** A person's gender as PlayerVault has it. */
export async function personGender(db: Db, personId: string | null): Promise<string | null> {
  if (!personId) return null;
  const { data } = await db.from('cc_vault_players').select('gender').eq('id', personId).maybeSingle();
  const g = (data as { gender: string | null } | null)?.gender;
  return g ? g.toLowerCase() : null;
}

/**
 * Save the level a member told us.
 *
 * Written to master_players — the person, not this tool — so every part of
 * ClubMode sees the same number. A club that has already rated the member in
 * PlayerVault keeps its rating; a self-rating never overwrites the club's word.
 */
export async function saveSelfRating(
  db: Db,
  opts: { clubId: string; personId: string; email: string | null; fullName: string | null; ntrp: number },
): Promise<{ saved: boolean; reason?: 'club_rated' | 'no_email' }> {
  const current = await personRow(db, opts.clubId, opts.personId);
  if (current?.ntrp_source === 'club') return { saved: false, reason: 'club_rated' };
  const email = (opts.email || '').trim().toLowerCase();
  if (!email) return { saved: false, reason: 'no_email' };

  const patch = { ntrp: opts.ntrp, ntrp_source: 'self', ntrp_updated_at: new Date().toISOString() };
  const { data: updated } = await db
    .from('master_players')
    .update(patch)
    .eq('email_normalized', email)
    .select('id');
  if (!updated || updated.length === 0) {
    await db.from('master_players').insert({
      email,
      full_name: opts.fullName || email.split('@')[0],
      primary_club_id: opts.clubId,
      ...patch,
    });
  }
  return { saved: true };
}

export async function ensurePrefs(db: Db, clubId: string, personId: string) {
  await db
    .from('pf_member_prefs')
    .upsert({ club_id: clubId, person_id: personId }, { onConflict: 'club_id,person_id', ignoreDuplicates: true });
  const { data } = await db
    .from('pf_member_prefs')
    .select('notify_games, share_phone, phone, stop_token')
    .eq('club_id', clubId)
    .eq('person_id', personId)
    .single();
  return data as { notify_games: boolean; share_phone: boolean; phone: string | null; stop_token: string };
}

/** One secret link per (game, person), created on first need. */
export async function ensureLinks(
  db: Db,
  game: Pick<Game, 'id' | 'club_id'>,
  personIds: string[],
): Promise<Map<string, string>> {
  const ids = [...new Set(personIds)];
  if (!ids.length) return new Map();
  await db.from('pf_links').upsert(
    ids.map((person_id) => ({ game_id: game.id, club_id: game.club_id, person_id })),
    { onConflict: 'game_id,person_id', ignoreDuplicates: true },
  );
  const { data } = await db
    .from('pf_links')
    .select('person_id, token')
    .eq('game_id', game.id)
    .in('person_id', ids);
  return new Map(((data as { person_id: string; token: string }[] | null) ?? []).map((l) => [l.person_id, l.token]));
}

export async function linkByToken(db: Db, token: string) {
  if (!/^[a-f0-9]{32,64}$/.test(token || '')) return null;
  const { data } = await db
    .from('pf_links')
    .select('token, game_id, club_id, person_id')
    .eq('token', token)
    .maybeSingle();
  return (data as { token: string; game_id: string; club_id: string; person_id: string } | null) ?? null;
}

export type GroupMember = {
  personId: string;
  name: string;
  short: string;
  email: string | null;
  /** Only when they chose to share it. */
  phone: string | null;
  isPoster: boolean;
  /**
   * Seated by the host and not a member of anything — `personId` is the seat,
   * not a person. No email, no token link, no PlayerVault row, ever.
   */
  isGuest: boolean;
  /**
   * A friend the poster invited from outside the club (pf_guest_invites.sql)
   * has their own link, /play/g/[token], and an email on the poster's list.
   * Null for a guest the host just typed in by name.
   */
  guestToken?: string | null;
  /** The pf_game_players row, for the host's Remove. Null for the poster, who has no seat. */
  seatId?: string | null;
  /**
   * A non-member holding a spot on a public game while they pay the guest fee.
   * The seat counts (nobody else can take it) but the group isn't told about
   * them until the money lands.
   */
  paying?: boolean;
};

/** The poster plus everyone currently in, poster first. */
export async function gameGroup(db: Db, game: Game, roster?: RosterRow[]): Promise<GroupMember[]> {
  const { data } = await db
    .from('pf_game_players')
    .select('id, person_id, guest_name, guest_contact_id, payment_status, joined_at')
    .eq('game_id', game.id)
    .eq('status', 'in')
    .order('joined_at');
  const rows =
    (data as { id: string; person_id: string | null; guest_name: string | null; guest_contact_id: string | null; payment_status: string | null }[] | null) ?? [];
  // Invited friends: their seat leads back to their link and the poster's contact.
  const invitedSeats = rows.filter((r) => !r.person_id && r.guest_contact_id).map((r) => r.id);
  const { data: glinks } = invitedSeats.length
    ? await db.from('pf_guest_links').select('seat_id, token, pf_guest_contacts(email)').in('seat_id', invitedSeats)
    : { data: [] };
  const guestBySeat = new Map(
    ((glinks as unknown as { seat_id: string; token: string; pf_guest_contacts: { email: string } | null }[] | null) ?? []).map(
      (l) => [l.seat_id, { token: l.token, email: l.pf_guest_contacts?.email ?? null }],
    ),
  );
  const people = roster ?? (await clubRoster(db, game.club_id));
  const byId = new Map(people.map((r) => [r.person_id, r]));
  // posted_by is an ACCOUNT — a game is always posted by someone signed in —
  // so it has to be translated to that person before it can index this map.
  const posterPersonId = people.find((r) => r.user_id === game.posted_by)?.person_id ?? game.posted_by;
  const poster = byId.get(posterPersonId);

  const members: GroupMember[] = [
    {
      personId: posterPersonId,
      name: poster?.full_name || 'A member',
      short: shortName(poster?.full_name),
      email: poster?.email ?? null,
      phone: poster?.share_phone && poster.phone ? poster.phone : null,
      isPoster: true,
      isGuest: false,
    },
  ];

  for (const row of rows) {
    /*
     * A guest the host seated has no person anywhere — that is the point, they
     * are not a member (pf_host_add.sql). They belong in the line-up so the
     * group knows who is coming, but they are keyed by the seat rather than by
     * a person, have no email, and must never be handed a token link.
     */
    if (!row.person_id) {
      members.push({
        personId: row.id,
        name: row.guest_name || 'Guest',
        short: row.guest_name || 'Guest',
        email: guestBySeat.get(row.id)?.email ?? null,
        phone: null,
        isPoster: false,
        isGuest: true,
        guestToken: guestBySeat.get(row.id)?.token ?? null,
        seatId: row.id,
        paying: row.payment_status === 'pending',
      });
      continue;
    }
    const r = byId.get(row.person_id);
    members.push({
      personId: row.person_id,
      name: r?.full_name || 'A member',
      short: shortName(r?.full_name),
      email: r?.email ?? null,
      phone: r?.share_phone && r.phone ? r.phone : null,
      isPoster: false,
      isGuest: false,
      seatId: row.id,
    });
  }
  return members;
}

/* ------------------------------------------------------------------ board */

export type BoardGame = {
  id: string;
  title: string;
  day: string;
  clock: string;
  format: string;
  formatLabel: string;
  duration: string;
  spotsNeeded: number;
  spotsLeft: number;
  /** The level as a member says it: "3.0–3.5" or "Intermediate". "" = any level. */
  rating: string;
  /** The same thing as a fact on a card: "Level 3.0–3.5", or just "Intermediate". */
  ratingFact: string;
  includeUnrated: boolean;
  court: string | null;
  note: string | null;
  status: GameStatus;
  poster: string;
  isMine: boolean;
  imIn: boolean;
  /** Names of who is in — only for the poster and the players themselves. */
  players: string[];
  /** 'male' / 'female' for a men's or women's game; null = anyone. */
  gender: string | null;
  /**
   * Who answered the invitation — only on the poster's own games. The poster
   * asked to see it on the board, not just in the "someone joined" emails.
   */
  answers: { no: string[]; waiting: string[]; noReply: string[]; emailed: number } | null;
  fitsMe: boolean;
  /** The level is fine but the game is for the other gender. */
  wrongGender: boolean;
  visibility: Visibility;
  /** Where my request to join stands, when my level is outside the range. */
  myRequest: 'asked' | 'refused' | null;
  /** On the poster's own games: how many people are waiting for an answer. */
  requests: number;
};

export type Board = {
  club: { id: string; name: string; slug: string; timezone: string };
  /** What this club calls a level, and the tiers if it plays by name. */
  levels: LevelScale;
  me: {
    id: string;
    name: string | null;
    /** The number everything matches on. */
    ntrp: number | null;
    ntrpSource: RosterRow['ntrp_source'];
    /** Pickleball's rating, where they have one — what the board SHOWS instead. */
    duprSingles: number | null;
    duprDoubles: number | null;
    notifyGames: boolean;
    sharePhone: boolean;
    phone: string | null;
  };
  open: BoardGame[];
  mine: BoardGame[];
  joined: BoardGame[];
  postsLeftToday: number;
  /** The club's player lists a poster can send a game to ("Pickleball Players"). */
  lists: PlayerList[];
  /** What a non-member pays to join a public game here, in cents. 0 = no fee. */
  guestFeeCents: number;
};

/**
 * The club's guest fee for public games, and whether it can actually be taken:
 * a fee is only charged through the club's own connected Square.
 */
export async function clubGuestFee(db: Db, clubId: string): Promise<{ feeCents: number; cardReady: boolean }> {
  const { data } = await db
    .from('club_payments')
    .select('game_guest_fee_cents, provider, provider_status')
    .eq('club_id', clubId)
    .maybeSingle();
  const row = data as { game_guest_fee_cents: number | null; provider: string; provider_status: string } | null;
  return {
    feeCents: Math.max(Number(row?.game_guest_fee_cents ?? 0) || 0, 0),
    cardReady: row?.provider === 'square' && row?.provider_status === 'connected',
  };
}

/**
 * Give back held seats whose time to pay ran out (pf_release_unpaid). Runs
 * before anything counts spots; a failure here must never break a page.
 */
export async function releaseUnpaid(db: Db, opts: { gameId?: string; clubId?: string }): Promise<void> {
  try {
    await db.rpc('pf_release_unpaid', { p_game: opts.gameId ?? null, p_club: opts.clubId ?? null });
  } catch {
    /* best effort */
  }
}

export type GameRequest = {
  seatId: string;
  name: string;
  /** What they told us their level is. */
  level: string;
  isMember: boolean;
};

/** Who is asking to join this game, oldest first. Only ever loaded for the host. */
export async function gameRequests(db: Db, game: Game, club: Club, roster?: RosterRow[]): Promise<GameRequest[]> {
  const { data } = await db
    .from('pf_game_players')
    .select('id, person_id, guest_name, self_level, joined_at')
    .eq('game_id', game.id)
    .eq('status', 'asked')
    .order('joined_at');
  const rows = (data as { id: string; person_id: string | null; guest_name: string | null; self_level: number | null }[] | null) ?? [];
  if (!rows.length) return [];
  const people = roster ?? (await clubRoster(db, club.id));
  return rows.map((r) => {
    const member = r.person_id ? people.find((p) => p.person_id === r.person_id) : null;
    const lvl = r.self_level ?? member?.ntrp ?? null;
    return {
      seatId: r.id,
      name: r.person_id ? member?.full_name || 'A member' : r.guest_name || 'A guest',
      level: lvl == null ? 'Level not given' : levelValue(club.levels, lvl),
      isMember: !!r.person_id,
    };
  });
}

export type PlayerList = { id: string; name: string; sport: string | null; count: number };

/** A club's player lists with how many people are on each, biggest first. */
export async function clubLists(db: Db, clubId: string): Promise<PlayerList[]> {
  const { data } = await db.from('pf_lists').select('id, name, sport, pf_list_members(count)').eq('club_id', clubId);
  return ((data as { id: string; name: string; sport: string | null; pf_list_members: { count: number }[] }[] | null) ?? [])
    .map((l) => ({ id: l.id, name: l.name, sport: l.sport, count: l.pf_list_members?.[0]?.count ?? 0 }))
    .filter((l) => l.count > 0)
    .sort((a, b) => b.count - a.count);
}

export async function loadBoard(db: Db, club: Club, userId: string, dailyLimit: number): Promise<Board> {
  const nowIso = new Date().toISOString();
  const tz = club.timezone;

  /*
   * The signed-in viewer, as a PERSON. Everything CourtConnect stores about
   * them — their preferences, the games they are in — now hangs off the
   * PlayerVault row rather than the login, so the session has to be resolved
   * to one before anything else is read.
   */
  // Seats held for a guest fee that never came are given back before counting.
  await releaseUnpaid(db, { clubId: club.id });
  const me = await memberRow(db, club.id, userId);
  const myPersonId = me?.person_id ?? null;
  const myGender = await personGender(db, myPersonId);

  const [roster, prefs, { data: openRows }, { data: mineRows }, { data: inRows }, { count: recent }] =
    await Promise.all([
      clubRoster(db, club.id),
      myPersonId
        ? ensurePrefs(db, club.id, myPersonId)
        : Promise.resolve({ notify_games: true, share_phone: false, phone: null, stop_token: '' }),
      db
        .from('pf_games')
        .select(GAME_COLS)
        .eq('club_id', club.id)
        .eq('status', 'open')
        .gt('starts_at', nowIso)
        .order('starts_at')
        .limit(60),
      db
        .from('pf_games')
        .select(GAME_COLS)
        .eq('club_id', club.id)
        .eq('posted_by', userId)
        .in('status', ['open', 'full'])
        .gt('starts_at', nowIso)
        .order('starts_at'),
      myPersonId
        ? db
            .from('pf_game_players')
            .select('game_id, status')
            .eq('club_id', club.id)
            .eq('person_id', myPersonId)
            .in('status', ['in', 'asked', 'refused'])
        : Promise.resolve({ data: [] as { game_id: string; status: string }[] }),
      db
        .from('pf_games')
        .select('id', { count: 'exact', head: true })
        .eq('club_id', club.id)
        .eq('posted_by', userId)
        .gt('created_at', new Date(Date.now() - 864e5).toISOString()),
    ]);

  const myRows = (inRows as { game_id: string; status: string }[] | null) ?? [];
  const inIds = myRows.filter((r) => r.status === 'in').map((r) => r.game_id);
  const myRequests = new Map(
    myRows.filter((r) => r.status === 'asked' || r.status === 'refused').map((r) => [r.game_id, r.status as 'asked' | 'refused']),
  );
  /*
   * A private game is only on the board for the people it was sent to: the
   * members we emailed have a link for it (pf_links). Everyone else at the club
   * never sees it.
   */
  const { data: invitedRows } = myPersonId
    ? await db.from('pf_links').select('game_id').eq('club_id', club.id).eq('person_id', myPersonId)
    : { data: [] };
  const invited = new Set(((invitedRows as { game_id: string }[] | null) ?? []).map((r) => r.game_id));
  const { data: joinedRows } = inIds.length
    ? await db
        .from('pf_games')
        .select(GAME_COLS)
        .in('id', inIds)
        .in('status', ['open', 'full'])
        .gt('starts_at', nowIso)
        .order('starts_at')
    : { data: [] };

  const byIdEarly = new Map(roster.map((r) => [r.person_id, r]));
  const all = new Map<string, Game>();
  for (const r of [...(openRows ?? []), ...(mineRows ?? []), ...(joinedRows ?? [])] as Record<string, unknown>[]) {
    const g = toGame(r);
    all.set(g.id, g);
  }

  const { data: playerRows } = all.size
    ? await db
        .from('pf_game_players')
        .select('game_id, person_id, guest_name, joined_at')
        .in('game_id', [...all.keys()])
        .eq('status', 'in')
        .order('joined_at')
    : { data: [] };
  /*
   * A seat is a person or a named guest (pf_host_add). Guests have no person
   * id, so they are counted and named from the seat itself — before this a
   * guest the poster brought read as "A member".
   */
  const playersByGame = new Map<string, string[]>();
  const seatNames = new Map<string, string[]>();
  for (const p of (playerRows as { game_id: string; person_id: string | null; guest_name: string | null }[] | null) ?? []) {
    if (p.person_id) playersByGame.set(p.game_id, [...(playersByGame.get(p.game_id) ?? []), p.person_id]);
    seatNames.set(p.game_id, [
      ...(seatNames.get(p.game_id) ?? []),
      p.person_id ? shortName(byIdEarly.get(p.person_id)?.full_name) : p.guest_name || 'Guest',
    ]);
  }

  const myNtrp = me?.ntrp ?? null;

  // Answers for the poster's own games: no, in line, and emailed-but-silent.
  const mineIds = [...all.values()].filter((g) => g.posted_by === userId).map((g) => g.id);
  const asking = new Map<string, number>();
  const answersBy = new Map<string, { no: string[]; waiting: string[]; noReply: string[]; emailed: number }>();
  if (mineIds.length) {
    const [{ data: ans }, { data: links }] = await Promise.all([
      db.from('pf_game_players').select('game_id, person_id, status, joined_at').in('game_id', mineIds).order('joined_at'),
      db.from('pf_links').select('game_id, person_id').in('game_id', mineIds).not('emailed_at', 'is', null),
    ]);
    const heard = new Map<string, Set<string>>();
    for (const id of mineIds) answersBy.set(id, { no: [], waiting: [], noReply: [], emailed: 0 });
    for (const a of (ans as { game_id: string; person_id: string | null; status: string }[] | null) ?? []) {
      if (!a.person_id) continue;
      heard.set(a.game_id, (heard.get(a.game_id) ?? new Set<string>()).add(a.person_id));
      const name = shortName(byIdEarly.get(a.person_id)?.full_name);
      if (a.status === 'no') answersBy.get(a.game_id)!.no.push(name);
      if (a.status === 'wait') answersBy.get(a.game_id)!.waiting.push(name);
    }
    const { data: asks } = await db.from('pf_game_players').select('game_id').in('game_id', mineIds).eq('status', 'asked');
    for (const a of (asks as { game_id: string }[] | null) ?? []) asking.set(a.game_id, (asking.get(a.game_id) ?? 0) + 1);
    for (const l of (links as { game_id: string; person_id: string }[] | null) ?? []) {
      const row = answersBy.get(l.game_id)!;
      row.emailed += 1;
      if (!heard.get(l.game_id)?.has(l.person_id)) row.noReply.push(shortName(byIdEarly.get(l.person_id)?.full_name));
    }
  }

  const view = (g: Game): BoardGame => {
    const ids = playersByGame.get(g.id) ?? [];
    const seats = seatNames.get(g.id) ?? [];
    const isMine = g.posted_by === userId;
    const imIn = !!myPersonId && ids.includes(myPersonId);
    return {
      id: g.id,
      title: gameTitle(g, tz),
      day: longDay(g.starts_at, tz),
      clock: clockLabel(g.starts_at, tz),
      format: g.format,
      formatLabel: gameKind(g.format, g.gender, g.sport),
      duration: durationLabel(g.duration_min),
      spotsNeeded: g.spots_needed,
      spotsLeft: Math.max(g.spots_needed - seats.length, 0),
      rating: ratingLabel(g.rating_min, g.rating_max, club.levels),
      ratingFact: levelFact(club.levels, g.rating_min, g.rating_max),
      includeUnrated: g.include_unrated,
      court: g.court,
      note: g.note,
      status: g.status,
      poster: shortName(roster.find((r) => r.user_id === g.posted_by)?.full_name),
      isMine,
      imIn,
      players: isMine || imIn ? seats : [],
      gender: g.gender,
      answers: isMine ? answersBy.get(g.id) ?? null : null,
      fitsMe: levelFits(g, myNtrp) && genderFits(g, myGender),
      wrongGender: !genderFits(g, myGender),
      visibility: g.visibility,
      myRequest: myRequests.get(g.id) ?? null,
      requests: isMine ? asking.get(g.id) ?? 0 : 0,
    };
  };

  const games = [...all.values()];
  return {
    club: { id: club.id, name: club.name, slug: club.slug, timezone: tz },
    levels: club.levels,
    me: {
      id: userId,
      name: me?.full_name ?? null,
      ntrp: myNtrp,
      ntrpSource: me?.ntrp_source ?? null,
      duprSingles: me?.dupr_singles ?? null,
      duprDoubles: me?.dupr_doubles ?? null,
      notifyGames: prefs?.notify_games ?? true,
      sharePhone: prefs?.share_phone ?? false,
      phone: prefs?.phone ?? null,
    },
    open: games
      // Seats are people and posted_by is an account: compare each to its own kind.
      .filter((g) => g.status === 'open' && g.posted_by !== userId && !(myPersonId && (playersByGame.get(g.id) ?? []).includes(myPersonId)))
      .filter((g) => g.visibility !== 'private' || invited.has(g.id))
      .sort((a, b) => a.starts_at.localeCompare(b.starts_at))
      .map(view),
    mine: games
      .filter((g) => g.posted_by === userId)
      .sort((a, b) => a.starts_at.localeCompare(b.starts_at))
      .map(view),
    joined: games
      .filter((g) => inIds.includes(g.id))
      .sort((a, b) => a.starts_at.localeCompare(b.starts_at))
      .map(view),
    postsLeftToday: Math.max(dailyLimit - (recent ?? 0), 0),
    lists: await clubLists(db, club.id),
    guestFeeCents: (await clubGuestFee(db, club.id)).feeCents,
  };
}

/**
 * What a signed-out visitor to the club site may see: when, what, how many,
 * what level. No names, no note, no court.
 */
export async function publicOpenGames(db: Db, clubId: string, scope: 'members' | 'public' = 'members') {
  await releaseUnpaid(db, { clubId });
  /*
   * 'members' is the clubhouse's "games looking for players": the club board's
   * games, never a private one. 'public' is a page anyone can open: only games
   * the host made public.
   */
  let q = db
    .from('pf_games')
    .select('id, starts_at, format, spots_needed, rating_min, rating_max, gender, sport')
    .eq('club_id', clubId)
    .eq('status', 'open')
    .gt('starts_at', new Date().toISOString());
  q = scope === 'public' ? q.eq('visibility', 'public') : q.in('visibility', ['club', 'public']);
  const { data } = await q.order('starts_at').limit(20);
  const games =
    (data as {
      id: string;
      starts_at: string;
      format: string;
      spots_needed: number;
      rating_min: number | null;
      rating_max: number | null;
      gender: string | null;
      sport: string | null;
    }[] | null) ?? [];
  if (!games.length) return [];
  const { data: players } = await db
    .from('pf_game_players')
    .select('game_id')
    .in('game_id', games.map((g) => g.id))
    .eq('status', 'in');
  const taken = new Map<string, number>();
  for (const p of (players as { game_id: string }[] | null) ?? []) taken.set(p.game_id, (taken.get(p.game_id) ?? 0) + 1);
  return games.map((g) => ({ ...g, spots_left: Math.max(Number(g.spots_needed) - (taken.get(g.id) ?? 0), 0) }));
}

/* ------------------------------------------------ the poster's outside friends */

export type GuestContact = { id: string; name: string; email: string };
export type GuestLink = {
  token: string;
  game_id: string;
  club_id: string;
  contact_id: string;
  /** 'left' = they dropped out; 'removed' = the host took them off (pf_guest_removed_by_host.sql). */
  status: 'invited' | 'in' | 'no' | 'left' | 'removed' | 'asked' | 'refused';
  emailed_at: string | null;
  name: string;
  email: string;
  owner_person_id: string;
};

/** A poster's own list. Nobody else's page ever loads it. */
export async function guestContacts(db: Db, ownerPersonId: string): Promise<GuestContact[]> {
  const { data } = await db
    .from('pf_guest_contacts')
    .select('id, name, email')
    .eq('owner_person_id', ownerPersonId)
    .order('name');
  return (data as GuestContact[] | null) ?? [];
}

/** Who the poster has invited to this game, and what each said. */
export async function gameGuestLinks(db: Db, gameId: string): Promise<GuestLink[]> {
  const { data } = await db
    .from('pf_guest_links')
    .select('token, game_id, club_id, contact_id, status, emailed_at, pf_guest_contacts(name, email, owner_person_id)')
    .eq('game_id', gameId)
    .order('created_at');
  return flattenGuestLinks(data);
}

export async function guestLinkByToken(db: Db, token: string): Promise<GuestLink | null> {
  if (!/^[a-f0-9]{32,64}$/.test(token || '')) return null;
  const { data } = await db
    .from('pf_guest_links')
    .select('token, game_id, club_id, contact_id, status, emailed_at, pf_guest_contacts(name, email, owner_person_id)')
    .eq('token', token);
  return flattenGuestLinks(data)[0] ?? null;
}

function flattenGuestLinks(data: unknown): GuestLink[] {
  type Row = Omit<GuestLink, 'name' | 'email' | 'owner_person_id'> & {
    pf_guest_contacts: { name: string; email: string; owner_person_id: string } | null;
  };
  return ((data as Row[] | null) ?? [])
    .filter((r) => r.pf_guest_contacts)
    .map(({ pf_guest_contacts: c, ...r }) => ({ ...r, name: c!.name, email: c!.email, owner_person_id: c!.owner_person_id }));
}

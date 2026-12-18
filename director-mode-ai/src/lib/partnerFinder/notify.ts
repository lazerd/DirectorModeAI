/**
 * CourtConnect — who hears about what.
 *
 *   post        → matching members get "a game needs players"
 *   join        → the poster hears; when that fills it, everyone gets the group
 *   leave       → the poster hears the game is open again
 *   cancel      → the players hear it is off
 *   morning-of  → the group gets a reminder (cron)
 *
 * Email only. deliver() is the one place a message leaves the building, so
 * texting — blocked today on A2P 10DLC registration — plugs in there, using
 * the `sms` line every message already carries.
 *
 * Sends are billed to the club owner, the same pool every other club email
 * draws from, and go through sendBilledEmails, which skips anyone who has
 * unsubscribed from all email and appends the unsubscribe footer.
 */
import { sendBilledEmails, CreditLimitError } from '@/lib/email';
import { MAX_RECIPIENTS, shortName, clubDate, sharedInboxes, inbox, gameChanges, type GameEdit } from './format';
import {
  clubRoster,
  ensureLinks,
  gameGroup,
  loadClub,
  loadGame,
  memberRow,
  gameRequests,
  GAME_COLS,
  type Club,
  type Db,
  type Game,
  gameGuestLinks,
  guestLinkByToken,
  type RosterRow,
} from './server';
import {
  addressedTo,
  championReferralEmail,
  gameCancelledEmail,
  gameChangedEmail,
  gameFullEmail,
  guestInviteEmail,
  guestUrl,
  hostMessageEmail,
  linkUrl,
  inviteEmail,
  reminderEmail,
  removedByHostEmail,
  someoneJoinedEmail,
  spotOpenedEmail,
  waitlistSpotEmail,
  requestToHostEmail,
  guestNewsEmail,
  type GuestNews,
  type GameMessage,
} from './emails';

/**
 * Every builder links to the member page (/play/i/). An outside friend has no
 * member page, so their copy is pointed at /play/g/ instead.
 */
function forGuest(m: GameMessage, token: string): GameMessage {
  return { ...m, html: m.html.split(linkUrl(token)).join(guestUrl(token)) };
}

async function deliver(club: Club, messages: GameMessage[], replyTo?: string | null): Promise<number> {
  const real = messages.filter((m) => !!m.to);
  if (!real.length) return 0;
  try {
    /*
     * In the CLUB's name, answerable at the club's address. A member has no
     * relationship with "ClubMode" and every reason to distrust it; the name in
     * the inbox and a working Reply-To are two of the four things that decided
     * whether Sleepy Hollow's first blast was read or filtered (see
     * lib/emailText.ts for the other two).
     */
    const results = await sendBilledEmails(
      club.owner_id,
      real.map((m) => ({
        to: m.to,
        subject: m.subject,
        html: m.html,
        fromName: club.name,
        // A poster's own note is answered by the poster, not the club office.
        ...(replyTo || club.contactEmail ? { replyTo: (replyTo || club.contactEmail)! } : {}),
        // clubId lets a demo club's blast be held back (lib/demo/emailGuard.ts).
        clubId: club.id,
      })),
    );
    return results.filter((r) => r.sent).length;
  } catch (err) {
    // A club over its email allowance still gets its game posted; it just
    // doesn't get the blast. Anything else is logged, never thrown at a member.
    if (err instanceof CreditLimitError) console.warn('[courtconnect] club over email limit');
    else console.error('[courtconnect] send failed', err);
    return 0;
  }
}

async function spotsLeft(db: Db, game: Game): Promise<number> {
  const { count } = await db
    .from('pf_game_players')
    .select('id', { count: 'exact', head: true })
    .eq('game_id', game.id)
    .eq('status', 'in');
  return Math.max(game.spots_needed - (count ?? 0), 0);
}

/**
 * "A game needs players", to the members whose level fits. Returns how many
 * were sent.
 *
 * `onlyNew` is for a second run over a game that is still open: it skips
 * everyone this game has already emailed, so a director who has just added
 * members can reach them without mailing the club twice about one game.
 */
export async function inviteMembers(
  db: Db,
  game: Game,
  club: Club,
  opts: { onlyNew?: boolean; only?: string[]; again?: boolean } = {},
): Promise<number> {
  // A re-send to named people looks through the whole club, so the 50-person
  // cap on a first blast can't drop somebody who was in it.
  const { data, error } = await db.rpc('pf_game_recipients', {
    p_game: game.id,
    p_limit: opts.only?.length ? 1000 : MAX_RECIPIENTS,
  });
  if (error) {
    console.error('[courtconnect] recipients', error.message);
    return 0;
  }
  let recipients = (data as { person_id: string; email: string; full_name: string | null; stop_token: string | null }[]) ?? [];

  /*
   * `only` is a deliberate re-send to named people — the ones who were emailed
   * and have not answered. It is filtered through pf_game_recipients like
   * everything else, so it cannot reach somebody who has since said no, joined,
   * or muted game email: the director picks a name, not an address.
   */
  if (opts.only?.length) {
    const wanted = new Set(opts.only);
    recipients = recipients.filter((r) => wanted.has(r.person_id));
  }

  if (opts.onlyNew && recipients.length) {
    const { data: already } = await db
      .from('pf_links')
      .select('person_id')
      .eq('game_id', game.id)
      .not('emailed_at', 'is', null);
    const sent = new Set(((already as { person_id: string }[] | null) ?? []).map((l) => l.person_id));
    recipients = recipients.filter((r) => !sent.has(r.person_id));
  }

  if (!recipients.length) return 0;

  // Everyone needs a stop link, including members who have never opened the board.
  const missingPrefs = recipients.filter((r) => !r.stop_token);
  if (missingPrefs.length) {
    await db.from('pf_member_prefs').upsert(
      missingPrefs.map((r) => ({ club_id: club.id, person_id: r.person_id })),
      { onConflict: 'club_id,person_id', ignoreDuplicates: true },
    );
    const { data: made } = await db
      .from('pf_member_prefs')
      .select('person_id, stop_token')
      .eq('club_id', club.id)
      .in('person_id', missingPrefs.map((r) => r.person_id));
    const tokens = new Map(((made as { person_id: string; stop_token: string }[] | null) ?? []).map((m) => [m.person_id, m.stop_token]));
    for (const r of missingPrefs) r.stop_token = tokens.get(r.person_id) ?? null;
  }

  const [links, fullRoster, left] = await Promise.all([
    ensureLinks(db, game, recipients.map((r) => r.person_id)),
    clubRoster(db, club.id),
    spotsLeft(db, game),
  ]);
  // Who is already in, poster first. An invitation that can say "Walden B. and
  // Gabe F. are playing" is a different message from "a game needs players".
  const group = await gameGroup(db, game, fullRoster);
  const poster = group[0]?.short ?? shortName(fullRoster.find((r) => r.user_id === game.posted_by)?.full_name);
  const playing = group.map((m) => m.short);
  const shared = sharedInboxes(fullRoster);

  const messages = recipients
    .filter((r) => links.has(r.person_id))
    .map((r) =>
      addressedTo(
        inviteEmail(game, club, {
          to: r.email,
          name: r.full_name,
          poster,
          token: links.get(r.person_id)!,
          stopToken: r.stop_token,
          spotsLeft: left,
          playing,
          again: opts.again,
        }),
        r.full_name,
        shared.has(inbox(r.email)),
      ),
    );

  const sent = await deliver(club, messages);
  const now = new Date().toISOString();
  // A re-send reaches somebody already counted, so it must not inflate the
  // "Emailed" figure the director reads answers against.
  const newlyReached = opts.only?.length ? 0 : sent;
  await Promise.all([
    db.from('pf_games').update({ notified_count: game.notified_count + newlyReached, updated_at: now }).eq('id', game.id),
    db.from('pf_links').update({ emailed_at: now }).eq('game_id', game.id).in('person_id', recipients.map((r) => r.person_id)),
  ]);
  return sent;
}

/** Everyone in the group gets the full line-up, each with their own link. */
async function sendToGroup(
  db: Db,
  game: Game,
  club: Club,
  build: (m: {
    to: string;
    name: string;
    token: string;
    isPoster: boolean;
    group: Awaited<ReturnType<typeof gameGroup>>;
  }) => GameMessage,
  roster?: RosterRow[],
): Promise<number> {
  const people = roster ?? (await clubRoster(db, game.club_id));
  const group = await gameGroup(db, game, people);
  const shared = sharedInboxes(people);
  // A guest has no person to hang a link on, and no email to send it to. They
  // appear in everyone else's line-up and are written to nothing.
  const links = await ensureLinks(db, game, group.filter((m) => !m.isGuest).map((m) => m.personId));
  const messages = group
    .filter((m) => !m.isGuest && m.email && links.has(m.personId))
    .map((m) =>
      addressedTo(
        build({ to: m.email!, name: m.name, token: links.get(m.personId)!, isPoster: m.isPoster, group }),
        m.name,
        shared.has(inbox(m.email)),
      ),
    );
  // A friend the poster invited gets the same news, pointed at their own page.
  // Not one who is still paying the guest fee: the spot isn't theirs yet.
  for (const m of group) {
    if (m.isGuest && m.email && m.guestToken && !m.paying) {
      messages.push(forGuest(build({ to: m.email, name: m.name, token: m.guestToken, isPoster: false, group }), m.guestToken));
    }
  }
  return deliver(club, messages);
}

/**
 * @param joinerId  The person who just took a spot, or null for a guest the
 *                  host seated — a guest has no person anywhere, so their name
 *                  arrives in `guestName` instead.
 */
export async function afterJoin(
  db: Db,
  gameId: string,
  joinerId: string | null,
  nowFull: boolean,
  guestName?: string | null,
): Promise<void> {
  const game = await loadGame(db, gameId);
  if (!game) return;
  const club = await loadClub(db, game.club_id);
  if (!club) return;
  const roster = await clubRoster(db, club.id);

  const lastIn = joinerId
    ? shortName(roster.find((r) => r.person_id === joinerId)?.full_name)
    : (guestName ?? 'A guest');

  if (nowFull) {
    // The poster's copy says who completed the game; everyone else gets the
    // plain line-up.
    await sendToGroup(db, game, club, (m) => gameFullEmail(game, club, { ...m, joiner: lastIn }), roster);
    return;
  }

  const poster = roster.find((r) => r.user_id === game.posted_by);
  if (!poster?.email) return;
  // posted_by is the account that posted; the link belongs to the person.
  const links = await ensureLinks(db, game, [poster.person_id]);
  await deliver(club, [
    addressedTo(
      someoneJoinedEmail(game, club, {
        to: poster.email,
        joiner: lastIn,
        spotsLeft: await spotsLeft(db, game),
        token: links.get(poster.person_id)!,
      }),
      poster.full_name,
      sharedInboxes(roster).has(inbox(poster.email)),
    ),
  ]);
}

/**
 * @param opts.byHost  The host took them off (pf_host_remove). The host needs
 *                     no email about their own tap; the player does, so they
 *                     don't turn up. `friend` is the removed outside friend,
 *                     when the seat was one of the host's invited friends.
 */
export async function afterLeave(
  db: Db,
  gameId: string,
  leaverId: string | null,
  leaverName?: string,
  opts: { byHost?: boolean; friend?: { email: string } | null } = {},
): Promise<void> {
  const game = await loadGame(db, gameId);
  if (!game) return;
  const club = await loadClub(db, game.club_id);
  if (!club) return;
  const roster = await clubRoster(db, club.id);
  const shared = sharedInboxes(roster);
  const poster = roster.find((r) => r.user_id === game.posted_by);
  const leaver = roster.find((r) => r.person_id === leaverId);
  const left = await spotsLeft(db, game);

  // Everyone in line hears first, in the order they answered, and the first to
  // tap takes it — see pf_claim_spot. Nobody is promoted behind their back.
  const { data: waitingRows } = await db
    .from('pf_game_players')
    .select('person_id')
    .eq('game_id', game.id)
    .eq('status', 'wait')
    .order('joined_at');
  const waiting = ((waitingRows as { person_id: string }[] | null) ?? [])
    .map((w) => roster.find((r) => r.person_id === w.person_id))
    .filter((r): r is RosterRow => !!r?.email);

  if (waiting.length) {
    const playingNow = (await gameGroup(db, game, roster)).map((m) => m.short);
    const waitLinks = await ensureLinks(db, game, waiting.map((w) => w.person_id));
    await deliver(
      club,
      waiting
        .filter((w) => waitLinks.has(w.person_id))
        .map((w) =>
          addressedTo(
            waitlistSpotEmail(game, club, {
              to: w.email!,
              name: w.full_name,
              token: waitLinks.get(w.person_id)!,
              poster: shortName(poster?.full_name),
              playing: playingNow,
            }),
            w.full_name,
            shared.has(inbox(w.email)),
          ),
        ),
    );
  }

  /*
   * The host took them off. The host needs no email about their own tap, but
   * the player does — before 2026-10-27 nobody was told, and a removed player
   * still had the "you're in" email and every reason to turn up.
   */
  if (opts.byHost) {
    const host = shortName(poster?.full_name);
    if (leaver?.email) {
      await deliver(club, [
        addressedTo(
          removedByHostEmail(game, club, { to: leaver.email, name: leaver.full_name, poster: host }),
          leaver.full_name,
          shared.has(inbox(leaver.email)),
        ),
      ]);
    } else if (opts.friend?.email) {
      await deliver(club, [removedByHostEmail(game, club, { to: opts.friend.email, name: leaverName ?? null, poster: host })], poster?.email);
    }
    return;
  }

  if (!poster?.email) return;
  /*
   * posted_by is the ACCOUNT that posted; a link belongs to the PERSON. Passing
   * the account here wrote no link (pf_links.person_id is a PlayerVault id), so
   * every "a spot opened" email ended in /play/i/undefined (QA, 2026-10-27).
   */
  const links = await ensureLinks(db, game, [poster.person_id]);
  const token = links.get(poster.person_id);
  if (!token) return;
  await deliver(club, [
    addressedTo(
      spotOpenedEmail(game, club, {
        to: poster.email,
        leaver: leaver ? shortName(leaver.full_name) : leaverName || 'A player',
        spotsLeft: left,
        token,
      }),
      poster.full_name,
      shared.has(inbox(poster.email)),
    ),
  ]);
}

/**
 * `byClub`: the director called it off (QA #16), so the email says the club
 * cancelled it, and the poster, who didn't, hears too.
 */
export async function afterCancel(db: Db, gameId: string, opts: { byClub?: boolean } = {}): Promise<void> {
  const game = await loadGame(db, gameId);
  if (!game) return;
  const club = await loadClub(db, game.club_id);
  if (!club) return;
  const roster = await clubRoster(db, club.id);
  const shared = sharedInboxes(roster);
  const group = await gameGroup(db, game, roster);
  const poster = group.find((m) => m.isPoster);
  const by = opts.byClub ? club.name : poster?.short || 'The poster';
  await deliver(
    club,
    group
      .filter((m) => (opts.byClub || !m.isPoster) && m.email)
      .map((m) =>
        addressedTo(
          gameCancelledEmail(game, club, { to: m.email!, name: m.name, poster: by }),
          m.name,
          !m.isGuest && shared.has(inbox(m.email)),
        ),
      ),
    opts.byClub ? null : poster?.email,
  );
}

/**
 * The daily cron: close out past games that never filled, and remind today's
 * groups. A game gets one reminder, on the morning of, in the club's own date.
 */
export async function runHousekeeping(
  db: Db,
): Promise<{ expired: number; reminded: number; emails: number; referrals: number }> {
  const { data: expired } = await db.rpc('pf_expire_games');

  const now = new Date();
  const { data: rows } = await db
    .from('pf_games')
    .select(GAME_COLS)
    .in('status', ['open', 'full'])
    .is('reminder_sent_at', null)
    .gt('starts_at', now.toISOString())
    .lt('starts_at', new Date(now.getTime() + 864e5).toISOString());

  let reminded = 0;
  let emails = 0;
  const clubs = new Map<string, Club | null>();
  for (const raw of (rows as Record<string, unknown>[] | null) ?? []) {
    const game = (await loadGame(db, raw.id as string))!;
    if (!clubs.has(game.club_id)) clubs.set(game.club_id, await loadClub(db, game.club_id));
    const club = clubs.get(game.club_id);
    if (!club) continue;
    // Today at the club, not today in UTC.
    if (clubDate(game.starts_at, club.timezone) !== clubDate(now, club.timezone)) continue;
    // A game nobody joined has no group to remind.
    if ((await spotsLeft(db, game)) === game.spots_needed) continue;

    // Claim the reminder first so an overlapping run cannot send it twice.
    const { data: claimed } = await db
      .from('pf_games')
      .update({ reminder_sent_at: new Date().toISOString() })
      .eq('id', game.id)
      .is('reminder_sent_at', null)
      .select('id');
    if (!claimed?.length) continue;

    emails += await sendToGroup(db, game, club, (m) => reminderEmail(game, club, m));
    reminded++;
  }
  const referrals = await sendChampionReferrals(db);
  return { expired: (expired as number) ?? 0, reminded, emails: emails + referrals, referrals };
}

/** Games that filled and were played before a poster gets the "share CourtConnect" note. */
export const REFERRAL_AFTER_GAMES = 3;

/**
 * The one-time "know someone at another club who organizes games?" note to
 * anyone who has organized REFERRAL_AFTER_GAMES games that filled and got
 * played. Members already know the organizers at other clubs, which makes
 * this a better way in than cold outreach, and it only lands after CourtConnect
 * has worked for them a few times.
 *
 * The row is inserted before sending, so an overlapping cron run cannot send it
 * twice. A send that fails takes the row back out, so it is tried again tomorrow.
 */
export async function sendChampionReferrals(db: Db): Promise<number> {
  const { data } = await db.rpc('pf_referral_candidates', { p_min: REFERRAL_AFTER_GAMES });
  let sent = 0;
  for (const c of (data as { user_id: string; club_id: string; games: number }[] | null) ?? []) {
    const club = await loadClub(db, c.club_id);
    const me = club ? await memberRow(db, c.club_id, c.user_id) : null;
    if (!club || !me?.email) continue;

    const code = crypto.randomUUID().replace(/-/g, '').slice(0, 10);
    const { data: claimed } = await db
      .from('pf_referral_invites')
      .insert({ user_id: c.user_id, club_id: c.club_id, code, games: c.games })
      .select('user_id');
    if (!claimed?.length) continue;

    const n = await deliver(club, [championReferralEmail(club, { to: me.email, name: me.full_name || '', games: c.games, code })]);
    if (n) {
      await db.from('pf_referral_invites').update({ sent_at: new Date().toISOString() }).eq('user_id', c.user_id);
      sent += n;
    } else {
      await db.from('pf_referral_invites').delete().eq('user_id', c.user_id);
    }
  }
  return sent;
}

/**
 * The poster's note to everyone who signed up: those in, then those in line.
 * `send: false` builds the exact same list and messages and returns them
 * unsent. That is the preview the host confirms before anything goes out.
 */
export async function messageSignups(
  db: Db,
  game: Game,
  club: Club,
  message: string,
  send: boolean,
): Promise<{ recipients: string[]; subject: string; sent: number; noEmail: string[] }> {
  const roster = await clubRoster(db, club.id);
  const group = await gameGroup(db, game, roster);
  const poster = group.find((m) => m.isPoster);
  const { data: waitRows } = await db
    .from('pf_game_players')
    .select('person_id')
    .eq('game_id', game.id)
    .eq('status', 'wait')
    .order('joined_at');
  const byId = new Map(roster.map((r) => [r.person_id, r]));
  const people = [
    ...group
      .filter((m) => !m.isPoster && !m.isGuest)
      .map((m) => ({ id: m.personId, name: m.name, email: m.email, waiting: false })),
    ...((waitRows as { person_id: string }[] | null) ?? [])
      .map((w) => byId.get(w.person_id))
      .filter((r): r is RosterRow => !!r)
      .map((r) => ({ id: r.person_id, name: r.full_name || 'A member', email: r.email, waiting: true })),
  ];
  const reachable = people.filter((p) => !!p.email);
  const noEmail = people.filter((p) => !p.email).map((p) => shortName(p.name));
  const posterShort = poster?.short || 'The organizer';
  const links = await ensureLinks(db, game, reachable.map((p) => p.id));
  const sendable = reachable.filter((p) => links.has(p.id));
  const shared = sharedInboxes(roster);
  const messages = sendable.map((p) =>
    addressedTo(
      hostMessageEmail(game, club, {
        to: p.email!,
        name: p.name,
        poster: posterShort,
        message,
        token: links.get(p.id)!,
        waiting: p.waiting,
      }),
      p.name,
      shared.has(inbox(p.email)),
    ),
  );
  // Outside friends who are in hear it too, at their own page.
  const friends = group.filter((m) => m.isGuest && m.email && m.guestToken);
  for (const f of friends) {
    messages.push(
      forGuest(
        hostMessageEmail(game, club, { to: f.email!, name: f.name, poster: posterShort, message, token: f.guestToken!, waiting: false }),
        f.guestToken!,
      ),
    );
  }
  const subject = messages[0]?.subject ?? '';
  const recipients = [
    ...sendable.map((p) => `${shortName(p.name)}${p.waiting ? ' (in line)' : ''}`),
    ...friends.map((f) => `${f.name} (your guest)`),
  ];
  if (!send) return { recipients, subject, sent: 0, noEmail };
  const sent = await deliver(club, messages, poster?.email);
  return { recipients, subject, sent, noEmail };
}

/**
 * The poster's own friends from outside the club, by contact id from THEIR
 * list. `send: false` returns who would get it, built by the same code.
 * Someone already in, or who already said no, is not asked again.
 */
export async function inviteGuests(
  db: Db,
  game: Game,
  club: Club,
  contactIds: string[],
  send: boolean,
): Promise<{ recipients: string[]; subject: string; sent: number; skipped: string[] }> {
  const roster = await clubRoster(db, club.id);
  const group = await gameGroup(db, game, roster);
  const poster = group.find((m) => m.isPoster);
  const posterPerson = poster?.personId;
  const { data: contacts } = await db
    .from('pf_guest_contacts')
    .select('id, name, email')
    .eq('owner_person_id', posterPerson ?? '')
    .in('id', contactIds.length ? contactIds : ['00000000-0000-0000-0000-000000000000']);
  const mine = (contacts as { id: string; name: string; email: string }[] | null) ?? [];
  const existing = new Map((await gameGuestLinks(db, game.id)).map((l) => [l.contact_id, l]));
  const skipped = mine.filter((c) => ['in', 'no'].includes(existing.get(c.id)?.status ?? '')).map((c) => c.name);
  const targets = mine.filter((c) => !['in', 'no'].includes(existing.get(c.id)?.status ?? ''));
  const recipients = targets.map((c) => c.name);
  const left = await spotsLeft(db, game);
  const playing = group.map((m) => m.short);
  const posterShort = poster?.short || 'A member';
  const sample = targets[0]
    ? guestInviteEmail(game, club, { to: targets[0].email, name: targets[0].name, poster: posterShort, token: 'x', spotsLeft: left, playing })
    : null;
  if (!send || !targets.length) return { recipients, subject: sample?.subject ?? '', sent: 0, skipped };

  await db.from('pf_guest_links').upsert(
    targets.map((c) => ({ game_id: game.id, club_id: game.club_id, contact_id: c.id })),
    { onConflict: 'game_id,contact_id', ignoreDuplicates: true },
  );
  const links = new Map((await gameGuestLinks(db, game.id)).map((l) => [l.contact_id, l.token]));
  const messages = targets
    .filter((c) => links.has(c.id))
    .map((c) =>
      guestInviteEmail(game, club, { to: c.email, name: c.name, poster: posterShort, token: links.get(c.id)!, spotsLeft: left, playing }),
    );
  const sent = await deliver(club, messages, poster?.email);
  await db
    .from('pf_guest_links')
    .update({ emailed_at: new Date().toISOString(), status: 'invited' })
    .eq('game_id', game.id)
    .in('contact_id', targets.map((c) => c.id))
    // 'removed' too: the host ticking a friend they took off is inviting them back.
    .in('status', ['invited', 'left', 'removed']);
  return { recipients, subject: sample?.subject ?? '', sent, skipped };
}

/**
 * The host's nudge: the same invitation again, to everyone this game emailed
 * who never answered, plus the host's own friends still sitting on "invited".
 * Anyone with ANY answer (in, in line, no, dropped out) is left alone, and so
 * is anyone who has since muted game email (pf_game_recipients). `send: false`
 * is the preview, from the same lists.
 */
export async function nudgeNonResponders(
  db: Db,
  game: Game,
  club: Club,
  send: boolean,
): Promise<{ members: string[]; friends: string[]; sent: number }> {
  const [{ data: linkRows }, { data: answered }, { data: fitRows }, guestLinks] = await Promise.all([
    db.from('pf_links').select('person_id').eq('game_id', game.id).not('emailed_at', 'is', null),
    db.from('pf_game_players').select('person_id').eq('game_id', game.id).not('person_id', 'is', null),
    db.rpc('pf_game_recipients', { p_game: game.id, p_limit: 1000 }),
    gameGuestLinks(db, game.id),
  ]);
  const gaveAnswer = new Set(((answered as { person_id: string }[] | null) ?? []).map((r) => r.person_id));
  const fits = new Map(
    ((fitRows as { person_id: string; full_name: string | null }[] | null) ?? []).map((r) => [r.person_id, r.full_name]),
  );
  const memberIds = [...new Set(((linkRows as { person_id: string }[] | null) ?? []).map((l) => l.person_id))].filter(
    (id) => !gaveAnswer.has(id) && fits.has(id),
  );
  const quiet = guestLinks.filter((l) => l.status === 'invited');
  const members = memberIds.map((id) => shortName(fits.get(id)));
  const friends = quiet.map((l) => l.name);
  if (!send) return { members, friends, sent: 0 };

  let sent = memberIds.length ? await inviteMembers(db, game, club, { only: memberIds, again: true }) : 0;
  if (quiet.length) sent += (await inviteGuests(db, game, club, quiet.map((l) => l.contact_id), true)).sent;
  await db.from('pf_games').update({ nudged_at: new Date().toISOString() }).eq('id', game.id);
  return { members, friends, sent };
}

/* ------------------------------------------------------- a game was changed */

/**
 * Who hears that a game changed: everyone who is in and has an address — the
 * members and the host's invited friends. A guest the host only typed in by
 * name has nowhere to be written to. The host made the change, so they are not
 * told about it; when the CLUB made it, the host is told too.
 *
 * The preview and the send both read this, so the names on the confirm step
 * are the people who get the email.
 */
export async function changeAudience(
  db: Db,
  game: Game,
  opts: { byClub: boolean; roster?: RosterRow[] },
): Promise<{ people: Awaited<ReturnType<typeof gameGroup>>; names: string[]; noEmail: string[] }> {
  const group = await gameGroup(db, game, opts.roster);
  const mine = group.filter((m) => opts.byClub || !m.isPoster);
  const reachable = mine.filter((m) => !!m.email && (!m.isGuest || !!m.guestToken));
  return {
    people: reachable,
    names: reachable.map((m) => `${m.short}${m.isPoster ? ' (posted it)' : m.isGuest ? ' (guest)' : ''}`),
    noEmail: mine.filter((m) => !reachable.includes(m)).map((m) => m.short),
  };
}

/**
 * After pf_edit_game. A new time or court goes to everyone who is in, old ->
 * new (gameChangedEmail). Fewer spots that fill the game send the usual
 * line-up, so the group has each other's names and a link to drop out from;
 * more spots that reopen a full game tell anyone in line, first to tap.
 */
export async function afterEdit(
  db: Db,
  gameId: string,
  info: { old: GameEdit; byClub: boolean; tellPlayers: boolean; becameFull: boolean; reopened: boolean },
): Promise<void> {
  const game = await loadGame(db, gameId);
  if (!game) return;
  const club = await loadClub(db, game.club_id);
  if (!club) return;
  const roster = await clubRoster(db, club.id);
  const poster = roster.find((r) => r.user_id === game.posted_by);

  if (info.tellPlayers) {
    const changes = gameChanges(info.old, game, club.timezone);
    const by = info.byClub ? club.name : shortName(poster?.full_name);
    const { people } = await changeAudience(db, game, { byClub: info.byClub, roster });
    const links = await ensureLinks(db, game, people.filter((m) => !m.isGuest).map((m) => m.personId));
    const messages: GameMessage[] = [];
    for (const m of people) {
      if (m.isGuest) {
        messages.push(
          forGuest(gameChangedEmail(game, club, { to: m.email!, name: m.name, by, changes, token: m.guestToken! }), m.guestToken!),
        );
      } else if (links.has(m.personId)) {
        messages.push(gameChangedEmail(game, club, { to: m.email!, name: m.name, by, changes, token: links.get(m.personId)! }));
      }
    }
    // A host's change is answered by the host; the club's by the club office.
    await deliver(club, messages, info.byClub ? null : poster?.email);
  }

  if (info.becameFull) {
    await sendToGroup(db, game, club, (m) => gameFullEmail(game, club, { ...m, joiner: null }), roster);
  }

  if (info.reopened) {
    const { data: waitingRows } = await db
      .from('pf_game_players')
      .select('person_id')
      .eq('game_id', game.id)
      .eq('status', 'wait')
      .order('joined_at');
    const waiting = ((waitingRows as { person_id: string }[] | null) ?? [])
      .map((w) => roster.find((r) => r.person_id === w.person_id))
      .filter((r): r is RosterRow => !!r?.email);
    if (!waiting.length) return;
    const playingNow = (await gameGroup(db, game, roster)).map((m) => m.short);
    const waitLinks = await ensureLinks(db, game, waiting.map((w) => w.person_id));
    await deliver(
      club,
      waiting
        .filter((w) => waitLinks.has(w.person_id))
        .map((w) =>
          waitlistSpotEmail(game, club, {
            to: w.email!,
            name: w.full_name,
            token: waitLinks.get(w.person_id)!,
            poster: shortName(poster?.full_name),
            playing: playingNow,
            why: 'the game now has room for more players',
          }),
        ),
    );
  }
}

/* ------------------------------------------------ requests and guest fees */

/** The host hears that someone outside the range asked to join. */
export async function notifyRequest(db: Db, gameId: string, seatId: string): Promise<void> {
  const game = await loadGame(db, gameId);
  const club = game ? await loadClub(db, game.club_id) : null;
  if (!game || !club) return;
  const roster = await clubRoster(db, club.id);
  const poster = roster.find((r) => r.user_id === game.posted_by);
  if (!poster?.email) return;
  const asks = await gameRequests(db, game, club, roster);
  const ask = asks.find((a) => a.seatId === seatId);
  if (!ask) return;
  const token = (await ensureLinks(db, game, [poster.person_id])).get(poster.person_id);
  if (!token) return;
  await deliver(club, [
    addressedTo(
      requestToHostEmail(game, club, { to: poster.email, asker: ask.name, level: ask.level, isMember: ask.isMember, token }),
      poster.full_name,
      sharedInboxes(roster).has(inbox(poster.email)),
    ),
  ]);
}

/**
 * Tell one player where their spot stands: a non-member who joined from the
 * public page (by their guest link), or a member whose request was answered.
 * Replies go to the host, who is the person they're playing with.
 */
export async function notifyPlayer(
  db: Db,
  gameId: string,
  who: { personId: string } | { guestToken: string } | { seatId: string },
  news: GuestNews,
  payCents = 0,
): Promise<void> {
  const game = await loadGame(db, gameId);
  const club = game ? await loadClub(db, game.club_id) : null;
  if (!game || !club) return;
  const roster = await clubRoster(db, club.id);
  const poster = roster.find((r) => r.user_id === game.posted_by);
  const posterShort = shortName(poster?.full_name);

  let to: string | null = null;
  let name = '';
  let pageUrl = '';
  let seatId: string | null = null;

  if ('seatId' in who) {
    const { data } = await db.from('pf_game_players').select('id, person_id').eq('id', who.seatId).maybeSingle();
    const seat = data as { id: string; person_id: string | null } | null;
    if (!seat) return;
    if (seat.person_id) return notifyPlayer(db, gameId, { personId: seat.person_id }, news, payCents);
    const { data: gl } = await db.from('pf_guest_links').select('token').eq('seat_id', seat.id).maybeSingle();
    const t = (gl as { token: string } | null)?.token;
    if (!t) return;
    return notifyPlayer(db, gameId, { guestToken: t }, news, payCents);
  }
  if ('guestToken' in who) {
    const link = await guestLinkByToken(db, who.guestToken);
    if (!link) return;
    to = link.email;
    name = link.name;
    pageUrl = guestUrl(link.token);
    const { data } = await db.from('pf_guest_links').select('seat_id').eq('token', link.token).maybeSingle();
    seatId = (data as { seat_id: string | null } | null)?.seat_id ?? null;
  } else {
    const me = roster.find((r) => r.person_id === who.personId);
    if (!me?.email) return;
    to = me.email;
    name = me.full_name || '';
    const token = (await ensureLinks(db, game, [me.person_id])).get(me.person_id);
    if (!token) return;
    pageUrl = linkUrl(token);
  }
  if (!to) return;
  await deliver(
    club,
    [guestNewsEmail(game, club, { to, name, news, pageUrl, poster: posterShort, payCents, seatId })],
    // Money questions go to the club; everything else to the person they're playing with.
    news === 'paid' || news === 'paid_no_seat' ? null : poster?.email,
  );
}

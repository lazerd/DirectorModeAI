/**
 * CourtConnect emails. (Partner Finder = CourtConnect: the product was built
 * under that name, which is why this lives in lib/partnerFinder.)
 *
 * Written for a 55+ club: big type, one obvious button, plain words. Every
 * link is a secret per-person link, so nobody has to remember a password to
 * say "I'm in" or "I can't make it".
 *
 * Subjects stay ASCII (hyphen, not en dash). A raw non-ASCII character in a
 * header is how a subject line arrives as mojibake.
 */
import { APP_URL } from '@/lib/appUrl';
import {
  gameKind,
  clockLabel,
  durationLabel,
  isFormat,
  longDay,
  needsLabel,
  ratingLabel,
  shortDay,
  shortName,
  firstName,
  money,
} from './format';
import type { GameChange } from './format';
import type { Club, Game, GroupMember } from './server';

const INK = '#0f172a';
const MUTED = '#475569';
const GREEN = '#047857';

export const linkUrl = (token: string) => `${APP_URL}/play/i/${token}`;
export const stopUrl = (token: string) => `${APP_URL}/play/stop/${token}`;
/** A poster's outside friend has their own page: they are not a member. */
export const guestUrl = (token: string) => `${APP_URL}/play/g/${token}`;

/**
 * One outgoing message. `sms` is the same news in one short line — unused
 * today (A2P 10DLC registration is blocked, so there is no texting), but every
 * builder fills it, so turning texting on later is a delivery change in
 * notify.ts and not a rewrite of every message.
 */
export type GameMessage = {
  to: string;
  subject: string;
  html: string;
  sms: string;
};

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/**
 * Our own punctuation in plain ASCII. Resend encodes the header, so a member's
 * accented name is left alone; this only keeps en dashes and curly quotes we
 * write ourselves out of the subject.
 */
const ascii = (s: string) =>
  s.replace(/[–—]/g, '-').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/·/g, '-');

function formatWord(g: Game): string {
  return gameKind(g.format, g.gender, g.sport);
}

/** "Tue 9:00am doubles" */
function headline(g: Game, tz: string): string {
  return `${shortDay(g.starts_at, tz).split(' ')[0]} ${clockLabel(g.starts_at, tz)} ${formatWord(g)}`;
}

/** Every message says where it came from, so "CourtConnect" means something the next time. */
function shell(club: Club, title: string, body: string, footer = ''): string {
  const foot = footer || `Sent by Club Games for ${esc(club.name)}.`;
  return `
  <div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;max-width:560px;margin:0 auto;padding:24px 20px;color:${INK}">
    <p style="font-size:15px;color:${MUTED};margin:0 0 6px">${esc(club.name)} &middot; Club Games</p>
    <h1 style="font-size:26px;line-height:1.25;margin:0 0 18px">${title}</h1>
    ${body}
    <p style="font-size:14px;line-height:1.5;color:${MUTED};margin-top:28px">${foot}</p>
  </div>`;
}

function button(href: string, label: string, bg = GREEN): string {
  return `<a href="${href}" style="display:inline-block;padding:18px 30px;background:${bg};color:#ffffff;text-decoration:none;border-radius:12px;font-weight:700;font-size:20px">${label}</a>`;
}

/**
 * `playing` is who is already in, poster first. It is the line that decides a
 * yes: "a game needs players" is an abstraction, "Walden B. and Gabe F. are
 * playing" is an afternoon with people you know. Names only — phone numbers
 * stay for the people actually in the game (see groupList).
 */
function details(g: Game, club: Club, posterShort?: string, playing?: string[]): string {
  const tz = club.timezone;
  const rows: [string, string][] = [
    ['When', `${longDay(g.starts_at, tz)} at ${clockLabel(g.starts_at, tz)}`],
    ['How long', durationLabel(g.duration_min)],
    ['Game', formatWord(g)],
  ];
  const level = ratingLabel(g.rating_min, g.rating_max, club.levels);
  if (level) rows.push(['Level', level]);
  rows.push(['Court', g.court ? esc(g.court) : 'To be decided']);
  if (playing?.length) rows.push([playing.length > 1 ? 'Playing' : 'Posted by', playing.map(esc).join(', ')]);
  else if (posterShort) rows.push(['Posted by', esc(posterShort)]);
  return `
    <table style="width:100%;border-collapse:collapse;font-size:18px;line-height:1.4;margin:0 0 16px;background:#f8fafc;border-radius:12px">
      ${rows
        .map(
          ([k, v]) =>
            `<tr><td style="padding:8px 14px;color:${MUTED};white-space:nowrap;vertical-align:top">${k}</td><td style="padding:8px 14px;font-weight:600">${v}</td></tr>`,
        )
        .join('')}
    </table>
    ${g.note ? `<p style="font-size:18px;line-height:1.5;margin:0 0 18px;padding:12px 16px;border-left:4px solid ${GREEN};background:#f0fdf4">&ldquo;${esc(g.note)}&rdquo;</p>` : ''}`;
}

function groupList(group: GroupMember[]): string {
  return `
    <ul style="font-size:18px;line-height:1.6;margin:0 0 18px;padding-left:22px">
      ${group
        .map(
          (m) =>
            `<li><strong>${esc(m.short)}</strong>${m.isPoster ? ' (posted the game)' : ''}${m.phone ? ` &middot; <a href="tel:${esc(m.phone.replace(/[^0-9+]/g, ''))}" style="color:${INK}">${esc(m.phone)}</a>` : ''}</li>`,
        )
        .join('')}
    </ul>`;
}

/* ------------------------------------------------------------- messages */

/** "Tue 9:00am doubles needs 1 player (3.0-3.5). Posted by Mary B. [I'm in]" */
export function inviteEmail(
  g: Game,
  club: Club,
  opts: {
    to: string;
    name: string | null;
    poster: string;
    token: string;
    stopToken: string | null;
    spotsLeft: number;
    /** Who is already in, poster first. */
    playing?: string[];
    /** The host's nudge to people who never answered the first one. */
    again?: boolean;
  },
): GameMessage {
  const tz = club.timezone;
  const level = ratingLabel(g.rating_min, g.rating_max, club.levels);
  const line = `${headline(g, tz)} ${needsLabel(opts.spotsLeft)}${level ? ` (${level})` : ''}`;
  const ask = opts.again
    ? `${esc(opts.poster)} is still looking for players for this game. Can you play?`
    : 'a game at the club needs players. Can you play?';
  /*
   * Yes and no, side by side. Both go to the same page rather than acting on
   * the click, because mail scanners follow links: a Safe Links check must not
   * take a spot, or turn one down, on somebody's behalf. The answer is the tap
   * on the page — see /play/i/[token].
   */
  const url = linkUrl(opts.token);
  const body = `
    <p style="font-size:18px;line-height:1.5;margin:0 0 16px">Hi ${esc(firstName(opts.name))}, ${ask}</p>
    ${details(g, club, opts.poster, opts.playing)}
    <p style="margin:24px 0 10px">${button(`${url}?a=yes`, "Yes, I'm in")}</p>
    <p style="margin:0 0 14px">${button(`${url}?a=no`, 'No, not this time', MUTED)}</p>
    <p style="font-size:16px;color:${MUTED};margin:0">One tap either way. First to tap gets the spot, and you don't need a password.</p>`;
  const footer = opts.stopToken
    ? `You're getting this from Club Games because you're a member of ${esc(club.name)}. <a href="${stopUrl(opts.stopToken)}" style="color:${MUTED}">Stop emails about games that need players</a>.`
    : '';
  return {
    to: opts.to,
    subject: ascii(`${opts.again ? 'Still looking: ' : ''}${line}. Posted by ${opts.poster}`),
    html: shell(club, esc(line), body, footer),
    sms: ascii(`${club.name}: ${line}. Posted by ${opts.poster}. I'm in: ${linkUrl(opts.token)}`),
  };
}

/** To the poster when someone joins and the game still needs more. */
export function someoneJoinedEmail(
  g: Game,
  club: Club,
  opts: { to: string; joiner: string; spotsLeft: number; token: string },
): GameMessage {
  const title = `${opts.joiner} is in for your ${headline(g, club.timezone)}`;
  const body = `
    <p style="font-size:18px;line-height:1.5;margin:0 0 16px">Your game still ${needsLabel(opts.spotsLeft)}. We'll email you again as soon as it's full.</p>
    ${details(g, club)}
    <p style="margin:20px 0 0">${button(linkUrl(opts.token), 'See your game', INK)}</p>`;
  return {
    to: opts.to,
    subject: ascii(`${title} - ${needsLabel(opts.spotsLeft)}`),
    html: shell(club, esc(title), body),
    sms: ascii(`${title}. Still ${needsLabel(opts.spotsLeft)}.`),
  };
}

/**
 * To everyone in a game that just filled.
 *
 * The poster's copy names whoever took the last spot, in the subject. Every
 * earlier join reaches them as "Peter S. is in", so when the final one arrived
 * as a bare "You're all set" Walden Browne scanned his inbox for the name,
 * didn't find it, and reported the email missing — it had been delivered and
 * read as something else (2026-09-22). The one join a poster most wants
 * confirmed is the one that completes the game.
 */
export function gameFullEmail(
  g: Game,
  club: Club,
  opts: {
    to: string;
    name: string;
    group: GroupMember[];
    token: string;
    /** Who took the last spot. Only named for the poster. */
    joiner?: string | null;
    isPoster?: boolean;
  },
): GameMessage {
  const tz = club.timezone;
  const named = opts.isPoster && opts.joiner ? opts.joiner : null;
  const title = named ? `${named} is in — your game is full` : `You're all set: ${headline(g, tz)}`;
  const opening = named
    ? `Hi ${esc(firstName(opts.name))}, ${esc(named)} took the last spot. Here's who is playing:`
    : `Hi ${esc(firstName(opts.name))}, the game is full. Here's who is playing:`;
  const body = `
    <p style="font-size:18px;line-height:1.5;margin:0 0 16px">${opening}</p>
    ${groupList(opts.group)}
    ${details(g, club)}
    <p style="font-size:18px;line-height:1.5;margin:0 0 14px">If something comes up, please let the group know by tapping below so we can find someone else.</p>
    <p style="margin:0">${button(linkUrl(opts.token), 'See the game', INK)}</p>`;
  const when = `${formatWord(g)} ${shortDay(g.starts_at, tz)} at ${clockLabel(g.starts_at, tz)}`;
  return {
    to: opts.to,
    subject: ascii(named ? `${named} is in - your ${when} is full` : `You're all set: ${when}`),
    html: shell(club, esc(title), body),
    sms: ascii(
      named
        ? `${club.name}: ${named} is in - your ${headline(g, tz)} is full. ${opts.group.map((m) => m.short).join(', ')}.`
        : `${club.name}: your ${headline(g, tz)} is full. ${opts.group.map((m) => m.short).join(', ')}.`,
    ),
  };
}

/** To the poster when a player drops out. */
export function spotOpenedEmail(
  g: Game,
  club: Club,
  opts: { to: string; leaver: string; spotsLeft: number; token: string },
): GameMessage {
  const title = `${opts.leaver} can't make your ${headline(g, club.timezone)}`;
  const body = `
    <p style="font-size:18px;line-height:1.5;margin:0 0 16px">Your game is open again and ${needsLabel(opts.spotsLeft)}. It's back on Club Games, and anyone who taps "I'm in" on the earlier email can still take the spot.</p>
    ${details(g, club)}
    <p style="margin:20px 0 0">${button(linkUrl(opts.token), 'See your game', INK)}</p>`;
  return {
    to: opts.to,
    subject: ascii(`${title} - your game is open again`),
    html: shell(club, esc(title), body),
    sms: ascii(`${title}. Your game is open again.`),
  };
}

/**
 * To everyone waiting when a spot opens up. Not a promotion — the first to
 * tap takes it, because someone who said yes on Sunday may not still be free
 * on Tuesday, and a silent promotion fills a court with a player who never
 * confirmed.
 */
export function waitlistSpotEmail(
  g: Game,
  club: Club,
  opts: {
    to: string;
    name: string | null;
    token: string;
    poster: string;
    playing?: string[];
    /** Why it opened. Default: a player dropped out. */
    why?: string;
  },
): GameMessage {
  const title = `A spot just opened: ${headline(g, club.timezone)}`;
  const url = linkUrl(opts.token);
  const body = `
    <p style="font-size:18px;line-height:1.5;margin:0 0 16px">Hi ${esc(firstName(opts.name))}, you were in line for this game and ${esc(opts.why ?? 'somebody dropped out')}. Still want it?</p>
    ${details(g, club, opts.poster, opts.playing)}
    <p style="margin:24px 0 10px">${button(`${url}?a=yes`, "Yes, I'll take it")}</p>
    <p style="margin:0 0 14px">${button(`${url}?a=no`, 'No, give it to someone else', MUTED)}</p>
    <p style="font-size:16px;color:${MUTED};margin:0">First to tap gets it.</p>`;
  return {
    to: opts.to,
    subject: ascii(title),
    html: shell(club, esc(title), body),
    sms: ascii(`${club.name}: a spot opened for ${headline(g, club.timezone)}. First to tap gets it: ${url}`),
  };
}

/**
 * To a player the host took off the game. Short and from the club: the host
 * already knows, and the player needs to know not to turn up. No button back
 * in — the host made the call.
 */
export function removedByHostEmail(
  g: Game,
  club: Club,
  opts: { to: string; name: string | null; poster: string },
): GameMessage {
  const tz = club.timezone;
  const title = `${opts.poster} took you off the ${headline(g, tz)}`;
  const body = `
    <p style="font-size:18px;line-height:1.5;margin:0 0 16px">Hi ${esc(firstName(opts.name))}, ${esc(opts.poster)} took you off this game, so you're no longer playing. If that's a surprise, check with ${esc(opts.poster)}.</p>
    ${details(g, club)}`;
  return {
    to: opts.to,
    subject: ascii(`${opts.poster} took you off the ${formatWord(g)} ${shortDay(g.starts_at, tz)} at ${clockLabel(g.starts_at, tz)}`),
    html: shell(club, esc(title), body),
    sms: ascii(`${club.name}: ${opts.poster} took you off the ${headline(g, tz)}.`),
  };
}

/**
 * Who a message is for, when it lands in an inbox two people share.
 *
 * Pat and Sam Kim share one address. Their invitations used to arrive with the
 * same subject and thread together, so Pat could open Sam's link and drop Sam
 * by mistake (QA, 2026-10-27). For a shared inbox the first name leads the
 * subject and the person's name sits above the title; anyone else's email is
 * left exactly as it was.
 */
export function addressedTo(m: GameMessage, name: string | null | undefined, shared: boolean): GameMessage {
  const who = (name || '').trim();
  if (!shared || !who) return m;
  const label = `<p style="font-size:16px;font-weight:700;color:${INK};margin:0 0 6px">For ${esc(who)}</p>`;
  const at = m.html.indexOf('<h1');
  return {
    ...m,
    subject: ascii(`For ${firstName(who)}: ${m.subject}`),
    html: at === -1 ? label + m.html : m.html.slice(0, at) + label + m.html.slice(at),
    sms: ascii(`For ${firstName(who)}: ${m.sms}`),
  };
}

/** To the players when the poster calls it off. */
export function gameCancelledEmail(
  g: Game,
  club: Club,
  opts: { to: string; name: string; poster: string },
): GameMessage {
  const tz = club.timezone;
  const title = `Cancelled: ${headline(g, tz)}`;
  const body = `
    <p style="font-size:18px;line-height:1.5;margin:0 0 16px">Hi ${esc(firstName(opts.name))}, ${esc(opts.poster)} has cancelled this game. There's nothing you need to do.</p>
    ${details(g, club)}`;
  return {
    to: opts.to,
    subject: ascii(`Cancelled: ${formatWord(g)} ${shortDay(g.starts_at, tz)} at ${clockLabel(g.starts_at, tz)}`),
    html: shell(club, esc(title), body),
    sms: ascii(`${club.name}: ${opts.poster} cancelled the ${headline(g, tz)}.`),
  };
}

/**
 * A note from the poster to everyone who signed up ("only two of us so far,
 * are you OK with singles?"). Sent with Reply-To set to the poster, so the
 * answer goes straight back to them and not to the club office.
 */
export function hostMessageEmail(
  g: Game,
  club: Club,
  opts: { to: string; name: string; poster: string; message: string; token: string; waiting: boolean },
): GameMessage {
  const tz = club.timezone;
  const title = `A note from ${opts.poster} about the ${headline(g, tz)}`;
  const text = esc(opts.message).replace(/\n/g, '<br>');
  const body = `
    <p style="font-size:18px;line-height:1.5;margin:0 0 12px">Hi ${esc(firstName(opts.name))}, ${esc(opts.poster)} sent this to everyone ${opts.waiting ? 'in line for' : 'signed up for'} the game:</p>
    <p style="font-size:19px;line-height:1.55;margin:0 0 18px;padding:14px 18px;border-left:4px solid ${GREEN};background:#f0fdf4">${text}</p>
    <p style="font-size:18px;line-height:1.5;margin:0 0 18px"><strong>Just hit reply</strong> to answer ${esc(opts.poster)} directly.</p>
    ${details(g, club)}
    <p style="margin:0 0 8px">${button(linkUrl(opts.token), 'Open the game')}</p>`;
  return {
    to: opts.to,
    subject: ascii(`${opts.poster}: about the ${formatWord(g)} ${shortDay(g.starts_at, tz)} at ${clockLabel(g.starts_at, tz)}`),
    html: shell(club, esc(title), body),
    sms: ascii(`${club.name}: ${opts.poster} re ${headline(g, tz)}: ${opts.message}`).slice(0, 300),
  };
}

/**
 * A poster's own friend from outside the club. It comes from the poster by
 * name, answers to the poster (Reply-To), and makes no claim that they are on
 * any club list, because they are not.
 */
export function guestInviteEmail(
  g: Game,
  club: Club,
  opts: { to: string; name: string; poster: string; token: string; spotsLeft: number; playing: string[] },
): GameMessage {
  const tz = club.timezone;
  const title = `${opts.poster} invited you to play`;
  const body = `
    <p style="font-size:18px;line-height:1.5;margin:0 0 16px">Hi ${esc(firstName(opts.name))}, ${esc(opts.poster)} is playing at ${esc(club.name)} and ${needsLabel(opts.spotsLeft)}. Want to join?</p>
    ${details(g, club, opts.poster, opts.playing)}
    <p style="margin:0 0 14px">${button(guestUrl(opts.token), "Yes, I'm in")}</p>
    <p style="font-size:16px;line-height:1.5;color:${MUTED};margin:0 0 8px">First to tap gets the spot. Can't make it? Tap the button and choose &ldquo;No thanks&rdquo;, or just reply to ${esc(opts.poster)}.</p>`;
  const when = `${formatWord(g)} ${shortDay(g.starts_at, tz)} at ${clockLabel(g.starts_at, tz)}`;
  return {
    to: opts.to,
    subject: ascii(`${opts.poster} invited you: ${when} at ${club.name}`),
    html: shell(club, esc(title), body, `${esc(opts.poster)} sent this through Club Games at ${esc(club.name)}. You're getting it because they invited you.`),
    sms: ascii(`${opts.poster} invited you: ${headline(g, tz)} at ${club.name}. ${guestUrl(opts.token)}`),
  };
}

/** Morning-of reminder to the group. */
export function reminderEmail(
  g: Game,
  club: Club,
  opts: { to: string; name: string; group: GroupMember[]; token: string },
): GameMessage {
  const tz = club.timezone;
  const title = `Today at ${clockLabel(g.starts_at, tz)}: ${formatWord(g)}`;
  const open = g.spots_needed - (opts.group.length - 1);
  const body = `
    <p style="font-size:18px;line-height:1.5;margin:0 0 16px">Hi ${esc(firstName(opts.name))}, a reminder about today's game.${open > 0 ? ` It still ${needsLabel(open)}.` : ''}</p>
    ${groupList(opts.group)}
    ${details(g, club)}
    <p style="margin:0">${button(linkUrl(opts.token), 'See the game', INK)}</p>`;
  return {
    to: opts.to,
    subject: ascii(title),
    html: shell(club, esc(title), body),
    sms: ascii(`${club.name}: today ${clockLabel(g.starts_at, tz)} ${formatWord(g)} with ${opts.group.map((m) => shortName(m.name)).join(', ')}.`),
  };
}

/**
 * To everyone who is in when the host (or the club) moves the game or changes
 * the court. Old and new side by side, because "the game changed" with only
 * the new details makes every player hunt for the earlier email to see what
 * moved. `g` is the game as it is NOW.
 */
export function gameChangedEmail(
  g: Game,
  club: Club,
  opts: { to: string; name: string; by: string; changes: GameChange[]; token: string },
): GameMessage {
  const tz = club.timezone;
  const title = `Changed: ${headline(g, tz)}`;
  const rows = opts.changes
    .map(
      (c) =>
        `<tr><td style="padding:8px 14px;color:${MUTED};white-space:nowrap;vertical-align:top">${c.label}</td><td style="padding:8px 14px"><span style="color:${MUTED};text-decoration:line-through">${esc(c.from)}</span> &rarr; <strong>${esc(c.to)}</strong></td></tr>`,
    )
    .join('');
  const moved = opts.changes.some((c) => c.field === 'when');
  const body = `
    <p style="font-size:18px;line-height:1.5;margin:0 0 16px">Hi ${esc(firstName(opts.name))}, ${esc(opts.by)} changed a game you're in:</p>
    <table style="width:100%;border-collapse:collapse;font-size:18px;line-height:1.4;margin:0 0 18px;background:#fffbeb;border-radius:12px">${rows}</table>
    ${details(g, club)}
    <p style="font-size:18px;line-height:1.5;margin:0 0 14px">${moved ? "Can't make the new time?" : "Something not work?"} Tap below and choose &ldquo;I can&rsquo;t make it&rdquo;, so the spot goes to someone else.</p>
    <p style="margin:0">${button(linkUrl(opts.token), 'See the game', INK)}</p>`;
  const what = opts.changes
    .filter((c) => c.field === 'when' || c.field === 'court')
    .map((c) => (c.field === 'when' ? `now ${c.to}` : `court ${c.to}`))
    .join(', ');
  return {
    to: opts.to,
    subject: ascii(`Changed: ${formatWord(g)} ${what || `${shortDay(g.starts_at, tz)} at ${clockLabel(g.starts_at, tz)}`}`),
    html: shell(club, esc(title), body),
    sms: ascii(`${club.name}: ${opts.by} changed the ${formatWord(g)}: ${what}. ${linkUrl(opts.token)}`).slice(0, 300),
  };
}

/** The tagged link a champion shares: the CourtConnect front door, marked as theirs. */
export const shareUrl = (code: string) => `${APP_URL}/courtconnect?ref=${encodeURIComponent(code)}`;

/**
 * The one-time thank-you to someone who keeps getting games on court, with a
 * single low-pressure ask: pass CourtConnect to an organizer at another club.
 * Sent once per person, ever (pf_referral_invites), and it says so, so it
 * never reads like the start of a campaign.
 */
export function championReferralEmail(
  club: Club,
  opts: { to: string; name: string; games: number; code: string },
): GameMessage {
  const url = shareUrl(opts.code);
  const title = `Thanks for getting ${opts.games} games on court`;
  const body = `
    <p style="font-size:18px;line-height:1.5;margin:0 0 14px">Hi ${esc(firstName(opts.name))}, you've organized ${opts.games} games on Club Games at ${esc(club.name)} that filled up and got played. Thank you. That's what makes it work for everyone else.</p>
    <p style="font-size:19px;line-height:1.5;margin:0 0 18px;padding:14px 18px;border-left:4px solid ${GREEN};background:#f0fdf4"><strong>Know someone at another club who organizes games?</strong> Share Club Games with them.</p>
    <p style="margin:0 0 14px">${button(url, 'Share Club Games')}</p>
    <p style="font-size:16px;line-height:1.5;color:${MUTED};margin:0 0 6px">Or send them this link, or just forward this email:</p>
    <p style="font-size:16px;line-height:1.5;margin:0 0 18px;word-break:break-all"><a href="${url}" style="color:${INK}">${esc(url)}</a></p>
    <p style="font-size:16px;line-height:1.5;color:${MUTED};margin:0">No need to reply, and this is the only time we'll ask.</p>`;
  return {
    to: opts.to,
    subject: ascii(`Thanks for organizing games at ${club.name}`),
    html: shell(club, esc(title), body),
    sms: ascii(`${club.name}: thanks for organizing ${opts.games} games on Club Games! Know an organizer at another club? Share it: ${url}`),
  };
}

/* ------------------------------------------------ requests and guest fees */

/** The stable "pay the guest fee" link: the checkout is made on the club's Square when tapped. */
export const guestPayUrl = (seatId: string) => `${APP_URL}/pay/game/${seatId}`;

/**
 * To the host: someone outside the level range wants in. The answer is on the
 * host's own game page, never a one-click link in the email (mail scanners
 * follow links).
 */
export function requestToHostEmail(
  g: Game,
  club: Club,
  opts: { to: string; asker: string; level: string; isMember: boolean; token: string },
): GameMessage {
  const tz = club.timezone;
  const range = ratingLabel(g.rating_min, g.rating_max, club.levels);
  const title = `${opts.asker} asked to join your ${headline(g, tz)}`;
  const who = opts.isMember ? 'a member' : `not a member of ${esc(club.name)}`;
  const body = `
    <p style="font-size:18px;line-height:1.5;margin:0 0 16px">${esc(opts.asker)} (${who}) says their level is ${esc(opts.level)}${range ? `. Your game is for ${esc(range)}` : ''}. Do you want them in?</p>
    ${details(g, club)}
    <p style="margin:20px 0 0">${button(linkUrl(opts.token), 'Answer on your game page', INK)}</p>`;
  return {
    to: opts.to,
    subject: ascii(title),
    html: shell(club, esc(title), body),
    sms: ascii(`${title}. Answer: ${linkUrl(opts.token)}`),
  };
}

export type GuestNews =
  /** Took a spot, nothing to pay. */
  | 'in'
  /** Took a spot that is held until they pay the guest fee. */
  | 'pay'
  /** Outside the range: the request went to the host. */
  | 'asked'
  /** The host said yes. `payCents` > 0 means they still have to pay. */
  | 'approved'
  /** The host said no. */
  | 'refused'
  /** The guest fee landed. */
  | 'paid'
  /** The fee landed after the spot had gone. The club refunds it. */
  | 'paid_no_seat';

/**
 * To the player about their own spot: a non-member who found the game on the
 * club's public page, or a member whose request the host answered. `pageUrl`
 * is their own page for this game (/play/g/ for an outsider, /play/i/ for a
 * member).
 */
export function guestNewsEmail(
  g: Game,
  club: Club,
  opts: { to: string; name: string; news: GuestNews; pageUrl: string; poster: string; payCents?: number; seatId?: string | null },
): GameMessage {
  const tz = club.timezone;
  const when = `${formatWord(g)} ${shortDay(g.starts_at, tz)} at ${clockLabel(g.starts_at, tz)}`;
  const fee = opts.payCents ?? 0;
  const pay = fee > 0 && opts.seatId ? guestPayUrl(opts.seatId) : null;
  const hi = `Hi ${esc(firstName(opts.name))},`;
  const copy: Record<GuestNews, { subject: string; title: string; line: string; button?: [string, string] }> = {
    in: {
      subject: `You're in: ${when} at ${club.name}`,
      title: "You're in",
      line: `${hi} you have a spot in ${esc(opts.poster)}'s game. See you on court.`,
      button: [opts.pageUrl, 'See the game'],
    },
    pay: {
      subject: `Pay to keep your spot: ${when} at ${club.name}`,
      title: `Pay the ${money(fee)} guest fee to keep your spot`,
      line: `${hi} we're holding a spot for you in ${esc(opts.poster)}'s game. It's yours once you pay ${esc(club.name)}'s ${money(fee)} guest fee. If it isn't paid in 30 minutes, the spot opens up again.`,
      button: pay ? [pay, `Pay ${money(fee)}`] : undefined,
    },
    asked: {
      subject: `We asked ${opts.poster} about ${when}`,
      title: `We asked ${esc(opts.poster)} if you can join`,
      line: `${hi} this game is for a different level than the one you gave us, so ${esc(opts.poster)} decides. We'll email you as soon as they answer.`,
      button: [opts.pageUrl, 'See the game'],
    },
    approved: {
      subject: fee > 0 ? `${opts.poster} said yes. Pay to keep your spot: ${when}` : `${opts.poster} said yes: ${when} at ${club.name}`,
      title: `${esc(opts.poster)} said yes`,
      line:
        fee > 0
          ? `${hi} you can join. We're holding your spot until you pay ${esc(club.name)}'s ${money(fee)} guest fee. Please pay within 12 hours, or the spot opens up again.`
          : `${hi} you're in. See you on court.`,
      button: pay ? [pay, `Pay ${money(fee)}`] : [opts.pageUrl, 'See the game'],
    },
    refused: {
      subject: `Not this time: ${when} at ${club.name}`,
      title: 'Not this time',
      line: `${hi} ${esc(opts.poster)} is keeping this game to the level they set, so it's a no this time. Thanks for asking.`,
    },
    paid: {
      subject: `Paid, and you're in: ${when} at ${club.name}`,
      title: "Paid. You're in",
      line: `${hi} ${esc(club.name)} has your guest fee and the spot is yours. See you on court.`,
      button: [opts.pageUrl, 'See the game'],
    },
    paid_no_seat: {
      subject: `About your payment for ${when}`,
      title: 'The game filled before your payment came through',
      line: `${hi} your payment reached ${esc(club.name)} after your hold ran out, and the spot had gone. The club will refund you. Questions? Reply to this email.`,
    },
  };
  const c = copy[opts.news];
  const body = `
    <p style="font-size:18px;line-height:1.5;margin:0 0 16px">${c.line}</p>
    ${details(g, club, opts.poster)}
    ${c.button ? `<p style="margin:20px 0 0">${button(c.button[0], c.button[1])}</p>` : ''}`;
  return {
    to: opts.to,
    subject: ascii(c.subject),
    html: shell(club, c.title, body),
    sms: ascii(`${club.name}: ${c.subject}`),
  };
}

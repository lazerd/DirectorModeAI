/**
 * CaptainMode player emails.
 *
 * Every player-facing link is tokenized and login-free — players never have an
 * account. All sends go through sendBilledEmail(s) so credits and unsubscribe
 * handling stay consistent with the rest of the app.
 */
import { sendBilledEmails, type SafeSendResult } from '@/lib/email';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { CLUB_TZ, weekOfLabel } from './clubTime';
import { lineName, lineNames } from './leagues';
import { googleCalendarUrl, matchEvent } from './calendar';

import { APP_URL } from '@/lib/appUrl';
const BASE = APP_URL;

const BRAND = '#D3FB52';
const INK = '#0f172a';

export type MatchInfo = {
  id: string;
  matchAt: string;
  isHome: boolean;
  opponent?: string | null;
  location?: string | null;
  /** The host club hasn't posted the day yet; matchAt is only a placeholder in that week. */
  dateTbd?: boolean;
  arrivalNote?: string | null;
  opposingCaptainName?: string | null;
  opposingCaptainPhone?: string | null;
  /** Our coach going to this match, when one is named — printed in every email. */
  coachName?: string | null;
  coachPhone?: string | null;
  /** JTT: first in line for singles next match (singlesFirstInLine). Lineup email only. */
  singlesNextUp?: string[] | null;
  /** Lines the match is played over. When set, a lineup short of them says so. */
  singlesCourts?: number | null;
  doublesCourts?: number | null;
};

export type OpenLine = { courtType: 'singles' | 'doubles'; courtNumber: number; label?: string };

const hasPlayers = (names: string[]) => names.some((n) => n && n !== '—');

/**
 * The lines nobody is on yet: the match's singles and doubles counts minus the
 * courts that have players. Those lines get defaulted unless someone steps up —
 * the captain may only default so many without penalty, and the team needs to
 * know which line and how many people it would take.
 *
 * Empty courts keep their own number; lines with no court row take the lowest
 * numbers nobody is using, singles first. Unknown counts (null) report nothing,
 * so a team without line counts never gets a false alarm.
 */
export function openLines(
  m: Pick<MatchInfo, 'singlesCourts' | 'doublesCourts'>,
  rows: { courtNumber: number; courtType: 'singles' | 'doubles'; names: string[] }[],
): OpenLine[] {
  if (m.singlesCourts == null && m.doublesCourts == null) return [];
  const out: OpenLine[] = [];
  const used = new Set(rows.map((r) => r.courtNumber));
  for (const type of ['singles', 'doubles'] as const) {
    const want = (type === 'singles' ? m.singlesCourts : m.doublesCourts) ?? 0;
    const ofType = rows.filter((r) => r.courtType === type);
    const filled = ofType.filter((r) => hasPlayers(r.names)).length;
    let missing = Math.max(0, want - filled);
    for (const r of ofType.filter((x) => !hasPlayers(x.names)).sort((a, b) => a.courtNumber - b.courtNumber)) {
      if (!missing) break;
      out.push({ courtType: type, courtNumber: r.courtNumber, label: lineName(type, r.courtNumber, m.singlesCourts) });
      missing--;
    }
    for (let n = 1; missing > 0 && n < 100; n++) {
      if (used.has(n)) continue;
      used.add(n);
      out.push({ courtType: type, courtNumber: n, label: lineName(type, n, m.singlesCourts) });
      missing--;
    }
  }
  return out;
}

export const openLineLabel = (l: OpenLine) =>
  l.label ?? `${l.courtType === 'singles' ? 'Singles' : 'Doubles'} ${l.courtNumber}`;

/** "Doubles 4", "Doubles 3 and Doubles 4". */
export function openLinesText(lines: OpenLine[]): string {
  const labels = lines.map(openLineLabel);
  return labels.length <= 1 ? labels.join('') : `${labels.slice(0, -1).join(', ')} and ${labels[labels.length - 1]}`;
}

/** Players it would take to cover the open lines: "two more players". */
export function playersNeededText(lines: OpenLine[]): string {
  const n = lines.reduce((sum, l) => sum + (l.courtType === 'doubles' ? 2 : 1), 0);
  const words = ['no', 'one', 'two', 'three', 'four', 'five', 'six'];
  return `${words[n] ?? n} more player${n === 1 ? '' : 's'}`;
}

export type Recipient = { playerId: string; name: string; email: string; token: string };

/**
 * Every formatter in this file defaults to club time so a caller cannot
 * silently ship the wrong hour by forgetting an argument. Re-exported because
 * it used to be declared here; the constant now lives in ./clubTime so the
 * calendar builder can read it without importing this module back.
 */
export { CLUB_TZ };

export function formatMatchWhen(matchAt: string, timeZone?: string): string {
  const d = new Date(matchAt);
  return new Intl.DateTimeFormat('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZone: timeZone || CLUB_TZ,
  }).format(d);
}

/**
 * @param playerToken  The reader's own player token. Every email to one of our
 *   players passes it, and gets the "Helpful links" footer; emails to captains
 *   and other clubs leave it out.
 */
function shell(title: string, body: string, footer?: string, playerToken?: string): string {
  return `
  <div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;max-width:560px;margin:0 auto;padding:24px;color:${INK}">
    <h1 style="font-size:20px;margin:0 0 16px">${title}</h1>
    ${body}
    ${footer ? `<p style="font-size:12px;color:#64748b;margin-top:24px">${footer}</p>` : ''}
    ${playerToken ? helpfulLinks(playerToken) : ''}
    ${SEE_WHAT_I_SEE}
  </div>`;
}

/** Marks the player's own links so a coach's copy can drop them (ccPayloads). */
export const PLAYER_LINKS_START = '<!--cm-player-links-->';
export const PLAYER_LINKS_END = '<!--/cm-player-links-->';

/**
 * "Helpful links" — the foot of every email to a player.
 *
 * A Fall B2/B3 player asked for her availability link in every email, and was
 * unsure whether she had to update TopDog as well as ClubMode. So this says
 * plainly what the captain builds the lineup from, and nothing about TopDog:
 * it is not ours to say whether a league uses it. TopDog itself is not linked —
 * ClubMode stores TopDog match ids, not a team page, and a guessed URL that 404s
 * is worse than none.
 *
 * The plain-text half of every send is derived from this HTML (lib/email.ts),
 * so the wording reads as sentences on its own.
 */
export function helpfulLinks(token: string): string {
  const link = `${BASE}/captain/availability/${token}`;
  return `${PLAYER_LINKS_START}<div style="margin:24px 0 0;padding:14px 16px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px">
      <p style="font-size:12px;color:#64748b;margin:0 0 6px;text-transform:uppercase;letter-spacing:.06em">Helpful links</p>
      <p style="font-size:14px;color:#334155;margin:0 0 4px">
        <a href="${link}" style="color:#0369a1;font-weight:600">Your availability for every match</a>
      </p>
      <p style="font-size:13px;color:#475569;margin:0">
        Your captain builds lineups from your ClubMode availability. Update it here.
        The link is yours, no login needed.
      </p>
    </div>${PLAYER_LINKS_END}`;
}

/**
 * The foot of every CaptainMode email: parents and the other clubs' captains
 * are the people most likely to want this for their own team (Darrin,
 * 2026-09-18: "a great selling point"). Lands on the public CaptainMode page,
 * at the real match-page picture.
 */
const SEE_WHAT_I_SEE = `<p style="font-size:12px;color:#94a3b8;margin:28px 0 0;padding-top:14px;border-top:1px solid #e2e8f0">
      Sent with CaptainMode · <a href="https://clubmode.ai/captainmode#see" style="color:#64748b">See what the captain sees &rarr;</a>
    </p>`;

function button(href: string, label: string, bg: string, color = '#0f172a'): string {
  return `<a href="${href}" style="display:inline-block;padding:14px 22px;margin:4px 6px 4px 0;background:${bg};color:${color};text-decoration:none;border-radius:10px;font-weight:600;font-size:16px">${label}</a>`;
}

/**
 * Captain-authored overrides for one email kind.
 *
 * Deliberately narrow: a captain may retitle an email and add a note at the
 * top, but never hand-edit the body. The tokenized Yes/No/Maybe buttons, the
 * confirm link and the unsubscribe footer are the parts that actually make
 * these emails work, and a free-form HTML editor is the fastest way to lose
 * them. Everything below the note stays generated.
 */
export type EmailCustom = { subject?: string | null; intro?: string | null };

export type EmailVars = {
  team: string;
  name: string;
  when: string;
  opponent: string;
  home_away: string;
};

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** {team}, {name}, {when}, {opponent}, {home_away} — anything else is left alone. */
export function renderTemplate(tpl: string, vars: EmailVars): string {
  return tpl.replace(/\{(team|name|when|opponent|home_away)\}/g, (_, k) => vars[k as keyof EmailVars] ?? '');
}

function subjectOf(c: EmailCustom | undefined, fallback: string, vars: EmailVars): string {
  const t = (c?.subject || '').trim();
  return t ? renderTemplate(t, vars) : fallback;
}

/** Captain's note, rendered above the generated body. */
function introBlock(c: EmailCustom | undefined, vars: EmailVars): string {
  const raw = (c?.intro || '').trim();
  if (!raw) return '';
  const html = escapeHtml(renderTemplate(raw, vars)).replace(/\n/g, '<br>');
  return `<p style="font-size:16px;line-height:1.5;margin:0 0 16px;padding:12px 14px;background:#f8fafc;border-left:3px solid ${BRAND};border-radius:4px">${html}</p>`;
}

function varsFor(team: string, name: string, m: MatchInfo, tz?: string): EmailVars {
  return {
    team,
    name,
    when: formatMatchWhen(m.matchAt, tz),
    opponent: m.opponent || 'TBD',
    home_away: m.isHome ? 'home' : 'away',
  };
}

function matchLines(m: MatchInfo, tz?: string): string {
  const bits = [
    `<strong>${formatMatchWhen(m.matchAt, tz)}</strong>`,
    m.opponent ? `vs ${m.opponent}` : null,
    m.isHome ? 'home' : 'away',
  ].filter(Boolean);
  const extra = [
    m.location ? `📍 ${m.location}` : null,
    m.arrivalNote || null,
    m.opposingCaptainName
      ? `Opposing captain: ${m.opposingCaptainName}${m.opposingCaptainPhone ? ` · ${m.opposingCaptainPhone}` : ''}`
      : null,
    m.coachName ? `Our coach at the match: ${m.coachName}${m.coachPhone ? ` · ${m.coachPhone}` : ''}` : null,
  ].filter(Boolean);
  return `
    <p style="font-size:16px;margin:0 0 8px">${bits.join(' · ')}</p>
    ${extra.length ? `<p style="font-size:14px;color:#475569;margin:0 0 16px">${extra.join('<br>')}</p>` : ''}`;
}

/** Availability poll — one tap, no login. */
export function availabilityEmail(
  team: string,
  m: MatchInfo,
  r: Recipient,
  tz?: string,
  c?: EmailCustom,
): { to: string; subject: string; html: string } {
  const link = `${BASE}/captain/availability/${r.token}`;
  const vars = varsFor(team, r.name, m, tz);
  return {
    to: r.email,
    subject: subjectOf(c, `${team}: can you play ${formatMatchWhen(m.matchAt, tz)}?`, vars),
    html: shell(
      `Hi ${r.name} — can you play?`,
      `${introBlock(c, vars)}${matchLines(m, tz)}
       <div style="margin:20px 0">
         ${button(`${link}?m=${m.id}&r=yes`, '✓ Yes', BRAND)}
         ${button(`${link}?m=${m.id}&r=no`, '✗ No', '#e2e8f0')}
         ${button(`${link}?m=${m.id}&r=maybe`, '? Maybe', '#e2e8f0')}
       </div>
       <p style="font-size:14px;color:#475569">Or <a href="${link}" style="color:#0369a1">see your whole schedule</a>.</p>`,
      'One tap — no login needed.',
      r.token,
    ),
  };
}

/** Reminder to players who never answered the poll. */
export function nudgeEmail(
  team: string,
  m: MatchInfo,
  r: Recipient,
  tz?: string,
  c?: EmailCustom,
): { to: string; subject: string; html: string } {
  const link = `${BASE}/captain/availability/${r.token}`;
  const vars = varsFor(team, r.name, m, tz);
  return {
    to: r.email,
    subject: subjectOf(c, `Still need your answer — ${team} ${formatMatchWhen(m.matchAt, tz)}`, vars),
    html: shell(
      `${r.name}, your captain still needs an answer`,
      `${introBlock(c, vars)}${matchLines(m, tz)}
       <div style="margin:20px 0">
         ${button(`${link}?m=${m.id}&r=yes`, '✓ Yes', BRAND)}
         ${button(`${link}?m=${m.id}&r=no`, '✗ No', '#e2e8f0')}
         ${button(`${link}?m=${m.id}&r=maybe`, '? Maybe', '#e2e8f0')}
       </div>`,
      'One tap — no login needed.',
      r.token,
    ),
  };
}

export type AvailabilityAnswer = 'yes' | 'no' | 'maybe';

const ANSWER_LABEL: Record<AvailabilityAnswer, string> = {
  yes: 'Available',
  no: 'Not available',
  maybe: 'Maybe',
};

/** "Tue, Nov 24" in club time — the day the lineup email goes out. */
function dayOf(iso: string, tz?: string): string {
  return new Intl.DateTimeFormat('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    timeZone: tz || CLUB_TZ,
  }).format(new Date(iso));
}

/**
 * Availability check — a couple of days before the captain builds the lineup,
 * every player sees the answer we have on file for them.
 *
 * Asked for by a Fall B2/B3 player: tell me what you think I said, and when
 * the lineup goes out, so I only act if it's wrong. A player who already
 * answered gets ONE link to her page, not one-tap answer buttons: those buttons
 * record on arrival, and a mail scanner opening all three must never be able to
 * overwrite an answer she already gave. A player with no answer gets the usual
 * one-tap buttons — there is nothing of hers to overwrite.
 *
 * @param lineupAt  When the lineup email is scheduled, or null when the
 *   captain sends it by hand (then the date is left out rather than guessed).
 */
export function availabilityCheckEmail(
  team: string,
  m: MatchInfo,
  r: Recipient,
  answer: AvailabilityAnswer | null,
  lineupAt: string | null,
  tz?: string,
  c?: EmailCustom,
): { to: string; subject: string; html: string } {
  const link = `${BASE}/captain/availability/${r.token}`;
  const vars = varsFor(team, r.name, m, tz);
  const when = formatMatchWhen(m.matchAt, tz);
  const lineupLine = lineupAt
    ? `The lineup goes out on <strong>${dayOf(lineupAt, tz)}</strong>.`
    : 'Your captain builds the lineup from these answers.';

  const status = answer
    ? `<div style="margin:16px 0;padding:14px 16px;border-radius:10px;background:#f0fdf4;border:1px solid #bbf7d0">
         <p style="font-size:16px;margin:0 0 6px">You're marked as <strong>${ANSWER_LABEL[answer]}</strong> for this match.</p>
         <p style="font-size:14px;color:#475569;margin:0">If this is right, there's no need to do anything. ${lineupLine}</p>
       </div>
       <div style="margin:16px 0 8px">${button(link, 'Change my answer', '#e2e8f0')}</div>`
    : `<div style="margin:16px 0;padding:14px 16px;border-radius:10px;background:#fffbeb;border:1px solid #fcd34d">
         <p style="font-size:16px;margin:0 0 6px;color:#92400e"><strong>We don't have an answer from you yet.</strong></p>
         <p style="font-size:14px;color:#78350f;margin:0">Tap one so your captain can count you in or out. ${lineupLine}</p>
       </div>
       <div style="margin:16px 0 8px">
         ${button(`${link}?m=${m.id}&r=yes`, '✓ Available', BRAND)}
         ${button(`${link}?m=${m.id}&r=no`, '✗ Not available', '#e2e8f0')}
         ${button(`${link}?m=${m.id}&r=maybe`, '? Maybe', '#e2e8f0')}
       </div>`;

  return {
    to: r.email,
    subject: subjectOf(
      c,
      answer
        ? `${team} ${when}: you're marked ${ANSWER_LABEL[answer]}`
        : `${team} ${when}: we don't have your answer yet`,
      vars,
    ),
    html: shell(
      `Hi ${escapeHtml(r.name)}, checking your availability`,
      `${introBlock(c, vars)}${matchLines(m, tz)}${status}`,
      'No login needed.',
      r.token,
    ),
  };
}

/** Pre-season intake — partners, side, days out. Sent once before the season. */
export function preseasonIntakeEmail(
  team: string,
  r: Recipient,
  opts?: { reminder?: boolean },
): { to: string; subject: string; html: string } {
  const link = `${BASE}/captain/intake/${r.token}`;
  const reminder = opts?.reminder === true;
  return {
    to: r.email,
    subject: reminder
      ? `Still need your answers — ${team}`
      : `${team}: a minute of setup before the season`,
    html: shell(
      reminder ? `${r.name}, your captain is still waiting` : `Hi ${r.name} — welcome to ${team}`,
      `<p style="font-size:16px;margin:0 0 8px">
         Before the season starts, tell your captain how you like to play. It takes a minute and it
         shapes every lineup you get put in.
       </p>
       <p style="font-size:14px;color:#475569;margin:0 0 16px">
         Who you partner best with (in order) · which side you return on ·
         any days you can never play · anything else we should know.
       </p>
       <div style="margin:20px 0">${button(link, 'Fill this in', BRAND)}</div>
       <p style="font-size:14px;color:#475569">
         You can come back to the same link any time to change your answers.
       </p>`,
      'No login needed — this link is yours.',
      r.token,
    ),
  };
}

export type LineupRow = {
  courtNumber: number;
  /** 'exhibition' = JTT home: the unscored 4th court for whoever is off that round. */
  courtType: 'singles' | 'doubles' | 'exhibition';
  names: string[];
  /** JTT: the round the line is played in. Groups the table by round when set. */
  round?: number | null;
  /** JTT home: "Resting this round" on the row of children who take a round off. */
  label?: string;
};

/** Labels from the whole sheet: Singles 1–4, Doubles 1–4 (see lineNames). */
const lineupLabeller = (rows: LineupRow[]) => {
  const names = lineNames(rows.filter((r) => r.courtType !== 'exhibition'));
  return (row: LineupRow) =>
    row.courtType === 'exhibition' ? (row.label ?? 'Exhibition court') : (names.get(row.courtNumber) ?? `Line ${row.courtNumber}`);
};

/** Singles, then doubles, then the exhibition court, within a round. */
const rowTypeRank = (row: LineupRow) =>
  row.courtType === 'singles' ? 0 : row.courtType === 'doubles' ? 1 : 2;

/** "Singles rotate… first in line next match: A, B" — JTT, when someone is owed. */
function singlesNote(names: string[] | null | undefined): string {
  if (!names?.length) return '';
  const list =
    names.length === 1
      ? names[0]
      : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
  return `<p style="font-size:14px;margin:0 0 16px;padding:10px 14px;background:#f8fafc;border-left:3px solid ${BRAND};border-radius:4px">
    <strong>Singles rotate through the season.</strong> First in line for singles at the next match: ${list}.
  </p>`;
}

/**
 * Lineup, 7 days out. Goes to the WHOLE team so nobody has to ask whether
 * they're playing; players who are in it get a Confirm button.
 */
export function lineupEmail(
  team: string,
  m: MatchInfo,
  rows: LineupRow[],
  r: Recipient,
  isPlaying: boolean,
  tz?: string,
  c?: EmailCustom,
): { to: string; subject: string; html: string } {
  /*
   * JTT: grouped by round, the way the match is played — a parent needs to
   * know WHEN their child is on, not just which line. Adult sheets have no
   * rounds and keep the plain court list.
   */
  const lineupLineLabel = lineupLabeller(rows);
  const byRound = rows.some((row) => row.round);
  const ordered = byRound
    ? [...rows].sort(
        (a, b) =>
          (a.round ?? 99) - (b.round ?? 99) ||
          rowTypeRank(a) - rowTypeRank(b) ||
          a.courtNumber - b.courtNumber,
      )
    : rows;

  let table = '';
  let lastRound: number | null | undefined;
  for (const row of ordered) {
    if (byRound && row.round !== lastRound) {
      lastRound = row.round;
      table += `
      <tr>
        <td colspan="2" style="padding:14px 12px 6px;border-bottom:2px solid #0f172a;font-weight:700;font-size:13px;letter-spacing:.04em;text-transform:uppercase;color:#0f172a">
          ${row.round ? `Round ${row.round}` : 'Other'}
        </td>
      </tr>`;
    }
    table += `
      <tr>
        <td style="padding:8px 12px;border-bottom:1px solid #e2e8f0;white-space:nowrap;color:#64748b;font-size:13px">
          ${lineupLineLabel(row)}
        </td>
        <td style="padding:8px 12px;border-bottom:1px solid #e2e8f0;font-size:15px">${row.names.join(row.courtType === 'exhibition' ? ', ' : ' / ')}</td>
      </tr>`;
  }

  /*
   * A line nobody is on. Without this the table simply ended at Doubles 3 and
   * nobody could tell that Doubles 4 was about to be defaulted, or that two
   * people saying yes would save it. JTT shares its lines across rounds, so a
   * missing row there isn't a defaulted line — adult sheets only.
   */
  const scored = rows.filter(
    (row): row is LineupRow & { courtType: 'singles' | 'doubles' } => row.courtType !== 'exhibition',
  );
  const open = byRound ? [] : openLines(m, scored);
  const nonEmpty = rows.filter((row) => hasPlayers(row.names));
  if (open.length && nonEmpty.length !== rows.length) {
    table = '';
    for (const row of nonEmpty) {
      table += `
      <tr>
        <td style="padding:8px 12px;border-bottom:1px solid #e2e8f0;white-space:nowrap;color:#64748b;font-size:13px">
          ${lineupLineLabel(row)}
        </td>
        <td style="padding:8px 12px;border-bottom:1px solid #e2e8f0;font-size:15px">${row.names.join(' / ')}</td>
      </tr>`;
    }
  }
  const openRows = open
    .map(
      (l) => `
      <tr>
        <td style="padding:8px 12px;border-bottom:1px solid #e2e8f0;white-space:nowrap;color:#b45309;font-size:13px">
          ${openLineLabel(l)}
        </td>
        <td style="padding:8px 12px;border-bottom:1px solid #e2e8f0;font-size:15px;color:#b45309">
          <em>No players yet: defaulted unless ${l.courtType === 'doubles' ? 'two players step' : 'someone steps'} up</em>
        </td>
      </tr>`,
    )
    .join('');
  const shortNotice = open.length
    ? `<div style="margin:0 0 16px;padding:12px 14px;border-radius:10px;background:#fffbeb;border:1px solid #fcd34d">
         <p style="font-size:15px;margin:0 0 6px;color:#92400e"><strong>We're short: ${openLinesText(open)} will be defaulted unless ${playersNeededText(open)} can play.</strong></p>
         ${
           isPlaying
             ? `<p style="font-size:14px;margin:0;color:#78350f">You're in the lineup. If you know a teammate who could make it, nudge them to update their availability or tell your captain.</p>`
             : `<p style="font-size:14px;margin:0 0 10px;color:#78350f">If your plans have changed and you can play, say so now and your captain will put you in.</p>
                ${button(`${BASE}/captain/availability/${r.token}`, 'I can play after all', BRAND)}`
         }
       </div>`
    : '';

  // A JTT child can be on up to three lines — name every one, with its round.
  // The resting row is not a court they are on.
  const mine = ordered.filter((row) => !row.label && row.names.includes(r.name));
  const courtLabel = mine.length
    ? mine.map((row) => `${lineupLineLabel(row)}${row.round ? ` (round ${row.round})` : ''}`).join(', ')
    : null;

  // Say it in words, not just in the table: a JTT parent scanning eight lines
  // for their child's name three times is exactly the reading this saves.
  const confirm = isPlaying
    ? `${courtLabel ? `<p style="font-size:16px;margin:8px 0"><strong>You're on ${courtLabel}</strong></p>` : ''}
       <div style="margin:20px 0 8px">
         ${button(`${BASE}/api/captain/confirm/${r.token}/${m.id}/yes`, "✓ Yes — I'll be there", BRAND)}
         ${button(`${BASE}/captain/confirm/${r.token}/${m.id}?a=out`, '✗ Sorry — I can’t play', '#fee2e2', '#991b1b')}
       </div>
       <p style="font-size:14px;color:#475569;margin:0 0 4px">
         You're in this lineup — please tap one so your captain knows. If you have to pull out,
         say so now and your captain can find a sub while there's still time.
       </p>
       ${calendarBlock(team, m, courtLabel, r.token, tz)}`
    : `<p style="font-size:14px;color:#475569">You're not in this lineup, but here it is so you're in the loop.</p>`;

  const vars = varsFor(team, r.name, m, tz);
  return {
    to: r.email,
    subject: subjectOf(
      c,
      `${team} lineup — ${formatMatchWhen(m.matchAt, tz)}${open.length ? ` — need ${playersNeededText(open)}` : ''}`,
      vars,
    ),
    html: shell(
      'Here’s the lineup',
      `${introBlock(c, vars)}${shortNotice}${matchLines(m, tz)}
       <table style="width:100%;border-collapse:collapse;margin:12px 0">${table}${openRows}</table>
       ${singlesNote(m.singlesNextUp)}
       ${confirm}`,
      undefined,
      r.token,
    ),
  };
}

/**
 * Add-to-calendar pair. Two links because no email client will tell us which
 * ecosystem the reader is in: Google takes a TEMPLATE url, Apple and Outlook
 * take a served .ics. Both carry the court, the location and the arrival note,
 * so the event on the player's phone is the whole briefing.
 */
function calendarBlock(
  team: string,
  m: MatchInfo,
  court: string | null,
  token: string,
  tz?: string,
): string {
  const gcal = googleCalendarUrl(matchEvent(team, m, court, { timeZone: tz }));
  const ics = `${BASE}/api/captain/calendar/${token}/${m.id}`;
  return `
    <div style="margin:18px 0 4px;padding-top:16px;border-top:1px solid #e2e8f0">
      <p style="font-size:13px;color:#64748b;margin:0 0 8px;text-transform:uppercase;letter-spacing:.06em">
        Put it on your calendar
      </p>
      ${button(gcal, '📅 Google Calendar', '#e2e8f0')}
      ${button(ics, '📅 Apple / Outlook', '#e2e8f0')}
      <p style="font-size:12px;color:#94a3b8;margin:6px 0 0">
        Includes your court, the address and the arrival time, with reminders the night
        before and an hour out.
      </p>
    </div>`;
}

/** Day-before reminder for players who are actually playing. */
export function matchReminderEmail(
  team: string,
  m: MatchInfo,
  r: Recipient,
  yourCourt: string | null,
  tz?: string,
  c?: EmailCustom,
): { to: string; subject: string; html: string } {
  const vars = varsFor(team, r.name, m, tz);
  return {
    to: r.email,
    subject: subjectOf(c, `Tomorrow: ${team} ${formatMatchWhen(m.matchAt, tz)}`, vars),
    html: shell(
      `See you tomorrow, ${r.name}`,
      `${introBlock(c, vars)}${matchLines(m, tz)}
       ${yourCourt ? `<p style="font-size:16px;margin:8px 0"><strong>You're on ${yourCourt}</strong></p>` : ''}
       ${calendarBlock(team, m, yourCourt, r.token, tz)}
       <p style="font-size:13px;color:#64748b;margin:14px 0 0">
         Something come up? <a href="${BASE}/captain/confirm/${r.token}/${m.id}?a=out" style="color:#b91c1c">Let your captain know you can't make it</a>.
       </p>`,
      undefined,
      r.token,
    ),
  };
}

/**
 * The host club's details, sent to the players in a lineup that already went
 * out without them — warm-up time, check-in, parking, who their captain is.
 * Only ever to the players on this match's courts: the rest of the roster isn't
 * going.
 */
export function hostUpdateEmail(
  team: string,
  m: MatchInfo,
  r: Recipient,
  yourCourt: string | null,
  tz?: string,
): { to: string; subject: string; html: string } {
  return {
    to: r.email,
    subject: `${team}: details for ${m.isHome ? '' : 'the away match '}${formatMatchWhen(m.matchAt, tz)}${m.opponent ? ` at ${m.opponent}` : ''}`,
    html: shell(
      `Match details from ${m.opponent || 'the host club'}`,
      `<p style="font-size:15px;margin:0 0 12px">Hi ${r.name}, here's what the host club sent about the match you're playing.</p>
       ${matchLines(m, tz)}
       ${yourCourt ? `<p style="font-size:16px;margin:8px 0"><strong>You're on ${yourCourt}</strong></p>` : ''}
       ${calendarBlock(team, m, yourCourt, r.token, tz)}
       <p style="font-size:13px;color:#64748b;margin:14px 0 0">
         Something come up? <a href="${BASE}/captain/confirm/${r.token}/${m.id}?a=out" style="color:#b91c1c">Let your captain know you can't make it</a>.
       </p>`,
      undefined,
      r.token,
    ),
  };
}

/**
 * Straight to the captain the moment a player pulls out of a committed lineup.
 * This is the whole point of the decline button — a withdrawal that sits unread
 * in a group text until match morning is worse than no button at all.
 */
export function withdrawalAlertEmail(
  to: string,
  team: string,
  m: MatchInfo,
  playerName: string,
  court: string | null,
  note: string | null,
  teamId: string,
  tz?: string,
): { to: string; subject: string; html: string } {
  return {
    to,
    subject: `${playerName} pulled out — ${team} ${formatMatchWhen(m.matchAt, tz)}`,
    html: shell(
      `${playerName} can’t play`,
      `${matchLines(m, tz)}
       <p style="font-size:16px;margin:0 0 8px">
         <strong>${escapeHtml(playerName)}</strong> was in the lineup${court ? ` on <strong>${court}</strong>` : ''}
         and has just withdrawn.
       </p>
       ${
         note
           ? `<p style="font-size:15px;margin:0 0 16px;padding:12px 14px;background:#f8fafc;border-left:3px solid #fca5a5;border-radius:4px">
                “${escapeHtml(note)}”
              </p>`
           : ''
       }
       <p style="font-size:14px;color:#475569;margin:0 0 16px">
         Their availability for this match is now <strong>No</strong>, so the lineup builder won't
         put them back. Open the match to slot someone else in or blast the subs.
       </p>
       <div style="margin:8px 0">
         ${button(`${BASE}/captain/${teamId}/match/${m.id}`, 'Open the match →', BRAND)}
       </div>`,
      'Sent automatically by CaptainMode.',
    ),
  };
}

/**
 * A player said they CAN play a match whose lineup is short a line. The lineup
 * email tells the team "Doubles 4 is defaulted unless two players step up";
 * this is the other half, so the captain hears the moment someone does instead
 * of finding it on the match page the night before.
 */
export function stepUpAlertEmail(
  to: string,
  team: string,
  m: MatchInfo,
  playerName: string,
  open: OpenLine[],
  teamId: string,
  tz?: string,
): { to: string; subject: string; html: string } {
  return {
    to,
    subject: `${playerName} can play — ${team} ${formatMatchWhen(m.matchAt, tz)}`,
    html: shell(
      `${playerName} can play after all`,
      `${matchLines(m, tz)}
       <p style="font-size:16px;margin:0 0 8px">
         ${escapeHtml(playerName)} just marked themselves <strong>available</strong>. The lineup is still
         short: ${openLinesText(open)} (${playersNeededText(open)} needed).
       </p>
       <p style="font-size:14px;color:#475569;margin:0 0 16px">
         They aren't in the lineup yet. Open the match to put them on a line, then resend the lineup.
       </p>
       <div style="margin:8px 0">
         ${button(`${BASE}/captain/${teamId}/match/${m.id}`, 'Open the match →', BRAND)}
       </div>`,
      'Sent automatically by CaptainMode.',
    ),
  };
}

/**
 * Sub blast — goes to every eligible sub at once. First to tap Claim gets it;
 * the claim route resolves the race in a single UPDATE.
 */
export function subRequestEmail(
  team: string,
  m: MatchInfo,
  requestToken: string,
  r: Recipient,
  tz?: string,
): { to: string; subject: string; html: string } {
  const link = `${BASE}/captain/claim/${requestToken}/${r.token}`;
  return {
    to: r.email,
    subject: `Can you sub for ${team}? ${formatMatchWhen(m.matchAt, tz)}`,
    html: shell(
      `${r.name} — we need a sub`,
      `${matchLines(m, tz)}
       <div style="margin:20px 0">${button(link, '✓ I can play — claim this spot', BRAND)}</div>
       <p style="font-size:14px;color:#475569">First to claim gets the spot, so tap quickly if you can make it.</p>`,
      undefined,
      r.token,
    ),
  };
}

/**
 * Season-wide availability request — one email covering the whole schedule.
 * Cheaper than nine per-match polls and it lets a player block out the season in
 * a single sitting, which is what actually gets a roster to 100%.
 */
export function seasonAvailabilityEmail(
  team: string,
  matches: MatchInfo[],
  r: Recipient,
  opts?: {
    tz?: string;
    reminder?: boolean;
    answered?: number;
    pending?: MatchInfo[];
    /** The captain chose only some of the season's matches to ask about. */
    subset?: boolean;
  },
): { to: string; subject: string; html: string } {
  const tz = opts?.tz;
  const pending = opts?.pending ?? [];
  const pendingNote = pending.length
    ? `<p style="font-size:14px;line-height:1.5;color:#475569;margin:14px 0 0">
         Not on this list yet: ${pending.length} away match${pending.length === 1 ? '' : 'es'} whose
         day the other club hasn't posted (${pending
           .map((m) => `${escapeHtml(m.opponent || 'TBD')}, ${weekOfLabel(m.matchAt, tz || CLUB_TZ)}`)
           .join('; ')}). We'll ask about ${pending.length === 1 ? 'it' : 'those'} once the
         date${pending.length === 1 ? ' is' : 's are'} set.
       </p>`
    : '';
  // A subset send opens the player page on just those matches.
  const link = `${BASE}/captain/availability/${r.token}${
    opts?.subset ? `?only=${matches.map((m) => m.id).join(',')}` : ''
  }`;
  const left = opts?.answered != null ? matches.length - opts.answered : matches.length;

  const rows = matches
    .map((m) => {
      const d = new Date(m.matchAt);
      const day = new Intl.DateTimeFormat('en-US', {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
        timeZone: tz || CLUB_TZ,
      }).format(d);
      const time = new Intl.DateTimeFormat('en-US', {
        hour: 'numeric',
        minute: '2-digit',
        timeZone: tz || CLUB_TZ,
      }).format(d);
      const where = [m.isHome ? 'Home' : 'Away', m.location || m.opponent || null]
        .filter(Boolean)
        .join(' · ');
      return `
        <tr>
          <td style="padding:10px 10px 10px 0;border-bottom:1px solid #e2e8f0;font-size:15px;font-weight:700;color:${INK};white-space:nowrap">${day}</td>
          <td style="padding:10px;border-bottom:1px solid #e2e8f0;font-size:15px;font-weight:700;color:${INK};white-space:nowrap">${time}</td>
          <td style="padding:10px 0 10px 10px;border-bottom:1px solid #e2e8f0;font-size:14px;color:#475569">
            ${m.opponent ? `vs ${m.opponent}<br>` : ''}<span style="color:#64748b">${where}</span>
          </td>
        </tr>`;
    })
    .join('');

  const title = opts?.reminder
    ? `${r.name}, we still need ${left} date${left === 1 ? '' : 's'} from you`
    : `Hi ${r.name} — your ${team} availability`;

  return {
    to: r.email,
    subject: opts?.reminder
      ? `Reminder: ${team} availability (${left} date${left === 1 ? '' : 's'} left)`
      : opts?.subset
        ? `${team}: can you play ${matches.length === 1 ? 'this match' : `these ${matches.length} matches`}?`
        : `${team}: mark your availability for all ${matches.length} matches`,
    html: shell(
      title,
      `<p style="font-size:16px;line-height:1.5;margin:0 0 18px">
         ${
           opts?.subset
             ? `Your captain is asking about ${matches.length === 1 ? 'this match' : `these ${matches.length} matches`} first.`
             : pending.length
               ? 'Here are the match dates that are set.'
               : 'The schedule is final.'
         } Open your personal page and tap <strong>Yes</strong>,
         <strong>No</strong>, or <strong>Maybe</strong> for each of the ${matches.length} match dates
         below. It takes about a minute, and you can change an answer any time.
       </p>
       <div style="margin:0 0 24px">${button(link, `Enter my availability →`, BRAND)}</div>
       <table style="border-collapse:collapse;width:100%;margin:0 0 8px">
         <tr>
           <th align="left" style="padding:0 10px 6px 0;font-size:11px;letter-spacing:.08em;text-transform:uppercase;color:#64748b">Date</th>
           <th align="left" style="padding:0 10px 6px;font-size:11px;letter-spacing:.08em;text-transform:uppercase;color:#64748b">Time</th>
           <th align="left" style="padding:0 0 6px 10px;font-size:11px;letter-spacing:.08em;text-transform:uppercase;color:#64748b">Match</th>
         </tr>
         ${rows}
       </table>
       ${pendingNote}
       <div style="margin:20px 0 0">
         ${button(
           `${BASE}/api/captain/calendar/${r.token}`,
           opts?.subset ? '📅 Add every match date to my calendar' : `📅 Add all ${matches.length} to my calendar`,
           '#e2e8f0',
         )}
       </div>
       <p style="font-size:13px;color:#64748b;margin:8px 0 0">
         Works on iPhone, Google Calendar and Outlook. Every match comes with a reminder the night
         before and an hour ahead.
       </p>
       <p style="font-size:14px;color:#475569;margin:18px 0 0">
         No login, no app — the link above is yours for the whole season. Bookmark it.
       </p>`,
      'Sent by your captain through ClubMode.',
      r.token,
    ),
  };
}

/**
 * The captain's own address, for Reply-To. Mail leaves from a no-reply
 * sender, and without this a parent's "we'll be late" or another club's
 * "we have 8 kids" goes nowhere.
 */
async function captainReplyTo(userId: string | null): Promise<string | undefined> {
  if (!userId) return undefined;
  try {
    const { data } = await getSupabaseAdmin().auth.admin.getUserById(userId);
    return data?.user?.email || undefined;
  } catch {
    return undefined;
  }
}

export async function sendAll(
  billingUserId: string | null,
  payloads: { to: string; subject: string; html: string; replyTo?: string }[],
): Promise<SafeSendResult[]> {
  if (!payloads.length) return [];
  const replyTo = await captainReplyTo(billingUserId);
  return sendBilledEmails(
    billingUserId,
    payloads.map((p) => ({ ...p, replyTo: p.replyTo ?? replyTo })),
  );
}

/**
 * The pre-match note to the OPPOSING captain when we're hosting.
 *
 * Unlike every other email in this file, the recipient is not one of our
 * players and has no token — they are a captain at another club. So there are
 * no Yes/No buttons, no confirm link and no unsubscribe footer: this is a
 * person-to-person courtesy note, and dressing it up as a system email makes it
 * read worse, not better.
 *
 * `hostNotes` is the venue blurb (parking, ice, restrooms, warmup courts) and
 * lives on the team, because it is identical for every home match and nobody
 * should retype it eight times a season.
 */
/**
 * How many lines of a saved lineup are actually confirmed: every seat the
 * line needs (one for singles, two for doubles) has a player who said yes and
 * hasn't since pulled out. A seat with a name on it is not a yes.
 */
export function confirmedLineCount(
  courts: {
    court_type: 'singles' | 'doubles' | string;
    player1_id: string | null;
    player2_id: string | null;
    player1_confirmed_at: string | null;
    player2_confirmed_at: string | null;
    player1_declined_at?: string | null;
    player2_declined_at?: string | null;
  }[],
): number {
  const seatIn = (id: string | null, yes: string | null, no?: string | null) => !!id && !!yes && !no;
  return courts.filter((c) => {
    const one = seatIn(c.player1_id, c.player1_confirmed_at, c.player1_declined_at);
    if (c.court_type !== 'doubles') return one;
    return one && seatIn(c.player2_id, c.player2_confirmed_at, c.player2_declined_at);
  }).length;
}

/** The sentence the hosting email uses when the captain hasn't written their own. */
export function defaultLinesNote(
  lineCount?: number | null,
  opts?: {
    /**
     * Lines whose players have all said yes (see confirmedLineCount). The
     * "all N lines covered" promise goes to another club, so it is only made
     * when every line is confirmed — unknown counts as none.
     */
    confirmedLines?: number | null;
    /** Courts the host is running the match on. */
    courtFormat?: number | null;
    /** Junior Team Tennis: lines are shared, so the ask is different. */
    singlesCourts?: number | null;
    doublesCourts?: number | null;
    minPlayers?: number | null;
  },
): string {
  /*
   * Junior Team Tennis gets its own sentence because the question between two
   * JTT captains is not "have you filled your lines" — the children share the
   * eight lines between them — it is HOW MANY ARE COMING and HOW MANY COURTS
   * the host has. Those two numbers decide whether the afternoon is three
   * rounds or five, and they are what the visiting captain writes back to ask
   * when the email doesn't say.
   */
  const singles = opts?.singlesCourts ?? 0;
  const doubles = opts?.doublesCourts ?? 0;
  const min = opts?.minPlayers ?? 0;
  if (min > 0 && singles + doubles > 0) {
    // Written the way one coach tells another, not as a rulebook: the other
    // captain knows JTT; what they don't know is OUR courts and rounds.
    // Darrin's own wording (2026-09-18): the format in one line, then the ask.
    const f = opts?.courtFormat;
    return [
      f ? `We'll be running a ${f}-court format.` : null,
      "Could you let me know roughly how many players you're bringing?",
    ]
      .filter(Boolean)
      .join(' ');
  }

  if (!lineCount || lineCount <= 0) return '';
  if ((opts?.confirmedLines ?? 0) >= lineCount) {
    return `We've got all ${lineCount} lines covered. If you end up short on any, just let me know so we can plan the courts.`;
  }
  // Not every line has said yes yet: make no claim about our side, keep the ask.
  return 'If you end up short on any lines, just let me know so we can plan the courts.';
}

/**
 * The default hosting note as PLAIN TEXT, ready to drop into an editor.
 *
 * Split out from the HTML builder so the captain edits real prose rather than
 * filling four fields around a fixed skeleton. Match details change enough
 * week to week — a line defaulted in advance, a court closed, a different
 * warmup time — that a template with a couple of editable slots was always
 * going to be wrong at the wrong moment.
 */
export function hostingBodyText(
  m: MatchInfo,
  opts: {
    opposingCaptainName?: string | null;
    clubName: string;
    address?: string | null;
    hostNotes?: string | null;
    lineCount?: number | null;
    /** Lines whose players have all confirmed — gates the "all covered" line. */
    confirmedLines?: number | null;
    linesNote?: string | null;
    /** Passed straight to defaultLinesNote — see the JTT branch there. */
    courtFormat?: number | null;
    singlesCourts?: number | null;
    doublesCourts?: number | null;
    minPlayers?: number | null;
    fromName?: string | null;
    fromTitle?: string | null;
    fromPhone?: string | null;
  },
  tz?: string,
): string {
  const when = formatMatchWhen(m.matchAt, tz);
  const greeting = opts.opposingCaptainName?.trim()
    ? `Hi ${opts.opposingCaptainName.trim().split(/\s+/)[0]},`
    : 'Hi there,';
  // JTT: warm-up courts open half an hour before the match (Darrin's note).
  const warmup =
    opts.minPlayers && opts.minPlayers > 0
      ? ` Warm-up courts available at ${new Intl.DateTimeFormat('en-US', {
          hour: 'numeric',
          minute: '2-digit',
          timeZone: tz || CLUB_TZ,
        }).format(new Date(new Date(m.matchAt).getTime() - 30 * 60_000))}.`
      : '';

  const linesText =
    opts.linesNote !== undefined && opts.linesNote !== null
      ? opts.linesNote.trim()
      : defaultLinesNote(opts.lineCount, {
          confirmedLines: opts.confirmedLines,
          courtFormat: opts.courtFormat,
          singlesCourts: opts.singlesCourts,
          doublesCourts: opts.doublesCourts,
          minPlayers: opts.minPlayers,
        });

  const blocks = [
    greeting,
    `Looking forward to hosting your team ${when}.${warmup}`,
    [opts.clubName, opts.address].filter(Boolean).join('\n'),
    (opts.hostNotes || '').trim(),
    linesText,
    'Thanks, and see you then!',
    [opts.fromName, opts.fromTitle, opts.fromPhone].filter(Boolean).join('\n'),
  ].filter((b) => b && b.trim());

  return blocks.join('\n\n');
}

/** Turn the captain's plain text into the email body, preserving bullets. */
function textToHtml(text: string): string {
  return text
    .split(/\n{2,}/)
    .map((para) => para.trim())
    .filter(Boolean)
    .map((para) => {
      const lines = para.split(/\n/).map((l) => l.trim()).filter(Boolean);
      const bulleted = lines.length > 1 && lines.every((l) => /^[-•*]/.test(l));
      if (bulleted) {
        return `<ul style="font-size:15px;margin:10px 0;padding-left:20px">${lines
          .map((l) => `<li style="margin:4px 0">${l.replace(/^[-•*]\s*/, '')}</li>`)
          .join('')}</ul>`;
      }
      return `<p style="font-size:15px;margin:10px 0">${lines.join('<br>')}</p>`;
    })
    .join('');
}

export function defaultHostingSubject(
  team: string,
  m: MatchInfo,
  clubName: string,
  tz?: string,
): string {
  return `${formatMatchWhen(m.matchAt, tz)} — ${team} vs ${m.opponent || 'your team'} at ${clubName}`;
}

/**
 * The pre-match note to the OPPOSING captain when we're hosting.
 *
 * Unlike every other email in this file the recipient is not one of our players
 * and has no token — she is a captain at another club. There are no Yes/No
 * buttons, no confirm link and no unsubscribe footer to protect, which is
 * exactly why the whole body is safe to hand over to the captain to edit. The
 * only thing this function adds around it is the shell and the CaptainMode
 * credit.
 */
export function opponentHostingEmail(
  team: string,
  m: MatchInfo,
  opts: {
    to: string;
    clubName: string;
    /** The captain's own words. Falls back to hostingBodyText(). */
    bodyText: string;
    subject?: string | null;
  },
  tz?: string,
): { to: string; subject: string; html: string } {
  /**
   * The only marketing surface in CaptainMode, and the best one we have.
   *
   * This lands in the inbox of a captain at ANOTHER club who is doing all of
   * this by group text, roughly eight times a season, from a club that is a
   * plausible customer. It leans on the email itself as the proof: it arrived
   * early, complete and unprompted, which is exactly what she never manages.
   *
   * Deliberately outside the editable body — it is our line, not the captain's,
   * and one muted line is the most it can be without the email reading as spam
   * rather than a courtesy from a fellow captain.
   */
  // The CaptainMode line comes from shell() — the same "See what the captain
  // sees" foot every CaptainMode email carries.

  return {
    to: opts.to,
    subject:
      (opts.subject || '').trim() ||
      (m.isHome
        ? defaultHostingSubject(team, m, opts.clubName, tz)
        : defaultVisitingSubject(team, m, tz)),
    // The same builder sends both directions. Away, the body already reads as
    // a visiting captain ("what time would you like us there?"), so a header
    // saying we are hosting contradicts the sentence underneath it.
    html: shell(
      m.isHome ? 'Looking forward to hosting you' : 'Confirming our match',
      textToHtml(opts.bodyText),
    ),
  };
}

/**
 * The match recap — the only email in this file that goes out AFTER a match.
 *
 * The captain owns the voice (subject + body, from her win or loss template);
 * the scoreboard, the season record and the next fixture are generated, because
 * those are the parts she would otherwise be retyping from the app she just
 * typed them into.
 *
 * The reader's own court is highlighted. A recap that makes each player find
 * their line in a table of six gets skimmed; one that says "you took court 3"
 * gets read.
 */
export function matchRecapEmail(
  team: string,
  m: MatchInfo,
  r: Recipient,
  opts: {
    subject: string;
    /** The captain's words, already variable-substituted. */
    bodyText: string;
    outcome: 'win' | 'loss' | 'tie';
    scoreline: string;
    courts: RecapCourtRow[];
    /** Season record label ("3-1"), or null to leave it out. */
    record?: string | null;
    nextMatch?: MatchInfo | null;
  },
  tz?: string,
): { to: string; subject: string; html: string } {
  const headline =
    opts.outcome === 'win'
      ? `We beat ${m.opponent || 'them'} ${opts.scoreline}`
      : opts.outcome === 'loss'
        ? `${m.opponent || 'They'} took it ${opts.scoreline}`
        : `We split with ${m.opponent || 'them'} ${opts.scoreline}`;

  const accent =
    opts.outcome === 'win' ? BRAND : opts.outcome === 'loss' ? '#fca5a5' : '#7dd3fc';

  const recapNames = lineNames(opts.courts);
  const rows = opts.courts
    .map((c) => {
      const mine = c.playerIds.includes(r.playerId);
      const result =
        c.won === true
          ? `<span style="color:#15803d;font-weight:700">W</span>`
          : c.won === false
            ? `<span style="color:#b91c1c;font-weight:700">L</span>`
            : `<span style="color:#94a3b8">—</span>`;
      const score = c.defaulted ? 'Default' : c.score || '—';
      return `
      <tr${mine ? ` style="background:#f8fafc"` : ''}>
        <td style="padding:9px 12px 9px 10px;border-bottom:1px solid #e2e8f0;white-space:nowrap;color:#64748b;font-size:12px">
          ${recapNames.get(c.courtNumber) ?? `Line ${c.courtNumber}`}
        </td>
        <td style="padding:9px 12px;border-bottom:1px solid #e2e8f0;font-size:15px${mine ? ';font-weight:700' : ''}">
          ${escapeHtml(c.names.join(' / '))}${mine ? ' <span style="color:#64748b;font-weight:400;font-size:12px">(you)</span>' : ''}
        </td>
        <td style="padding:9px 12px;border-bottom:1px solid #e2e8f0;font-size:14px;color:#475569;white-space:nowrap">${escapeHtml(score)}</td>
        <td style="padding:9px 10px 9px 12px;border-bottom:1px solid #e2e8f0;font-size:14px;text-align:right">${result}</td>
      </tr>`;
    })
    .join('');

  const next = opts.nextMatch
    ? `<p style="font-size:14px;color:#475569;margin:16px 0 0">
         <strong>Next up:</strong> ${formatMatchWhen(opts.nextMatch.matchAt, tz)}${
           opts.nextMatch.opponent ? ` vs ${escapeHtml(opts.nextMatch.opponent)}` : ''
         } · ${opts.nextMatch.isHome ? 'home' : 'away'}
       </p>`
    : '';

  return {
    to: r.email,
    subject: opts.subject,
    html: shell(
      headline,
      `<p style="font-size:13px;color:#64748b;margin:-8px 0 16px">
         ${formatMatchWhen(m.matchAt, tz)} · ${m.isHome ? 'home' : 'away'}
       </p>
       ${textToHtml(opts.bodyText)}
       <table style="width:100%;border-collapse:collapse;margin:16px 0 0;border-top:2px solid ${accent}">${rows}</table>
       ${opts.record ? `<p style="font-size:14px;color:#475569;margin:14px 0 0"><strong>Season record:</strong> ${escapeHtml(opts.record)}</p>` : ''}
       ${next}`,
      'Sent by your captain through CaptainMode.',
      r.token,
    ),
  };
}

export type RecapCourtRow = {
  courtNumber: number;
  courtType: 'singles' | 'doubles';
  names: string[];
  playerIds: string[];
  score: string | null;
  won: boolean | null;
  defaulted: boolean;
};

/**
 * The season opener — one note to every opposing captain in the division.
 *
 * Sent once, before a ball is hit, and it answers the three things a junior
 * captain otherwise spends the season chasing by text: when we play, how many
 * courts we host on, and who to ring. Nothing in it is a surprise on the day.
 *
 * The reader is a captain at a rival club who has never heard of ClubMode, so
 * the footer is ONE line and it is honest about what it links to. An email that
 * opens as a courtesy and closes as an advert is worse than no email — these
 * are the same people we stand next to on a Sunday.
 */
export function seasonOpenerBodyText(opts: {
  opposingCaptainName?: string | null;
  /** Our team, as the league lists it. */
  teamName: string;
  division?: string | null;
  /**
   * Null when we don't know it — the venue line is DROPPED rather than guessed.
   * This used to default to the literal string "our club", which would have
   * gone out to twenty captains at rival clubs as the name of the venue.
   */
  clubName?: string | null;
  address?: string | null;
  /** e.g. "Sundays at 4:00pm". */
  whenText: string;
  /** Courts we host on. */
  courtFormat?: number | null;
  singlesCourts?: number | null;
  doublesCourts?: number | null;
  minPlayers?: number | null;
  /** Their next fixture against us, already formatted. Omitted when unknown. */
  nextMeeting?: string | null;
  hostNotes?: string | null;
  fromName?: string | null;
  fromTitle?: string | null;
  fromPhone?: string | null;
}): string {
  const greeting = opts.opposingCaptainName?.trim()
    ? `Hi ${opts.opposingCaptainName.trim().split(/\s+/)[0]},`
    : 'Hi there,';

  const lines = (opts.singlesCourts ?? 0) + (opts.doublesCourts ?? 0);

  const format = [
    opts.courtFormat ? `We host on a ${opts.courtFormat}-court format` : null,
    lines
      ? `${opts.singlesCourts} singles and ${opts.doublesCourts} doubles, ${lines} lines in all`
      : null,
  ]
    .filter(Boolean)
    .join(' — ');

  const blocks = [
    greeting,
    `I'm captaining ${opts.teamName}${opts.division ? ` in ${opts.division}` : ''} this season, and wanted to introduce myself before we play.`,
    `Matches are ${opts.whenText}.`,
    format ? `${format}.` : null,
    opts.nextMeeting ? `We're down to play you ${opts.nextMeeting}.` : null,
    [opts.clubName, opts.address].filter(Boolean).join('\n'),
    (opts.hostNotes || '').trim(),
    opts.minPlayers
      ? `If you're ever short, let me know as early as you can and we'll sort it out — a team needs ${opts.minPlayers} to take the court, and any line neither of us can cover just gets defaulted.`
      : null,
    'Looking forward to the season.',
    [opts.fromName, opts.fromTitle, opts.fromPhone].filter(Boolean).join('\n'),
  ].filter((b) => b && String(b).trim());

  return blocks.join('\n\n');
}

export function seasonOpenerEmail(
  opts: {
    to: string;
    subject: string;
    bodyText: string;
    /** Tag on the CaptainMode link, so a signup can be traced back to this send. */
    ref?: string;
  },
): { to: string; subject: string; html: string } {
  /*
   * The referral line.
   *
   * It links to /captain/start, which says CaptainMode is free and lets them
   * straight in — NOT to a pricing page. A captain who clicks "free" and lands
   * on a checkout form is the kind of small betrayal that costs a professional
   * relationship, and these recipients are colleagues before they are leads.
   */
  const promo =
    `Every part of this — the schedule, the lineups, the reminders — was handled by ` +
    `<a href="${BASE}/captain/start?ref=${encodeURIComponent(opts.ref || 'season-opener')}" ` +
    `style="color:#64748b;text-decoration:underline">CaptainMode</a>. ` +
    `Free for captains.`;

  return {
    to: opts.to,
    subject: opts.subject,
    html: shell('', textToHtml(opts.bodyText), promo),
  };
}

/**
 * "Sundays at 4:00pm" — but only when that is true of every fixture.
 *
 * A season opener that states one day and time is far more useful than one that
 * says "see the schedule", so it is worth computing. It is also the single
 * easiest way to discredit the whole email: the East Bay junior schedule mostly
 * runs Sundays at 4:00pm and then quietly puts a handful of matches at 2:00pm.
 * A rival captain who spots that stops trusting the court format, the minimum
 * numbers and everything else in the note.
 *
 * So the claim is only made when the fixtures unanimously support it.
 */
export function seasonWhenText(matchAts: string[], tz: string = CLUB_TZ): string {
  const valid = (matchAts || []).filter((d) => d && !Number.isNaN(new Date(d).getTime()));
  if (!valid.length) return 'on the dates in the league schedule';

  const fmt = (d: string, o: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat('en-US', { ...o, timeZone: tz }).format(new Date(d));
  const days = new Set(valid.map((d) => fmt(d, { weekday: 'long' })));
  const times = new Set(valid.map((d) => fmt(d, { hour: 'numeric', minute: '2-digit' })));

  if (days.size === 1 && times.size === 1) return `${[...days][0]}s at ${[...times][0]}`;
  if (days.size === 1) return `${[...days][0]}s — start times vary, so check the league schedule`;
  return 'on the dates and times in the league schedule';
}

/**
 * The note to the opposing captain when THEY are hosting.
 *
 * The hosting note tells them what to expect at our club. Away, the questions
 * run the other way: we are confirming we'll be there, saying how many lines we
 * are bringing so they can plan courts, and asking the one thing that is never
 * on a league site — whether there is anywhere to warm up.
 *
 * The panel used to disappear entirely on an away match, so a captain with four
 * away fixtures had no way to confirm any of them from the app.
 */
export function visitingBodyText(
  m: MatchInfo,
  opts: {
    opposingCaptainName?: string | null;
    /** Our team, as they'd recognise it. */
    teamName: string;
    /** Where they play. */
    venue?: string | null;
    lineCount?: number | null;
    singlesCourts?: number | null;
    doublesCourts?: number | null;
    /**
     * Lines the saved lineup can't cover yet, and how many players are
     * available. "We're fielding all 4 lines" to the other captain when we have
     * six players is the one sentence that must never go out.
     */
    openLines?: OpenLine[] | null;
    playersAvailable?: number | null;
    /** Anything the captain keeps saying every away match. */
    notes?: string | null;
    fromName?: string | null;
    fromTitle?: string | null;
    fromPhone?: string | null;
  },
  tz?: string,
): string {
  const when = formatMatchWhen(m.matchAt, tz);
  const greeting = opts.opposingCaptainName?.trim()
    ? `Hi ${opts.opposingCaptainName.trim().split(/\s+/)[0]},`
    : 'Hi there,';

  const open = opts.openLines ?? [];
  const lines =
    open.length && opts.lineCount
      ? `A heads-up on numbers: at the moment we ${
          opts.playersAvailable ? `only have ${opts.playersAvailable} players available` : 'are short of players'
        }, so we may need to default ${open.length === 1 ? 'line' : 'lines'} ${open
          .map((l) => l.courtNumber)
          .join(' and ')}. We're working on it and I'll let you know for sure as soon as I can, well before the match.`
      : opts.lineCount && opts.lineCount > 0
        ? `We're fielding all ${opts.lineCount} lines` +
          (opts.singlesCourts && opts.doublesCourts
            ? ` (${opts.singlesCourts} singles, ${opts.doublesCourts} doubles).`
            : '.')
        : null;

  const blocks = [
    greeting,
    `Just confirming ${opts.teamName} for ${when}${opts.venue ? ` at ${opts.venue}` : ''}.`,
    lines,
    // The question that is never answered anywhere, and that decides what time
    // eight people set their alarms for — unless the host has already told us,
    // in which case asking again reads like nobody opened their email.
    m.arrivalNote?.trim()
      ? 'Thanks for sending the arrival details — I have passed them on to our players.'
      : 'Are there warmup courts available beforehand, and what time would you like us there?',
    (opts.notes || '').trim(),
    "Let me know if anything changes at your end and I'll do the same.",
    'Thanks!',
    [opts.fromName, opts.fromTitle, opts.fromPhone].filter(Boolean).join('\n'),
  ].filter((b) => b && String(b).trim());

  return blocks.join('\n\n');
}

/** Subject for the away confirmation. */
export function defaultVisitingSubject(team: string, m: MatchInfo, tz?: string): string {
  return `${team} — confirming ${formatMatchWhen(m.matchAt, tz)}`;
}

/**
 * Rain-out makeup poll — the other club offered a few makeup dates and the
 * captain needs Yes / No from each player on EVERY one. Sent first to the
 * players who were in the lineup (`firstCall`), then to the rest of the roster.
 * Each Yes / No button records that answer on arrival; the page shows both
 * dates so the player can answer the other one in the same visit.
 */
export function makeupPollEmail(
  team: string,
  m: MatchInfo,
  pollId: string,
  options: string[],
  r: Recipient,
  opts?: { tz?: string; note?: string | null; firstCall?: boolean },
): { to: string; subject: string; html: string } {
  const tz = opts?.tz;
  const link = `${BASE}/captain/makeup/${r.token}?p=${pollId}`;
  const day = (iso: string) =>
    new Intl.DateTimeFormat('en-US', {
      weekday: 'long',
      month: 'long',
      day: 'numeric',
      timeZone: tz || CLUB_TZ,
    }).format(new Date(iso));
  const time = (iso: string) =>
    new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', timeZone: tz || CLUB_TZ }).format(
      new Date(iso),
    );
  const original = new Intl.DateTimeFormat('en-US', {
    weekday: 'long',
    month: 'short',
    day: 'numeric',
    timeZone: tz || CLUB_TZ,
  }).format(new Date(m.matchAt));

  const rows = options
    .map(
      (iso, i) => `
      <div style="border:1px solid #e2e8f0;border-radius:12px;padding:14px 16px;margin:0 0 12px">
        <div style="font-size:17px;font-weight:700;color:${INK}">${day(iso)}</div>
        <div style="font-size:14px;color:#475569;margin:2px 0 10px">${time(iso)}${m.location ? ` · ${escapeHtml(m.location)}` : ''}</div>
        ${button(`${link}&o=${i}&a=yes`, '✓ Yes, I can play', BRAND)}
        ${button(`${link}&o=${i}&a=no`, '✗ No', '#e2e8f0')}
      </div>`,
    )
    .join('');

  const note = (opts?.note || '').trim();
  const lead = opts?.firstCall
    ? `Our ${original} match${m.opponent ? ` vs ${escapeHtml(m.opponent)}` : ''} was rained out. You were in the lineup, so you get first call on the makeup. Please answer <strong>both</strong> dates.`
    : `Our ${original} match${m.opponent ? ` vs ${escapeHtml(m.opponent)}` : ''} was rained out and we're filling the makeup. Please answer <strong>both</strong> dates.`;

  return {
    to: r.email,
    subject: `${team}: rain-out makeup — can you play ${options.map((o) => day(o).split(',')[0]).join(' or ')}?`,
    html: shell(
      `Hi ${escapeHtml(r.name)} — makeup dates`,
      `${note ? `<p style="font-size:16px;line-height:1.5;margin:0 0 16px;padding:12px 14px;background:#f8fafc;border-left:3px solid ${BRAND};border-radius:4px">${escapeHtml(note).replace(/\n/g, '<br>')}</p>` : ''}
       <p style="font-size:16px;line-height:1.5;margin:0 0 18px">${lead}</p>
       ${rows}
       <p style="font-size:14px;color:#475569">Or <a href="${link}" style="color:#0369a1">open your answers page</a> — you can change an answer any time.</p>`,
      'One tap — no login needed.',
      r.token,
    ),
  };
}

/**
 * Note to the captain (and co-captains) after the NorCal roster sync added
 * players. Vi Le asked for it 12/14/26: a player who registered on NorCal after
 * the team was set up never showed up in CaptainMode.
 */
export function rosterSyncNoticeEmail(
  team: string,
  to: string,
  added: { name: string; rating: string | null; emailed: boolean }[],
): { to: string; subject: string; html: string } {
  const rows = added
    .map(
      (a) =>
        `<li style="margin:0 0 6px">${escapeHtml(a.name)}${a.rating ? ` (${escapeHtml(a.rating)})` : ''}: ${
          a.emailed
            ? 'added, and sent the pre-season questions'
            : '<b>added, but we have no email for her or him</b>. Add one on the roster page so they get your emails.'
        }</li>`,
    )
    .join('');
  const n = added.length;
  return {
    to,
    subject: `${n} new player${n === 1 ? '' : 's'} added to ${team}`,
    html: shell(
      `New on your NorCal roster`,
      `<p style="font-size:15px;line-height:1.5">${n === 1 ? 'This player' : 'These players'} registered for ${escapeHtml(team)} on USTA NorCal, so we added them to your team in CaptainMode:</p>
      <ul style="font-size:15px;line-height:1.5;padding-left:20px">${rows}</ul>`,
      'CaptainMode checks your NorCal roster every two days.',
    ),
  };
}

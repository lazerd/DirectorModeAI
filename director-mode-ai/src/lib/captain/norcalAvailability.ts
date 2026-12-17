/**
 * NorCal "Player Availability" → CaptainMode (12/17/26, for Vi Le's 40AW2.5+A-DT).
 *
 * The page only opens for a logged-in captain, so ClubMode never fetches it. The captain's
 * Chrome add-on (extensions/norcal-sync) posts the HTML it sees, every hour while Chrome is
 * open, to /api/captain/norcal-sync. Raw HTML is stored first, so this reader can be fixed
 * and re-run against real pages without the captain reinstalling anything.
 *
 * Only CHANGES flow over: a cell that differs from the previous NorCal snapshot (or, on the
 * first snapshot, a date the player hasn't answered in CaptainMode). An unchanged NorCal page
 * must never overwrite an answer the player gave on their CaptainMode link.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { nameKey } from '@/lib/captain/rosterSync';

export type Status = 'yes' | 'no' | 'maybe';
export type ParsedAvailability = {
  /** Column dates as M/D, in page order. */
  dates: string[];
  players: { name: string; answers: Record<string, Status> }[];
  note?: string;
};

const decode = (s: string) =>
  s
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&quot;/gi, '"')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>');
const text = (html: string) => decode(html.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
/** Everything a status could hide in: visible text plus img alt/title, title= and class= attributes. */
const hints = (html: string) =>
  [text(html), ...[...html.matchAll(/(?:alt|title|class|src)\s*=\s*["']([^"']*)["']/gi)].map((m) => m[1])].join(' ').trim();

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
/** "1/5", "01/05/2027", "Jan 5", "Tue Jan 5" → "1/5". */
export function dateKey(s: string): string | null {
  const n = s.match(/\b(\d{1,2})\/(\d{1,2})(?:\/\d{2,4})?\b/);
  if (n) return `${Number(n[1])}/${Number(n[2])}`;
  const w = s.toLowerCase().match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})\b/);
  if (w) return `${MONTHS.indexOf(w[1]) + 1}/${Number(w[2])}`;
  return null;
}

export function statusOf(cellHtml: string): Status | null {
  const h = hints(cellHtml).toLowerCase();
  if (!h) return null;
  if (/maybe|tentative|possibl|if needed|questionable|\?/.test(h)) return 'maybe';
  if (/not\s*avail|unavail|\bno\b|\bn\b|\bout\b|✗|✘|❌|cross|red/.test(h)) return 'no';
  if (/avail|\byes\b|\by\b|\bin\b|✓|✔|✅|check|green/.test(h)) return 'yes';
  return null;
}

/** "Patalano, Caedmon" → "Caedmon Patalano". Drops ratings like "2.5C" and "(C)". */
function cleanName(s: string): string {
  const t = s.replace(/\(.*?\)/g, ' ').replace(/\b\d\.\d[A-Z]?\b/g, ' ').replace(/\s+/g, ' ').trim();
  const m = t.match(/^([^,]+),\s*(.+)$/);
  return m ? `${m[2]} ${m[1]}`.trim() : t;
}

/** Finds the table whose header has 2+ date columns; rows are players. */
export function parseNorcalAvailability(html: string): ParsedAvailability {
  if (/must be logged in/i.test(html) && !/<tr[\s>]/i.test(html.replace(/[\s\S]*must be logged in/i, ''))) {
    return { dates: [], players: [], note: 'not_logged_in' };
  }
  const trs = [...html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)].map((r) => r[1]);
  const rows = trs.map((r) => [...r.matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((c) => c[1]));
  let best = -1;
  let cols: { idx: number; key: string }[] = [];
  rows.forEach((cells, i) => {
    const c = cells.map((h, idx) => ({ idx, key: dateKey(text(h)) })).filter((x) => x.key) as { idx: number; key: string }[];
    // 2+ date columns, or a single one in a <th> header row (a team with one match left).
    const ok = c.length >= 2 || (c.length === 1 && /<th[\s>]/i.test(trs[i]));
    if (ok && c.length > cols.length) {
      best = i;
      cols = c;
    }
  });
  if (best < 0) return { dates: [], players: [], note: 'no_date_header' };

  const players: ParsedAvailability['players'] = [];
  for (const cells of rows.slice(best + 1)) {
    if (cells.length < 2) continue;
    // The name is the first cell with letters that isn't itself a status or a date.
    const nameCell = cells.find((h, idx) => !cols.some((c) => c.idx === idx) && /[a-z]{2}/i.test(text(h)) && !dateKey(text(h)));
    if (!nameCell) continue;
    const name = cleanName(text(nameCell));
    if (!name || name.split(' ').length < 2) continue;
    const answers: Record<string, Status> = {};
    for (const c of cols) {
      const st = cells[c.idx] != null ? statusOf(cells[c.idx]) : null;
      if (st) answers[c.key] = st;
    }
    players.push({ name, answers });
  }
  return { dates: cols.map((c) => c.key), players };
}

const ptKey = (iso: string) => {
  const p = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', month: 'numeric', day: 'numeric' }).formatToParts(new Date(iso));
  return `${p.find((x) => x.type === 'month')!.value}/${p.find((x) => x.type === 'day')!.value}`;
};

export type Change = { player: string; date: string; from: Status | null; to: Status };

/** Applies what changed on NorCal since the last snapshot. Returns the changes made. */
export async function applyNorcalAvailability(
  db: SupabaseClient,
  teamId: string,
  parsed: ParsedAvailability,
  previous: ParsedAvailability | null,
): Promise<{ changes: Change[]; unmatchedPlayers: string[]; unmatchedDates: string[] }> {
  const [{ data: players }, { data: matches }] = await Promise.all([
    db.from('captain_players').select('id, name').eq('team_id', teamId).eq('active', true),
    db.from('captain_matches').select('id, match_at').eq('team_id', teamId).gte('match_at', new Date(Date.now() - 86400000).toISOString()),
  ]);
  const byName = new Map((players || []).map((p) => [nameKey(p.name as string), p as { id: string; name: string }]));
  const byDate = new Map<string, string>();
  for (const m of matches || []) if (m.match_at && !byDate.has(ptKey(m.match_at as string))) byDate.set(ptKey(m.match_at as string), m.id as string);

  const prev = new Map((previous?.players || []).map((p) => [nameKey(p.name), p.answers]));
  const unmatchedPlayers: string[] = [];
  const unmatchedDates = parsed.dates.filter((d) => !byDate.has(d));
  const changes: Change[] = [];

  for (const p of parsed.players) {
    const me = byName.get(nameKey(p.name));
    if (!me) {
      unmatchedPlayers.push(p.name);
      continue;
    }
    const before = prev.get(nameKey(p.name)) || {};
    for (const [date, status] of Object.entries(p.answers)) {
      const matchId = byDate.get(date);
      if (!matchId) continue;
      const { data: cur } = await db
        .from('captain_availability')
        .select('id, status')
        .eq('match_id', matchId)
        .eq('player_id', me.id)
        .maybeSingle();
      const changedOnNorcal = previous ? before[date] !== status : !cur?.status;
      if (!changedOnNorcal || cur?.status === status) continue;
      const row = { status, responded_at: new Date().toISOString(), note: 'From NorCal' };
      const { error } = cur
        ? await db.from('captain_availability').update(row).eq('id', cur.id)
        : await db.from('captain_availability').insert({ team_id: teamId, match_id: matchId, player_id: me.id, ...row });
      if (!error) changes.push({ player: me.name, date, from: (cur?.status as Status) ?? null, to: status });
    }
  }
  return { changes, unmatchedPlayers, unmatchedDates };
}

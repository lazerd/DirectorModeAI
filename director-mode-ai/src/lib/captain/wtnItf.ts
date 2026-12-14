/**
 * Automatic World Tennis Numbers, from the public worldtennisnumber.com search.
 *
 * Same rules as scripts/wtn-lookup.mjs, which proved them on 760 people:
 *  - The search is fuzzy unless asked for an exact match, and a name is still
 *    not an identity (there are six rated Justin Whites). So a number is only
 *    written without a human when nobody else could plausibly be that person;
 *    everything else comes back as candidates for the captain to pick.
 *  - The public site hides ratings with confidence <= 60. Club players sit far
 *    below that, so we ask for all of them and keep the confidence.
 *  - Once matched, the World Tennis ID is kept and refreshes go straight back
 *    by ID. Name matching happens once.
 *  - WTN runs 1 (pro) to 40 (beginner): LOWER is stronger.
 *
 * Writes go to the identity hub (master_players) first, then the club-scoped
 * mirrors, exactly like set-wtn.mjs. A number marked `manual` is never
 * overwritten by a lookup.
 */
import type { SupabaseClient } from '@supabase/supabase-js';

const ENDPOINT = 'https://prd-itf-kube.clubspark.pro/graphql';
const MIN_WTN = 1;
const MAX_WTN = 40;
/** Refresh a matched player at most this often. */
export const REFRESH_DAYS = 7;
/** Re-try a name that found nobody after this long (people start playing rated events). */
export const RETRY_DAYS = 30;

const QUERY = `query getPlayers($filter: PublicPersonFilterOptions, $pageArgs: PaginationArgs) {
  publicPersons(filter: $filter, pageArgs: $pageArgs) {
    items {
      tennisID nativeGivenName nativeFamilyName sex age birthYear
      worldTennisNumbers { type tennisNumber confidence }
      addresses { city countryCode state }
    }
  }
}`;

type Item = {
  tennisID: string;
  nativeGivenName: string;
  nativeFamilyName: string;
  sex: string | null;
  age: number | null;
  birthYear: number | null;
  worldTennisNumbers: { type: string; tennisNumber: number | string; confidence: number | null }[];
  addresses: { city: string | null; state: string | null }[] | null;
};

export type WtnCandidate = {
  tennisId: string;
  name: string;
  city: string | null;
  state: string | null;
  age: number | null;
  singles: number | null;
  doubles: number | null;
  singlesConfidence: number | null;
  doublesConfidence: number | null;
};

export type Verdict = {
  tier: 'auto' | 'likely' | 'review' | 'none';
  reason: string;
  candidates: WtnCandidate[];
};

const SUFFIXES = new Set(['jr', 'sr', 'ii', 'iii', 'iv']);

// Rosters use the name people go by; the ITF has the registration form's.
const NICKNAMES: Record<string, string> = {
  al: 'alan', alex: 'alexander', andy: 'andrew', ben: 'benjamin', beth: 'elizabeth',
  betsy: 'elizabeth', bill: 'william', billy: 'william', bob: 'robert', bobby: 'robert',
  brad: 'bradley', cathy: 'catherine', charlie: 'charles', chris: 'christopher',
  chuck: 'charles', cindy: 'cynthia', dan: 'daniel', danny: 'daniel', dave: 'david',
  deb: 'deborah', debbie: 'deborah', dick: 'richard', don: 'donald', doug: 'douglas',
  ed: 'edward', eddie: 'edward', fred: 'frederick', gabe: 'gabriel', greg: 'gregory',
  hank: 'henry', jack: 'john', jake: 'jacob', jeff: 'jeffrey', jen: 'jennifer',
  jenny: 'jennifer', jim: 'james', jimmy: 'james', joe: 'joseph', joey: 'joseph',
  jon: 'jonathan', josh: 'joshua', kate: 'katherine', kathy: 'katherine',
  katie: 'katherine', ken: 'kenneth', kim: 'kimberly', larry: 'lawrence',
  liz: 'elizabeth', lou: 'louis', maggie: 'margaret', matt: 'matthew', meg: 'margaret',
  mike: 'michael', nate: 'nathan', nick: 'nicholas', pat: 'patricia', patty: 'patricia',
  pete: 'peter', phil: 'philip', ray: 'raymond', rich: 'richard', rick: 'richard',
  rob: 'robert', ron: 'ronald', sam: 'samuel', sandy: 'sandra', steve: 'steven',
  sue: 'susan', susie: 'susan', ted: 'theodore', tim: 'timothy', tom: 'thomas',
  tony: 'anthony', vicki: 'victoria', will: 'william', zach: 'zachary',
};

// "In California" was too loose (Tustin and Irvine are a seven-hour drive).
// These are the towns the club's players actually come from.
const LOCAL_CITIES = new Set([
  'alamo', 'danville', 'diablo', 'blackhawk', 'lafayette', 'moraga', 'orinda',
  'walnut creek', 'pleasant hill', 'concord', 'clayton', 'martinez', 'san ramon',
  'dublin', 'pleasanton', 'livermore', 'antioch', 'brentwood', 'oakley',
  'berkeley', 'oakland', 'piedmont', 'albany', 'el cerrito', 'richmond',
  'alameda', 'emeryville', 'san leandro', 'castro valley', 'hayward', 'benicia',
]);

export const norm = (s: string | null | undefined) =>
  (s || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z\s-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** "Declan M Gonzales Jr" -> { given: 'declan', family: 'gonzales' } */
export function splitName(full: string): { given: string; family: string } | null {
  const t = norm(full).split(' ').filter(Boolean);
  while (t.length > 2 && SUFFIXES.has(t[t.length - 1])) t.pop();
  if (t.length < 2) return null;
  return { given: t[0], family: t[t.length - 1] };
}

function givenMatches(ours: string, theirs: string): 'exact' | 'nickname' | null {
  if (ours === theirs) return 'exact';
  if (NICKNAMES[ours] === theirs || NICKNAMES[theirs] === ours) return 'nickname';
  if (NICKNAMES[ours] && NICKNAMES[ours] === NICKNAMES[theirs]) return 'nickname';
  return null;
}

const inBand = (n: number | null) => n == null || (n >= MIN_WTN && n <= MAX_WTN);

function numbers(i: Item) {
  const s = i.worldTennisNumbers.find((w) => w.type === 'SINGLE');
  const d = i.worldTennisNumbers.find((w) => w.type === 'DOUBLE');
  return {
    singles: s ? Number(s.tennisNumber) : null,
    singlesConfidence: s ? s.confidence : null,
    doubles: d ? Number(d.tennisNumber) : null,
    doublesConfidence: d ? d.confidence : null,
  };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** One polite search. Backs off on 429/5xx rather than leaning on their server. */
export async function searchItf(term: string): Promise<Item[]> {
  // No ratings filter: the ITF "rating" filter only sees SINGLES, so a player
  // with a doubles-only WTN (Liz Lawrence, 12/14/26) vanished from every
  // search. classify() already drops anyone without a usable number.
  const filter = {
    search: { term, exactMatch: true },
    nationalityCodes: ['USA'],
  };
  for (let attempt = 0; attempt < 3; attempt++) {
    let res: Response | null = null;
    try {
      res = await fetch(ENDPOINT, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'application/graphql-response+json,application/json;q=0.9',
          referer: 'https://worldtennisnumber.com/',
          // The endpoint answers 403 to a request with no browser user-agent.
          'user-agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0 Safari/537.36',
        },
        body: JSON.stringify({
          operationName: 'getPlayers',
          variables: { filter, pageArgs: { skip: 0, limit: 10 } },
          query: QUERY,
        }),
        cache: 'no-store',
      });
    } catch {
      res = null;
    }
    if (!res || !res.ok) {
      await sleep(1500 * 2 ** attempt);
      continue;
    }
    const json = (await res.json()) as {
      data?: { publicPersons?: { items?: Item[] } };
      errors?: unknown;
    };
    if (json.errors) throw new Error('World Tennis Number search rejected the request.');
    return json.data?.publicPersons?.items ?? [];
  }
  throw new Error('World Tennis Number search is not responding.');
}

/** Tiering, by how far the evidence carries. Only `auto` is written unattended. */
export function classify(
  person: { full_name: string; dob?: string | null },
  items: Item[],
): Verdict {
  const ours = splitName(person.full_name);
  if (!ours) return { tier: 'none', reason: 'no surname on file', candidates: [] };
  const ourYear = person.dob ? new Date(person.dob).getUTCFullYear() : null;

  const scored = items
    .map((i) => {
      const how = givenMatches(ours.given, norm(i.nativeGivenName));
      if (!how || norm(i.nativeFamilyName) !== ours.family) return null;
      const n = numbers(i);
      if (n.singles == null && n.doubles == null) return null;
      if (!inBand(n.singles) || !inBand(n.doubles)) return null;
      const a = (i.addresses || [])[0];
      const city = a?.city || null;
      const state = a?.state || null;
      return {
        c: {
          tennisId: i.tennisID,
          name: `${i.nativeGivenName} ${i.nativeFamilyName}`,
          city,
          state,
          age: i.age ?? null,
          ...n,
        } as WtnCandidate,
        how,
        local: state === 'CA' && !!city && LOCAL_CITIES.has(city.trim().toLowerCase()),
        year: ourYear != null && i.birthYear === ourYear,
      };
    })
    .filter((x): x is NonNullable<typeof x> => !!x);

  const candidates = scored.map((s) => s.c);
  if (!scored.length) return { tier: 'none', reason: 'No rated player by that name.', candidates };

  if (scored.length === 1) {
    const s = scored[0];
    if (s.year) return { tier: 'auto', reason: 'Only match, birth year agrees.', candidates };
    if (s.how === 'nickname') {
      return { tier: 'review', reason: `Only match, but under a different first name (${s.c.name}).`, candidates };
    }
    if (s.local) return { tier: 'auto', reason: `Only match, in ${s.c.city}.`, candidates };
    if (!s.c.state) return { tier: 'likely', reason: 'Only one in the country, no town listed.', candidates };
    return { tier: 'review', reason: `Only match, but lives in ${s.c.city ? `${s.c.city}, ` : ''}${s.c.state}.`, candidates };
  }

  const yr = scored.filter((s) => s.year);
  if (yr.length === 1) {
    return {
      tier: 'auto',
      reason: `${scored.length} share the name; one has the right birth year.`,
      candidates: [yr[0].c, ...candidates.filter((c) => c !== yr[0].c)],
    };
  }
  const local = scored.filter((s) => s.local);
  const ordered = local.length
    ? [...local.map((s) => s.c), ...candidates.filter((c) => !local.some((s) => s.c === c))]
    : candidates;
  return { tier: 'review', reason: `${scored.length} rated players share this name.`, candidates: ordered };
}

/** Look a person up by name: exact name first, then the long form of a nickname. */
export async function resolveByName(person: { full_name: string; dob?: string | null }): Promise<Verdict> {
  const parts = splitName(person.full_name);
  if (!parts) return { tier: 'none', reason: 'no surname on file', candidates: [] };
  let items = await searchItf(`${parts.given} ${parts.family}`);
  if (!items.length && NICKNAMES[parts.given]) {
    await sleep(400);
    items = await searchItf(`${NICKNAMES[parts.given]} ${parts.family}`);
  }
  return classify(person, items);
}

/** Refresh by World Tennis ID: exact, never re-guesses from a name. */
export async function lookupById(tennisId: string): Promise<WtnCandidate | null> {
  const items = await searchItf(tennisId);
  const hit = items.find((i) => i.tennisID === tennisId);
  if (!hit) return null;
  const n = numbers(hit);
  if (!inBand(n.singles) || !inBand(n.doubles)) return null;
  const a = (hit.addresses || [])[0];
  return {
    tennisId,
    name: `${hit.nativeGivenName} ${hit.nativeFamilyName}`,
    city: a?.city || null,
    state: a?.state || null,
    age: hit.age ?? null,
    ...n,
  };
}

/**
 * Write a confirmed WTN: hub first, then every mirror of that person.
 * Returns false (and writes nothing) when the hub number was entered by hand.
 */
export async function writeWtn(
  admin: SupabaseClient,
  masterPlayerId: string,
  pick: WtnCandidate,
  opts: { overrideManual?: boolean } = {},
): Promise<boolean> {
  const { data: hub } = await admin
    .from('master_players')
    .select('wtn_source')
    .eq('id', masterPlayerId)
    .maybeSingle();
  if ((hub as { wtn_source?: string } | null)?.wtn_source === 'manual' && !opts.overrideManual) {
    return false;
  }
  const now = new Date().toISOString();
  const hubPatch: Record<string, unknown> = {
    wtn_source: 'itf',
    wtn_tennis_id: pick.tennisId,
    wtn_updated_at: now,
    wtn_checked_at: now,
    updated_at: now,
  };
  if (pick.singles != null) hubPatch.wtn = pick.singles;
  if (pick.doubles != null) hubPatch.wtn_doubles = pick.doubles;
  if (pick.singlesConfidence != null) hubPatch.wtn_singles_confidence = pick.singlesConfidence;
  if (pick.doublesConfidence != null) hubPatch.wtn_doubles_confidence = pick.doublesConfidence;
  const { error } = await admin.from('master_players').update(hubPatch).eq('id', masterPlayerId);
  if (error) throw new Error(error.message);

  const mirror: Record<string, unknown> = {};
  if (pick.singles != null) mirror.wtn = pick.singles;
  if (pick.doubles != null) mirror.wtn_doubles = pick.doubles;
  if (!Object.keys(mirror).length) return true;
  await Promise.all([
    admin.from('captain_players').update({ ...mirror, wtn_updated_at: now, updated_at: now }).eq('master_player_id', masterPlayerId),
    admin.from('cc_vault_players').update({ ...mirror, updated_at: now }).eq('master_player_id', masterPlayerId),
    admin.from('players').update(mirror).eq('master_player_id', masterPlayerId),
  ]);
  return true;
}

/** Record that we looked, so the same name isn't searched again for RETRY_DAYS. */
export async function markChecked(admin: SupabaseClient, masterPlayerId: string) {
  await admin
    .from('master_players')
    .update({ wtn_checked_at: new Date().toISOString() })
    .eq('id', masterPlayerId);
}

export type TeamWtnResult = {
  updated: { name: string; singles: number | null; doubles: number | null }[];
  needsPick: { playerId: string; name: string; reason: string; candidates: WtnCandidate[] }[];
  notFound: string[];
  manual: string[];
  skipped: string[];
};

type HubRow = {
  id: string;
  full_name: string;
  dob: string | null;
  wtn_tennis_id: string | null;
  wtn_source: string | null;
  wtn_checked_at: string | null;
};

const olderThan = (iso: string | null, days: number) =>
  !iso || Date.now() - new Date(iso).getTime() > days * 86400000;

/**
 * Bring a team's WTNs up to date.
 *  - matched players (hub has a World Tennis ID): refresh by ID
 *  - unmatched: search by name; write only an unambiguous match, return the rest
 *  - `force` ignores the refresh/retry windows (the captain pressed the button)
 * `budget` caps the number of searches, so a cron run stays short.
 */
export async function syncTeamWtn(
  admin: SupabaseClient,
  teamId: string,
  opts: { force?: boolean; budget?: number; delayMs?: number } = {},
): Promise<TeamWtnResult> {
  const out: TeamWtnResult = { updated: [], needsPick: [], notFound: [], manual: [], skipped: [] };
  const { data: roster } = await admin
    .from('captain_players')
    .select('id, name, master_player_id')
    .eq('team_id', teamId)
    .eq('active', true)
    .order('name');
  const players = (roster as { id: string; name: string; master_player_id: string | null }[]) || [];
  const ids = players.map((p) => p.master_player_id).filter((x): x is string => !!x);
  const { data: hubs } = ids.length
    ? await admin
        .from('master_players')
        .select('id, full_name, dob, wtn_tennis_id, wtn_source, wtn_checked_at')
        .in('id', ids)
    : { data: [] };
  const hubById = new Map(((hubs as HubRow[]) || []).map((h) => [h.id, h]));

  let budget = opts.budget ?? 40;
  const delay = opts.delayMs ?? 500;
  for (const p of players) {
    const hub = p.master_player_id ? hubById.get(p.master_player_id) : undefined;
    if (!hub) {
      out.skipped.push(p.name);
      continue;
    }
    if (hub.wtn_source === 'manual') {
      out.manual.push(p.name);
      continue;
    }
    const matched = !!hub.wtn_tennis_id;
    const due = opts.force || olderThan(hub.wtn_checked_at, matched ? REFRESH_DAYS : RETRY_DAYS);
    if (!due) continue;
    if (budget-- <= 0) break;

    if (matched) {
      const pick = await lookupById(hub.wtn_tennis_id as string);
      if (pick && (await writeWtn(admin, hub.id, pick))) {
        out.updated.push({ name: p.name, singles: pick.singles, doubles: pick.doubles });
      } else {
        await markChecked(admin, hub.id);
      }
    } else {
      // The roster name, not the hub's: hub names can be a spouse's on a shared
      // household record (Jen Hill sat on "Jon Hill" until 12/14/26).
      const v = await resolveByName({ full_name: p.name, dob: hub.dob });
      if (v.tier === 'auto' && v.candidates[0]) {
        await writeWtn(admin, hub.id, v.candidates[0]);
        out.updated.push({ name: p.name, singles: v.candidates[0].singles, doubles: v.candidates[0].doubles });
      } else {
        await markChecked(admin, hub.id);
        if (v.tier === 'none') out.notFound.push(p.name);
        else out.needsPick.push({ playerId: p.id, name: p.name, reason: v.reason, candidates: v.candidates });
      }
    }
    await sleep(delay + Math.random() * 200);
  }
  return out;
}

/**
 * Per-line rating rules a league imposes on a team, e.g. NorCal 40+ Daytime
 * 2.5+: "line 1 singles and line 1 doubles may be 2.5 or 3.0, line 2 doubles
 * must be 2.5." Stored on captain_teams.line_rules as
 *   [{ court: 3, max_rating: 2.5 }]
 * where `court` is the lineup's court number (singles courts come first, so
 * with 1 singles + 2 doubles, doubles line 2 is court 3).
 *
 * These are HARD rules: a lineup that breaks one would forfeit the line. The
 * generator is fixed up after it runs (applyLineRules), and a hand-edited
 * lineup that breaks one cannot be saved (lineRuleViolations).
 */
import { byStrength, type CourtAssignment, type LineupResult, type Player } from './lineup';

export type LineRule = { court: number; max_rating: number };

export function parseLineRules(v: unknown): LineRule[] {
  if (!Array.isArray(v)) return [];
  return v
    .map((r) => r as { court?: unknown; max_rating?: unknown })
    .filter((r) => Number.isInteger(Number(r.court)) && Number.isFinite(Number(r.max_rating)))
    .map((r) => ({ court: Number(r.court), max_rating: Number(r.max_rating) }));
}

/** Unrated players can't be shown to meet a rating cap, so they never fit one. */
const fits = (p: Player | undefined, cap: number) =>
  !!p && typeof p.rating === 'number' && p.rating <= cap;

/** Plain-language description, for the lineup summary and errors. */
export function describeRule(r: LineRule, singlesCourts: number): string {
  const label =
    r.court <= singlesCourts ? `Line ${r.court} singles` : `Line ${r.court - singlesCourts} doubles`;
  return `${label} must be ${r.max_rating.toFixed(1)}-rated players`;
}

/**
 * Rearrange a generated lineup so every capped court holds only players at or
 * under its cap. Picks the strongest eligible players for the capped court
 * (its job is to win at that level), first from the doubles courts, then by
 * swapping with a singles player, then from the bench. Uncapped courts are
 * re-filled from who is left, strongest first.
 */
export function applyLineRules(
  result: LineupResult,
  available: Player[],
  rules: LineRule[],
  singlesCourts: number,
): LineupResult {
  if (!rules.length || !result.courts.length) return result;
  const byId = new Map(available.map((p) => [p.id, p]));
  const courts: CourtAssignment[] = result.courts.map((c) => ({ ...c, notes: [...c.notes] }));
  const warnings = [...result.warnings];
  const seated = () =>
    new Set(courts.flatMap((c) => [c.player1Id, c.player2Id]).filter(Boolean) as string[]);

  for (const rule of rules) {
    const court = courts.find((c) => c.courtNumber === rule.court);
    if (!court) continue;
    const needs = court.courtType === 'doubles' ? 2 : 1;
    const ids = [court.player1Id, court.player2Id].filter(Boolean) as string[];
    if (ids.length === needs && ids.every((id) => fits(byId.get(id), rule.max_rating))) {
      court.notes.push(`${describeRule(rule, singlesCourts)} (league rule)`);
      continue;
    }

    // Courts that are free to give players up: everything except other capped courts.
    const cappedCourts = new Set(rules.map((r) => r.court));
    const donorCourts = courts.filter((c) => !cappedCourts.has(c.courtNumber) || c === court);
    const pool = donorCourts.flatMap((c) => [c.player1Id, c.player2Id]).filter(Boolean) as string[];
    let eligible = pool.filter((id) => fits(byId.get(id), rule.max_rating));

    // Not enough on court: bring in eligible players from the bench.
    if (eligible.length < needs) {
      const onCourt = seated();
      const bench = available
        .filter((p) => !onCourt.has(p.id) && fits(p, rule.max_rating) && p.courtLimit !== (needs === 2 ? 'singles_only' : 'doubles_only'))
        .sort(byStrength);
      for (const p of bench) {
        if (eligible.length >= needs) break;
        // Replace the weakest non-eligible player on a donor court.
        const out = pool
          .filter((id) => !fits(byId.get(id), rule.max_rating) && !eligible.includes(id))
          .map((id) => byId.get(id) as Player)
          .sort(byStrength)
          .pop();
        if (!out) break;
        const c = courts.find((x) => x.player1Id === out.id || x.player2Id === out.id)!;
        if (c.player1Id === out.id) c.player1Id = p.id;
        else c.player2Id = p.id;
        pool[pool.indexOf(out.id)] = p.id;
        eligible.push(p.id);
        warnings.push(`${p.name} plays instead of ${out.name}: ${describeRule(rule, singlesCourts).toLowerCase()}.`);
      }
    }

    if (eligible.length < needs) {
      warnings.push(
        `Not enough available players to follow the league rule: ${describeRule(rule, singlesCourts).toLowerCase()}. Fix this court by hand or find a sub.`,
      );
      continue;
    }

    // Strongest eligible players take the capped court.
    eligible = eligible.map((id) => byId.get(id) as Player).sort(byStrength).map((p) => p.id);
    const chosen = eligible.slice(0, needs);
    const rest = pool.filter((id) => !chosen.includes(id));

    court.player1Id = chosen[0];
    court.player2Id = needs === 2 ? chosen[1] : null;
    court.notes = [`${describeRule(rule, singlesCourts)} (league rule)`];

    // Refill the other donor courts in court order, strongest first, keeping
    // singles players on singles where the shape allows.
    const others = donorCourts.filter((c) => c !== court).sort((a, b) => a.courtNumber - b.courtNumber);
    const restPlayers = rest.map((id) => byId.get(id) as Player).sort(byStrength);
    const singlesFirst = (c: CourtAssignment) =>
      restPlayers.findIndex((p) => (c.courtType === 'singles' ? p.courtLimit !== 'doubles_only' : p.courtLimit !== 'singles_only'));
    for (const c of others) {
      const take = c.courtType === 'doubles' ? 2 : 1;
      const picked: Player[] = [];
      while (picked.length < take && restPlayers.length) {
        const i = singlesFirst(c);
        picked.push(restPlayers.splice(i >= 0 ? i : 0, 1)[0]);
      }
      c.player1Id = picked[0]?.id ?? null;
      c.player2Id = take === 2 ? picked[1]?.id ?? null : null;
      c.notes = c.notes.filter((n) => !/avg WTN|partner preference|return sides/.test(n));
      c.notes.push(`Rearranged to follow the league rule on court ${rule.court}`);
    }
  }

  const finalSeated = seated();
  return {
    ...result,
    courts,
    warnings,
    unassigned: available.filter((p) => !finalSeated.has(p.id)).map((p) => p.id),
  };
}

/** Rule breaks in a lineup the captain is saving. Empty = fine. */
export function lineRuleViolations(
  courts: { courtNumber: number; player1Id: string | null; player2Id: string | null }[],
  ratingById: Map<string, number | null>,
  nameById: Map<string, string>,
  rules: LineRule[],
  singlesCourts: number,
): string[] {
  const out: string[] = [];
  for (const r of rules) {
    const c = courts.find((x) => x.courtNumber === r.court);
    if (!c) continue;
    for (const id of [c.player1Id, c.player2Id]) {
      if (!id) continue;
      const rating = ratingById.get(id);
      if (typeof rating !== 'number' || rating > r.max_rating) {
        out.push(
          `${nameById.get(id) ?? 'A player'} (${typeof rating === 'number' ? rating.toFixed(1) : 'unrated'}) can't play here. ${describeRule(r, singlesCourts)}.`,
        );
      }
    }
  }
  return out;
}

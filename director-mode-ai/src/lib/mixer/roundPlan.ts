/**
 * Round planner (Darrin 12/10/26, v2): the director sets how many rounds, picks a style per
 * round, and sees each round laid out with their real players BEFORE making it. "Make" inserts
 * exactly the pairings shown, so what you see is what you get. Pure: runs in the browser.
 */
import { RoundGenerator, type HistoricalMatch, type RoundStyle } from '@/lib/advancedMatchGeneration';

export interface PlanPlayer {
  player_id: string;
  name: string;
  strength_order?: number;
  wins?: number;
  losses?: number;
  games_won?: number;
  games_lost?: number;
  gender?: string;
}

export interface Pairing {
  player1_id: string | null;
  player2_id: string | null;
  player3_id: string | null;
  player4_id: string | null;
}

export interface PlannedRound {
  round: number;
  style: RoundStyle;
  /** null = can't be laid out yet (a "By results" round waits for the scores before it). */
  pairings: Pairing[] | null;
  waitsFor?: number;
}

/** A stable seed per event + round + "try another" count. */
export function seedFor(eventId: string, round: number, bump = 0): number {
  let h = 2166136261;
  for (const ch of `${eventId}:${round}:${bump}`) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return h >>> 0;
}

/**
 * Lay out every upcoming round in order, each one building on the ones before it (partners,
 * sit-outs and singles turns carry over). A "By results" round after the first upcoming one
 * can't be known yet, so it and everything after it waits.
 */
export function planRounds(o: {
  players: PlanPlayer[];
  numCourts: number;
  format: string;
  history: HistoricalMatch[];
  firstRound: number;
  styles: RoundStyle[]; // one per upcoming round, starting at firstRound
  seeds: number[];
}): PlannedRound[] {
  const gen = new RoundGenerator(o.players.map((p) => ({ ...p })), o.numCourts, o.format);
  if (o.history.length) gen.seedMatchHistory(o.history, { beforeRound: o.firstRound });
  const out: PlannedRound[] = [];
  let blockedBy: number | null = null;
  o.styles.forEach((style, i) => {
    const round = o.firstRound + i;
    if (blockedBy == null && style === 'results' && i > 0) blockedBy = round - 1;
    if (blockedBy != null) { out.push({ round, style, pairings: null, waitsFor: blockedBy }); return; }
    gen.setSeed(o.seeds[i]);
    gen.setStylePlan([style]);
    out.push({ round, style, pairings: gen.generateMultipleRounds(1)[0] });
  });
  return out;
}

/** "#1 & #18 vs #2 & #17"-style example of a style for n players. */
export function rankExample(style: RoundStyle, n: number): string {
  const N = Math.max(n, 8);
  switch (style) {
    case 'grouped': return `Court 1: #1, #2, #3, #4 · Court 2: #5–#8 · and so on`;
    case 'balanced': return `Court 1: #1, #2, #${N - 1}, #${N} · Court 2: #3, #4, #${N - 3}, #${N - 2}`;
    case 'even-teams': return `#1 & #${N} vs #2 & #${N - 1} · #3 & #${N - 2} vs #4 & #${N - 3}`;
    case 'near': return `#5 plays with people around #2–#8, never #1 with #${N}`;
    case 'random': return `Anyone with anyone · #1 could partner #${Math.ceil(N / 2)}`;
    case 'results': return `Court 1: the top 4 in points so far · Court 2: the next 4`;
  }
}

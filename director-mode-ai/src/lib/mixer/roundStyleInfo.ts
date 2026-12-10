/** Names, explanations and recipes for round styles, shared by MixerMode and Racquets IRL (12/10/26). */
import { isRoundStyle, type RoundStyle } from '@/lib/advancedMatchGeneration';

export const STYLE_INFO: Record<RoundStyle, { label: string; how: string }> = {
  grouped: { label: "Same level", how: "You play with people near your level." },
  balanced: { label: "Balanced courts", how: "Each court gets two from the top and two from the bottom, so every court is about even." },
  "even-teams": { label: "Mixed levels", how: "A stronger player teams up with a weaker one." },
  near: { label: "Near your level", how: "Everyone plays with people within about 3 spots of them, with no fixed groups, so you meet more people." },
  random: { label: "Random", how: "Anyone can play with anyone." },
  results: { label: "By results", how: "The players doing best so far play each other. Made once the last round's scores are in." },
};

/** The only three a director sees (Darrin 12/10/26: "simplify the fuck out of this"). The others still run if saved. */
export const STYLE_ORDER: RoundStyle[] = ["grouped", "even-teams", "random", "results"];

/**
 * The recommended mixer (Darrin 12/10/26): round 1 Same level so every match is close from the
 * start, then By results so the top finishers end up playing each other and the last round
 * decides the winner. Also the default for any event with no saved plan.
 */
export const RECOMMENDED_PLAN: RoundStyle[] = ["grouped", "results"];
export const RECOMMENDED_ROUND_MINUTES = 25;
export const RECOMMENDED_INFO = { label: "Recommended", how: "Round 1 at the same level, then by results, so the top finishers end up playing each other." };

/** True when every round from `from` (through `to`, and beyond, since the last entry repeats) follows the recommended plan. */
export function followsRecommended(plan: RoundStyle[], from: number, to = from + 1): boolean {
  for (let r = from; r <= Math.max(to, from + 1); r++) if (styleFor(plan, r) !== styleFor(RECOMMENDED_PLAN, r)) return false;
  return true;
}

/** Keep rounds before `from` as they are; from there on, follow the recommended plan. */
export function planRecommendedFrom(plan: RoundStyle[], from: number, total = from): RoundStyle[] {
  const out: RoundStyle[] = [];
  for (let r = 1; r <= Math.max(total, from + 1); r++) out.push(r < from ? styleFor(plan, r) : styleFor(RECOMMENDED_PLAN, r));
  return out;
}

export const RECIPES: { name: string; styles: RoundStyle[]; blurb: string }[] = [
  { name: "Recommended", styles: RECOMMENDED_PLAN, blurb: "Same level first, then by results" },
  { name: "Social", styles: ["grouped"], blurb: "Grouped by level every round" },
  { name: "Competitive", styles: ["balanced", "results"], blurb: "Balanced first, then by results" },
  { name: "Party", styles: ["random"], blurb: "Random every round" },
  { name: "Even teams", styles: ["even-teams"], blurb: "Strong + weak every round" },
];

/** The style for a round (1-based); the plan's last entry repeats. No plan = the recommended plan. */
export const styleFor = (plan: RoundStyle[] | null | undefined, roundNumber: number): RoundStyle => {
  const p = plan && plan.length ? plan : RECOMMENDED_PLAN;
  return p[Math.min(roundNumber - 1, p.length - 1)];
};

/** Formats the styles apply to (they need doubles courts). */
export const STYLED_FORMATS = new Set(["doubles", "maximize-courts"]);

export const cleanPlan = (v: unknown): RoundStyle[] => (Array.isArray(v) ? v.filter(isRoundStyle).slice(0, 40) : []);

/** Set one round's style, keeping every other round as it showed. */
export function planWith(plan: RoundStyle[], n: number, style: RoundStyle): RoundStyle[] {
  const out: RoundStyle[] = [];
  for (let r = 1; r <= Math.max(n, plan.length); r++) out.push(r === n ? style : styleFor(plan, r));
  if (n >= plan.length) out.push(styleFor(plan, n + 1));
  return out;
}

/** Fill every round from `next` on with a recipe; earlier rounds keep their styles. */
export function planWithRecipe(plan: RoundStyle[], next: number, styles: RoundStyle[]): RoundStyle[] {
  const out: RoundStyle[] = [];
  for (let r = 1; r < next; r++) out.push(styleFor(plan, r));
  return [...out, ...styles];
}

/** Racquets IRL games made before round styles: the old "Balance courts by level" switch maps to Grouped, off to Random. */
export const defaultPlan = (pairing: 'smart' | 'random' | null | undefined): RoundStyle[] => (pairing === 'random' ? ['random'] : RECOMMENDED_PLAN);

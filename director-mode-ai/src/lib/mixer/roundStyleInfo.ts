/** Names, explanations and recipes for round styles, shared by MixerMode and Racquets IRL (12/10/26). */
import { isRoundStyle, type RoundStyle } from '@/lib/advancedMatchGeneration';

export const STYLE_INFO: Record<RoundStyle, { label: string; how: string }> = {
  grouped: { label: "Grouped by level", how: "#1–4 share a court, #5–8 the next, and so on. Partners are shuffled inside each group." },
  balanced: { label: "Balanced courts", how: "Each court gets two from the top and two from the bottom, so every court is about even." },
  "even-teams": { label: "Strong + weak teams", how: "#1 partners the last player against #2 and the second-to-last. Even teams on every court." },
  near: { label: "Near your level", how: "Everyone plays with people within about 3 spots of them, with no fixed groups, so you meet more people." },
  random: { label: "Random", how: "Ignores the ranking. New partners every round." },
  results: { label: "By results", how: "The top four in points share court 1, the next four court 2… Made once the last round's scores are in." },
};

export const STYLE_ORDER: RoundStyle[] = ["grouped", "balanced", "even-teams", "near", "random", "results"];

export const RECIPES: { name: string; styles: RoundStyle[]; blurb: string }[] = [
  { name: "Social", styles: ["grouped"], blurb: "Grouped by level every round" },
  { name: "Competitive", styles: ["balanced", "results"], blurb: "Balanced first, then by results" },
  { name: "Party", styles: ["random"], blurb: "Random every round" },
  { name: "Even teams", styles: ["even-teams"], blurb: "Strong + weak every round" },
];

/** The style for a round (1-based); the plan's last entry repeats. No plan = Grouped. */
export const styleFor = (plan: RoundStyle[] | null | undefined, roundNumber: number): RoundStyle =>
  plan && plan.length ? plan[Math.min(roundNumber - 1, plan.length - 1)] : "grouped";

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
export const defaultPlan = (pairing: 'smart' | 'random' | null | undefined): RoundStyle[] => [pairing === 'random' ? 'random' : 'grouped'];

'use client';

/**
 * "How should we make each round?" (Darrin 12/10/26). One style per round, for doubles and
 * Optimize Courts. Rounds already made show the style they used; upcoming rounds can be changed
 * any time before they're made. Recipes fill every upcoming round at once.
 */
import type { RoundStyle } from "@/lib/advancedMatchGeneration";
import { STYLE_INFO, RECIPES, STYLE_ORDER as ORDER, styleFor, planWith, planWithRecipe } from "@/lib/mixer/roundStyleInfo";

export { STYLE_INFO, RECIPES, styleFor };

interface Props {
  plan: RoundStyle[];
  /** Styles of the rounds already made, by round number (null = made before styles existed). */
  made: { round_number: number; style: string | null }[];
  onChange: (plan: RoundStyle[]) => void;
  hasSingles: boolean;
}

export default function RoundStylePlanner({ plan, made, onChange, hasSingles }: Props) {
  const next = made.length + 1;
  const shown = Math.max(next + 3, 6);
  const madeBy = new Map(made.map((r) => [r.round_number, r.style]));

  const setRound = (n: number, style: RoundStyle) => onChange(planWith(plan, n, style));
  const applyRecipe = (styles: RoundStyle[]) => onChange(planWithRecipe(plan, next, styles));

  const nextStyle = styleFor(plan, next);

  return (
    <div className="rounded-lg border border-gray-200 bg-gray-50 p-4 space-y-3">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <p className="font-semibold text-gray-900">How should we make each round?</p>
        <div className="flex flex-wrap gap-1.5">
          {RECIPES.map((r) => (
            <button
              key={r.name}
              type="button"
              title={r.blurb}
              onClick={() => applyRecipe(r.styles)}
              className="rounded-full border border-gray-300 bg-white px-3 py-1 text-xs font-medium text-gray-800 hover:bg-gray-100"
            >
              {r.name}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
        {Array.from({ length: shown }, (_, i) => i + 1).map((n) => {
          const isMade = n < next;
          const used = madeBy.get(n);
          const style = isMade ? used : styleFor(plan, n);
          return (
            <div key={n} className={`rounded-md border p-2 ${n === next ? "border-primary bg-white" : "border-gray-200 bg-white"} ${isMade ? "opacity-60" : ""}`}>
              <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">
                Round {n}{isMade ? " · made" : n === next ? " · next" : ""}
              </p>
              {isMade ? (
                <p className="text-sm text-gray-800">{used && used in STYLE_INFO ? STYLE_INFO[used as RoundStyle].label : "—"}</p>
              ) : (
                <select
                  aria-label={`Round ${n} style`}
                  value={style as RoundStyle}
                  onChange={(e) => setRound(n, e.target.value as RoundStyle)}
                  className="mt-0.5 w-full rounded border border-gray-300 bg-white px-1.5 py-1 text-sm text-gray-900"
                >
                  {ORDER.map((s) => <option key={s} value={s}>{STYLE_INFO[s].label}</option>)}
                </select>
              )}
            </div>
          );
        })}
      </div>

      <p className="text-sm text-gray-700">
        <span className="font-medium">Round {next}: {STYLE_INFO[nextStyle].label}.</span> {STYLE_INFO[nextStyle].how}
      </p>
      <p className="text-xs text-gray-500">
        Every style: partners don&apos;t repeat when it can be avoided, sit-outs take turns
        {hasSingles ? ", and nobody plays singles again until everyone has had a singles turn" : ""}. Uses your player order (strongest first) on the Players tab.
      </p>
    </div>
  );
}

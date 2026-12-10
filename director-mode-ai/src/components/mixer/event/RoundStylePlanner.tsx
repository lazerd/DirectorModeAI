'use client';

/**
 * Plan your rounds (Darrin 12/10/26, v2). The director sets how many rounds, picks how each one
 * is made, and sees it laid out with their own players before making it. Each style card says what
 * it does and shows a rank example; the open round shows the real courts. "Make" creates exactly
 * what's shown.
 */
import { useMemo, useState } from "react";
import type { HistoricalMatch, RoundStyle } from "@/lib/advancedMatchGeneration";
import { STYLE_INFO, RECIPES, STYLE_ORDER, styleFor } from "@/lib/mixer/roundStyleInfo";
import { planRounds, rankExample, seedFor, type PlanPlayer, type PlannedRound } from "@/lib/mixer/roundPlan";
import { Button } from "@/components/ui/button";
import { Check, ChevronDown, ChevronRight, Minus, Plus, Shuffle } from "lucide-react";

export { STYLE_INFO, RECIPES, styleFor };

interface Props {
  eventId: string;
  players: PlanPlayer[];
  history: HistoricalMatch[];
  numCourts: number;
  format: string;
  courtLabel: (idx: number) => string;
  /** Rounds already made, in order. */
  made: { round_number: number; style: string | null }[];
  /** One style per round, rounds 1..plan.length (made rounds included). */
  plan: RoundStyle[];
  onChangePlan: (plan: RoundStyle[]) => void;
  onMake: (rounds: PlannedRound[]) => Promise<void>;
  busy: boolean;
}

const MAX_ROUNDS = 12;

export default function RoundStylePlanner({ eventId, players, history, numCourts, format, courtLabel, made, plan, onChangePlan, onMake, busy }: Props) {
  const next = made.length + 1;
  const total = Math.max(plan.length, made.length);
  const [open, setOpen] = useState<number | null>(null);
  const [bumps, setBumps] = useState<Record<number, number>>({});
  const openRound = open ?? (next <= total ? next : null);

  const nameOf = useMemo(() => new Map(players.map((p) => [p.player_id, p.name])), [players]);
  const rankOf = useMemo(() => {
    const sorted = [...players].sort((a, b) => (a.strength_order ?? 1e6) - (b.strength_order ?? 1e6));
    return new Map(sorted.map((p, i) => [p.player_id, i + 1]));
  }, [players]);

  const upcoming = useMemo(() => {
    if (next > total || players.length < 4) return [] as PlannedRound[];
    const styles = Array.from({ length: total - next + 1 }, (_, i) => styleFor(plan, next + i));
    const seeds = styles.map((_, i) => seedFor(eventId, next + i, bumps[next + i] ?? 0));
    return planRounds({ players, numCourts, format, history, firstRound: next, styles, seeds });
  }, [players, history, numCourts, format, plan, next, total, bumps, eventId]);

  const setCount = (n: number) => {
    const c = Math.max(Math.max(made.length, 1), Math.min(MAX_ROUNDS, n));
    const out = Array.from({ length: c }, (_, i) => styleFor(plan, i + 1));
    onChangePlan(out);
  };
  const setStyle = (round: number, style: RoundStyle) => {
    const out = Array.from({ length: total }, (_, i) => (i + 1 === round ? style : styleFor(plan, i + 1)));
    onChangePlan(out);
  };
  const quickFill = (styles: RoundStyle[]) => {
    const out = Array.from({ length: total }, (_, i) => (i + 1 < next ? styleFor(plan, i + 1) : styles[Math.min(i + 1 - next, styles.length - 1)]));
    onChangePlan(out);
  };

  const ready = upcoming.filter((r, i) => r.pairings && upcoming.slice(0, i).every((x) => x.pairings));
  const who = (id: string | null) => (id ? `${nameOf.get(id) ?? "?"} (#${rankOf.get(id) ?? "?"})` : "");

  const Courts = ({ r }: { r: PlannedRound }) => {
    if (!r.pairings) {
      return (
        <p className="text-sm text-gray-700">
          This round is made after round {r.waitsFor}&apos;s scores are in. Then the top 4 in points share court 1, the next 4 court 2, and so on.
        </p>
      );
    }
    const games = r.pairings.filter((m) => m.player2_id);
    const sitting = r.pairings.filter((m) => !m.player2_id).map((m) => who(m.player1_id));
    return (
      <div className="space-y-1.5">
        {games.map((m, i) => (
          <div key={i} className="flex gap-3 text-sm">
            <span className="w-20 shrink-0 font-semibold text-gray-500">Court {courtLabel(i)}</span>
            {m.player3_id ? (
              <span className="text-gray-900">
                {who(m.player1_id)} &amp; {who(m.player3_id)} <span className="text-gray-400">vs</span> {who(m.player2_id)} &amp; {who(m.player4_id)}
              </span>
            ) : (
              <span className="text-gray-900">
                <span className="mr-1 rounded bg-amber-100 px-1.5 py-0.5 text-[11px] font-semibold text-amber-800">Singles</span>
                {who(m.player1_id)} <span className="text-gray-400">vs</span> {who(m.player2_id)}
              </span>
            )}
          </div>
        ))}
        {sitting.length > 0 && <p className="text-sm text-gray-600">Sitting out: {sitting.join(", ")}</p>}
      </div>
    );
  };

  return (
    <div className="rounded-xl border border-gray-200 bg-white">
      {/* Header: how many rounds + quick fill */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-100 p-4">
        <div>
          <p className="text-lg font-semibold text-gray-900">Plan your rounds</p>
          <p className="text-sm text-gray-500">Pick how each round is made. You&apos;ll see it with your players before you make it.</p>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-sm font-medium text-gray-700">Rounds</span>
          <button type="button" aria-label="Fewer rounds" disabled={total <= Math.max(made.length, 1)} onClick={() => setCount(total - 1)} className="grid h-8 w-8 place-items-center rounded-md border border-gray-300 bg-white text-gray-900 disabled:opacity-30"><Minus className="h-4 w-4" /></button>
          <span className="w-6 text-center text-lg font-bold tabular-nums text-gray-900">{total}</span>
          <button type="button" aria-label="More rounds" disabled={total >= MAX_ROUNDS} onClick={() => setCount(total + 1)} className="grid h-8 w-8 place-items-center rounded-md border border-gray-300 bg-white text-gray-900 disabled:opacity-30"><Plus className="h-4 w-4" /></button>
        </div>
      </div>

      {next <= total && (
        <div className="flex flex-wrap items-center gap-1.5 border-b border-gray-100 px-4 py-2.5">
          <span className="mr-1 text-xs font-medium text-gray-500">Same for every round left:</span>
          {RECIPES.map((r) => (
            <button key={r.name} type="button" onClick={() => quickFill(r.styles)} className="rounded-full border border-gray-300 bg-white px-3 py-1 text-xs font-medium text-gray-800 hover:bg-gray-100">
              {r.name} <span className="text-gray-500">· {r.blurb}</span>
            </button>
          ))}
        </div>
      )}

      {/* One row per round */}
      <div className="divide-y divide-gray-100">
        {Array.from({ length: total }, (_, i) => i + 1).map((n) => {
          if (n < next) {
            const used = made[n - 1]?.style;
            return (
              <div key={n} className="flex items-center gap-3 px-4 py-2.5 text-sm text-gray-500">
                <Check className="h-4 w-4 text-green-600" />
                <span className="font-semibold">Round {n}</span>
                <span>{used && used in STYLE_INFO ? STYLE_INFO[used as RoundStyle].label : "Made"}</span>
                <span className="ml-auto text-xs">made</span>
              </div>
            );
          }
          const style = styleFor(plan, n);
          const r = upcoming.find((x) => x.round === n);
          const isOpen = openRound === n;
          const first = r?.pairings?.find((m) => m.player3_id);
          return (
            <div key={n} className={isOpen ? "bg-gray-50" : ""}>
              <button type="button" onClick={() => setOpen(isOpen ? -1 : n)} className="flex w-full items-center gap-3 px-4 py-3 text-left">
                {isOpen ? <ChevronDown className="h-4 w-4 text-gray-500" /> : <ChevronRight className="h-4 w-4 text-gray-500" />}
                <span className="font-semibold text-gray-900">Round {n}</span>
                <span className="rounded-full bg-gray-900 px-2.5 py-0.5 text-xs font-medium text-white">{STYLE_INFO[style].label}</span>
                {n === next && <span className="text-xs font-medium text-primary">next</span>}
                {!isOpen && (
                  <span className="ml-auto hidden truncate text-xs text-gray-500 sm:block">
                    {r?.pairings && first ? `Court ${courtLabel(0)}: ${who(first.player1_id)} & ${who(first.player3_id)} vs ${who(first.player2_id)} & ${who(first.player4_id)}` : r ? `after round ${r.waitsFor}'s scores` : ""}
                  </span>
                )}
              </button>

              {isOpen && (
                <div className="space-y-4 px-4 pb-4">
                  <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                    {STYLE_ORDER.map((st) => {
                      const on = st === style;
                      return (
                        <button
                          key={st}
                          type="button"
                          onClick={() => setStyle(n, st)}
                          className={`rounded-lg border p-3 text-left transition ${on ? "border-gray-900 bg-white ring-2 ring-gray-900" : "border-gray-200 bg-white hover:border-gray-400"}`}
                        >
                          <div className="flex items-center justify-between">
                            <span className="font-semibold text-gray-900">{STYLE_INFO[st].label}</span>
                            {on && <Check className="h-4 w-4 text-gray-900" />}
                          </div>
                          <p className="mt-1 text-xs leading-snug text-gray-600">{STYLE_INFO[st].how}</p>
                          <p className="mt-2 rounded bg-gray-100 px-2 py-1 font-mono text-[11px] text-gray-700">{rankExample(st, players.length)}</p>
                        </button>
                      );
                    })}
                  </div>

                  <div className="rounded-lg border border-gray-200 bg-white p-3">
                    <div className="mb-2 flex items-center justify-between">
                      <p className="text-sm font-semibold text-gray-900">Round {n} with your players</p>
                      {r?.pairings && (
                        <button type="button" onClick={() => setBumps((b) => ({ ...b, [n]: (b[n] ?? 0) + 1 }))} className="flex items-center gap-1 text-xs font-medium text-gray-700 hover:text-gray-900">
                          <Shuffle className="h-3.5 w-3.5" /> Try another
                        </button>
                      )}
                    </div>
                    {r ? <Courts r={r} /> : <p className="text-sm text-gray-500">Add at least 4 players.</p>}
                    <p className="mt-2 text-[11px] text-gray-500">#numbers are your player order on the Players tab (strongest first).</p>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Make */}
      <div className="flex flex-wrap items-center gap-2 border-t border-gray-100 p-4">
        {next > total ? (
          <>
            <p className="text-sm text-gray-600">All {total} rounds are made.</p>
            <Button variant="outline" className="bg-white" style={{ color: "#111827" }} onClick={() => { setCount(total + 1); setOpen(total + 1); }}>
              <Plus className="mr-1 h-4 w-4" /> Add a round
            </Button>
          </>
        ) : (
          <>
            <Button size="lg" disabled={busy || !ready.length} onClick={() => onMake(ready.slice(0, 1))}>
              {busy ? "Making…" : `Make round ${next}`}
            </Button>
            {ready.length > 1 && (
              <Button size="lg" variant="outline" className="bg-white" style={{ color: "#111827" }} disabled={busy} onClick={() => onMake(ready)}>
                Make rounds {next}–{next + ready.length - 1}
              </Button>
            )}
            <p className="text-xs text-gray-500">Makes exactly what&apos;s shown above. Partners don&apos;t repeat when avoidable, sit-outs take turns{format === "maximize-courts" ? ", and nobody plays singles twice before everyone has had a turn" : ""}.</p>
          </>
        )}
      </div>
    </div>
  );
}

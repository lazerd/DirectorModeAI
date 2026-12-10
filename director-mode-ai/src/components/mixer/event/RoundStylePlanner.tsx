'use client';

/**
 * Plan your rounds (Darrin 12/10/26, v3: "simplify the fuck out of this").
 * How many rounds, then one line per round with three choices: Same level · Mixed levels · Random.
 * The selected round shows its courts with real names. "Make" creates exactly what's shown.
 */
import { useMemo, useState } from "react";
import type { HistoricalMatch, RoundStyle } from "@/lib/advancedMatchGeneration";
import { STYLE_INFO, RECIPES, STYLE_ORDER, styleFor } from "@/lib/mixer/roundStyleInfo";
import { planRounds, seedFor, type PlanPlayer, type PlannedRound } from "@/lib/mixer/roundPlan";
import { Button } from "@/components/ui/button";
import { Check, Minus, Plus, Shuffle } from "lucide-react";

export { STYLE_INFO, RECIPES, styleFor };

interface Props {
  eventId: string;
  players: PlanPlayer[];
  history: HistoricalMatch[];
  numCourts: number;
  format: string;
  courtLabel: (idx: number) => string;
  made: { round_number: number; style: string | null }[];
  plan: RoundStyle[];
  onChangePlan: (plan: RoundStyle[]) => void;
  onMake: (rounds: PlannedRound[]) => Promise<void>;
  busy: boolean;
}

const MAX_ROUNDS = 12;

export default function RoundStylePlanner({ eventId, players, history, numCourts, format, courtLabel, made, plan, onChangePlan, onMake, busy }: Props) {
  const next = made.length + 1;
  const total = Math.max(plan.length, made.length);
  const [shown, setShown] = useState<number | null>(null);
  const [bumps, setBumps] = useState<Record<number, number>>({});
  const showRound = shown != null && shown >= next && shown <= total ? shown : next;

  const nameOf = useMemo(() => new Map(players.map((p) => [p.player_id, p.name])), [players]);

  const upcoming = useMemo(() => {
    if (next > total || players.length < 4) return [] as PlannedRound[];
    const styles = Array.from({ length: total - next + 1 }, (_, i) => styleFor(plan, next + i));
    const seeds = styles.map((_, i) => seedFor(eventId, next + i, bumps[next + i] ?? 0));
    return planRounds({ players, numCourts, format, history, firstRound: next, styles, seeds });
  }, [players, history, numCourts, format, plan, next, total, bumps, eventId]);

  const setCount = (n: number) => {
    const c = Math.max(Math.max(made.length, 1), Math.min(MAX_ROUNDS, n));
    onChangePlan(Array.from({ length: c }, (_, i) => styleFor(plan, i + 1)));
  };
  const setStyle = (round: number, style: RoundStyle) => {
    onChangePlan(Array.from({ length: total }, (_, i) => (i + 1 === round ? style : styleFor(plan, i + 1))));
    setShown(round);
  };

  const ready = upcoming.filter((r, i) => r.pairings && upcoming.slice(0, i).every((x) => x.pairings));
  const who = (id: string | null) => (id ? nameOf.get(id) ?? "?" : "");
  const preview = upcoming.find((r) => r.round === showRound);

  return (
    <div className="rounded-xl border border-gray-200 bg-white p-4 space-y-4">
      <div className="flex items-center justify-between gap-3">
        <p className="text-lg font-semibold text-gray-900">How many rounds?</p>
        <div className="flex items-center gap-2">
          <button type="button" aria-label="Fewer rounds" disabled={total <= Math.max(made.length, 1)} onClick={() => setCount(total - 1)} className="grid h-9 w-9 place-items-center rounded-md border border-gray-300 bg-white text-gray-900 disabled:opacity-30"><Minus className="h-4 w-4" /></button>
          <span className="w-6 text-center text-xl font-bold tabular-nums text-gray-900">{total}</span>
          <button type="button" aria-label="More rounds" disabled={total >= MAX_ROUNDS} onClick={() => setCount(total + 1)} className="grid h-9 w-9 place-items-center rounded-md border border-gray-300 bg-white text-gray-900 disabled:opacity-30"><Plus className="h-4 w-4" /></button>
        </div>
      </div>

      <div className="space-y-2">
        {Array.from({ length: total }, (_, i) => i + 1).map((n) => {
          const isMade = n < next;
          const style = isMade ? (made[n - 1]?.style as RoundStyle | null) : styleFor(plan, n);
          const active = !isMade && n === showRound;
          return (
            <div key={n} className={`flex flex-wrap items-center gap-2 rounded-lg px-3 py-2 ${active ? "bg-gray-100" : ""}`}>
              <button type="button" disabled={isMade} onClick={() => setShown(n)} className="w-20 shrink-0 text-left font-semibold text-gray-900">
                Round {n}
              </button>
              {isMade ? (
                <span className="flex items-center gap-1.5 text-sm text-gray-500">
                  <Check className="h-4 w-4 text-green-600" /> Made{style && style in STYLE_INFO ? ` · ${STYLE_INFO[style].label}` : ""}
                </span>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {STYLE_ORDER.map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setStyle(n, st)}
                      className={`rounded-full px-3.5 py-1.5 text-sm font-medium ${st === style ? "bg-gray-900 text-white" : "border border-gray-300 bg-white text-gray-800 hover:bg-gray-50"}`}
                    >
                      {STYLE_INFO[st].label}
                    </button>
                  ))}
                  {style && !STYLE_ORDER.includes(style) && (
                    <span className="rounded-full bg-gray-900 px-3.5 py-1.5 text-sm font-medium text-white">{STYLE_INFO[style].label}</span>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {next <= total && preview && (
        <div className="rounded-lg border border-gray-200 p-3">
          <div className="mb-2 flex items-center justify-between gap-2">
            <p className="text-sm text-gray-700">
              <span className="font-semibold text-gray-900">Round {preview.round}: {STYLE_INFO[preview.style].label}.</span> {STYLE_INFO[preview.style].how}
            </p>
            {preview.pairings && (
              <button type="button" onClick={() => setBumps((b) => ({ ...b, [preview.round]: (b[preview.round] ?? 0) + 1 }))} className="flex shrink-0 items-center gap-1 text-xs font-medium text-gray-700 hover:text-gray-900">
                <Shuffle className="h-3.5 w-3.5" /> Shuffle
              </button>
            )}
          </div>
          {preview.pairings ? (
            <div className="space-y-1">
              {preview.pairings.filter((m) => m.player2_id).map((m, i) => (
                <div key={i} className="flex gap-3 text-sm">
                  <span className="w-16 shrink-0 text-gray-500">Court {courtLabel(i)}</span>
                  {m.player3_id ? (
                    <span className="text-gray-900">{who(m.player1_id)} &amp; {who(m.player3_id)} <span className="text-gray-400">vs</span> {who(m.player2_id)} &amp; {who(m.player4_id)}</span>
                  ) : (
                    <span className="text-gray-900">{who(m.player1_id)} <span className="text-gray-400">vs</span> {who(m.player2_id)} <span className="text-xs text-amber-700">(singles)</span></span>
                  )}
                </div>
              ))}
              {preview.pairings.some((m) => !m.player2_id) && (
                <p className="text-sm text-gray-500">Sitting out: {preview.pairings.filter((m) => !m.player2_id).map((m) => who(m.player1_id)).join(", ")}</p>
              )}
            </div>
          ) : (
            <p className="text-sm text-gray-600">Made after round {preview.waitsFor}&apos;s scores are in.</p>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        {next > total ? (
          <Button variant="outline" className="bg-white" style={{ color: "#111827" }} onClick={() => { setCount(total + 1); setShown(total + 1); }}>
            <Plus className="mr-1 h-4 w-4" /> Add a round
          </Button>
        ) : (
          <>
            <Button size="lg" disabled={busy || !ready.length} onClick={() => onMake(ready.slice(0, 1))}>
              {busy ? "Making…" : `Make round ${next}`}
            </Button>
            {ready.length > 1 && (
              <Button size="lg" variant="outline" className="bg-white" style={{ color: "#111827" }} disabled={busy} onClick={() => onMake(ready)}>
                {next === 1 ? `Make all ${ready.length}` : `Make rounds ${next}–${next + ready.length - 1}`}
              </Button>
            )}
          </>
        )}
      </div>
    </div>
  );
}

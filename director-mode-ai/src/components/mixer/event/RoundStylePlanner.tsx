'use client';

/**
 * Round builder (Darrin 12/10/26, v4: "elegant and modern").
 * Rounds as tabs, four choice tiles, courts drawn as courts with level-colored player badges,
 * and a quiet action bar. "Make" creates exactly what's shown.
 */
import { useMemo, useState } from "react";
import type { HistoricalMatch, RoundStyle } from "@/lib/advancedMatchGeneration";
import { STYLE_INFO, RECIPES, STYLE_ORDER, styleFor, RECOMMENDED_PLAN } from "@/lib/mixer/roundStyleInfo";
import { planRounds, seedFor, type PlanPlayer, type PlannedRound } from "@/lib/mixer/roundPlan";
import { Check, Layers, Minus, Plus, Scale, Shuffle, Trophy, Dices, Loader2 } from "lucide-react";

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

const ICON: Partial<Record<RoundStyle, typeof Layers>> = { grouped: Layers, "even-teams": Scale, random: Dices, results: Trophy };

/** Four level bands, strongest first: the badge color shows who's who on a court. */
const TIERS = [
  { bg: "#D7F25A", fg: "#1a2e05", name: "Top" },
  { bg: "#86EFAC", fg: "#052e16", name: "Upper" },
  { bg: "#BAE6FD", fg: "#082f49", name: "Lower" },
  { bg: "#F4F4F5", fg: "#3f3f46", name: "Newer" },
];

const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join("");

export default function RoundStylePlanner({ eventId, players, history, numCourts, format, courtLabel, made, plan, onChangePlan, onMake, busy }: Props) {
  const next = made.length + 1;
  const planTotal = Math.max(plan.length, made.length);
  const [shown, setShown] = useState<number | null>(null);
  // Darrin 12/10/26: first choose how you work: one round at a time, or several made together.
  const [mode, setMode] = useState<"single" | "several">("single");
  // Round by round: there is always a next round ready to set up (it starts as the last round's choice).
  const total = mode === "single" ? next : planTotal;
  const chooseMode = (m: "single" | "several") => {
    setMode(m);
    setShown(null);
    if (m === "single") onChangePlan(Array.from({ length: next }, (_, i) => styleFor(plan, i + 1)));
    else if (planTotal < next + 2) onChangePlan(Array.from({ length: next + 2 }, (_, i) => styleFor(plan, i + 1)));
  };
  const [bumps, setBumps] = useState<Record<number, number>>({});
  const current = shown != null && shown >= 1 && shown <= total ? shown : Math.min(next, total);
  const isMadeRound = current < next;

  const byId = useMemo(() => new Map(players.map((p) => [p.player_id, p])), [players]);
  const tierOf = useMemo(() => {
    const sorted = [...players].sort((a, b) => (a.strength_order ?? 1e6) - (b.strength_order ?? 1e6));
    const per = Math.max(1, Math.ceil(sorted.length / 4));
    return new Map(sorted.map((p, i) => [p.player_id, Math.min(3, Math.floor(i / per))]));
  }, [players]);

  const upcoming = useMemo(() => {
    if (next > total || players.length < 4) return [] as PlannedRound[];
    const styles = Array.from({ length: total - next + 1 }, (_, i) => styleFor(plan, next + i));
    const seeds = styles.map((_, i) => seedFor(eventId, next + i, bumps[next + i] ?? 0));
    return planRounds({ players, numCourts, format, history, firstRound: next, styles, seeds });
  }, [players, history, numCourts, format, plan, next, total, bumps, eventId]);

  const setCount = (n: number) => {
    const c = Math.max(Math.max(made.length, 1), Math.min(MAX_ROUNDS, n));
    onChangePlan(Array.from({ length: c }, (_, i) => styleFor(plan, i + 1)));
    if (c > total) setShown(c);
  };
  const setStyle = (round: number, style: RoundStyle) =>
    onChangePlan(Array.from({ length: total }, (_, i) => (i + 1 === round ? style : styleFor(plan, i + 1))));

  // The recommended format (Darrin 12/10/26): Round 1 Same level, then By results.
  const recFor = (n: number) => styleFor(RECOMMENDED_PLAN, n);
  const offRecommended = Array.from({ length: total - next + 1 }, (_, i) => next + i).some((n) => styleFor(plan, n) !== recFor(n));
  const useRecommended = () =>
    onChangePlan(Array.from({ length: Math.max(total, 2) }, (_, i) => (i + 1 < next ? styleFor(plan, i + 1) : recFor(i + 1))));

  const ready = upcoming.filter((r, i) => r.pairings && upcoming.slice(0, i).every((x) => x.pairings));
  const preview = upcoming.find((r) => r.round === current);
  const style = isMadeRound ? (made[current - 1]?.style as RoundStyle | null) : styleFor(plan, current);
  const games = preview?.pairings?.filter((m) => m.player2_id) ?? [];
  const sitting = preview?.pairings?.filter((m) => !m.player2_id).map((m) => m.player1_id!) ?? [];
  const doubles = games.filter((m) => m.player3_id).length;
  const singles = games.length - doubles;

  const Player = ({ id, align }: { id: string | null; align: "left" | "right" }) => {
    if (!id) return null;
    const p = byId.get(id);
    const t = TIERS[tierOf.get(id) ?? 3];
    return (
      <div className={`flex min-w-0 items-center gap-2 ${align === "right" ? "flex-row-reverse text-right" : ""}`}>
        <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full text-[10.5px] font-bold shadow-sm" style={{ background: t.bg, color: t.fg }}>
          {initials(p?.name ?? "?")}
        </span>
        <span className="truncate text-[13px] font-medium text-white">{p?.name ?? "?"}</span>
      </div>
    );
  };

  return (
    <div className="overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-[0_1px_2px_rgba(0,0,0,0.04),0_8px_24px_-12px_rgba(0,0,0,0.12)]">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4 px-6 pt-6">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-zinc-400">Round builder</p>
          <h3 className="mt-1 text-2xl font-semibold tracking-tight text-zinc-900">{mode === "single" ? `Round ${Math.min(next, total)}` : "Plan the rounds"}</h3>
        </div>
        <div className="flex flex-wrap items-center gap-2">
        <div className="flex rounded-full border border-zinc-200 bg-zinc-100 p-1" role="tablist" aria-label="How to make rounds">
          {([["single", "Round by round"], ["several", "Several at once"]] as const).map(([m, label]) => (
            <button key={m} type="button" role="tab" aria-selected={mode === m} onClick={() => chooseMode(m)}
              className={`rounded-full px-4 py-1.5 text-sm font-medium transition ${mode === m ? "bg-white text-zinc-900 shadow-sm" : "text-zinc-500 hover:text-zinc-800"}`}>
              {label}
            </button>
          ))}
        </div>
        {mode === "several" && <div className="flex items-center gap-1 rounded-full border border-zinc-200 bg-zinc-50 p-1">
          <span className="px-3 text-sm text-zinc-500">Rounds</span>
          <button type="button" aria-label="Fewer rounds" disabled={total <= Math.max(made.length, 1)} onClick={() => setCount(total - 1)} className="grid h-8 w-8 place-items-center rounded-full text-zinc-700 transition hover:bg-white hover:shadow-sm disabled:opacity-30"><Minus className="h-4 w-4" /></button>
          <span className="w-6 text-center text-base font-semibold tabular-nums text-zinc-900">{total}</span>
          <button type="button" aria-label="More rounds" disabled={total >= MAX_ROUNDS} onClick={() => setCount(total + 1)} className="grid h-8 w-8 place-items-center rounded-full text-zinc-700 transition hover:bg-white hover:shadow-sm disabled:opacity-30"><Plus className="h-4 w-4" /></button>
        </div>}
        </div>
      </div>

      {/* Round tabs */}
      <div className="mt-5 flex gap-2 overflow-x-auto px-6 pb-1">
        {Array.from({ length: total }, (_, i) => i + 1).filter((n) => mode === "several" || n <= next).map((n) => {
          const done = n < next;
          const on = n === current;
          const st = done ? (made[n - 1]?.style as RoundStyle | null) : styleFor(plan, n);
          return (
            <button
              key={n}
              type="button"
              onClick={() => setShown(n)}
              className={`flex shrink-0 items-center gap-2 rounded-full px-4 py-2 text-sm transition ${on ? "bg-zinc-900 text-white shadow-sm" : "bg-zinc-100 text-zinc-600 hover:bg-zinc-200"}`}
            >
              {done && <Check className={`h-3.5 w-3.5 ${on ? "text-lime-300" : "text-emerald-600"}`} />}
              <span className="font-semibold">Round {n}</span>
              {st && st in STYLE_INFO && <span className={on ? "text-white/60" : "text-zinc-400"}>· {STYLE_INFO[st].label}</span>}
            </button>
          );
        })}
      </div>

      {/* Choice tiles */}
      {isMadeRound ? (
        <div className="mx-6 mt-5 flex items-center gap-3 rounded-xl bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
          <Check className="h-4 w-4" /> Round {current} is made{style && style in STYLE_INFO ? ` (${STYLE_INFO[style].label})` : ""}. Its courts and scores are below.
        </div>
      ) : (
        <>
        <div className={`mx-6 mt-5 flex flex-wrap items-center justify-between gap-3 rounded-xl px-4 py-3 text-sm ${offRecommended ? "bg-orange-50 text-orange-900" : "bg-emerald-50 text-emerald-900"}`}>
          <span><b>{offRecommended ? "Recommended:" : "Using the recommended format:"}</b> Round 1 Same level, then By results, so the top finishers end up playing each other.</span>
          {offRecommended && (
            <button type="button" onClick={useRecommended} className="rounded-full bg-orange-500 px-4 py-1.5 text-xs font-semibold text-white transition hover:bg-orange-600">
              Use recommended
            </button>
          )}
        </div>
        <div className="mt-3 grid grid-cols-2 gap-2.5 px-6 lg:grid-cols-4">
          {STYLE_ORDER.map((st) => {
            const Icon = ICON[st] ?? Layers;
            const on = st === style;
            return (
              <button
                key={st}
                type="button"
                onClick={() => setStyle(current, st)}
                className={`group flex flex-col items-start justify-start rounded-xl border p-3.5 text-left transition ${on ? "border-zinc-900 bg-zinc-900 text-white shadow-md" : "border-zinc-200 bg-white text-zinc-900 hover:border-zinc-300 hover:shadow-sm"}`}
              >
                <span className={`grid h-9 w-9 place-items-center rounded-lg ${on ? "bg-lime-300 text-zinc-900" : "bg-zinc-100 text-zinc-700 group-hover:bg-zinc-200"}`}>
                  <Icon className="h-[18px] w-[18px]" />
                </span>
                <p className="mt-3 flex items-center gap-2 text-[15px] font-semibold tracking-tight">{STYLE_INFO[st].label}{st === recFor(current) && <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${on ? "bg-orange-400 text-white" : "bg-orange-100 text-orange-700"}`}>Recommended</span>}</p>
                <p className={`mt-0.5 text-[12.5px] leading-snug ${on ? "text-white/70" : "text-zinc-500"}`}>{STYLE_INFO[st].how}</p>
              </button>
            );
          })}
        </div>
        </>
      )}

      {/* Courts */}
      {!isMadeRound && preview && (
        <div className="mt-6 px-6">
          <div className="mb-3 flex items-center justify-between">
            <p className="text-sm font-semibold text-zinc-900">Round {current} courts</p>
            <div className="flex items-center gap-4">
              <div className="hidden items-center gap-3 sm:flex">
                {TIERS.map((t) => (
                  <span key={t.name} className="flex items-center gap-1.5 text-[11px] text-zinc-500">
                    <span className="h-2.5 w-2.5 rounded-full ring-1 ring-black/5" style={{ background: t.bg }} />{t.name}
                  </span>
                ))}
              </div>
              {preview.pairings && (
                <button type="button" onClick={() => setBumps((b) => ({ ...b, [current]: (b[current] ?? 0) + 1 }))} className="flex items-center gap-1.5 rounded-full border border-zinc-200 px-3 py-1.5 text-xs font-medium text-zinc-700 transition hover:bg-zinc-50">
                  <Shuffle className="h-3.5 w-3.5" /> Shuffle
                </button>
              )}
            </div>
          </div>

          {preview.pairings ? (
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {games.map((m, i) => (
                <div key={i} className="relative overflow-hidden rounded-xl bg-gradient-to-br from-[#2f6f52] to-[#1e4d3a] p-3.5 shadow-sm">
                  <div className="pointer-events-none absolute inset-2 rounded-lg border border-white/15" />
                  <div className="pointer-events-none absolute inset-y-2 left-1/2 w-px -translate-x-1/2 bg-white/35" />
                  <div className="relative mb-2.5 flex items-center justify-between">
                    <span className="text-[10.5px] font-semibold uppercase tracking-[0.12em] text-white/60">Court {courtLabel(i)}</span>
                    {!m.player3_id && <span className="rounded-full bg-amber-300 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-amber-950">Singles</span>}
                  </div>
                  <div className="relative grid grid-cols-2 gap-x-6 gap-y-2">
                    <div className="space-y-2"><Player id={m.player1_id} align="left" /><Player id={m.player3_id} align="left" /></div>
                    <div className="space-y-2"><Player id={m.player2_id} align="right" /><Player id={m.player4_id} align="right" /></div>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="flex items-center gap-3 rounded-xl border border-dashed border-zinc-300 bg-zinc-50 px-4 py-6 text-sm text-zinc-600">
              <Trophy className="h-5 w-5 text-zinc-400" />
              Courts are set once round {preview.waitsFor} is scored. The players doing best will play each other.
            </div>
          )}
          {sitting.length > 0 && (
            <p className="mt-3 text-sm text-zinc-500">Sitting out: {sitting.map((id) => byId.get(id)?.name ?? "?").join(", ")}</p>
          )}
        </div>
      )}

      {/* Action bar */}
      <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-zinc-100 bg-zinc-50/70 px-6 py-4">
        <p className="text-sm text-zinc-500">
          {players.length} players
          {games.length > 0 && <> · {doubles} doubles{singles ? ` + ${singles} singles` : ""}</>}
          {format === "maximize-courts" && <span className="hidden md:inline"> · everyone gets one singles turn before anyone repeats</span>}
        </p>
        <div className="flex items-center gap-2">
          {next > total ? (
            <button type="button" onClick={() => setCount(total + 1)} className="flex items-center gap-1.5 rounded-full border border-zinc-300 bg-white px-4 py-2.5 text-sm font-semibold text-zinc-900 transition hover:bg-zinc-50">
              <Plus className="h-4 w-4" /> Add a round
            </button>
          ) : (
            <>
              {mode === "several" && ready.length > 1 && (
                <button type="button" disabled={busy} onClick={() => onMake(ready)} className="rounded-full border border-zinc-300 bg-white px-4 py-2.5 text-sm font-semibold text-zinc-900 transition hover:bg-zinc-50 disabled:opacity-50">
                  {next === 1 ? `Make all ${ready.length}` : `Make rounds ${next}–${next + ready.length - 1}`}
                </button>
              )}
              <button type="button" disabled={busy || !ready.length} onClick={() => onMake(ready.slice(0, 1))} className="flex items-center gap-2 rounded-full bg-zinc-900 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-zinc-800 disabled:opacity-50">
                {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                Make round {next}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

'use client';

/**
 * "Look up WTNs": fills the roster's World Tennis Numbers from the public
 * worldtennisnumber.com search. Clear matches are saved at once; when a name
 * could be more than one person, the captain picks (town and age shown).
 * The roster is also refreshed weekly in the background.
 */
import { useState } from 'react';
import { useRouter } from 'next/navigation';

type Candidate = {
  tennisId: string;
  name: string;
  city: string | null;
  state: string | null;
  age: number | null;
  singles: number | null;
  doubles: number | null;
};
type Result = {
  updated: { name: string; singles: number | null; doubles: number | null }[];
  needsPick: { playerId: string; name: string; reason: string; candidates: Candidate[] }[];
  notFound: string[];
  manual: string[];
  skipped: string[];
};

const n = (v: number | null) => (v == null ? '—' : v.toFixed(1));

export default function WtnLookupPanel({ teamId }: { teamId: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [picking, setPicking] = useState<string | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function run() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/captain/wtn/lookup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ team_id: teamId }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) setError(j.error || 'The lookup did not finish. Try again.');
      else {
        setResult(j as Result);
        router.refresh();
      }
    } catch {
      setError('Network problem — try again.');
    } finally {
      setBusy(false);
    }
  }

  async function pick(playerId: string, tennisId: string) {
    setPicking(playerId);
    setError(null);
    try {
      const res = await fetch('/api/captain/wtn/lookup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ team_id: teamId, player_id: playerId, tennis_id: tennisId }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(j.error || 'Could not save that pick.');
        return;
      }
      setResult((r) =>
        r
          ? {
              ...r,
              needsPick: r.needsPick.filter((x) => x.playerId !== playerId),
              updated: [...r.updated, { name: j.name, singles: j.singles, doubles: j.doubles }],
            }
          : r,
      );
      router.refresh();
    } finally {
      setPicking(null);
    }
  }

  function skip(playerId: string) {
    setResult((r) => (r ? { ...r, needsPick: r.needsPick.filter((x) => x.playerId !== playerId) } : r));
  }

  return (
    <div className="mt-4 rounded-xl border border-white/[0.08] bg-[#002838] p-4">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="text-sm text-white/70">
          WTNs are looked up automatically from worldtennisnumber.com and refreshed every week.
        </div>
        <button
          onClick={run}
          disabled={busy}
          className="text-sm px-4 py-2 rounded-xl border border-[#D3FB52]/30 text-[#D3FB52] hover:border-[#D3FB52]/60 disabled:opacity-50"
        >
          {busy ? 'Looking up… (up to a minute)' : 'Look up WTNs now'}
        </button>
      </div>

      {error && <p className="text-sm text-red-300 mt-3">{error}</p>}

      {result && (
        <div className="mt-3 space-y-3 text-sm">
          <p className="text-white/60">
            {result.updated.length
              ? `Updated ${result.updated.length}: ${result.updated
                  .map((u) => `${u.name} (singles ${n(u.singles)}, doubles ${n(u.doubles)})`)
                  .join('; ')}.`
              : 'No new numbers found.'}
          </p>

          {result.needsPick.map((x) => (
            <div key={x.playerId} className="rounded-lg border border-amber-300/25 bg-amber-300/[0.06] p-3">
              <div className="text-amber-100">
                Which one is {x.name}? <span className="text-white/45">{x.reason}</span>
              </div>
              <div className="mt-2 flex flex-wrap gap-2">
                {x.candidates.map((c) => (
                  <button
                    key={c.tennisId}
                    onClick={() => pick(x.playerId, c.tennisId)}
                    disabled={picking === x.playerId}
                    className="text-left text-xs px-3 py-2 rounded-lg border border-white/15 text-white/80 hover:border-[#D3FB52]/60 disabled:opacity-50"
                  >
                    {c.name}
                    {c.city || c.state ? ` · ${[c.city, c.state].filter(Boolean).join(', ')}` : ''}
                    {c.age ? ` · age ${c.age}` : ''}
                    <br />
                    Singles {n(c.singles)} · Doubles {n(c.doubles)}
                  </button>
                ))}
                <button
                  onClick={() => skip(x.playerId)}
                  className="text-xs px-3 py-2 rounded-lg text-white/45 hover:text-white"
                >
                  None of these
                </button>
              </div>
            </div>
          ))}

          {result.notFound.length > 0 && (
            <p className="text-white/45">
              No rated player found for {result.notFound.join(', ')}. They may play no rated
              matches, or use a different name on their USTA account. Paste their numbers in below
              if they can send them.
            </p>
          )}
          {result.manual.length > 0 && (
            <p className="text-white/35">
              Left as entered by hand: {result.manual.join(', ')}.
            </p>
          )}
        </div>
      )}
    </div>
  );
}

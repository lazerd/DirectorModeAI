'use client';

/**
 * One blast for the whole season. Nine per-match polls is nine chances for a
 * player to ignore you; this asks once, lists every date, and then chases only
 * the people with gaps left.
 */

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import EmailPreviewModal, { type EmailPreview } from './EmailPreviewModal';

type Row = { id: string; name: string; email: string | null; answered: number };
type MatchOpt = { id: string; label: string };
type SendOpts = { onlyMissing: boolean; playerIds?: string[] };

export default function SeasonAvailabilityPanel({
  teamId,
  totalMatches,
  players,
  matches = [],
}: {
  teamId: string;
  totalMatches: number;
  players: Row[];
  /** Upcoming matches that have a date, for choosing which ones to ask about. */
  matches?: MatchOpt[];
}) {
  // Which matches this send asks about. All of them unless the captain unticks
  // some (e.g. only the first two home matches, because they're close).
  const [chosen, setChosen] = useState<Set<string>>(() => new Set(matches.map((m) => m.id)));
  const allChosen = chosen.size === matches.length;
  const toggle = (id: string) =>
    setChosen((c) => {
      const n = new Set(c);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const complete = players.filter((p) => p.email && p.answered >= totalMatches);
  const partial = players.filter((p) => p.email && p.answered > 0 && p.answered < totalMatches);
  const none = players.filter((p) => p.email && p.answered === 0);
  const noEmail = players.filter((p) => !p.email);

  const [preview, setPreview] = useState<EmailPreview | null>(null);
  const [pending, setPending] = useState<SendOpts>({ onlyMissing: false });

  async function post(opts: SendOpts, isPreview: boolean) {
    const res = await fetch('/api/captain/season-poll', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        team_id: teamId,
        only_missing: opts.onlyMissing,
        player_ids: opts.playerIds,
        match_ids: allChosen ? undefined : [...chosen],
        preview: isPreview,
      }),
    });
    const json = await res.json();
    if (!res.ok) throw new Error(json.error || 'Could not send.');
    return json;
  }

  /** Build it, show it, and wait. The button never sends on its own. */
  async function requestPreview(opts: SendOpts) {
    if (!chosen.size) {
      setError('Tick at least one match to ask about.');
      return;
    }
    setBusy(true);
    setMsg(null);
    setError(null);
    try {
      const json = await post(opts, true);
      if (json.skipped || json.count === 0) {
        setMsg('Nobody needed it — everyone has answered every date.');
        return;
      }
      setPending(opts);
      setPreview(json as EmailPreview);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong.');
    } finally {
      setBusy(false);
    }
  }

  async function confirmSend() {
    setBusy(true);
    setError(null);
    try {
      const json = await post(pending, false);
      setMsg(
        json.sent === 0
          ? 'Nobody needed it — everyone has answered every date.'
          : `Sent to ${json.sent} player${json.sent === 1 ? '' : 's'}, asking about ${
              json.matches === totalMatches ? `all ${json.matches} match dates` : `${json.matches} of the ${totalMatches} match dates`
            }.`,
      );
      setPreview(null);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong.');
    } finally {
      setBusy(false);
    }
  }

  if (!players.length || totalMatches === 0) return null;

  const outstanding = partial.length + none.length;

  return (
    <section className="mt-10">
      <EmailPreviewModal
        preview={preview}
        sending={busy}
        onSend={confirmSend}
        onCancel={() => setPreview(null)}
      />
      <div className="flex items-center justify-between">
        <h2 className="text-xl font-display text-white">Season availability</h2>
        <span className="text-sm text-white/50">
          {complete.length} of {players.length} fully answered
        </span>
      </div>

      <p className="text-sm text-white/50 mt-2">
        Emails each player one message listing the match dates you tick below, with a personal
        link to mark Yes / No / Maybe for each. No login, works all season.
      </p>

      {matches.length > 1 && (
        <div className="mt-4 rounded-xl border border-white/[0.08] bg-[#002838] p-3">
          <div className="flex items-center justify-between gap-3">
            <span className="text-sm text-white/70">
              Ask about {chosen.size} of {matches.length} matches
            </span>
            <button
              onClick={() => setChosen(allChosen ? new Set() : new Set(matches.map((m) => m.id)))}
              className="text-xs text-white/50 hover:text-white"
            >
              {allChosen ? 'Untick all' : 'Tick all'}
            </button>
          </div>
          <div className="mt-2 grid gap-1 sm:grid-cols-2">
            {matches.map((m) => (
              <label key={m.id} className="flex items-center gap-2 text-sm text-white/80 cursor-pointer">
                <input
                  type="checkbox"
                  checked={chosen.has(m.id)}
                  onChange={() => toggle(m.id)}
                  className="accent-[#D3FB52]"
                />
                {m.label}
              </label>
            ))}
          </div>
        </div>
      )}

      {msg && <p className="text-sm text-[#D3FB52] mt-3">{msg}</p>}
      {error && <p className="text-sm text-red-300 mt-3">{error}</p>}

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button
          onClick={() => requestPreview({ onlyMissing: false })}
          disabled={busy}
          className="px-5 py-2.5 rounded-xl bg-[#D3FB52] text-[#001820] font-semibold disabled:opacity-50"
        >
          {busy
            ? 'Building preview…'
            : complete.length
              ? 'Preview & send to everyone again'
              : 'Preview & send to the team'}
        </button>
        {outstanding > 0 && complete.length > 0 && (
          <button
            onClick={() => requestPreview({ onlyMissing: true })}
            disabled={busy}
            className="text-sm px-4 py-2 rounded-xl border border-white/10 text-white/70 hover:text-white hover:border-white/25 disabled:opacity-50"
          >
            Chase the {outstanding} with gaps
          </button>
        )}
      </div>

      {noEmail.length > 0 && (
        <p className="text-xs text-amber-300/90 mt-3">
          ⚠ No email on file, so they can&apos;t be sent this: {noEmail.map((p) => p.name).join(', ')}
        </p>
      )}

      <div className="mt-5 grid gap-4 sm:grid-cols-3">
        {[
          { title: 'All dates in', list: complete, tone: 'text-[#D3FB52]' },
          { title: 'Partly done', list: partial, tone: 'text-amber-200/90' },
          { title: 'Nothing yet', list: none, tone: 'text-white/40' },
        ].map(
          (g) =>
            g.list.length > 0 && (
              <div key={g.title}>
                <h3 className="text-white/50 text-xs uppercase tracking-wide mb-1">
                  {g.title} ({g.list.length})
                </h3>
                <ul className="space-y-1">
                  {g.list.map((p) => (
                    <li key={p.id} className={`text-sm ${g.tone} flex items-center gap-2 group`}>
                      <span>
                        {p.name}
                        {p.answered > 0 && p.answered < totalMatches && (
                          <span className="text-white/30"> · {p.answered}/{totalMatches}</span>
                        )}
                      </span>
                      {p.email && (
                        <button
                          onClick={() => requestPreview({ onlyMissing: false, playerIds: [p.id] })}
                          disabled={busy}
                          title={`Send the season dates to ${p.name} only`}
                          className="opacity-0 group-hover:opacity-100 focus:opacity-100 text-[11px] px-2 py-0.5 rounded-lg border border-white/15 text-white/60 hover:text-white hover:border-white/35 disabled:opacity-50 transition"
                        >
                          send
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            ),
        )}
      </div>
    </section>
  );
}

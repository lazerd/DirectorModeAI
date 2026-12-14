'use client';

/**
 * The league's rules and deadlines for this team: playoff format, notify-by
 * dates, roster rules. Plain text the captain can edit; shown on the Schedule
 * tab so it is in front of them in match week.
 */
import { useState } from 'react';
import { useRouter } from 'next/navigation';

export default function LeagueInfoPanel({ teamId, info }: { teamId: string; info: string | null }) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(info ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/captain/teams', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ team_id: teamId, league_info: text }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(j.error || 'Could not save.');
        return;
      }
      setEditing(false);
      router.refresh();
    } catch {
      setError('Network problem — try again.');
    } finally {
      setBusy(false);
    }
  }

  if (!info && !editing) {
    return (
      <button
        onClick={() => setEditing(true)}
        className="mt-6 text-sm text-white/50 hover:text-white"
      >
        + Add league rules and deadlines
      </button>
    );
  }

  return (
    <section className="mt-6 rounded-2xl border border-white/[0.08] bg-[#002838] p-4">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-white font-medium">League rules and deadlines</h2>
        {!editing && (
          <button onClick={() => setEditing(true)} className="text-sm text-white/50 hover:text-white">
            Edit
          </button>
        )}
      </div>

      {editing ? (
        <>
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={14}
            className="mt-3 w-full rounded-xl bg-[#001820] border border-white/10 p-3 text-sm text-white/90"
            placeholder="Playoff format, deadlines for notifying opponents, roster rules…"
          />
          {error && <p className="text-sm text-red-300 mt-2">{error}</p>}
          <div className="mt-2 flex gap-3">
            <button
              onClick={save}
              disabled={busy}
              className="px-4 py-2 rounded-xl bg-[#D3FB52] text-[#001820] font-semibold text-sm disabled:opacity-50"
            >
              {busy ? 'Saving…' : 'Save'}
            </button>
            <button
              onClick={() => {
                setText(info ?? '');
                setEditing(false);
                setError(null);
              }}
              className="text-sm text-white/50 hover:text-white"
            >
              Cancel
            </button>
          </div>
        </>
      ) : (
        <div className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-white/75">{info}</div>
      )}
    </section>
  );
}

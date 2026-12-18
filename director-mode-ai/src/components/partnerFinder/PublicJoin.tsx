'use client';

/**
 * CourtConnect — joining a PUBLIC game from the club's public page, for
 * someone who isn't a member.
 *
 * One card per game: what it is, then "Join this game" opens three questions
 * (name, email, level). The answer is one of:
 *   - you're in (no fee)              → their own page for the game
 *   - spot held, pay the guest fee    → straight to the club's Square checkout
 *   - outside the level range         → we asked the host
 *   - that email is a member's        → sign in, members join free
 * The level is what they tell us. Nobody is looked up.
 */
import { useState } from 'react';
import { LevelPicker, Notice, postJson, primaryBtn, secondaryBtn } from './ui';
import { money } from '@/lib/partnerFinder/format';
import type { LevelScale } from '@/lib/levels';

type Outcome = { ok: boolean; result: string; message: string; pageUrl?: string; payUrl?: string; error?: string };

export default function PublicJoin({
  gameId,
  line,
  rangeLabel,
  scale,
  feeCents,
  canJoin,
  signInHref,
}: {
  gameId: string;
  /** "Tue Sep 22 · 9:00am doubles · needs 1 · 4.0–4.5" */
  line: string;
  /** "4.0–4.5", or "" when any level is welcome. */
  rangeLabel: string;
  scale: LevelScale;
  /** What a non-member pays to join. 0 = free. */
  feeCents: number;
  /** False when the club charges a fee it can't take online right now. */
  canJoin: boolean;
  signInHref: string;
}) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [level, setLevel] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Outcome | null>(null);

  async function submit() {
    setBusy(true);
    setResult(null);
    const r = await postJson<Outcome>(`/api/play/public/${gameId}`, { name, email, level });
    setBusy(false);
    if (r.error) return setResult({ ok: false, result: 'error', message: r.error });
    // A held spot isn't theirs until it's paid, so the next step is paying.
    if (r.ok && r.payUrl) {
      window.location.href = r.payUrl;
      return;
    }
    setResult(r);
  }

  const field =
    'min-h-[52px] w-full rounded-xl border-2 border-slate-300 bg-white px-4 text-lg text-slate-900 focus:border-emerald-600 focus:outline-none';

  return (
    <li className="rounded-2xl border border-slate-200 bg-white px-5 py-4 text-slate-900">
      <p className="text-xl font-semibold">{line}</p>
      {feeCents > 0 && <p className="mt-1 text-base text-slate-600">Guest fee {money(feeCents)} for non-members. Members play free.</p>}

      {result && (
        <div className="mt-4 space-y-3">
          <Notice tone={result.ok ? 'good' : result.result === 'member' ? 'info' : 'bad'}>{result.message}</Notice>
          {result.result === 'member' && (
            <a href={signInHref} className={`${primaryBtn} w-full`}>
              Member sign in
            </a>
          )}
          {result.ok && result.pageUrl && (
            <a href={result.pageUrl} className={`${secondaryBtn} w-full`}>
              See the game
            </a>
          )}
        </div>
      )}

      {!canJoin ? (
        <p className="mt-2 text-base text-slate-600">To join this game, contact the club.</p>
      ) : !result?.ok &&
        (open ? (
          <div className="mt-4 space-y-4">
            <label className="block">
              <span className="mb-1 block text-lg font-bold">Your name</span>
              <input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} autoComplete="name" className={field} />
            </label>
            <label className="block">
              <span className="mb-1 block text-lg font-bold">Your email</span>
              <span className="mb-1 block text-base text-slate-600">We send your spot and any changes here.</span>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                maxLength={200}
                autoComplete="email"
                className={field}
              />
            </label>
            <div>
              <p className="mb-1 text-lg font-bold">Your level</p>
              <p className="mb-2 text-base text-slate-600">
                {rangeLabel
                  ? `This game is for ${rangeLabel} players. If your level is different, we'll ask the host.`
                  : 'Any level is welcome.'}
              </p>
              <LevelPicker scale={scale} value={level} onPick={setLevel} busy={busy} />
            </div>
            {feeCents > 0 && (
              <p className="text-base text-slate-600">
                Next you&rsquo;ll pay the {money(feeCents)} guest fee by card. We hold your spot for 30 minutes while you pay.
              </p>
            )}
            <div className="flex flex-col gap-3 sm:flex-row">
              <button onClick={submit} disabled={busy} className={`${primaryBtn} flex-1`}>
                {busy ? 'One moment…' : 'Join this game'}
              </button>
              <button onClick={() => setOpen(false)} disabled={busy} className={`${secondaryBtn} sm:w-40`}>
                Back
              </button>
            </div>
          </div>
        ) : (
          <button onClick={() => setOpen(true)} className={`${primaryBtn} mt-4 w-full sm:w-auto`}>
            Join this game
          </button>
        ))}
    </li>
  );
}

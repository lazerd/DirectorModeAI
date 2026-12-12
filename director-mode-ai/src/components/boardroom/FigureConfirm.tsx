'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { act } from './ui';
import { proposalStatement, type ProposalState } from '@/lib/boardroom/preflight';

export type FigureAnswerFn = (key: string, answer: 'confirm' | 'clear') => void;

/**
 * The parser's proposed reading of figures it couldn't place on its own ("Total: 4 × $2,000 = $8,000"), for
 * one-click confirmation instead of rewriting accurate wording. Until confirmed, the figures stay unresolved
 * and authority says "Needs review". A confirmation is recorded with who and when, for this exact wording,
 * and feeds the same tests as any other figure. On the propose form it stays in the form (onAnswer); on a
 * saved motion it is saved (motionId).
 */
export default function FigureConfirm({ proposals, motionId, onAnswer, editable }: { proposals: ProposalState[]; motionId?: string; onAnswer?: FigureAnswerFn; editable: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (!proposals.length) return null;
  async function answer(key: string, a: 'confirm' | 'clear') {
    setError(null);
    if (onAnswer) return onAnswer(key, a);
    if (!motionId) return;
    setBusy(key);
    try { await act('motion_figure_confirm', { id: motionId, key, answer: a }); router.refresh(); }
    catch (e: any) { setError(e.message); } finally { setBusy(null); }
  }
  const btn = 'inline-flex min-h-[44px] items-center rounded-md px-3 text-[13px] font-semibold ring-1 disabled:opacity-50 sm:min-h-[34px]';
  const when = (at: string | null) => (at ? new Date(at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'America/Los_Angeles' }) : null);
  return (
    <div className="space-y-2">
      {proposals.map((p) => p.confirmed ? (
        <div key={p.key} className="rounded-md bg-white p-2.5 text-[13px] ring-1 ring-[#EFE9DE]">
          <p className="text-[#2A3340]"><span className="font-semibold">Figures confirmed:</span> {proposalStatement(p)}.</p>
          <p className="mt-0.5 text-[#6B675F]">From “{p.phrase}”.{p.by ? ` Confirmed by ${p.by}` : ''}{when(p.at) ? `, ${when(p.at)}` : ''}{p.by || p.at ? '.' : ''}</p>
          {editable && <button type="button" disabled={busy === p.key} onClick={() => answer(p.key, 'clear')} className="mt-1 font-semibold text-[#7A5C2E]">Change</button>}
        </div>
      ) : (
        <div key={p.key} className="rounded-md border border-[#E8C9A0] bg-[#FFF8EC] p-2.5">
          <p className="text-[13px] font-semibold text-[#8A5A00]">Confirm how ClubMode read the figures</p>
          <p className="mt-0.5 font-br-serif text-[13px] italic text-[#2A3340]">“{p.phrase}”</p>
          <p className="mt-1 text-[15px] font-semibold text-[#2A3340]">{p.message}</p>
          {editable ? (
            <div className="mt-1.5 flex flex-wrap gap-2">
              <button type="button" disabled={busy === p.key} aria-label={`Confirm: ${proposalStatement(p)}`} onClick={() => answer(p.key, 'confirm')} className={`${btn} bg-[#0B1B2B] text-white ring-[#0B1B2B]`}>Confirm</button>
              <p className="self-center text-[13px] text-[#5C4518]">Not right? Correct the motion text above.</p>
            </div>
          ) : <p className="mt-1 text-[13px] text-[#8A5A00]">The proposer, president or secretary confirms this.</p>}
        </div>
      ))}
      {error && <p className="text-[13px] text-[#A24936]">{error}</p>}
    </div>
  );
}

'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { act } from './ui';
import { ELEMENTS, type ElementState } from '@/lib/boardroom/elements';

export type ElementAnswerFn = (key: string, answer: 'yes' | 'no' | 'clear', evidence: string) => void;

const SOURCE: Record<string, string> = { wording: 'the wording', ai: 'Classify with AI', kind: 'the kind of action', proposer: 'you' };

/**
 * The material elements behind "who decides", as questions the proposer answers. Suggestions (from the
 * wording or the AI) count until answered, most restrictive first, so the authority shown above never
 * looks final while one is open. On the propose form answers stay in the form (onAnswer); on a saved
 * motion they are saved (motionId).
 */
export default function ElementsConfirm({ elements, motionId, onAnswer, editable }: { elements: ElementState[]; motionId?: string; onAnswer?: ElementAnswerFn; editable: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [more, setMore] = useState(false);
  const pending = elements.filter((e) => e.state === 'suggested');
  const answered = elements.filter((e) => e.state !== 'suggested' && !e.sources.includes('kind'));
  const kind = elements.filter((e) => e.sources.includes('kind'));
  const others = ELEMENTS.filter((d) => !elements.some((e) => e.key === d.key));

  async function answer(key: string, a: 'yes' | 'no' | 'clear', evidence: string) {
    setError(null);
    if (onAnswer) return onAnswer(key, a, evidence);
    if (!motionId) return;
    setBusy(key);
    try { await act('motion_elements', { id: motionId, key, answer: a, evidence }); router.refresh(); }
    catch (e: any) { setError(e.message); } finally { setBusy(null); }
  }
  const btn = 'rounded-md px-2.5 py-1 text-xs font-semibold ring-1 disabled:opacity-50';

  if (!elements.length && !editable) return null;
  return (
    <div className="space-y-2">
      {pending.length > 0 && (
        <div className="rounded-md border border-[#E8C9A0] bg-[#FFF8EC] p-2.5">
          <p className="text-xs font-semibold text-[#8A5A00]">Confirm these before authority is final</p>
          <p className="mt-0.5 text-[11px] text-[#5C4518]">Each one is counted above until you answer, so the answer can only get less strict.</p>
          <ul className="mt-2 space-y-2">
            {pending.map((e) => (
              <li key={e.key} className="rounded-md bg-white p-2 ring-1 ring-[#EFE9DE]">
                <p className="text-[13px] font-semibold text-[#2A3340]">{e.question}</p>
                <p className="mt-0.5 text-[11px] text-[#7A766C]">
                  Suggested by {e.sources.map((s) => SOURCE[s] ?? s).join(' and ')}{e.evidence.length ? `: “${e.evidence.slice(0, 2).join('”, “')}”` : ''}
                </p>
                {editable ? (
                  <div className="mt-1.5 flex gap-2">
                    <button type="button" disabled={busy === e.key} onClick={() => answer(e.key, 'yes', e.evidenceKey)} className={`${btn} bg-[#FBF1EE] text-[#8E3A28] ring-[#EBCFC6]`}>Yes</button>
                    <button type="button" disabled={busy === e.key} onClick={() => answer(e.key, 'no', e.evidenceKey)} className={`${btn} bg-white text-[#2A3340] ring-[#D9D1C2]`}>No</button>
                  </div>
                ) : <p className="mt-1 text-[11px] text-[#8A5A00]">The proposer, president or secretary confirms this.</p>}
              </li>
            ))}
          </ul>
        </div>
      )}
      {(kind.length > 0 || answered.length > 0) && (
        <ul className="space-y-1 text-xs text-[#5C5A55]">
          {kind.map((e) => <li key={e.key}>Includes {e.label} (the kind of action chosen).</li>)}
          {answered.map((e) => (
            <li key={e.key}>
              {e.state === 'confirmed' ? `Confirmed: ${e.label}.` : `Confirmed not: ${e.label}.`}
              {editable && <button type="button" disabled={busy === e.key} onClick={() => answer(e.key, 'clear', '')} className="ml-1.5 font-semibold text-[#7A5C2E]">Change</button>}
            </li>
          ))}
        </ul>
      )}
      {editable && others.length > 0 && (
        <div>
          <button type="button" onClick={() => setMore(!more)} className="text-xs font-semibold text-[#7A5C2E]">{more ? 'Hide the other questions' : 'Does it do anything else? Check the other questions'}</button>
          {more && (
            <ul className="mt-1.5 space-y-1">
              {others.map((d) => (
                <li key={d.key} className="flex items-center justify-between gap-2 rounded-md bg-white px-2 py-1.5 text-xs ring-1 ring-[#EFE9DE]">
                  <span>{d.question}</span>
                  <button type="button" disabled={busy === d.key} onClick={() => answer(d.key, 'yes', '')} className={`${btn} shrink-0 bg-white text-[#2A3340] ring-[#D9D1C2]`}>Yes</button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {error && <p className="text-xs text-[#A24936]">{error}</p>}
    </div>
  );
}

'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { act } from './ui';
import { disputeMessage, ELEMENTS, reasonProblem, type ElementState } from '@/lib/boardroom/elements';

export type ElementAnswerFn = (key: string, answer: 'yes' | 'no' | 'clear', evidence: string, reason?: string) => void;

const SOURCE: Record<string, string> = { wording: 'the wording', ai: 'Classify with AI', kind: 'the kind of action', proposer: 'you' };

/**
 * The material elements behind "who decides", as questions the proposer answers. Suggestions (from the
 * wording or the AI) count until answered, most restrictive first, so the authority shown above never
 * looks final while one is open. On the propose form answers stay in the form (onAnswer); on a saved
 * motion they are saved (motionId). A "No" against wording that states the element outright stays
 * counted until the wording is corrected or a reason is recorded. A reason recorded is the proposer's
 * override: shown as such, and not final until the secretary or president (not the proposer) accepts it.
 */
export default function ElementsConfirm({ elements, motionId, onAnswer, editable, canAccept }: { elements: ElementState[]; motionId?: string; onAnswer?: ElementAnswerFn; editable: boolean; canAccept?: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [more, setMore] = useState(false);
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const pending = elements.filter((e) => e.state === 'suggested');
  const disputed = elements.filter((e) => e.state === 'disputed');
  const overrides = elements.filter((e) => e.state === 'rejected' && e.override);
  const answered = elements.filter((e) => (e.state === 'confirmed' || (e.state === 'rejected' && !e.override)) && !e.sources.includes('kind'));
  const kind = elements.filter((e) => e.sources.includes('kind'));
  const others = ELEMENTS.filter((d) => !elements.some((e) => e.key === d.key));

  async function answer(key: string, a: 'yes' | 'no' | 'clear', evidence: string, reason?: string) {
    setError(null);
    if (onAnswer) return onAnswer(key, a, evidence, reason);
    if (!motionId) return;
    setBusy(key);
    try { await act('motion_elements', { id: motionId, key, answer: a, evidence, reason }); router.refresh(); }
    catch (e: any) { setError(e.message); } finally { setBusy(null); }
  }
  async function accept(key: string) {
    if (!motionId) return;
    setError(null); setBusy(key);
    try { await act('motion_override_accept', { id: motionId, key }); router.refresh(); }
    catch (e: any) { setError(e.message); } finally { setBusy(null); }
  }
  const btn = 'inline-flex min-h-[44px] items-center rounded-md px-3 text-[13px] font-semibold ring-1 disabled:opacity-50 sm:min-h-[34px]';

  if (!elements.length && !editable) return null;
  return (
    <div className="space-y-2">
      {disputed.map((e) => (
        <div key={e.key} className="rounded-md border border-[#EBCFC6] bg-[#FBF1EE] p-2.5">
          <p className="text-[13px] font-semibold text-[#8E3A28]">Needs review</p>
          <p className="mt-0.5 text-[13px] text-[#8E3A28]">{disputeMessage(e)}</p>
          {editable && (
            <div className="mt-2 space-y-1.5">
              <textarea rows={2} aria-label={`Why it isn’t ${e.label}`} value={reasons[e.key] ?? e.reason ?? ''} onChange={(x) => setReasons({ ...reasons, [e.key]: x.target.value })}
                placeholder={`Why it isn’t ${e.label} (kept with the motion)`} className="min-h-[44px] w-full rounded-md border border-[#D9D1C2] bg-white px-3 py-2 text-base sm:min-h-[36px] sm:text-sm" />
              <div className="flex flex-wrap gap-2">
                <button type="button" disabled={busy === e.key || !!reasonProblem(reasons[e.key])} onClick={() => answer(e.key, 'no', e.evidenceKey, (reasons[e.key] ?? '').trim())} className={`${btn} bg-white text-[#2A3340] ring-[#D9D1C2]`}>Record the reason</button>
                <button type="button" disabled={busy === e.key} onClick={() => answer(e.key, 'yes', e.evidenceKey)} className={`${btn} bg-[#FBF1EE] text-[#8E3A28] ring-[#EBCFC6]`}>Change to Yes</button>
              </div>
              {(reasons[e.key] ?? '').trim() && reasonProblem(reasons[e.key]) && <p className="text-[13px] text-[#8E3A28]">{reasonProblem(reasons[e.key])}</p>}
              <p className="text-[13px] text-[#6B675F]">Or correct the motion text above. A recorded reason is shown as your override, and the secretary or president must accept it.</p>
            </div>
          )}
        </div>
      ))}
      {overrides.map((e) => (
        <div key={e.key} className={`rounded-md border p-2.5 ${e.accepted_by ? 'border-[#D9D1C2] bg-white' : 'border-[#EBCFC6] bg-[#FBF1EE]'}`}>
          <p className={`text-[13px] font-semibold ${e.accepted_by ? 'text-[#2A3340]' : 'text-[#8E3A28]'}`}>{e.accepted_by ? `Proposer override, accepted by ${e.accepted_by}` : 'Proposer override recorded: needs the secretary’s or president’s review'}</p>
          <p className="mt-0.5 text-[13px] text-[#5C5A55]">The motion says “{e.quote ?? e.sentences[0]}”. The proposer says it isn’t {e.label}: “{e.reason}”</p>
          <div className="mt-1.5 flex flex-wrap gap-2">
            {!e.accepted_by && canAccept && motionId && <button type="button" disabled={busy === e.key} onClick={() => accept(e.key)} className={`${btn} bg-white text-[#2A3340] ring-[#D9D1C2]`}>Accept the override</button>}
            {editable && <button type="button" disabled={busy === e.key} onClick={() => answer(e.key, 'clear', '')} className={`${btn} bg-white text-[#7A5C2E] ring-[#D9D1C2]`}>Change</button>}
          </div>
        </div>
      ))}
      {pending.length > 0 && (
        <div className="rounded-md border border-[#E8C9A0] bg-[#FFF8EC] p-2.5">
          <p className="text-[13px] font-semibold text-[#8A5A00]">Confirm these before authority is final</p>
          <p className="mt-0.5 text-[13px] text-[#5C4518]">Each one is counted above until you answer, so the answer can only get less strict.</p>
          <ul className="mt-2 space-y-2">
            {pending.map((e) => (
              <li key={e.key} className="rounded-md bg-white p-2 ring-1 ring-[#EFE9DE]">
                <p className="text-[13px] font-semibold text-[#2A3340]">{e.question}</p>
                {e.lapsed && <p className="mt-0.5 text-[13px] text-[#8A5A00]">Your earlier answer was for different wording. Answer again.</p>}
                <p className="mt-0.5 text-[13px] text-[#6B675F]">Suggested by {e.sources.map((s) => SOURCE[s] ?? s).join(' and ')}{e.sentences.length ? ':' : '.'}</p>
                {e.sentences.slice(0, 2).map((x, i) => <p key={i} className="mt-0.5 font-br-serif text-[13px] italic text-[#2A3340]">“{x}”</p>)}
                {e.note && <p className="mt-1 text-[13px] text-[#5C4518]">{e.note}</p>}
                {editable ? (
                  <div className="mt-1.5 flex gap-2">
                    <button type="button" disabled={busy === e.key} aria-label={`${e.question} Yes`} onClick={() => answer(e.key, 'yes', e.evidenceKey)} className={`${btn} bg-[#FBF1EE] text-[#8E3A28] ring-[#EBCFC6]`}>Yes</button>
                    <button type="button" disabled={busy === e.key} aria-label={`${e.question} No`} onClick={() => answer(e.key, 'no', e.evidenceKey)} className={`${btn} bg-white text-[#2A3340] ring-[#D9D1C2]`}>No</button>
                  </div>
                ) : <p className="mt-1 text-[13px] text-[#8A5A00]">The proposer, president or secretary confirms this.</p>}
              </li>
            ))}
          </ul>
        </div>
      )}
      {(kind.length > 0 || answered.length > 0) && (
        <ul className="space-y-1 text-[13px] text-[#5C5A55]">
          {kind.map((e) => <li key={e.key}>Includes {e.label} (the kind of action chosen).</li>)}
          {answered.map((e) => (
            <li key={e.key}>
              {e.state === 'confirmed' ? `Confirmed: ${e.label}.` : `Confirmed not: ${e.label}.${e.reason ? ` Reason: ${e.reason}` : ''}`}
              {editable && <button type="button" disabled={busy === e.key} onClick={() => answer(e.key, 'clear', '')} className="ml-1.5 font-semibold text-[#7A5C2E]">Change</button>}
            </li>
          ))}
        </ul>
      )}
      {editable && others.length > 0 && (
        <div>
          <button type="button" onClick={() => setMore(!more)} className="inline-flex min-h-[44px] items-center text-sm font-semibold text-[#7A5C2E] hover:underline">{more ? 'Hide the other questions' : 'Does it do anything else? Check the other questions'}</button>
          {more && (
            <ul className="mt-1.5 space-y-1">
              {others.map((d) => (
                <li key={d.key} className="flex items-center justify-between gap-2 rounded-md bg-white px-2 py-1.5 text-[13px] ring-1 ring-[#EFE9DE]">
                  <span>{d.question}</span>
                  <button type="button" disabled={busy === d.key} aria-label={`${d.question} Yes`} onClick={() => answer(d.key, 'yes', '')} className={`${btn} shrink-0 bg-white text-[#2A3340] ring-[#D9D1C2]`}>Yes</button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {error && <p className="text-[13px] text-[#A24936]">{error}</p>}
    </div>
  );
}

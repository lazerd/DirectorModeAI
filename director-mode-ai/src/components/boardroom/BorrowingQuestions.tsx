'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { act } from './ui';
import { BORROWING_QUESTIONS, type BorrowingCheck, type BorrowingFacts } from '@/lib/boardroom/borrowing';

const usd = (c: number | null | undefined) => (c == null ? '' : String(Math.round(c / 100)));

/**
 * The four facts the bylaws' operating-line exception turns on. What the wording already says is shown
 * next to each question; an answer that contradicts the wording is shown as a conflict (preflight), never
 * silently preferred. On the propose form answers stay in the form (onChange); on a saved motion they are
 * saved (motionId).
 */
export default function BorrowingQuestions({ check, value, onChange, motionId, editable }: { check: BorrowingCheck; value?: BorrowingFacts; onChange?: (f: BorrowingFacts) => void; motionId?: string; editable: boolean }) {
  const router = useRouter();
  const initial: BorrowingFacts = value ?? Object.fromEntries(Object.entries(check.facts).filter(([, f]) => f.from === 'answer' || f.from === 'both').map(([k, f]) => [k, f.value])) as BorrowingFacts;
  const [f, setF] = useState<BorrowingFacts>(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cur = value ?? f;

  async function set(next: BorrowingFacts) {
    setF(next);
    setError(null);
    if (onChange) return onChange(next);
    if (!motionId) return;
    setBusy(true);
    try { await act('motion_borrowing', { id: motionId, borrowing: next }); router.refresh(); }
    catch (e: any) { setError(e.message); } finally { setBusy(false); }
  }
  const btn = 'inline-flex min-h-[44px] items-center rounded-md px-3 text-[13px] font-semibold ring-1 disabled:opacity-50 sm:min-h-[34px]';
  const said = (k: keyof typeof BORROWING_QUESTIONS) => check.facts[k].said;

  return (
    <div className="rounded-md border border-[#E4DDD0] bg-white p-2.5">
      <p className="text-[13px] font-semibold text-[#2A3340]">Borrowing questions</p>
      <p className="mt-0.5 text-[13px] text-[#6B675F]">The bylaws let the board borrow on its own only under an operating line of credit for ordinary operating expenses, up to {`$${(check.cap_cents / 100).toLocaleString('en-US')}`} outstanding at any time.</p>
      <ul className="mt-2 space-y-2">
        {(['existing_line', 'ordinary'] as const).map((k) => (
          <li key={k} className="text-[13px]">
            <p>{BORROWING_QUESTIONS[k]}</p>
            {said(k) && <p className="mt-0.5 text-[13px] text-[#6B675F]">The motion says: “{said(k)}.”</p>}
            {editable && (
              <div className="mt-1 flex gap-2">
                {(['yes', 'no'] as const).map((v) => (
                  <button key={v} type="button" disabled={busy} onClick={() => set({ ...cur, [k]: cur[k] === v ? null : v })}
                    className={`${btn} ${cur[k] === v ? 'bg-[#2A3340] text-white ring-[#2A3340]' : 'bg-white text-[#2A3340] ring-[#D9D1C2]'}`}>{v === 'yes' ? 'Yes' : 'No'}</button>
                ))}
              </div>
            )}
          </li>
        ))}
        {(['outstanding_cents', 'after_cents'] as const).map((k) => (
          <li key={k} className="text-[13px]">
            <p>{BORROWING_QUESTIONS[k]}</p>
            {said(k) && <p className="mt-0.5 text-[13px] text-[#6B675F]">The motion says: “{said(k)}.”</p>}
            {k === 'after_cents' && check.facts.after_cents.from === 'computed' && check.facts.after_cents.value != null && <p className="mt-0.5 text-[13px] text-[#6B675F]">From the figures above: {`$${(check.facts.after_cents.value / 100).toLocaleString('en-US')}`}.</p>}
            {editable && (
              <input inputMode="decimal" disabled={busy} defaultValue={usd(cur[k])} placeholder="$"
                onBlur={(e) => { const v = e.target.value.replace(/[$,\s]/g, ''); const c = v === '' ? null : Math.round(Number(v) * 100); if (v !== '' && !Number.isFinite(c)) return; if (c !== (cur[k] ?? null)) set({ ...cur, [k]: c }); }}
                className="mt-1 min-h-[44px] w-40 rounded-md border border-[#D9D1C2] px-3 py-2 text-base sm:min-h-[36px] sm:text-sm" />
            )}
          </li>
        ))}
      </ul>
      {error && <p className="mt-1 text-[13px] text-[#A24936]">{error}</p>}
    </div>
  );
}

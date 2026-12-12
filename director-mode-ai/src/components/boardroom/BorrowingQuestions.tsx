'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useId, useRef, useState } from 'react';
import { act } from './ui';
import { BORROWING_QUESTIONS, FEE_CHOICES, type BorrowingCheck, type BorrowingFacts, type FeeChoice } from '@/lib/boardroom/borrowing';

const usd = (c: number | null | undefined) => (c == null ? '' : String(Math.round(c / 100)));

/**
 * The four facts the bylaws' operating-line exception turns on. What the wording already says is shown
 * next to each question; an answer that contradicts the wording is shown as a conflict (preflight), never
 * silently preferred. On the propose form answers stay in the form (onChange); on a saved motion they are
 * saved (motionId).
 */
export default function BorrowingQuestions({ check, value, onChange, motionId, editable }: { check: BorrowingCheck; value?: BorrowingFacts; onChange?: (f: BorrowingFacts) => void; motionId?: string; editable: boolean }) {
  const router = useRouter();
  const initial: BorrowingFacts = value ?? { ...Object.fromEntries(Object.entries(check.facts).filter(([, f]) => f.from === 'answer' || f.from === 'both').map(([k, f]) => [k, f.value])), fees: check.fees?.choice ?? null, fees_cents: check.fees?.choice === 'financed' && !check.fees.word ? check.fees.cents || null : null } as BorrowingFacts;
  const [f, setF] = useState<BorrowingFacts>(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cur = value ?? f;
  const id = useId();
  // The dollar fields as typed. Each change is sent after a short pause (not when the field loses focus), so
  // the panel's discrepancies and authority recalculate while the proposer types.
  const [typed, setTyped] = useState<Record<'outstanding_cents' | 'after_cents', string>>({ outstanding_cents: usd(cur.outstanding_cents), after_cents: usd(cur.after_cents) });
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef(cur);
  latest.current = cur;
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  function typeMoney(k: 'outstanding_cents' | 'after_cents', raw: string) {
    setTyped((t) => ({ ...t, [k]: raw }));
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      const v = raw.replace(/[$,\s]/g, '');
      const c = v === '' ? null : Math.round(Number(v) * 100);
      if (v !== '' && !Number.isFinite(c)) return;
      if (c !== (latest.current[k] ?? null)) set({ ...latest.current, [k]: c });
    }, motionId ? 500 : 250);
  }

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
  const said = (k: keyof typeof check.facts) => check.facts[k].said;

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
                  <button key={v} type="button" disabled={busy} aria-pressed={cur[k] === v} aria-label={`${BORROWING_QUESTIONS[k]} ${v === 'yes' ? 'Yes' : 'No'}`} onClick={() => set({ ...cur, [k]: cur[k] === v ? null : v })}
                    className={`${btn} ${cur[k] === v ? 'bg-[#2A3340] text-white ring-[#2A3340]' : 'bg-white text-[#2A3340] ring-[#D9D1C2]'}`}>{v === 'yes' ? 'Yes' : 'No'}</button>
                ))}
              </div>
            )}
          </li>
        ))}
        {(['outstanding_cents', 'after_cents'] as const).map((k) => (
          <li key={k} className="text-[13px]">
            <label htmlFor={`${id}-${k}`}>{BORROWING_QUESTIONS[k]}</label>
            {said(k) && <p className="mt-0.5 text-[13px] text-[#6B675F]">{check.facts[k].from === 'ai' ? `${said(k)}.` : `The motion says: “${said(k)}.”`}</p>}
            {k === 'after_cents' && check.facts.after_cents.from === 'computed' && check.facts.after_cents.value != null && <p className="mt-0.5 text-[13px] text-[#6B675F]">From the figures above: {`$${(check.facts.after_cents.value / 100).toLocaleString('en-US')}`}.</p>}
            {editable && (
              <input id={`${id}-${k}`} inputMode="decimal" value={typed[k]} placeholder="$" aria-label={k === 'outstanding_cents' ? 'Balance already outstanding on the line, in dollars' : 'Balance outstanding after this draw, in dollars'}
                onChange={(e) => typeMoney(k, e.target.value)}
                className="mt-1 min-h-[44px] w-40 rounded-md border border-[#D9D1C2] px-3 py-2 text-base sm:min-h-[36px] sm:text-sm" />
            )}
          </li>
        ))}
        <li className="text-[13px]">
          <label htmlFor={`${id}-fees`}>{BORROWING_QUESTIONS.fees}</label>
          {check.fees?.said && <p className="mt-0.5 text-[13px] text-[#6B675F]">The motion says: “{check.fees.said}.”</p>}
          {editable && (
            <div className="mt-1 flex flex-wrap items-center gap-2">
              <select id={`${id}-fees`} disabled={busy} value={cur.fees ?? ''} onChange={(e) => set({ ...cur, fees: (e.target.value || null) as FeeChoice | null, ...(e.target.value !== 'financed' ? { fees_cents: null } : {}) })}
                className="min-h-[44px] rounded-md border border-[#D9D1C2] bg-white px-2 text-base sm:min-h-[36px] sm:text-sm">
                <option value="">Choose one</option>
                {FEE_CHOICES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
              </select>
              {cur.fees === 'financed' && !check.fees?.word && (
                <input inputMode="decimal" placeholder="$ added" aria-label="Fees added to the principal, in dollars" defaultValue={usd(cur.fees_cents)}
                  onBlur={(e) => { const v = e.target.value.replace(/[$,\s]/g, ''); const c = v === '' ? null : Math.round(Number(v) * 100); if (v === '' || Number.isFinite(c)) set({ ...cur, fees_cents: c }); }}
                  className="min-h-[44px] w-32 rounded-md border border-[#D9D1C2] px-3 py-2 text-base sm:min-h-[36px] sm:text-sm" />
              )}
            </div>
          )}
        </li>
      </ul>
      {error && <p className="mt-1 text-[13px] text-[#A24936]">{error}</p>}
    </div>
  );
}

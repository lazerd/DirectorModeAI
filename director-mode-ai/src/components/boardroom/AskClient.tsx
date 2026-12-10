'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { act, Badge } from './ui';

type Answer = { answer: string; status: string; citations: { source_id: string; quote: string; label?: string; kind?: string; href?: string }[]; warnings: string[] };
type Turn = { q: string; a: Answer | null; error?: string };

const STATUS: Record<string, [string, string]> = {
  supported: ['green', 'Backed by your records'], partial: ['amber', 'Partly established'], not_found: ['gray', 'Not in your records'], review_required: ['amber', 'Secretary or counsel should confirm'],
};
const KIND: Record<string, string> = { bylaws: 'Governing document', decision: 'Decision', minutes: 'Approved minutes', finance: 'Financials' };

export default function AskClient({ initialQ, history }: { initialQ: string; history: { q: string; a: Answer }[] }) {
  const [turns, setTurns] = useState<Turn[]>(history);
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const started = useRef(false);
  const end = useRef<HTMLDivElement>(null);

  async function ask(question: string) {
    if (!question.trim() || busy) return;
    setBusy(true); setQ('');
    setTurns((t) => [...t, { q: question, a: null }]);
    try {
      const a = await act<Answer>('ask', { question });
      setTurns((t) => t.map((x, i) => (i === t.length - 1 ? { ...x, a } : x)));
    } catch (e: any) {
      setTurns((t) => t.map((x, i) => (i === t.length - 1 ? { ...x, error: e.message } : x)));
    } finally { setBusy(false); }
  }
  useEffect(() => { if (initialQ && !started.current) { started.current = true; ask(initialQ); } }, [initialQ]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { end.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }); }, [turns]);

  return (
    <div className="mx-auto max-w-3xl">
      {turns.length === 0 && (
        <div className="mb-6 grid gap-2 sm:grid-cols-2">
          {['Can the board raise dues 6% on its own?', 'What does it take to amend the bylaws?', 'Who can call a special board meeting, and with how much notice?', 'Have we ever voted on pickleball courts?', 'What are the biggest financial risks right now?', 'Can a 7-year Proprietary member convert to Limited?'].map((e) => (
            <button key={e} onClick={() => ask(e)} className="rounded-xl border border-[#E4DDD0] bg-white px-4 py-3 text-left text-sm hover:border-[#B08D57]">{e}</button>
          ))}
        </div>
      )}
      <div className="space-y-8">
        {turns.map((t, i) => (
          <div key={i}>
            <p className="ml-auto w-fit max-w-[85%] rounded-2xl rounded-br-sm bg-[#0B1B2B] px-4 py-2.5 text-sm text-white">{t.q}</p>
            <div className="mt-3 rounded-2xl rounded-tl-sm border border-[#E4DDD0] bg-white p-5">
              {t.error ? <p className="text-sm text-[#8E3A28]">{t.error}</p> : !t.a ? <Thinking /> : (
                <>
                  <div className="mb-3"><Badge tone={STATUS[t.a.status]?.[0]}>{STATUS[t.a.status]?.[1] ?? t.a.status}</Badge></div>
                  <div className="whitespace-pre-wrap text-[15px] leading-relaxed">{t.a.answer}</div>
                  {t.a.warnings?.map((w, j) => <p key={j} className="mt-3 rounded-lg bg-[#FBF0D9] px-3 py-2 text-xs text-[#8A5A00]">{w}</p>)}
                  {t.a.citations?.length > 0 && (
                    <div className="mt-4 space-y-2 border-t border-[#EFE9DE] pt-4">
                      <p className="text-xs font-semibold uppercase tracking-wide text-[#6B675F]">Quoted word for word from</p>
                      {t.a.citations.map((c, j) => (
                        <figure key={j} className="rounded-lg bg-[#FBF9F5] px-4 py-3">
                          <blockquote className="font-br-serif text-[15px] italic leading-snug text-[#2A3340]">“{c.quote}”</blockquote>
                          <figcaption className="mt-1.5 text-xs text-[#7A766C]">{KIND[c.kind ?? ''] ?? 'Source'} · {c.href ? <Link href={c.href} className="font-semibold text-[#7A5C2E] hover:underline">{c.label}</Link> : c.label}</figcaption>
                        </figure>
                      ))}
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        ))}
      </div>
      <div ref={end} />
      <form onSubmit={(e) => { e.preventDefault(); ask(q); }} className="sticky bottom-4 mt-8 flex gap-2 rounded-2xl border border-[#E4DDD0] bg-white p-2 shadow-lg">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ask about your bylaws, past decisions, minutes or finances…" className="flex-1 rounded-xl px-3 py-2.5 text-sm outline-none" />
        <button disabled={busy} className="rounded-xl bg-[#0B1B2B] px-5 text-sm font-semibold text-white disabled:opacity-50">{busy ? '…' : 'Ask'}</button>
      </form>
      <p className="mt-3 text-center text-xs text-[#8A857B]">Boardroom answers from your club’s own records and quotes them exactly. It isn’t legal or tax advice; ask the secretary, counsel or your CPA to confirm anything consequential.</p>
    </div>
  );
}

function Thinking() {
  return <p className="flex items-center gap-2 text-sm text-[#7A766C]"><span className="h-2 w-2 animate-pulse rounded-full bg-[#B08D57]" /> Reading the bylaws, decisions and minutes…</p>;
}

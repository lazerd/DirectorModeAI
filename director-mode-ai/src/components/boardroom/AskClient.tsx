'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { act, Badge } from './ui';
import { scrubInternal } from '@/lib/boardroom/boundary';
import { wantsVerbatim } from '@/lib/boardroom/verbatim';

type Answer = {
  answer: string; headline?: string; why?: string; next_step?: string; detail?: string; conflict?: string; rule_resolved?: boolean;
  status: string; citations: { source_id: string; quote: string; label?: string; kind?: string; href?: string }[]; warnings: string[];
};
type Turn = { q: string; a: Answer | null; error?: string };

const STATUS: Record<string, [string, string]> = {
  supported: ['green', 'Backed by your records'], partial: ['amber', 'Partly established'], not_found: ['gray', 'Unavailable to Ask'], review_required: ['amber', 'Secretary or counsel should confirm'],
  restricted: ['gray', 'Restricted record'],
};
const KIND: Record<string, string> = { bylaws: 'Governing document', statute: 'State law (ClubMode summary, not the official text)', decision: 'Decision', minutes: 'Approved minutes', finance: 'Financials', business: 'Current board business', packet: 'Board packet' };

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
          {['Can the board raise dues 6% on its own?', 'What does it take to amend the bylaws?', 'Who can call a special board meeting, and with how much notice?', 'Have we ever voted on pickleball courts?', 'What are the biggest financial risks right now?', 'Can a member transfer their membership?'].map((e) => (
            <button key={e} onClick={() => ask(e)} className="rounded-xl border border-[#E4DDD0] bg-white px-4 py-3 text-left text-sm hover:border-[#B08D57]">{e}</button>
          ))}
        </div>
      )}
      <div className="space-y-8">
        {turns.map((t, i) => (
          <div key={i}>
            <p className="ml-auto w-fit max-w-[85%] rounded-2xl rounded-br-sm bg-[#0B1B2B] px-4 py-2.5 text-sm text-white">{t.q}</p>
            <div className="mt-3 rounded-2xl rounded-tl-sm border border-[#E4DDD0] bg-white p-5">
              {t.error ? <p className="text-sm text-[#8E3A28]">{t.error}</p> : !t.a ? <Thinking /> : <AnswerView a={t.a} q={t.q} />}
            </div>
          </div>
        ))}
      </div>
      <div ref={end} />
      <form onSubmit={(e) => { e.preventDefault(); ask(q); }} className="sticky bottom-4 mt-8 flex gap-2 rounded-2xl border border-[#E4DDD0] bg-white p-2 shadow-lg">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ask about your bylaws, past decisions, minutes or finances. Say “in one sentence” or “explain in detail” if you like." className="flex-1 rounded-xl px-3 py-2.5 text-sm outline-none" />
        <button disabled={busy} className="rounded-xl bg-[#0B1B2B] px-5 text-sm font-semibold text-white disabled:opacity-50">{busy ? '…' : 'Ask'}</button>
      </form>
      <p className="mt-3 text-center text-xs text-[#8A857B]">Boardroom answers from your club’s own records and quotes them exactly. It isn’t legal or tax advice; ask the secretary, counsel or your CPA to confirm anything consequential.</p>
    </div>
  );
}

/** Older answers were one block of text: show its first paragraph as the headline, the rest on request. */
function shape(a: Answer) {
  if (a.headline) return { headline: scrubInternal(a.headline), why: scrubInternal(a.why ?? ''), next: scrubInternal(a.next_step ?? ''), detail: scrubInternal(a.detail ?? ''), conflict: scrubInternal(a.conflict ?? '') };
  const paras = scrubInternal(a.answer ?? '').split(/\n\s*\n/).map((x) => x.trim()).filter(Boolean);
  return { headline: paras[0] ?? '', why: '', next: '', detail: paras.slice(1).join('\n\n'), conflict: '' };
}

function Quote({ c, big }: { c: Answer['citations'][number]; big?: boolean }) {
  return (
    <figure className="rounded-lg bg-[#FBF9F5] px-4 py-3">
      <blockquote className={`font-br-serif italic leading-snug text-[#2A3340] ${big ? 'text-[17px]' : 'text-[15px]'}`}>“{c.quote}”</blockquote>
      <figcaption className="mt-1.5 text-xs text-[#7A766C]">{KIND[c.kind ?? ''] ?? 'Source'} · {c.href ? <Link href={c.href} className="font-semibold text-[#7A5C2E] hover:underline">{scrubInternal(c.label ?? '')}</Link> : scrubInternal(c.label ?? '')}</figcaption>
    </figure>
  );
}

function AnswerView({ a, q }: { a: Answer; q?: string }) {
  const x = shape(a);
  const cites = a.citations ?? [];
  const unresolved = a.rule_resolved === false || !!x.conflict;
  // Asked for the exact words: the verified quotation comes first, in full view; the rest stay below.
  const verbatim = wantsVerbatim(q) && cites.length > 0;
  const lead = verbatim ? cites.filter((c) => c.kind !== 'business' && c.kind !== 'packet').slice(0, 2) : [];
  const shown = lead.length ? lead : verbatim ? cites.slice(0, 1) : [];
  const rest = cites.filter((c) => !shown.includes(c));
  return (
    <>
      {shown.length > 0 && (
        <div className="mb-4">
          <p className="mb-2 text-xs font-semibold text-[#3E6B54]">Exact wording, checked word for word against the club’s record</p>
          <div className="space-y-2">{shown.map((c, j) => <Quote key={j} c={c} big />)}</div>
        </div>
      )}
      <p className="text-[17px] font-semibold leading-snug text-[#0B1B2B]">{x.headline}</p>
      {x.why && <p className="mt-2 text-[15px] leading-relaxed text-[#2A3340]">{x.why}</p>}
      {x.detail && <div className="mt-3 whitespace-pre-wrap text-[15px] leading-relaxed text-[#2A3340]">{x.detail}</div>}
      {x.conflict && (
        <p className="mt-3 rounded-lg bg-[#FBF0D9] px-3 py-2 text-sm text-[#6B4A00]"><b>The documents disagree.</b> {x.conflict} The secretary or counsel should confirm which one applies.</p>
      )}
      {x.next && <p className="mt-3 text-[15px]"><span className="font-semibold">Next step:</span> {x.next.replace(/^next step:\s*/i, '')}</p>}
      {a.warnings?.map((w, j) => <p key={j} className="mt-3 rounded-lg bg-[#FBF0D9] px-3 py-2 text-xs text-[#8A5A00]">{w}</p>)}
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <Badge tone={STATUS[a.status]?.[0]}>{STATUS[a.status]?.[1] ?? 'Answer'}</Badge>
        {cites.length > 0 && <Badge tone="green">Source quotations verified</Badge>}
        {cites.length > 0 && unresolved && <Badge tone="amber">Which rule applies isn’t settled</Badge>}
      </div>
      {rest.length > 0 && (
        <details className="group mt-3 border-t border-[#EFE9DE] pt-3">
          <summary className="cursor-pointer list-none text-sm font-semibold text-[#7A5C2E] hover:underline">
            <span className="group-open:hidden">View {rest.length}{shown.length ? ' more' : ''} supporting record{rest.length === 1 ? '' : 's'} ▾</span>
            <span className="hidden group-open:inline">Hide supporting records ▴</span>
          </summary>
          <p className="mt-3 text-xs text-[#6B675F]">Each quotation below was checked word for word against the club’s record.</p>
          <div className="mt-2 space-y-2">{rest.map((c, j) => <Quote key={j} c={c} />)}</div>
        </details>
      )}
    </>
  );
}

function Thinking() {
  return <p className="flex items-center gap-2 text-sm text-[#7A766C]"><span className="h-2 w-2 animate-pulse rounded-full bg-[#B08D57]" /> Reading the bylaws, decisions and minutes…</p>;
}

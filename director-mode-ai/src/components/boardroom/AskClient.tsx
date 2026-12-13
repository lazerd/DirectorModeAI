'use client';

import Link from 'next/link';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { act, Badge, T, btnCls } from './ui';
import { scrubInternal } from '@/lib/boardroom/boundary';
import { shapeAnswer } from '@/lib/boardroom/verbatim';

type Answer = {
  answer: string; headline?: string; why?: string; next_step?: string; detail?: string; conflict?: string; rule_resolved?: boolean;
  status: string; citations: { source_id: string; quote: string; label?: string; kind?: string; href?: string }[]; warnings: string[];
};
type Turn = { q: string; a: Answer | null; error?: string };

const STATUS: Record<string, [string, string]> = {
  supported: ['green', 'Backed by your records'], partial: ['amber', 'Partly established'], not_found: ['gray', 'Unavailable to Ask'], review_required: ['amber', 'Secretary or counsel should confirm'],
  restricted: ['purple', 'Restricted record'],
};
const KIND: Record<string, string> = { bylaws: 'Governing document', statute: 'State law (ClubMode summary, not the official text)', decision: 'Decision', minutes: 'Approved minutes', finance: 'Financials', business: 'Current board business', packet: 'Board packet', reference: 'Reserve study (uploaded report)' };

const SUGGESTIONS: [string, string[]][] = [
  ['Governance', ['Can we raise dues 6%?', 'What requires a member vote?']],
  ['Decisions', ['Have we approved resurfacing?', 'What did we decide about pickleball?']],
  ['Financials', ['Can we afford the court project?', 'Why is payroll over budget?']],
];
const PLACEHOLDER = 'Ask about a decision, a rule or your club’s finances…';

/**
 * Who can see a submitted question, as the code enforces it: the Ask page lists only the signed-in person's
 * own history (ask/page.tsx filters br_ask_log by person, and by visitor on the sample), no other screen reads
 * the log, and the club export leaves it out.
 */
export function askAudience(sample: boolean): string {
  return sample
    ? 'Who sees your questions in Boardroom: only you. In a real club, each director’s questions and answers are saved to their own history; other directors, officers and administrators can’t open them in Boardroom. To answer, Boardroom sends the question and the relevant records to Anthropic’s Claude API.'
    : 'Who sees your questions in Boardroom: only you. Your questions and answers are saved to your own history; other directors, officers and administrators can’t open them in Boardroom, and they aren’t in the club’s export. To answer, Boardroom sends your question and the relevant records to Anthropic’s Claude API, and ClubMode can access saved questions to run and support the service.';
}

export default function AskClient({ initialQ, history, sample = false }: { initialQ: string; history: { q: string; a: Answer }[]; sample?: boolean }) {
  const [turns, setTurns] = useState<Turn[]>(history);
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const started = useRef(false);
  const end = useRef<HTMLDivElement>(null);
  const empty = turns.length === 0;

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
  useEffect(() => { if (turns.length) end.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }); }, [turns]);

  const input = <AskInput value={q} onChange={setQ} onSubmit={() => ask(q)} busy={busy} big={empty} audience={askAudience(sample)} />;

  return (
    <div className="mx-auto max-w-3xl">
      <div className={empty ? 'mb-6 sm:mt-4' : 'mb-6'}>
        <h1 className={T.page}>Ask the Club</h1>
        <p className={empty ? 'mt-2 font-br-serif text-xl text-[#3D3B37] sm:text-2xl' : 'mt-1 text-base text-[#55534E]'}>What would you like to know about your club?</p>
      </div>

      {empty && (
        <>
          {input}
          <div className="mt-8 grid gap-6 sm:grid-cols-3">
            {SUGGESTIONS.map(([group, qs]) => (
              <div key={group}>
                <h2 className="mb-2 text-sm font-semibold text-[#55534E]">{group}</h2>
                <ul className="space-y-2">
                  {qs.map((e) => (
                    <li key={e}><button type="button" onClick={() => ask(e)} className="min-h-[44px] w-full rounded-lg border border-[#E4DDD0] bg-white px-4 py-2.5 text-left text-base text-[#0B1B2B] hover:border-[#B08D57] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#B08D57]">{e}</button></li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </>
      )}

      <div className="space-y-8">
        {turns.map((t, i) => (
          <div key={i}>
            <p className="ml-auto w-fit max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-br-sm bg-[#0B1B2B] px-4 py-2.5 text-base text-white">{t.q}</p>
            <div className="mt-3 rounded-2xl rounded-tl-sm border border-[#E4DDD0] bg-white p-4 sm:p-6">
              {t.error ? <p role="alert" className="text-base text-[#8E3A28]">{t.error}</p> : !t.a ? <Thinking /> : <AnswerView a={t.a} q={t.q} />}
            </div>
          </div>
        ))}
      </div>
      <div ref={end} />
      {!empty && <div className="sticky bottom-[calc(72px+env(safe-area-inset-bottom))] z-30 mt-8 lg:bottom-4">{input}</div>}
      <p className="mt-4 text-center text-[13px] text-[#6B675F]">Boardroom answers from your club’s own records and quotes them exactly. It isn’t legal or tax advice; ask the secretary, counsel or your CPA to confirm anything consequential.</p>
    </div>
  );
}

/** A large input that grows with the question. Enter asks; Shift+Enter starts a new line. */
function AskInput({ value, onChange, onSubmit, busy, big, audience }: { value: string; onChange: (v: string) => void; onSubmit: () => void; busy: boolean; big: boolean; audience: string }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 220)}px`;
  }, [value]);
  return (
    <div>
    <form onSubmit={(e) => { e.preventDefault(); onSubmit(); }} aria-describedby="ask-audience" className={`flex items-end gap-2 rounded-2xl border bg-white p-2 ${big ? 'border-[#CFC6B5] shadow-sm' : 'border-[#E4DDD0] shadow-lg'} focus-within:border-[#B08D57] focus-within:ring-2 focus-within:ring-[#B08D57]/25`}>
      <label htmlFor="ask-q" className="sr-only">Your question</label>
      <textarea
        id="ask-q" ref={ref} rows={big ? 2 : 1} value={value} enterKeyHint="send"
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); onSubmit(); } }}
        onFocus={(e) => { const el = e.currentTarget; setTimeout(() => el.scrollIntoView({ block: 'nearest' }), 300); }}
        placeholder={PLACEHOLDER}
        className={`min-h-[44px] min-w-0 flex-1 resize-none rounded-xl bg-transparent px-3 py-2.5 text-base leading-relaxed text-[#0B1B2B] outline-none placeholder:text-[#6B675F] ${big ? 'sm:text-lg' : ''}`}
      />
      <button type="submit" disabled={busy || !value.trim()} className={btnCls('primary', 'shrink-0 px-5')}>{busy ? 'Asking…' : 'Ask'}</button>
    </form>
    <p id="ask-audience" className={`mt-1.5 flex items-start gap-1.5 px-1 text-[13px] leading-snug text-[#55534E] ${big ? '' : 'rounded-md bg-[#FBF9F5]/95 py-1'}`}>
      <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden className="mt-0.5 shrink-0"><rect x="3" y="7" width="10" height="7" rx="1.5" /><path d="M5.5 7V5a2.5 2.5 0 015 0v2" /></svg>
      <span>{audience}</span>
    </p>
    </div>
  );
}

/** Older answers were one block of text: show its first paragraph as the answer, the rest as the explanation. */
function shape(a: Answer) {
  if (a.headline) return { headline: scrubInternal(a.headline), why: scrubInternal(a.why ?? ''), next: scrubInternal(a.next_step ?? ''), detail: scrubInternal(a.detail ?? ''), conflict: scrubInternal(a.conflict ?? '') };
  const paras = scrubInternal(a.answer ?? '').split(/\n\s*\n/).map((x) => x.trim()).filter(Boolean);
  return { headline: paras[0] ?? '', why: '', next: '', detail: paras.slice(1).join('\n\n'), conflict: '' };
}

function Quote({ c, featured }: { c: Answer['citations'][number]; featured?: boolean }) {
  return (
    <figure className={featured ? 'rounded-r-lg border-l-4 border-[#B08D57] bg-[#FBF9F5] py-3 pl-4 pr-4' : 'rounded-lg bg-[#FBF9F5] px-4 py-3'}>
      <blockquote className={`font-br-serif leading-snug text-[#2A3340] ${featured ? 'text-lg' : 'text-base italic'}`}>“{c.quote}”</blockquote>
      <figcaption className="mt-1.5 text-[13px] text-[#55534E]">{KIND[c.kind ?? ''] ?? 'Source'} · {c.href ? <Link href={c.href} className="font-semibold text-[#7A5C2E] hover:underline">{scrubInternal(c.label ?? '')}</Link> : scrubInternal(c.label ?? '')}</figcaption>
    </figure>
  );
}

function Section({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="mt-4 first:mt-0">
      <p className="text-[13px] font-semibold text-[#55534E]">{label}</p>
      <div className="mt-1">{children}</div>
    </div>
  );
}

function AnswerView({ a, q }: { a: Answer; q?: string }) {
  const x0 = shape(a);
  const cites = a.citations ?? [];
  // What leads (verbatim.ts, tested): the requested quotation first with no dangling "… says:" under it;
  // a request for a source Ask can't read leads with that restriction, not a quote from another record.
  const sh = shapeAnswer(q, { headline: x0.headline, why: x0.why, detail: x0.detail, next_step: x0.next, status: a.status, citations: cites });
  const x = { ...x0, headline: sh.headline, why: sh.why, detail: sh.detail, conflict: sh.unavailable ? '' : x0.conflict };
  const status = sh.status;
  const unresolved = !sh.unavailable && (a.rule_resolved === false || !!x.conflict);
  const [copied, setCopied] = useState(false);
  // An unavailable source's answer quotes nothing: the other record is offered, not shown.
  const all = sh.unavailable ? [] : cites;
  const shown = sh.lead;
  const rest = sh.rest;
  const source = sh.unavailable ? undefined : cites.find((c) => c.href);
  const next = sh.next;

  async function copy() {
    const text = [
      ...shown.map((c) => `“${c.quote}” (${scrubInternal(c.label ?? '')})`),
      x.headline, x.why, x.detail, x.conflict ? `The documents disagree. ${x.conflict}` : '', next ? `Next step: ${next}` : '',
      all.length ? `Sources: ${all.map((c) => scrubInternal(c.label ?? '')).filter(Boolean).join('; ')}` : '',
    ].filter(Boolean).join('\n\n');
    try { await navigator.clipboard.writeText(text); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { /* clipboard blocked: nothing to do */ }
  }

  return (
    <>
      {shown.length > 0 && (
        <div className="mb-5">
          <p className="mb-2 text-[13px] font-semibold text-[#2F5D45]">Exact wording, checked word for word against the club’s record</p>
          <div className="space-y-3">{shown.map((c, j) => <Quote key={j} c={c} featured />)}</div>
        </div>
      )}
      {x.headline && <Section label="Answer"><p className="text-lg font-semibold leading-snug text-[#0B1B2B] sm:text-xl">{x.headline}</p></Section>}
      {(x.why || x.detail) && (
        <Section label="Why">
          {x.why && <p className="text-base leading-relaxed text-[#2A3340]">{x.why}</p>}
          {x.detail && <div className={`whitespace-pre-wrap text-base leading-relaxed text-[#2A3340] ${x.why ? 'mt-2' : ''}`}>{x.detail}</div>}
        </Section>
      )}
      {x.conflict && (
        <p className="mt-4 rounded-lg bg-[#FBF0D9] px-3 py-2 text-base text-[#5E4100]"><b>The documents disagree.</b> {x.conflict} The secretary or counsel should confirm which one applies.</p>
      )}
      {next && <Section label="Next step"><p className="text-base text-[#0B1B2B]">{next}</p></Section>}
      {a.warnings?.map((w, j) => <p key={j} className="mt-4 rounded-lg bg-[#FBF0D9] px-3 py-2 text-sm text-[#5E4100]">{w}</p>)}

      {(status !== 'supported' || unresolved) && (
        <div className="mt-4 flex flex-wrap items-center gap-2">
          {status !== 'supported' && <Badge tone={STATUS[status]?.[0]}>{STATUS[status]?.[1] ?? 'Answer'}</Badge>}
          {all.length > 0 && unresolved && <Badge tone="amber">Which rule applies isn’t settled</Badge>}
        </div>
      )}

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <button type="button" onClick={copy} className={btnCls('secondary', 'text-sm')} aria-live="polite">{copied ? 'Copied' : 'Copy answer'}</button>
        {source?.href && <Link href={source.href} className={btnCls('secondary', 'text-sm')}>Open source</Link>}
      </div>

      <div className="mt-4 border-t border-[#EFE9DE] pt-1">
        <div>
          {all.length > 0 && rest.length === 0 ? (
            <p className="flex min-h-[44px] flex-wrap items-center gap-x-2 text-sm">
              <span className="inline-flex items-center gap-1 font-semibold text-[#2F5D45]"><svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M3.5 8.5l3 3 6-7" /></svg>Source quotations verified</span>
              <span aria-hidden className="text-[#8F8A80]">·</span>
              <span className="text-[#55534E]">{all.length} supporting record{all.length === 1 ? '' : 's'}, quoted above</span>
            </p>
          ) : all.length > 0 ? (
            <details className="group">
              <summary className="flex min-h-[44px] cursor-pointer list-none flex-wrap items-center gap-x-2 text-sm [&::-webkit-details-marker]:hidden">
                <span className="inline-flex items-center gap-1 font-semibold text-[#2F5D45]"><svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M3.5 8.5l3 3 6-7" /></svg>Source quotations verified</span>
                <span aria-hidden className="text-[#8F8A80]">·</span>
                <span className="font-semibold text-[#7A5C2E] group-hover:underline">{rest.length}{shown.length ? ' more' : ''} supporting record{rest.length === 1 ? '' : 's'}</span>
                <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="#7A5C2E" strokeWidth="2" aria-hidden className="transition-transform group-open:rotate-180"><path d="M3.5 6l4.5 4.5L12.5 6" /></svg>
              </summary>
              <div className="pb-2">
                <p className="mt-1 text-[13px] text-[#55534E]">Each quotation below was checked word for word against the club’s record.</p>
                <div className="mt-2 space-y-2">{rest.map((c, j) => <Quote key={j} c={c} />)}</div>
              </div>
            </details>
          ) : <span className="text-sm text-[#55534E]">No club record quoted</span>}
        </div>
      </div>
    </>
  );
}

function Thinking() {
  return <p className="flex items-center gap-2 text-base text-[#55534E]"><span className="h-2 w-2 animate-pulse rounded-full bg-[#B08D57] motion-reduce:animate-none" /> Reading the bylaws, decisions and minutes…</p>;
}

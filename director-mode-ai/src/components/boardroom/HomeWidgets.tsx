'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Badge, btnCls, Button, ErrorLine, useAct } from './ui';

/** Ask the Club on Home. Follows the club's AI setting (review 9): on "Records only" it says Ask is off instead of offering a box that would refuse. */
export function AskBox({ aiOff = null, finance = true }: { aiOff?: string | null; finance?: boolean }) {
  const router = useRouter();
  const [q, setQ] = useState('');
  if (aiOff) {
    return (
      <section aria-label="Ask the Club" className="h-full rounded-xl border border-[#D9CBAE] bg-white p-4 sm:p-6">
        <h2 className="font-br-serif text-xl font-semibold">Ask the Club is off</h2>
        <p className="mt-2 text-base text-[#55534E]">{aiOff}</p>
      </section>
    );
  }
  const examples = ['Can the board approve $121,200 for court resurfacing without a member vote?', 'What did we decide about nonmembers in junior programs?', 'How many directors do we need for a quorum?'];
  return (
    <form onSubmit={(e) => { e.preventDefault(); if (q.trim()) router.push(`/boardroom/app/ask?q=${encodeURIComponent(q.trim())}`); }} className="h-full rounded-xl border border-[#D9CBAE] bg-white p-4 shadow-[0_1px_0_rgba(11,27,43,0.04)] sm:p-6">
      <h2 className="font-br-serif text-xl font-semibold">Ask the Club</h2>
      <p className="mt-1 text-sm text-[#55534E]">Answers from your bylaws, decisions, minutes{finance ? ' and approved financials' : ''}, with the exact words quoted.</p>
      <div className="mt-4 flex flex-col gap-3 sm:flex-row">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ask about a decision, a rule or your club’s finances…" aria-label="Ask a question about the club" className="min-h-[56px] min-w-0 flex-1 rounded-lg border border-[#CFC6B5] bg-[#FBF9F5] px-4 text-[17px] text-[#0B1B2B] outline-none placeholder:text-[#6B675F] focus:border-[#B08D57] focus:ring-2 focus:ring-[#B08D57]/25" />
        <button className={btnCls('primary', 'min-h-[56px] px-6 text-base')}>Ask</button>
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        {examples.map((e) => <button type="button" key={e} onClick={() => router.push(`/boardroom/app/ask?q=${encodeURIComponent(e)}`)} className="min-h-[44px] rounded-full border border-[#E4DDD0] bg-[#FBF9F5] px-4 py-2 text-left text-sm text-[#3F3D38] hover:border-[#B08D57] hover:text-[#0B1B2B] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#B08D57]">{e}</button>)}
      </div>
    </form>
  );
}

export function PollCard({ poll, canAnswer, canManage, voters }: { poll: any; canAnswer: boolean; canManage: boolean; voters: number }) {
  const { run, busy, error } = useAct();
  const total = poll.counts ? Object.values(poll.counts as Record<string, number>).reduce((a, b) => a + b, 0) : 0;
  return (
    <div className="rounded-lg border border-[#EFE9DE] p-4">
      <div className="flex items-start justify-between gap-2">
        <p className="text-base font-semibold">{poll.question}</p>
        <Badge status={poll.status === 'open' ? 'open' : 'closed'} />
      </div>
      <p className="mt-1 text-[13px] text-[#6B675F]">{poll.responses} of {voters} directors responded</p>
      {poll.counts ? (
        <div className="mt-3 space-y-1.5">
          {(poll.options as string[]).map((o) => {
            const n = poll.counts[o] ?? 0;
            return (
              <div key={o} className="text-sm">
                <div className="flex justify-between"><span>{o}</span><span className="tabular-nums text-[#55534E]">{n}</span></div>
                <div className="mt-0.5 h-1.5 rounded-full bg-[#F1EEE8]"><div className="h-1.5 rounded-full bg-[#B08D57]" style={{ width: `${total ? (n / total) * 100 : 0}%` }} /></div>
              </div>
            );
          })}
        </div>
      ) : null}
      {canAnswer && !poll.answered && poll.status === 'open' && (
        <div className="mt-3 flex flex-wrap gap-2">
          {(poll.options as string[]).map((o) => <Button key={o} kind="secondary" busy={busy === o} onClick={() => run('poll_answer', { id: poll.id, option: o }, { key: o })}>{o}</Button>)}
        </div>
      )}
      {canManage && poll.status === 'open' && <Button kind="link" className="mt-2 text-sm" onClick={() => run('poll_close', { id: poll.id })}>Close check</Button>}
      <ErrorLine error={error} />
    </div>
  );
}

/**
 * "Take your boardroom with you." Shown on Home until the person connects their own AI or says not now.
 * Dismissal is stored per person (and in this browser, for sample-club visitors who share a login).
 */
/**
 * Shown only when the club allows personal assistants. Says what this person's assistant could actually read under
 * the club's setting and their role (aiPolicy.ts personalReadsFor), and that their own plan must support custom connectors.
 */
export function ConnectCard({ club, demo = false, reads }: { club: string; demo?: boolean; reads: string[] }) {
  const [hidden, setHidden] = useState(false);
  useEffect(() => { try { if (localStorage.getItem('br_connect_card_dismissed')) setHidden(true); } catch { /* private mode */ } }, []);
  if (hidden) return null;
  async function dismiss() {
    setHidden(true);
    try { localStorage.setItem('br_connect_card_dismissed', '1'); } catch { /* private mode */ }
    fetch('/api/boardroom/act', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ op: 'connect_card_dismiss' }) }).catch(() => {});
  }
  return (
    <section aria-label="Connect your AI assistant" className="grid gap-4 rounded-xl border border-[#E3D2B0] bg-[#FBF6EC] p-4 sm:p-6 md:grid-cols-[minmax(0,1fr)_auto] md:items-center md:gap-8">
      <div className="max-w-xl">
        <h2 className="font-br-serif text-xl font-semibold leading-snug sm:text-2xl">Ask your club anything, from your own AI.</h2>
        <p className="mt-2 text-base text-[#55534E]">{demo ? 'The club' : club} allows directors and the GM to connect their own ChatGPT or Claude, if their plan supports custom connectors. Yours could read {reads.length ? listText(reads) : 'nothing yet: the club hasn’t switched on any kinds of records'}{reads.length ? ', as the club’s Security & Access settings allow' : ''}.</p>
      </div>
      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center md:flex-col md:items-stretch">
        <Link href="/boardroom/app/connect#chatgpt" className={btnCls('secondary', 'justify-start px-3 sm:min-w-[220px]')}><ProviderMark p="chatgpt" />{demo ? 'See it in ChatGPT' : 'Connect ChatGPT'}</Link>
        <Link href="/boardroom/app/connect#claude" className={btnCls('secondary', 'justify-start px-3 sm:min-w-[220px]')}><ProviderMark p="claude" />{demo ? 'See it in Claude' : 'Connect Claude'}</Link>
        <button type="button" onClick={dismiss} className="min-h-[44px] px-2 text-sm text-[#55534E] underline underline-offset-2 hover:text-[#0B1B2B]">Not now</button>
      </div>
    </section>
  );
}

const listText = (xs: string[]) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);

/**
 * A neutral provider mark (not the vendors' logos): a dark tile for ChatGPT, a clay tile with a spark for Claude.
 * Paired with the product name in text, so the button never depends on the mark.
 */
export function ProviderMark({ p, size = 28 }: { p: 'chatgpt' | 'claude'; size?: number }) {
  return p === 'chatgpt' ? (
    <svg width={size} height={size} viewBox="0 0 28 28" aria-hidden className="shrink-0">
      <rect width="28" height="28" rx="7" fill="#0F0F0F" />
      <circle cx="14" cy="14" r="6.5" fill="none" stroke="#fff" strokeWidth="2" strokeDasharray="7 3.2" />
    </svg>
  ) : (
    <svg width={size} height={size} viewBox="0 0 28 28" aria-hidden className="shrink-0">
      <rect width="28" height="28" rx="7" fill="#C15F3C" />
      <path d="M14 6.5v15M6.5 14h15M8.7 8.7l10.6 10.6M19.3 8.7L8.7 19.3" stroke="#fff" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

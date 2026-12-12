'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Badge, Button, ErrorLine, inputCls, useAct } from './ui';

export function AskBox() {
  const router = useRouter();
  const [q, setQ] = useState('');
  const examples = ['Can the board approve $121,200 for court resurfacing without a member vote?', 'What did we decide about nonmembers in junior programs?', 'How many directors do we need for a quorum?'];
  return (
    <form onSubmit={(e) => { e.preventDefault(); if (q.trim()) router.push(`/boardroom/app/ask?q=${encodeURIComponent(q.trim())}`); }} className="h-full rounded-xl border border-[#E4DDD0] bg-white p-5">
      <p className="font-br-serif text-lg font-semibold">Ask the Club</p>
      <p className="text-sm text-[#5C5A55]">Answers from your bylaws, decisions, minutes and financials, with the exact words quoted.</p>
      <div className="mt-3 flex gap-2">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ask anything about your club’s rules, history or finances…" aria-label="Ask a question about the club" className="flex-1 rounded-lg border border-[#D9D1C2] bg-[#FBF9F5] px-4 py-3 text-sm text-[#0B1B2B] outline-none focus:border-[#B08D57] focus:ring-2 focus:ring-[#B08D57]/25" />
        <button className="rounded-lg bg-[#0B1B2B] px-5 text-sm font-semibold text-white hover:bg-[#1A2F45] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#B08D57]">Ask</button>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        {examples.map((e) => <button type="button" key={e} onClick={() => router.push(`/boardroom/app/ask?q=${encodeURIComponent(e)}`)} className="rounded-full border border-[#E4DDD0] bg-[#FBF9F5] px-3 py-1 text-left text-xs text-[#4A4842] hover:border-[#B08D57] hover:text-[#0B1B2B]">{e}</button>)}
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
        <p className="font-semibold">{poll.question}</p>
        <Badge tone={poll.status === 'open' ? 'blue' : 'gray'}>{poll.status}</Badge>
      </div>
      <p className="mt-1 text-xs text-[#7A766C]">{poll.responses} of {voters} directors responded</p>
      {poll.counts ? (
        <div className="mt-3 space-y-1.5">
          {(poll.options as string[]).map((o) => {
            const n = poll.counts[o] ?? 0;
            return (
              <div key={o} className="text-sm">
                <div className="flex justify-between"><span>{o}</span><span className="tabular-nums text-[#5C5A55]">{n}</span></div>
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
      {canManage && poll.status === 'open' && <button onClick={() => run('poll_close', { id: poll.id })} className="mt-3 text-xs font-semibold text-[#7A5C2E]">Close check</button>}
      <ErrorLine error={error} />
    </div>
  );
}

/**
 * "Take your boardroom with you." Shown on Home until the person connects their own AI or says not now.
 * Dismissal is stored per person (and in this browser, for sample-club visitors who share a login).
 */
export function ConnectCard({ club, demo = false }: { club: string; demo?: boolean }) {
  const [hidden, setHidden] = useState(false);
  useEffect(() => { try { if (localStorage.getItem('br_connect_card_dismissed')) setHidden(true); } catch { /* private mode */ } }, []);
  if (hidden) return null;
  async function dismiss() {
    setHidden(true);
    try { localStorage.setItem('br_connect_card_dismissed', '1'); } catch { /* private mode */ }
    fetch('/api/boardroom/act', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ op: 'connect_card_dismiss' }) }).catch(() => {});
  }
  return (
    <section aria-label="Connect your AI assistant" className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[#E3D2B0] bg-[#FBF6EC] px-5 py-4">
      <div className="max-w-xl">
        <p className="font-br-serif text-lg font-semibold">Take your boardroom with you: {demo ? 'ChatGPT or Claude' : 'connect ChatGPT or Claude'}</p>
        <p className="text-sm text-[#5C5A55]">{demo
          ? 'On your own club, each director and the GM can ask their own AI assistant about the bylaws, decisions and next meeting, wherever they are. See an example conversation with the sample club’s records.'
          : <>Ask your own AI assistant about {club}’s bylaws, decisions and next meeting, wherever you are. Optional: everything also works right here in Boardroom.</>}</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Link href="/boardroom/app/connect#chatgpt" className="rounded-lg bg-[#0B1B2B] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#1A2F45]">{demo ? 'See how ChatGPT works' : 'Connect ChatGPT'}</Link>
        <Link href="/boardroom/app/connect#claude" className="rounded-lg bg-[#0B1B2B] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#1A2F45]">{demo ? 'See how Claude works' : 'Connect Claude'}</Link>
        <button type="button" onClick={dismiss} className="px-2 text-sm text-[#7A766C] underline hover:text-[#0B1B2B]">Not now</button>
      </div>
    </section>
  );
}

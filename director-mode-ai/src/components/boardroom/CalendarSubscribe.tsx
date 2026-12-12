'use client';

import { useState } from 'react';
import { Button, ErrorLine, useAct } from './ui';

/** "Put board meetings on my calendar": one private subscription link per director. */
export default function CalendarSubscribe({ club }: { club: string }) {
  const { run, busy, error } = useAct();
  const [url, setUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  async function get(reset = false) {
    const r = await run('calendar_link', { reset }, { refresh: false, key: 'cal' });
    if (r?.token) setUrl(`${window.location.origin}/api/boardroom/calendar/${r.token}.ics`);
  }
  if (!url) return <><Button kind="secondary" busy={busy === 'cal'} onClick={() => get()}>Add to my calendar</Button><ErrorLine error={error} /></>;
  const https = encodeURIComponent(url);
  const webcal = url.replace(/^https?:/, 'webcal:');
  const name = encodeURIComponent(`${club} Board`);
  const A = ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href} target="_blank" rel="noreferrer" className="rounded-lg bg-white px-3 py-2 text-sm font-semibold ring-1 ring-[#D9D1C2] hover:ring-[#B08D57]">{children}</a>;
  return (
    <div className="w-full rounded-xl border border-[#E4DDD0] bg-[#FBF9F5] p-4 text-sm sm:w-[26rem]">
      <p className="font-semibold">Board meetings, vote deadlines and your assignments, on your own calendar.</p>
      <p className="mt-1 text-[13px] text-[#6B675F]">It updates itself. Pick yours:</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <A href={`https://calendar.google.com/calendar/r?cid=${encodeURIComponent(webcal)}`}>Google</A>
        <A href={`https://outlook.office.com/calendar/0/addfromweb?url=${https}&name=${name}`}>Outlook (work)</A>
        <A href={`https://outlook.live.com/calendar/0/addfromweb?url=${https}&name=${name}`}>Outlook.com</A>
        <A href={webcal}>Apple / iPhone</A>
      </div>
      <div className="mt-3 flex items-center gap-2">
        <input readOnly value={url} className="min-h-[44px] min-w-0 flex-1 rounded-md border border-[#E4DDD0] bg-white px-2 py-1 font-mono text-[13px]" onFocus={(e) => e.target.select()} />
        <button className="inline-flex min-h-[44px] items-center px-2 text-sm font-semibold text-[#7A5C2E]" onClick={() => { navigator.clipboard.writeText(url); setCopied(true); }}>{copied ? 'Copied' : 'Copy'}</button>
      </div>
      <p className="mt-2 text-[13px] text-[#6B675F]">This link is private to you. Shared it by mistake? <button className="font-semibold underline" onClick={() => get(true)}>Make a new one</button> and the old one stops working.</p>
    </div>
  );
}

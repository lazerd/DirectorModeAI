'use client';

import { useEffect, useState } from 'react';
import { act } from './ui';

/**
 * "Did it work?" A director who just added the connector sees it flip to Connected the moment their
 * assistant makes its first call (the MCP route stamps br_people.mcp_connected_at). Polls while waiting.
 */
export function ConnectStatus({ initialAt, initialClient, demo }: { initialAt: string | null; initialClient: string | null; demo: boolean }) {
  const [at, setAt] = useState(initialAt);
  const [client, setClient] = useState(initialClient);
  const [watching, setWatching] = useState(false);
  useEffect(() => {
    if (!watching) return;
    const t = setInterval(async () => {
      try { const r = await act<{ connected_at: string | null; client: string | null }>('my_connection'); if (r.connected_at && r.connected_at !== at) { setAt(r.connected_at); setClient(r.client); setWatching(false); } } catch { /* keep waiting */ }
    }, 4000);
    const stop = setTimeout(() => setWatching(false), 10 * 60_000);
    return () => { clearInterval(t); clearTimeout(stop); };
  }, [watching, at]);
  if (demo) return <p className="text-sm text-[#5C5A55]">On the demo board the connector answers as the demo club. On your own club’s Boardroom this box shows when your assistant is connected.</p>;
  if (at) {
    return (
      <div className="flex flex-wrap items-center gap-3">
        <span className="rounded-full bg-[#E3EFE7] px-3 py-1 text-sm font-semibold text-[#2F5D45]">✓ {client ?? 'Your assistant'} is connected</span>
        <span className="text-sm text-[#5C5A55]">Last used {new Date(at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}. Try: <i>“What does our board need to decide at the next meeting?”</i></span>
      </div>
    );
  }
  return (
    <div className="space-y-2">
      <p className="text-sm"><span className="rounded-full bg-[#F3EFE7] px-3 py-1 font-semibold text-[#5C5A55]">Not connected yet</span></p>
      {watching
        ? <p className="text-sm text-[#5C5A55]">Watching for it… finish the steps below, then ask your assistant any question about the club. This turns green when it reaches us.</p>
        : <button onClick={() => setWatching(true)} className="text-sm font-semibold text-[#7A5C2E] underline">I’m connecting now: tell me when it works</button>}
    </div>
  );
}

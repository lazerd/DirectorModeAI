'use client';

import { useState } from 'react';

export function CopyUrl({ url }: { url: string }) {
  const [done, setDone] = useState(false);
  return (
    <div className="flex gap-2">
      <code className="flex-1 truncate rounded-lg bg-[#0B1B2B] px-4 py-3 text-sm text-white">{url}</code>
      <button onClick={() => { navigator.clipboard.writeText(url); setDone(true); setTimeout(() => setDone(false), 1500); }} className="rounded-lg bg-[#B08D57] px-4 text-sm font-semibold text-white">{done ? 'Copied' : 'Copy'}</button>
    </div>
  );
}

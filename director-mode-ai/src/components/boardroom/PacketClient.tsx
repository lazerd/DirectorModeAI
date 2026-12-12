'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { ATTACHMENT_KIND } from '@/lib/boardroom/packet';

const btn = 'inline-flex items-center justify-center rounded-lg px-3.5 py-2 text-sm font-semibold transition disabled:opacity-50';
const input = 'w-full rounded-lg border border-[#D9D1C2] bg-white px-3 py-2 text-sm text-[#0B1B2B] outline-none focus:border-[#B08D57] focus:ring-2 focus:ring-[#B08D57]/20';

/** "Download PDF" is the browser's print dialog with the packet's print stylesheet: save as PDF there. */
export function PrintButton() {
  return (
    <button type="button" onClick={() => window.print()} className={`${btn} bg-[#0B1B2B] text-white hover:bg-[#1A2F45]`}>
      Download PDF
    </button>
  );
}

async function post(body: Record<string, unknown>) {
  const r = await fetch('/api/boardroom/packet', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'Something went wrong.');
  return j;
}

export function AttachPaper({ meetingId, agendaItemId, motionId, suggest }: { meetingId: string; agendaItemId?: string | null; motionId?: string | null; suggest?: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [f, setF] = useState({ kind: suggest ?? 'bid', title: '', url: '', amount: '', body: '' });
  if (!open) return <button type="button" onClick={() => setOpen(true)} className="text-sm font-semibold text-[#7A5C2E] hover:underline print:hidden">Attach a paper</button>;
  const save = async () => {
    setBusy(true); setError(null);
    try { await post({ op: 'add', meeting_id: meetingId, agenda_item_id: agendaItemId, motion_id: motionId, ...f }); setOpen(false); setF({ ...f, title: '', url: '', amount: '', body: '' }); router.refresh(); }
    catch (e: any) { setError(e.message); } finally { setBusy(false); }
  };
  return (
    <div className="mt-3 space-y-3 rounded-lg border border-[#E4DDD0] bg-[#FBF9F5] p-4 print:hidden">
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block text-sm"><span className="mb-1 block font-semibold text-[#5C5A55]">What it is</span>
          <select className={input} value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}>{Object.entries(ATTACHMENT_KIND).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        </label>
        <label className="block text-sm"><span className="mb-1 block font-semibold text-[#5C5A55]">Name</span>
          <input className={input} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="Bid from Coastal Courts" />
        </label>
        <label className="block text-sm"><span className="mb-1 block font-semibold text-[#5C5A55]">Link to the paper</span>
          <input className={input} value={f.url} onChange={(e) => setF({ ...f, url: e.target.value })} placeholder="https://" inputMode="url" />
        </label>
        {f.kind === 'bid' && (
          <label className="block text-sm"><span className="mb-1 block font-semibold text-[#5C5A55]">Price ($)</span>
            <input className={input} value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} inputMode="decimal" />
          </label>
        )}
        <label className="block text-sm sm:col-span-2"><span className="mb-1 block font-semibold text-[#5C5A55]">Short summary (optional if there’s a link)</span>
          <textarea rows={2} className={input} value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} />
        </label>
      </div>
      <div className="flex gap-2">
        <button type="button" disabled={busy || !f.title} onClick={save} className={`${btn} bg-[#0B1B2B] text-white hover:bg-[#1A2F45]`}>{busy ? 'Saving…' : 'Attach'}</button>
        <button type="button" onClick={() => setOpen(false)} className={`${btn} text-[#0B1B2B] hover:bg-[#F3EFE7]`}>Cancel</button>
      </div>
      {error && <p role="alert" className="rounded-lg bg-[#FBF1EE] px-3 py-2 text-sm text-[#8E3A28]">{error}</p>}
    </div>
  );
}

export function RemovePaper({ id }: { id: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <button type="button" disabled={busy} className="text-xs text-[#8E3A28] hover:underline print:hidden" onClick={async () => {
      if (!confirm('Take this paper out of the packet?')) return;
      setBusy(true);
      try { await post({ op: 'remove', id }); router.refresh(); } catch (e: any) { alert(e.message); } finally { setBusy(false); }
    }}>Remove</button>
  );
}

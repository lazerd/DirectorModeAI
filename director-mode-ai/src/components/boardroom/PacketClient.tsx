'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { ATTACHMENT_KIND } from '@/lib/boardroom/packet';
import { btnCls, inputCls, linkCls } from './kit';

const input = inputCls;

/** "Print / Save PDF" opens the browser's print dialog with the packet's print stylesheet: save as PDF there. */
export function PrintButton() {
  return (
    <button type="button" onClick={() => window.print()} className={btnCls('primary')}>
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M6 9V3h12v6M6 18H4a1 1 0 01-1-1v-6a2 2 0 012-2h14a2 2 0 012 2v6a1 1 0 01-1 1h-2M7 14h10v7H7z" /></svg>
      Print / Save PDF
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
  const [f, setF] = useState({ kind: suggest ?? 'bid', title: '', url: '', amount: '', body: '', ai_excluded: false });
  if (!open) return <button type="button" onClick={() => setOpen(true)} className={`inline-flex min-h-[44px] items-center text-sm print:hidden ${linkCls}`}>Attach a paper</button>;
  const save = async () => {
    setBusy(true); setError(null);
    try { await post({ op: 'add', meeting_id: meetingId, agenda_item_id: agendaItemId, motion_id: motionId, ...f }); setOpen(false); setF({ ...f, title: '', url: '', amount: '', body: '' }); router.refresh(); }
    catch (e: any) { setError(e.message); } finally { setBusy(false); }
  };
  return (
    <div className="mt-3 space-y-3 rounded-lg border border-[#E4DDD0] bg-[#FBF9F5] p-4 print:hidden">
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block text-sm"><span className="mb-1.5 block font-semibold text-[#55534E]">What it is</span>
          <select className={input} value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}>{Object.entries(ATTACHMENT_KIND).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        </label>
        <label className="block text-sm"><span className="mb-1.5 block font-semibold text-[#55534E]">Name</span>
          <input className={input} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="Bid from Coastal Courts" />
        </label>
        <label className="block text-sm"><span className="mb-1.5 block font-semibold text-[#55534E]">Link to the paper</span>
          <input className={input} value={f.url} onChange={(e) => setF({ ...f, url: e.target.value })} placeholder="https://" inputMode="url" />
        </label>
        {f.kind === 'bid' && (
          <label className="block text-sm"><span className="mb-1.5 block font-semibold text-[#55534E]">Price ($)</span>
            <input className={input} value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} inputMode="decimal" />
          </label>
        )}
        <label className="block text-sm sm:col-span-2"><span className="mb-1.5 block font-semibold text-[#55534E]">Short summary (optional if there’s a link)</span>
          <textarea rows={2} className={input} value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} />
        </label>
        <label className="flex items-start gap-2 text-sm sm:col-span-2">
          <input type="checkbox" className="mt-1" checked={f.ai_excluded} onChange={(e) => setF({ ...f, ai_excluded: e.target.checked })} />
          <span><b>Keep this paper out of AI.</b> Board members can read it here, but no AI will.</span>
        </label>
      </div>
      <div className="flex gap-2">
        <button type="button" disabled={busy || !f.title} onClick={save} className={btnCls('primary')}>{busy ? 'Saving…' : 'Attach'}</button>
        <button type="button" onClick={() => setOpen(false)} className={btnCls('ghost')}>Cancel</button>
      </div>
      {error && <p role="alert" className="rounded-lg bg-[#FBF1EE] px-3 py-2 text-sm text-[#8E3A28]">{error}</p>}
    </div>
  );
}

export function RemovePaper({ id }: { id: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <button type="button" disabled={busy} className="inline-flex min-h-[44px] items-center px-1 text-sm font-semibold text-[#8E3A28] hover:underline print:hidden" onClick={async () => {
      if (!confirm('Take this paper out of the packet?')) return;
      setBusy(true);
      try { await post({ op: 'remove', id }); router.refresh(); } catch (e: any) { alert(e.message); } finally { setBusy(false); }
    }}>Remove</button>
  );
}

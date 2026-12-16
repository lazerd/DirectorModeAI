'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { ATTACHMENT_KIND } from '@/lib/boardroom/packet';
import { DEMO_PAPERS } from '@/lib/boardroom/demo/visible';

const btn = 'inline-flex min-h-[44px] items-center justify-center rounded-lg px-4 py-2 text-[15px] font-semibold transition disabled:opacity-50';
const input = 'w-full rounded-lg border border-[#D9D1C2] bg-white px-3 py-2 text-sm text-[#0B1B2B] outline-none focus:border-[#B08D57] focus:ring-2 focus:ring-[#B08D57]/20';

async function post(body: Record<string, unknown> | FormData) {
  const form = body instanceof FormData;
  const r = await fetch('/api/boardroom/packet', { method: 'POST', ...(form ? {} : { headers: { 'content-type': 'application/json' } }), body: form ? body : JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'Something went wrong.');
  return j;
}

/**
 * Attach the paper an assignment (or a "Ready to decide?" item) is waiting for: the GM's
 * recommendation, the treasurer's funding plan. Filed on the motion with the right kind, so the
 * readiness item turns done and the linked assignment closes by itself.
 *  - real: upload a PDF or Word file, paste a link, or write a short summary.
 *  - demo: the sample club's owner persona attaches a sample paper only this visitor sees.
 *  - demo_hint: someone else's paper on the sample club: say who to switch to.
 */
export function AttachForAssignment({ motionId, sourceKey, kind, motionTitle, mode, ownerName, compact }: {
  motionId: string; sourceKey: string; kind: string; motionTitle: string; mode: 'real' | 'demo' | 'demo_hint' | 'none'; ownerName: string | null; compact?: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const what = (ATTACHMENT_KIND[kind] ?? 'paper').toLowerCase().replace(/^gm /, 'GM ');
  const [f, setF] = useState({ title: `${ATTACHMENT_KIND[kind] ?? 'Paper'}: ${motionTitle}`.slice(0, 200), url: '', body: '' });
  const [file, setFile] = useState<File | null>(null);
  const [keepOut, setKeepOut] = useState(false);
  const demo = DEMO_PAPERS[sourceKey];

  if (mode === 'none') return null;
  if (mode === 'demo_hint') {
    return demo && ownerName ? <p className="mt-1 text-[13px] text-[#6B675F]">On the sample club, switch to {ownerName} at the top of the page to attach a sample {what} and watch this close.</p> : null;
  }
  if (mode === 'demo') {
    if (!demo) return null;
    return (
      <div className={compact ? 'mt-1' : 'mt-2'}>
        <button type="button" disabled={busy} className={`${btn} bg-[#2F5D45] text-white hover:bg-[#264C38]`} onClick={async () => {
          setBusy(true); setError(null);
          try { await post({ op: 'demo_attach', motion_id: motionId, source_key: sourceKey }); setDone(true); router.refresh(); }
          catch (e: any) { setError(e.message); } finally { setBusy(false); }
        }}>{busy ? 'Attaching…' : demo.button}</button>
        {!compact && !done && <p className="mt-1 text-[13px] text-[#6B675F]">Sample club: only you will see it. The readiness check, this assignment and the packet update straight away.</p>}
        {done && <p className="mt-1 text-[13px] text-[#2F5D45]">Attached. Only you see it; “Reset sample” at the top takes it off again.</p>}
        {error && <p role="alert" className="mt-1 text-[13px] text-[#8E3A28]">{error}</p>}
      </div>
    );
  }

  if (!open) return <button type="button" onClick={() => setOpen(true)} className={`${compact ? 'mt-1 text-[13px]' : 'mt-2 text-sm'} font-semibold text-[#7A5C2E] hover:underline`}>{compact ? 'Attach now' : `Attach the ${what}`}</button>;
  const save = async () => {
    setBusy(true); setError(null);
    try {
      const fd = new FormData();
      fd.set('op', 'add'); fd.set('motion_id', motionId); fd.set('kind', kind); fd.set('title', f.title); fd.set('url', f.url); fd.set('body', f.body);
      if (file) fd.set('file', file);
      if (keepOut) fd.set('ai_excluded', '1');
      await post(fd);
      setOpen(false); router.refresh();
    } catch (e: any) { setError(e.message); } finally { setBusy(false); }
  };
  return (
    <div className="mt-3 space-y-3 rounded-lg border border-[#E4DDD0] bg-[#FBF9F5] p-4">
      <p className="text-sm text-[#5C5A55]">Attach the {what} to “{motionTitle}”. It goes into the board packet, the readiness check turns done and this assignment closes by itself.</p>
      <label className="block text-sm"><span className="mb-1 block font-semibold text-[#5C5A55]">Name</span>
        <input className={input} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} />
      </label>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block text-sm"><span className="mb-1 block font-semibold text-[#5C5A55]">Upload the file (PDF or Word)</span>
          <input type="file" accept=".pdf,.docx,.txt" className="block w-full text-sm" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
        </label>
        <label className="block text-sm"><span className="mb-1 block font-semibold text-[#5C5A55]">Or a link to it</span>
          <input className={input} value={f.url} onChange={(e) => setF({ ...f, url: e.target.value })} placeholder="https://" inputMode="url" />
        </label>
      </div>
      <label className="block text-sm"><span className="mb-1 block font-semibold text-[#5C5A55]">Or a short summary</span>
        <textarea rows={3} className={input} value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} />
      </label>
      <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={keepOut} onChange={(e) => setKeepOut(e.target.checked)} /><span><b>Keep this paper out of AI.</b> Board members can read it here, but no AI will.</span></label>
      <p className="text-[13px] text-[#6B675F]">An uploaded file is read and its text is kept in the packet, so directors can read it{keepOut ? '' : ' and Ask can use it'}.</p>
      <div className="flex gap-2">
        <button type="button" disabled={busy || !f.title || (!file && !f.url && !f.body)} onClick={save} className={`${btn} bg-[#0B1B2B] text-white hover:bg-[#1A2F45]`}>{busy ? 'Attaching…' : 'Attach'}</button>
        <button type="button" onClick={() => setOpen(false)} className={`${btn} text-[#0B1B2B] hover:bg-[#F3EFE7]`}>Cancel</button>
      </div>
      {error && <p role="alert" className="rounded-lg bg-[#FBF1EE] px-3 py-2 text-sm text-[#8E3A28]">{error}</p>}
    </div>
  );
}

/** "Reset sample": take this visitor's sample papers off, so the demo starts over. */
export function ResetSample({ className = '' }: { className?: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <button type="button" disabled={busy} className={`font-semibold underline disabled:opacity-50 ${className}`} onClick={async () => {
      setBusy(true);
      try { await post({ op: 'demo_reset' }); router.refresh(); } catch (e: any) { alert(e.message); } finally { setBusy(false); }
    }}>{busy ? 'Resetting…' : 'Reset sample'}</button>
  );
}

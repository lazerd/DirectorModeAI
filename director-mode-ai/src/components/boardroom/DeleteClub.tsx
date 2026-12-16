'use client';

import { useState } from 'react';
import { btnCls, inputCls } from './kit';

/** "Delete our club" (act route op club_delete): the president or an administrator types the club's name to confirm. */
export default function DeleteClub({ club }: { club: string }) {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const matches = typed.trim().replace(/\s+/g, ' ').toLowerCase() === club.trim().replace(/\s+/g, ' ').toLowerCase();
  async function del() {
    setBusy(true); setError(null);
    try {
      const r = await fetch('/api/boardroom/act', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ op: 'club_delete', confirm: typed }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || 'Something went wrong.');
      window.location.href = '/boardroom?deleted=1';
    } catch (e: any) { setError(e.message); setBusy(false); }
  }
  if (!open) return <button type="button" onClick={() => setOpen(true)} className={btnCls('danger')}>Delete our club…</button>;
  return (
    <div className="space-y-3 rounded-lg border border-[#E3B7AA] bg-[#FDF6F4] p-4">
      <p className="text-[15px] text-[#3A3833]">This permanently deletes {club}’s Boardroom for everyone on the board: documents, minutes, decisions, meetings, motions and votes, financials, people and the audit trail. It can’t be undone. Download the club archive first if you want a copy.</p>
      <label className="block text-sm"><span className="mb-1.5 block font-semibold text-[#55534E]">Type <b>{club}</b> to confirm</span>
        <input className={inputCls} value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" />
      </label>
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={!matches || busy} onClick={del} className={btnCls('danger')}>{busy ? 'Deleting…' : 'Delete everything permanently'}</button>
        <button type="button" onClick={() => { setOpen(false); setTyped(''); }} className={btnCls('ghost')}>Cancel</button>
      </div>
      {error && <p role="alert" className="text-sm text-[#8E3A28]">{error}</p>}
    </div>
  );
}

'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button, ErrorLine, Field, inputCls, usd, useAct } from './ui';

export function PeriodPicker({ periods, current }: { periods: { id: string; label: string }[]; current?: string }) {
  const router = useRouter();
  return <select value={current} onChange={(e) => router.push(`?p=${e.target.value}`)} className="rounded-lg border border-[#D9D1C2] bg-white px-3 py-2 text-sm">{periods.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}</select>;
}

export function BriefControls({ brief, periodId, can }: { brief: { id: string; status: string; gm_note: string } | null; periodId: string; can: { edit: boolean; gm: boolean; approve: boolean } }) {
  const { run, busy, error } = useAct();
  const [note, setNote] = useState(brief?.gm_note ?? '');
  const [noting, setNoting] = useState(false);
  return (
    <div className="mt-5 border-t border-[#EFE9DE] pt-4">
      <div className="flex flex-wrap gap-2">
        {can.edit && brief?.status !== 'approved' && <Button kind="secondary" busy={busy === 'brief_build'} onClick={() => run('brief_build', { period_id: periodId })}>{brief ? 'Rebuild from current mapping' : 'Build the brief'}</Button>}
        {can.edit && brief?.status === 'draft' && <Button kind="secondary" busy={busy === 'brief_stage'} onClick={() => run('brief_stage', { id: brief.id, stage: 'management_review' })}>Send to management review</Button>}
        {can.gm && brief && brief.status !== 'approved' && <Button kind="ghost" onClick={() => setNoting(!noting)}>{brief.gm_note ? 'Edit GM note' : 'Add GM note'}</Button>}
        {can.approve && brief && brief.status !== 'approved' && <Button busy={busy === 'approve'} onClick={() => run('brief_stage', { id: brief.id, stage: 'approved' }, { key: 'approve' })}>Approve for the board</Button>}
      </div>
      {noting && brief && (
        <div className="mt-3 space-y-2">
          <textarea rows={3} className={inputCls} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Context the board should read with these numbers…" />
          <Button busy={busy === 'note'} onClick={async () => { if (await run('brief_stage', { id: brief.id, stage: 'gm_note', note }, { key: 'note' })) setNoting(false); }}>Save note</Button>
        </div>
      )}
      <p className="mt-3 text-xs text-[#7A766C]">Directors and their AI assistants only see a brief once the treasurer approves it. Draft → management review → GM note → treasurer approval.</p>
      <ErrorLine error={error} />
    </div>
  );
}

type L = { id: string; account: string; statement: string; category: string | null; actual: number; budget: number | null; prior: number | null };
export function MappingTable({ lines, cats, canEdit, periodId }: { lines: L[]; cats: { key: string; label: string; kind: string }[]; canEdit: boolean; periodId: string }) {
  const { run, busy, error } = useAct();
  const [m, setM] = useState<Record<string, string>>({});
  const [show, setShow] = useState<'all' | 'pl' | 'bs'>('pl');
  const changed = Object.keys(m).length;
  const rows = lines.filter((l) => show === 'all' || l.statement === show);
  return (
    <div>
      <div className="mb-2 flex gap-1 text-xs">{(['pl', 'bs', 'all'] as const).map((k) => <button key={k} onClick={() => setShow(k)} className={`rounded-full px-3 py-1 font-semibold ${show === k ? 'bg-[#0B1B2B] text-white' : 'bg-[#F1EEE8]'}`}>{k === 'pl' ? 'Income statement' : k === 'bs' ? 'Balance sheet' : 'All'}</button>)}</div>
      <div className="max-h-[480px] overflow-auto rounded-lg border border-[#EFE9DE]">
        <table className="w-full text-sm">
          <thead className="sticky top-0 bg-[#FBF9F5] text-left text-xs uppercase tracking-wide text-[#7A766C]"><tr><th className="px-3 py-2">Account</th><th className="px-3 py-2">Category</th><th className="px-3 py-2 text-right">Actual</th><th className="px-3 py-2 text-right">Budget</th><th className="px-3 py-2 text-right">Prior year</th></tr></thead>
          <tbody>
            {rows.map((l) => (
              <tr key={l.id} className={`border-t border-[#F3EFE7] ${!l.category && !m[l.id] ? 'bg-[#FFFBF2]' : ''}`}>
                <td className="px-3 py-1.5">{l.account}</td>
                <td className="px-3 py-1.5">
                  {canEdit ? (
                    <select className="w-full rounded border border-[#E4DDD0] bg-white px-1.5 py-1 text-xs" value={m[l.id] ?? l.category ?? ''} onChange={(e) => setM({ ...m, [l.id]: e.target.value })}>
                      <option value="">— unmapped —</option>
                      {cats.filter((c) => (l.statement === 'bs') === c.kind.startsWith('bs_')).map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
                    </select>
                  ) : <span className="text-xs">{cats.find((c) => c.key === l.category)?.label ?? '—'}</span>}
                </td>
                <td className="px-3 py-1.5 text-right tabular-nums">{usd(l.actual)}</td>
                <td className="px-3 py-1.5 text-right tabular-nums text-[#7A766C]">{usd(l.budget)}</td>
                <td className="px-3 py-1.5 text-right tabular-nums text-[#7A766C]">{usd(l.prior)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {canEdit && changed > 0 && (
        <Button className="mt-3" busy={!!busy} onClick={async () => { if (await run('fin_map', { mappings: Object.entries(m).map(([id, category]) => ({ id, category })) }, { refresh: false })) { await run('brief_build', { period_id: periodId }); setM({}); } }}>Save {changed} mapping{changed === 1 ? '' : 's'} &amp; rebuild brief</Button>
      )}
      <ErrorLine error={error} />
    </div>
  );
}

export function FinImport() {
  const { run, busy, error } = useAct();
  const router = useRouter();
  const [f, setF] = useState({ label: '', period_start: '', period_end: '', statement: 'auto', source_note: '', csv: '' });
  return (
    <div className="space-y-3">
      <p className="text-sm text-[#5C5A55]">Export the income statement and balance sheet from QuickBooks, Jonas, Clubessential or Northstar as CSV (one file, or paste both). Columns Boardroom looks for: <b>Account</b>, <b>Actual</b>, and optionally <b>Budget</b> and <b>Prior Year</b>. Totals and subtotals are skipped.</p>
      <div className="grid gap-3 sm:grid-cols-4">
        <Field label="Period name"><input className={inputCls} value={f.label} onChange={(e) => setF({ ...f, label: e.target.value })} placeholder="Year to date, Dec 2026" /></Field>
        <Field label="From"><input type="date" className={inputCls} value={f.period_start} onChange={(e) => setF({ ...f, period_start: e.target.value })} /></Field>
        <Field label="To"><input type="date" className={inputCls} value={f.period_end} onChange={(e) => setF({ ...f, period_end: e.target.value })} /></Field>
        <Field label="Statement"><select className={inputCls} value={f.statement} onChange={(e) => setF({ ...f, statement: e.target.value })}><option value="auto">Detect (both)</option><option value="pl">Income statement</option><option value="bs">Balance sheet</option></select></Field>
      </div>
      <input type="file" accept=".csv,.txt" className="text-xs" onChange={async (e) => { const file = e.target.files?.[0]; if (file) setF({ ...f, csv: await file.text() }); }} />
      <textarea rows={4} className={`${inputCls} font-mono text-xs`} value={f.csv} onChange={(e) => setF({ ...f, csv: e.target.value })} placeholder={'Account,Actual,Budget,Prior Year\nMembership Dues,1450000,1460000,1390000\n…'} />
      <Button busy={!!busy} disabled={!f.csv || !f.label || !f.period_start || !f.period_end} onClick={async () => {
        const r = await run('fin_import', f, { refresh: false });
        if (r) { await run('brief_build', { period_id: r.period_id }, { refresh: false }); router.push(`?p=${r.period_id}`); router.refresh(); }
      }}>Import &amp; build the brief</Button>
      <ErrorLine error={error} />
    </div>
  );
}

'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { mappingConflict } from '@/lib/boardroom/usfrc';
import { Button, ErrorLine, Field, inputCls, usd, useAct } from './ui';

export function PeriodPicker({ periods, current }: { periods: { id: string; label: string }[]; current?: string }) {
  const router = useRouter();
  return <select value={current} onChange={(e) => router.push(`?p=${e.target.value}`)} aria-label="Period" className="min-h-[44px] rounded-lg border border-[#CFC6B5] bg-white px-3 py-2 text-base">{periods.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}</select>;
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
      <p className="mt-3 text-[13px] text-[#6B675F]">Directors and their AI assistants only see a brief once the treasurer approves it. Draft → management review → GM note → treasurer approval.</p>
      <ErrorLine error={error} />
    </div>
  );
}

type L = { id: string; account: string; statement: string; category: string | null; actual: number; budget: number | null; prior: number | null; source_ref?: string | null; source_text?: string | null; flags?: string[] | null };
export function MappingTable({ lines, cats, canEdit, briefStatus }: { lines: L[]; cats: { key: string; label: string; kind: string }[]; canEdit: boolean; periodId: string; briefStatus: string | null }) {
  const { run, busy, error } = useAct();
  const [m, setM] = useState<Record<string, string>>({});
  const [confirming, setConfirming] = useState(false);
  const [show, setShow] = useState<'all' | 'pl' | 'bs'>('pl');
  const catLabel = (k: string | null | undefined) => cats.find((c) => c.key === k)?.label ?? 'Unmapped';
  // Only real changes count: picking the same category again is not a change.
  const edits = lines.filter((l) => m[l.id] !== undefined && (m[l.id] || null) !== (l.category ?? null)).map((l) => ({ l, to: m[l.id] || null, conflict: mappingConflict(l.account, m[l.id] || null) }));
  const changed = edits.length;
  const conflicts = lines.filter((l) => mappingConflict(l.account, m[l.id] ?? l.category));
  const rows = lines.filter((l) => show === 'all' || l.statement === show);
  async function save() {
    if (await run('fin_map', { mappings: edits.map((x) => ({ id: x.l.id, category: x.to })), confirmed: true })) { setM({}); setConfirming(false); }
  }
  return (
    <div>
      {conflicts.length > 0 && (
        <div className="mb-3 rounded-lg border-l-4 border-[#8E3A28] bg-[#FBF1EE] px-4 py-3 text-sm">
          <p className="font-semibold">{conflicts.length} line{conflicts.length === 1 ? ' is' : 's are'} mapped to a different department than {conflicts.length === 1 ? 'its' : 'their'} name suggests.</p>
          <ul className="mt-1 text-[13px] text-[#55534E]">{conflicts.map((l) => <li key={l.id}><b>{l.account}</b> ({usd(l.actual)}): {mappingConflict(l.account, m[l.id] ?? l.category)}</li>)}</ul>
          <p className="mt-1 text-[13px] text-[#55534E]">Department results, the brief and Ask all use this mapping. Fix it below, or leave it if the line really belongs there.</p>
        </div>
      )}
      <div className="mb-3 flex flex-wrap gap-2 text-sm">{(['pl', 'bs', 'all'] as const).map((k) => <button key={k} onClick={() => setShow(k)} className={`min-h-[44px] rounded-full px-4 font-semibold ${show === k ? 'bg-[#0B1B2B] text-white' : 'bg-[#F1EEE8] text-[#0B1B2B]'}`}>{k === 'pl' ? 'Income statement' : k === 'bs' ? 'Balance sheet' : 'All'}</button>)}</div>
      <div className="max-h-[480px] overflow-auto rounded-lg border border-[#EFE9DE]">
        <table className="w-full text-sm">
          <thead className="sticky top-0 bg-[#FBF9F5] text-left text-[13px] text-[#6B675F]"><tr><th className="px-3 py-2">Account</th><th className="px-3 py-2">Category</th><th className="px-3 py-2 text-right">Actual</th><th className="px-3 py-2 text-right">Budget</th><th className="px-3 py-2 text-right">Prior year</th></tr></thead>
          <tbody>
            {rows.map((l) => (
              <tr key={l.id} className={`border-t border-[#F3EFE7] ${!l.category && !m[l.id] ? 'bg-[#FFFBF2]' : ''}`}>
                <td className="px-3 py-1.5">
                  {l.account}
                  {l.source_ref && <span className="block text-[13px] text-[#6B675F]" title={l.source_text ?? undefined}>{l.source_ref}</span>}
                  {l.flags?.map((x) => <span key={x} className="block text-[13px] text-[#8A5A00]">{x}</span>)}
                  {mappingConflict(l.account, m[l.id] ?? l.category) && <span className="block text-[13px] font-semibold text-[#8E3A28]">Check the department: {mappingConflict(l.account, m[l.id] ?? l.category)}</span>}
                </td>
                <td className="px-3 py-1.5">
                  {canEdit ? (
                    <select className="min-h-[40px] w-full rounded-lg border border-[#CFC6B5] bg-white px-2 py-1 text-sm" value={m[l.id] ?? l.category ?? ''} onChange={(e) => setM({ ...m, [l.id]: e.target.value })}>
                      <option value="">— unmapped —</option>
                      {cats.filter((c) => (l.statement === 'bs') === c.kind.startsWith('bs_')).map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
                    </select>
                  ) : <span className="text-[13px]">{cats.find((c) => c.key === l.category)?.label ?? '—'}</span>}
                </td>
                <td className="px-3 py-1.5 text-right tabular-nums">{usd(l.actual)}</td>
                <td className="px-3 py-1.5 text-right tabular-nums text-[#6B675F]">{usd(l.budget)}</td>
                <td className="px-3 py-1.5 text-right tabular-nums text-[#6B675F]">{usd(l.prior)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {canEdit && changed > 0 && !confirming && (
        <div className="mt-3 flex gap-2">
          <Button onClick={() => setConfirming(true)}>Review {changed} mapping change{changed === 1 ? '' : 's'}</Button>
          <Button kind="ghost" onClick={() => setM({})}>Undo</Button>
        </div>
      )}
      {canEdit && changed > 0 && confirming && (
        <div className="mt-3 rounded-lg border-l-4 border-[#C9962E] bg-[#FFFBF2] px-4 py-3 text-sm">
          <p className="font-semibold">Confirm {changed === 1 ? 'this change' : `these ${changed} changes`}</p>
          <ul className="mt-1 space-y-1">
            {edits.map((x) => (
              <li key={x.l.id}><b>{x.l.account}</b> ({usd(x.l.actual)}): {catLabel(x.l.category)} → {catLabel(x.to)}
                {x.conflict && <span className="block text-[13px] font-semibold text-[#8E3A28]">{x.conflict}</span>}
              </li>
            ))}
          </ul>
          <p className="mt-2 text-[#55534E]">
            {briefStatus && briefStatus !== 'draft'
              ? `The Treasurer’s Brief for this period is ${briefStatus === 'approved' ? 'approved' : 'in management review'}. Saving sends it back to draft and rebuilds it from the new mapping. Directors, the board packet and AI assistants stop seeing it until the treasurer approves it again.`
              : 'Saving rebuilds the draft Treasurer’s Brief from the new mapping.'}
          </p>
          <div className="mt-2 flex gap-2">
            <Button busy={!!busy} onClick={save}>{briefStatus === 'approved' ? 'Confirm, reopen and rebuild the brief' : 'Confirm and rebuild the brief'}</Button>
            <Button kind="ghost" onClick={() => setConfirming(false)}>Keep editing</Button>
          </div>
        </div>
      )}
      <ErrorLine error={error} />
    </div>
  );
}

export function FinImport() {
  const { run, busy, error } = useAct();
  const router = useRouter();
  const [f, setF] = useState({ label: '', period_start: '', period_end: '', statement: 'auto', source_note: '', csv: '' });
  const [month, setMonth] = useState('');
  const [reading, setReading] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [details, setDetails] = useState(false);
  const [dup, setDup] = useState<{ label: string; revision: number; status: string } | null>(null);
  // One month picker fills the period: "Through Nov 2026", fiscal-year-to-date is the treasurer's call in Details.
  function pickMonth(v: string) {
    setMonth(v);
    if (!/^\d{4}-\d{2}$/.test(v)) return;
    const [y, m] = v.split('-').map(Number);
    const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const name = new Date(Date.UTC(y, m - 1, 15)).toLocaleString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
    setF((x) => ({ ...x, label: name, period_start: `${v}-01`, period_end: `${v}-${String(last).padStart(2, '0')}` }));
  }
  async function doImport(revise: boolean) {
    const r = await run('fin_import', { ...f, revise }, { refresh: false });
    if (!r) return;
    if (r.duplicate) { setDup(r.duplicate); return; }
    setDup(null);
    await run('brief_build', { period_id: r.period_id }, { refresh: false });
    router.push(`?p=${r.period_id}`); router.refresh();
  }
  async function onFile(file: File) {
    setMsg(null);
    if (file.size > 4.4 * 1024 * 1024) { setMsg('That file is over 4 MB. Save a smaller PDF, or upload the Word or Excel version.'); return; }
    setReading(file.name);
    try {
      const fd = new FormData(); fd.append('file', file); fd.append('purpose', 'financials');
      const r = await fetch('/api/boardroom/extract', { method: 'POST', body: fd });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { setMsg(j.error ?? 'Couldn’t read that file.'); return; }
      setF((x) => ({ ...x, csv: j.text, source_note: file.name }));
      setMsg(j.note ?? `Read ${file.name}.`);
    } finally { setReading(null); }
  }
  return (
    <div className="space-y-3">
      <p className="text-sm text-[#55534E]">Upload the month’s statements the way your controller sends them: the <b>Excel</b> export from Jonas, Clubessential, Northstar or QuickBooks works best (every sheet is read). A <b>CSV</b> works too, and so does a <b>PDF</b> if it has a text layer (a scan can’t be read). Headings are skipped; each subtotal and total is checked against the lines above it, and every imported line keeps its sheet and row (or page and line) so you can trace it back.</p>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Which month?"><input type="month" className={inputCls} value={month} onChange={(e) => pickMonth(e.target.value)} /></Field>
        <label className="flex cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed border-[#D9D1C2] bg-[#FBF9F5] px-4 py-4 text-center hover:border-[#B08D57] sm:col-span-2">
          <span className="font-semibold">{reading ? `Reading ${reading}…` : f.csv ? `✓ ${f.source_note || 'Statement loaded'}` : 'Choose the statement file'}</span>
          <span className="text-[13px] text-[#6B675F]">Excel (.xlsx), CSV, or a PDF with a text layer</span>
          <input type="file" accept=".xlsx,.pdf,.csv,.txt" className="hidden" disabled={!!reading} onChange={(e) => { const x = e.target.files?.[0]; e.target.value = ''; if (x) onFile(x); }} />
        </label>
      </div>
      {msg && <p className="text-sm text-[#55534E]">{msg}</p>}
      <button type="button" onClick={() => setDetails((v) => !v)} className="min-h-[44px] text-left text-sm font-semibold text-[#7A5C2E] hover:underline">{details ? 'Hide details' : 'Details (optional): period name, dates, statement type, the raw lines'}</button>
      {details && (
        <>
          <div className="grid gap-3 sm:grid-cols-4">
            <Field label="Period name"><input className={inputCls} value={f.label} onChange={(e) => setF({ ...f, label: e.target.value })} placeholder="Year to date, Dec 2026" /></Field>
            <Field label="From"><input type="date" className={inputCls} value={f.period_start} onChange={(e) => setF({ ...f, period_start: e.target.value })} /></Field>
            <Field label="To"><input type="date" className={inputCls} value={f.period_end} onChange={(e) => setF({ ...f, period_end: e.target.value })} /></Field>
            <Field label="Statement"><select className={inputCls} value={f.statement} onChange={(e) => setF({ ...f, statement: e.target.value })}><option value="auto">Detect (both)</option><option value="pl">Income statement</option><option value="bs">Balance sheet</option></select></Field>
          </div>
          <textarea rows={6} className={`${inputCls} font-mono text-[13px]`} value={f.csv} onChange={(e) => setF({ ...f, csv: e.target.value })} placeholder={`Account,Actual,Budget,Prior Year${'\n'}Membership Dues,1450000,1460000,1390000${'\n'}…`} />
        </>
      )}
      {dup ? (
        <div className="rounded-lg border-l-4 border-[#C9962E] bg-[#FFFBF2] px-4 py-3 text-sm">
          <p className="font-semibold">Figures for {dup.label} were already imported{dup.status === 'approved' ? ' and approved' : ''} (revision {dup.revision}).</p>
          <p className="mt-1 text-[#55534E]">Importing again replaces them as revision {dup.revision + 1}. Boardroom keeps a record of which lines changed, and the brief goes back to draft: the treasurer has to approve it again before directors or their AI assistants see the new figures.</p>
          <div className="mt-2 flex gap-2">
            <Button busy={!!busy} onClick={() => doImport(true)}>Import as revision {dup.revision + 1}</Button>
            <Button kind="ghost" onClick={() => setDup(null)}>Cancel</Button>
          </div>
        </div>
      ) : (
        <Button busy={!!busy} disabled={!f.csv || !f.label || !f.period_start || !f.period_end || !!reading} onClick={() => doImport(false)}>Import &amp; build the treasurer’s brief</Button>
      )}
      <ErrorLine error={error} />
    </div>
  );
}

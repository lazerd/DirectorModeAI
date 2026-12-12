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

type L = { id: string; account: string; statement: string; category: string | null; actual: number; budget: number | null; prior: number | null; source_ref?: string | null; source_text?: string | null; flags?: string[] | null };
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
          <thead className="sticky top-0 bg-[#FBF9F5] text-left text-xs text-[#7A766C]"><tr><th className="px-3 py-2">Account</th><th className="px-3 py-2">Category</th><th className="px-3 py-2 text-right">Actual</th><th className="px-3 py-2 text-right">Budget</th><th className="px-3 py-2 text-right">Prior year</th></tr></thead>
          <tbody>
            {rows.map((l) => (
              <tr key={l.id} className={`border-t border-[#F3EFE7] ${!l.category && !m[l.id] ? 'bg-[#FFFBF2]' : ''}`}>
                <td className="px-3 py-1.5">
                  {l.account}
                  {l.source_ref && <span className="block text-[11px] text-[#8A857B]" title={l.source_text ?? undefined}>{l.source_ref}</span>}
                  {l.flags?.map((x) => <span key={x} className="block text-[11px] text-[#8A5A00]">{x}</span>)}
                </td>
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
      <p className="text-sm text-[#5C5A55]">Upload the month’s statements the way your controller sends them: the <b>Excel</b> export from Jonas, Clubessential, Northstar or QuickBooks works best (every sheet is read). A <b>CSV</b> works too, and so does a <b>PDF</b> if it has a text layer (a scan can’t be read). Headings are skipped; each subtotal and total is checked against the lines above it, and every imported line keeps its sheet and row (or page and line) so you can trace it back.</p>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Which month?"><input type="month" className={inputCls} value={month} onChange={(e) => pickMonth(e.target.value)} /></Field>
        <label className="flex cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed border-[#D9D1C2] bg-[#FBF9F5] px-4 py-4 text-center hover:border-[#B08D57] sm:col-span-2">
          <span className="font-semibold">{reading ? `Reading ${reading}…` : f.csv ? `✓ ${f.source_note || 'Statement loaded'}` : 'Choose the statement file'}</span>
          <span className="text-xs text-[#7A766C]">Excel (.xlsx), CSV, or a PDF with a text layer</span>
          <input type="file" accept=".xlsx,.pdf,.csv,.txt" className="hidden" disabled={!!reading} onChange={(e) => { const x = e.target.files?.[0]; e.target.value = ''; if (x) onFile(x); }} />
        </label>
      </div>
      {msg && <p className="text-sm text-[#5C5A55]">{msg}</p>}
      <button type="button" onClick={() => setDetails((v) => !v)} className="text-xs font-semibold text-[#7A5C2E]">{details ? 'Hide details' : 'Details (optional): period name, dates, statement type, the raw lines'}</button>
      {details && (
        <>
          <div className="grid gap-3 sm:grid-cols-4">
            <Field label="Period name"><input className={inputCls} value={f.label} onChange={(e) => setF({ ...f, label: e.target.value })} placeholder="Year to date, Dec 2026" /></Field>
            <Field label="From"><input type="date" className={inputCls} value={f.period_start} onChange={(e) => setF({ ...f, period_start: e.target.value })} /></Field>
            <Field label="To"><input type="date" className={inputCls} value={f.period_end} onChange={(e) => setF({ ...f, period_end: e.target.value })} /></Field>
            <Field label="Statement"><select className={inputCls} value={f.statement} onChange={(e) => setF({ ...f, statement: e.target.value })}><option value="auto">Detect (both)</option><option value="pl">Income statement</option><option value="bs">Balance sheet</option></select></Field>
          </div>
          <textarea rows={6} className={`${inputCls} font-mono text-xs`} value={f.csv} onChange={(e) => setF({ ...f, csv: e.target.value })} placeholder={`Account,Actual,Budget,Prior Year${'\n'}Membership Dues,1450000,1460000,1390000${'\n'}…`} />
        </>
      )}
      {dup ? (
        <div className="rounded-lg border-l-4 border-[#C9962E] bg-[#FFFBF2] px-4 py-3 text-sm">
          <p className="font-semibold">Figures for {dup.label} were already imported{dup.status === 'approved' ? ' and approved' : ''} (revision {dup.revision}).</p>
          <p className="mt-1 text-[#5C5A55]">Importing again replaces them as revision {dup.revision + 1}. Boardroom keeps a record of which lines changed, and the brief goes back to draft: the treasurer has to approve it again before directors or their AI assistants see the new figures.</p>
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

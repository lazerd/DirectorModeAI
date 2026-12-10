'use client';

import { useState } from 'react';
import { Button, ErrorLine, Field, inputCls, usd, useAct } from './ui';

const d = (c: number | null | undefined) => (c == null ? '' : String(c / 100));

export function ScenarioTool() {
  const { run, busy, error } = useAct();
  const [f, setF] = useState({ quote: '121200', months: '12' });
  const [r, setR] = useState<any>(null);
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-3">
        <Field label="Project quote ($)"><input className={inputCls} value={f.quote} onChange={(e) => setF({ ...f, quote: e.target.value })} /></Field>
        <Field label="Collect over (months)"><input className={inputCls} value={f.months} onChange={(e) => setF({ ...f, months: e.target.value })} /></Field>
      </div>
      <Button busy={!!busy} onClick={async () => setR(await run('scenario', f, { refresh: false }))}>Run the numbers</Button>
      {r && (
        <div className="space-y-1.5 rounded-lg bg-[#FBF9F5] p-4 text-sm">
          <Row k="Reserve cash after commitments" v={usd(r.cashAfterCommitments)} />
          <Row k="After paying for this project" v={usd(r.cashAfterProject)} red={r.cashAfterProject < 0} />
          <Row k="Short of the reserve floor by" v={usd(r.gap)} red={r.gap > 0} />
          {r.gap > 0 && r.oneTimePerUnit != null && (
            <div className="mt-2 rounded-md bg-white p-3 ring-1 ring-[#EFE9DE]">
              <p className="text-xs font-semibold uppercase tracking-wide text-[#7A5C2E]">To close the gap with a member assessment</p>
              <p className="mt-1"><b>{usd(r.oneTimePerUnit)}</b> per membership once, or <b>{usd(r.monthlyPerUnit)}</b> a month for {f.months} months.</p>
              <p className="mt-1 text-xs text-[#8A5A00]">Check the bylaws first: assessments usually need a member vote. Ask the Club: “Can the board levy an assessment?”</p>
            </div>
          )}
          {r.requiredAnnualContribution != null && <Row k="Annual contribution to never dip below the floor (30 yrs)" v={usd(r.requiredAnnualContribution)} />}
          {r.notes?.map((n: string, i: number) => <p key={i} className="pt-1 text-[11px] text-[#7A766C]">{n}</p>)}
        </div>
      )}
      <ErrorLine error={error} />
    </div>
  );
}
const Row = ({ k, v, red }: { k: string; v: string; red?: boolean }) => <div className="flex justify-between gap-3"><span className="text-[#5C5A55]">{k}</span><span className={`font-semibold tabular-nums ${red ? 'text-[#A24936]' : ''}`}>{v}</span></div>;

export function ReserveSettingsForm({ s }: { s: any }) {
  const { run, busy, error } = useAct();
  const [f, setF] = useState({ reserve: d(s?.reserve_cents), committed: d(s?.committed_cents), contribution: d(s?.annual_contribution_cents), floor: d(s?.floor_cents), inflation_pct: String(s?.inflation_pct ?? 3), interest_pct: String(s?.interest_pct ?? 1), member_units: String(s?.member_units ?? '') });
  const fields: [keyof typeof f, string][] = [['reserve', 'Reserve cash ($)'], ['committed', 'Already committed ($)'], ['contribution', 'Annual contribution ($)'], ['floor', 'Minimum balance / floor ($)'], ['inflation_pct', 'Construction inflation (%)'], ['interest_pct', 'Interest earned (%)'], ['member_units', 'Membership units']];
  return (
    <div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{fields.map(([k, l]) => <Field key={k} label={l}><input className={inputCls} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} /></Field>)}</div>
      <Button className="mt-3" busy={!!busy} onClick={() => run('reserve_settings', f)}>Save &amp; re-project</Button>
      <ErrorLine error={error} />
    </div>
  );
}

export function ComponentEditor({ c }: { c: any | null }) {
  const { run, busy, error } = useAct();
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ name: c?.name ?? '', category: c?.category ?? 'facility', install_year: String(c?.install_year ?? new Date().getFullYear()), useful_life: String(c?.useful_life ?? 15), remaining_life_override: c?.remaining_life_override == null ? '' : String(c.remaining_life_override), cost: d(c?.cost_cents), condition: c?.condition ?? 'fair', cost_source: c?.cost_source ?? '', notes: c?.notes ?? '' });
  if (!open) return <button onClick={() => setOpen(true)} className="text-xs font-semibold text-[#7A5C2E]">{c ? 'Edit' : '+ Add component'}</button>;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4" onClick={() => setOpen(false)}>
      <div className="w-full max-w-lg rounded-xl bg-white p-5 text-left shadow-xl" onClick={(e) => e.stopPropagation()}>
        <p className="mb-3 font-br-serif text-lg font-semibold">{c ? 'Edit component' : 'Add a component'}</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2"><Field label="Name"><input className={inputCls} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field></div>
          <Field label="Area"><select className={inputCls} value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>{['tennis', 'aquatics', 'clubhouse', 'grounds', 'golf', 'marina', 'facility'].map((x) => <option key={x}>{x}</option>)}</select></Field>
          <Field label="Condition"><select className={inputCls} value={f.condition} onChange={(e) => setF({ ...f, condition: e.target.value })}>{['good', 'fair', 'poor', 'critical'].map((x) => <option key={x}>{x}</option>)}</select></Field>
          <Field label="Year installed"><input className={inputCls} value={f.install_year} onChange={(e) => setF({ ...f, install_year: e.target.value })} /></Field>
          <Field label="Useful life (years)"><input className={inputCls} value={f.useful_life} onChange={(e) => setF({ ...f, useful_life: e.target.value })} /></Field>
          <Field label="Years left (override)" hint="From an inspection; blank uses install + life"><input className={inputCls} value={f.remaining_life_override} onChange={(e) => setF({ ...f, remaining_life_override: e.target.value })} /></Field>
          <Field label="Replacement cost today ($)"><input className={inputCls} value={f.cost} onChange={(e) => setF({ ...f, cost: e.target.value })} /></Field>
          <div className="sm:col-span-2"><Field label="Cost source"><input className={inputCls} value={f.cost_source} onChange={(e) => setF({ ...f, cost_source: e.target.value })} placeholder="Contractor quote, 2026 reserve study…" /></Field></div>
        </div>
        <div className="mt-4 flex justify-between">
          <div className="flex gap-2"><Button busy={busy === 'component_save'} onClick={async () => { if (await run('component_save', { id: c?.id, ...f })) setOpen(false); }}>Save</Button><Button kind="ghost" onClick={() => setOpen(false)}>Cancel</Button></div>
          {c && <Button kind="danger" busy={busy === 'del'} onClick={async () => { if (await run('component_save', { id: c.id, delete: true }, { key: 'del' })) setOpen(false); }}>Remove</Button>}
        </div>
        <ErrorLine error={error} />
      </div>
    </div>
  );
}

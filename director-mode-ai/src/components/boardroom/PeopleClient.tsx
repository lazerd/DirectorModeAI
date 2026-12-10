'use client';

import { useState } from 'react';
import { Button, ErrorLine, Field, inputCls, useAct } from './ui';

export function PersonAdd() {
  const { run, busy, error } = useAct();
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ name: '', email: '', role: 'director', committee: '', term_start: '', term_end: '' });
  if (!open) return <Button onClick={() => setOpen(true)}>+ Add a person</Button>;
  return (
    <div className="w-full rounded-xl border border-[#E4DDD0] bg-white p-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Name"><input className={inputCls} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        <Field label="Email" hint="They sign in with this email"><input className={inputCls} value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
        <Field label="Role"><select className={inputCls} value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })}>{[['president', 'President'], ['vice_president', 'Vice President'], ['secretary', 'Secretary'], ['treasurer', 'Treasurer'], ['director', 'Director'], ['gm', 'General Manager (non-voting)'], ['committee_member', 'Committee member'], ['guest', 'Guest / counsel (read-only)']].map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
        {f.role === 'committee_member' && <Field label="Committee"><input className={inputCls} value={f.committee} onChange={(e) => setF({ ...f, committee: e.target.value })} /></Field>}
        <Field label="Term starts"><input type="date" className={inputCls} value={f.term_start} onChange={(e) => setF({ ...f, term_start: e.target.value })} /></Field>
        <Field label="Term ends"><input type="date" className={inputCls} value={f.term_end} onChange={(e) => setF({ ...f, term_end: e.target.value })} /></Field>
      </div>
      <div className="mt-3 flex gap-2"><Button busy={!!busy} disabled={!f.name || !f.email} onClick={async () => { if (await run('person_save', f)) setOpen(false); }}>Add</Button><Button kind="ghost" onClick={() => setOpen(false)}>Cancel</Button></div>
      <ErrorLine error={error} />
    </div>
  );
}

export function RoleEnd({ id }: { id: string }) {
  const { run, busy } = useAct();
  const [sure, setSure] = useState(false);
  if (!sure) return <button onClick={() => setSure(true)} className="text-[11px] text-[#7A766C] hover:text-[#8E3A28]">end</button>;
  return <button disabled={!!busy} onClick={() => run('role_end', { id })} className="text-[11px] font-semibold text-[#8E3A28]">confirm end term</button>;
}

export function OnboardingBrief() {
  const { run, busy, error } = useAct();
  const [r, setR] = useState<any>(null);
  return (
    <div>
      <p className="text-sm text-[#5C5A55]">A first-week briefing built from your governing rules, the decisions in force, open assignments, the latest Treasurer’s Brief and the calendar. Useful for every new director, and a good refresher.</p>
      <Button className="mt-3" kind="brass" busy={!!busy} onClick={async () => setR(await run('gen_onboarding', {}, { refresh: false }))}>Write my brief</Button>
      {r && (
        <div className="mt-4 space-y-4 text-sm">
          {r.text && <div className="whitespace-pre-wrap leading-relaxed">{r.text}</div>}
        </div>
      )}
      <ErrorLine error={error} />
    </div>
  );
}

export function CommitteeTool() {
  const { run, busy, error } = useAct();
  const [f, setF] = useState({ committee: 'Facilities Committee', notes: '' });
  const [r, setR] = useState<any>(null);
  return (
    <div className="space-y-3">
      <p className="text-sm text-[#5C5A55]">Turn a committee’s working notes into a one-page recommendation the board can act on: the ask, options considered, costs, risks, and a draft motion.</p>
      <Field label="Committee"><input className={inputCls} value={f.committee} onChange={(e) => setF({ ...f, committee: e.target.value })} /></Field>
      <Field label="Notes"><textarea rows={4} className={inputCls} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} placeholder="Three bids for court resurfacing: $121,200, $128,500, $109,900 (no warranty)…" /></Field>
      <Button kind="brass" busy={!!busy} disabled={f.notes.length < 20} onClick={async () => setR(await run('gen_committee', f, { refresh: false }))}>Draft the recommendation</Button>
      {r && (
        <div className="space-y-2 rounded-lg bg-[#FBF9F5] p-4 text-sm">
          {r.problem && <p><b>The question:</b> {r.problem}</p>}
          {r.options?.length > 0 && <div><b>Options considered</b><ul className="list-disc pl-5">{r.options.map((o: any, i: number) => <li key={i}>{typeof o === 'string' ? o : <><b>{o.name}</b>{o.cost ? ` (${o.cost})` : ''}{o.pros ? `. For: ${o.pros}` : ''}{o.cons ? `. Against: ${o.cons}` : ''}</>}</li>)}</ul></div>}
          {r.recommendation && <p><b>Recommendation:</b> {r.recommendation}{r.cost ? ` Cost: ${r.cost}.` : ''}</p>}
          {r.authority && <p><b>Who approves:</b> {r.authority}</p>}
          {r.decision_requested && <p className="font-br-serif italic">Draft motion: “{r.decision_requested}”</p>}
          {r.missing?.length > 0 && <div className="text-[#8A5A00]"><b>The board will ask for</b><ul className="list-disc pl-5">{r.missing.map((x: string, i: number) => <li key={i}>{x}</li>)}</ul></div>}
        </div>
      )}
      <ErrorLine error={error} />
    </div>
  );
}

export function PollCreate() {
  const { run, busy, error } = useAct();
  const [f, setF] = useState({ question: '', options: 'Yes, explore it\nNot now\nNeed more information' });
  const [ok, setOk] = useState(false);
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <Field label="Question"><input className={inputCls} value={f.question} onChange={(e) => setF({ ...f, question: e.target.value })} placeholder="Should we study converting a court to pickleball?" /></Field>
      <Field label="Options (one per line)"><textarea rows={3} className={inputCls} value={f.options} onChange={(e) => setF({ ...f, options: e.target.value })} /></Field>
      <div className="sm:col-span-2">
        <Button busy={!!busy} disabled={!f.question} onClick={async () => { if (await run('poll_create', { question: f.question, options: f.options.split('\n').map((x) => x.trim()).filter(Boolean), anonymous: true })) { setOk(true); setF({ ...f, question: '' }); } }}>Ask the board</Button>
        {ok && <span className="ml-2 text-xs text-[#2F5D45]">Posted to every director’s home page.</span>}
        <p className="mt-2 text-xs text-[#7A766C]">Anonymous and non-binding. Formal decisions are motions.</p>
      </div>
      <ErrorLine error={error} />
    </div>
  );
}

'use client';

import { useState } from 'react';
import { Button, ErrorLine, Field, inputCls, useAct } from './ui';
import { AREAS, STATUS } from '@/lib/boardroom/objectives';

export type Obj = { id?: string; title: string; area: string | null; measure: string | null; owner_id: string | null; committee: string | null; status: string; pct: number; target_date: string | null; update_note: string | null };

function Editor({ o, people, canRemove, onDone }: { o: Obj | null; people: { id: string; name: string }[]; canRemove: boolean; onDone: () => void }) {
  const { run, busy, error } = useAct();
  const [f, setF] = useState({ title: o?.title ?? '', area: o?.area ?? 'Membership', measure: o?.measure ?? '', owner_id: o?.owner_id ?? '', committee: o?.committee ?? '', status: o?.status ?? 'on_track', pct: String(o?.pct ?? 0), target_date: o?.target_date ?? '', update_note: o?.update_note ?? '' });
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4" onClick={onDone}>
      <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-xl bg-white p-5 shadow-xl" onClick={(e) => e.stopPropagation()}>
        <p className="mb-3 font-br-serif text-lg font-semibold">{o ? 'Update objective' : 'New objective'}</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2"><Field label="Objective"><input className={inputCls} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="Reach 600 full golf members" /></Field></div>
          <div className="sm:col-span-2"><Field label="How we'll know it's done"><input className={inputCls} value={f.measure} onChange={(e) => setF({ ...f, measure: e.target.value })} placeholder="Full golf roster at 600 with a waitlist" /></Field></div>
          <Field label="Area"><select className={inputCls} value={f.area} onChange={(e) => setF({ ...f, area: e.target.value })}>{AREAS.map((a) => <option key={a}>{a}</option>)}</select></Field>
          <Field label="Target date"><input type="date" className={inputCls} value={f.target_date} onChange={(e) => setF({ ...f, target_date: e.target.value })} /></Field>
          <Field label="Owner"><select className={inputCls} value={f.owner_id} onChange={(e) => setF({ ...f, owner_id: e.target.value })}><option value="">Unassigned</option>{people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>
          <Field label="Committee (optional)"><input className={inputCls} value={f.committee} onChange={(e) => setF({ ...f, committee: e.target.value })} placeholder="Membership" /></Field>
          <Field label="Status"><select className={inputCls} value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })}>{Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select></Field>
          <Field label={`Progress: ${f.status === 'done' ? 100 : f.pct}%`}><input type="range" min={0} max={100} step={5} value={f.status === 'done' ? 100 : f.pct} disabled={f.status === 'done'} onChange={(e) => setF({ ...f, pct: e.target.value })} className="w-full accent-[#B08D57]" /></Field>
          <div className="sm:col-span-2"><Field label="Latest update"><textarea rows={2} className={inputCls} value={f.update_note} onChange={(e) => setF({ ...f, update_note: e.target.value })} placeholder="Where it stands, in a sentence or two" /></Field></div>
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          <Button busy={busy === 'objective_save'} disabled={!f.title} onClick={async () => { if (await run('objective_save', { id: o?.id, ...f })) onDone(); }}>Save</Button>
          <Button kind="ghost" onClick={onDone}>Cancel</Button>
          {o?.id && canRemove && <Button kind="danger" className="ml-auto" busy={busy === 'rm'} onClick={async () => { if (window.confirm('Remove this objective?') && await run('objective_save', { id: o.id, title: o.title, remove: true }, { key: 'rm' })) onDone(); }}>Remove</Button>}
        </div>
        <ErrorLine error={error} />
      </div>
    </div>
  );
}

export function ObjectiveAdd({ people }: { people: { id: string; name: string }[] }) {
  const [open, setOpen] = useState(false);
  return <><Button onClick={() => setOpen(true)}>+ New objective</Button>{open && <Editor o={null} people={people} canRemove={false} onDone={() => setOpen(false)} />}</>;
}

export function ObjectiveUpdate({ o, people, canRemove }: { o: Obj; people: { id: string; name: string }[]; canRemove: boolean }) {
  const [open, setOpen] = useState(false);
  return <><button onClick={() => setOpen(true)} className="inline-flex min-h-[44px] items-center text-sm font-semibold text-[#7A5C2E] hover:underline">Update</button>{open && <Editor o={o} people={people} canRemove={canRemove} onDone={() => setOpen(false)} />}</>;
}

'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { Button, ErrorLine, Field, inputCls, useAct } from './ui';

type A = { id?: string; title: string; owner_id: string | null; due_date: string | null; status: string; notes: string | null; budget: number | null; spent: number | null };

function Editor({ a, people, onDone, extra }: { a: A | null; people: { id: string; name: string }[]; onDone: () => void; extra?: ReactNode }) {
  const { run, busy, error } = useAct();
  const [f, setF] = useState({ title: a?.title ?? '', owner_id: a?.owner_id ?? '', due_date: a?.due_date ?? '', status: a?.status ?? 'open', notes: a?.notes ?? '', budget: a?.budget != null ? String(a.budget / 100) : '', spent: a?.spent != null ? String(a.spent / 100) : '' });
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4" onClick={onDone}>
      <div className="w-full max-w-lg rounded-xl bg-white p-5 shadow-xl" onClick={(e) => e.stopPropagation()}>
        <p className="mb-3 font-br-serif text-lg font-semibold">{a ? 'Update assignment' : 'New assignment'}</p>
        {extra && <div className="mb-4 rounded-lg border border-[#E3D2B0] bg-[#FBF7EE] p-3 text-sm"><p className="font-semibold">Finish it by attaching the paper</p>{extra}</div>}
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2"><Field label="What"><input className={inputCls} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field></div>
          <Field label="Owner"><select className={inputCls} value={f.owner_id} onChange={(e) => setF({ ...f, owner_id: e.target.value })}><option value="">Unassigned</option>{people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>
          <Field label="Due"><input type="date" className={inputCls} value={f.due_date} onChange={(e) => setF({ ...f, due_date: e.target.value })} /></Field>
          <Field label="Status"><select className={inputCls} value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })}><option value="open">Open</option><option value="blocked">Blocked</option><option value="completed">Completed</option></select></Field>
          <Field label="Budget ($)"><input className={inputCls} value={f.budget} onChange={(e) => setF({ ...f, budget: e.target.value })} /></Field>
          <Field label="Spent so far ($)"><input className={inputCls} value={f.spent} onChange={(e) => setF({ ...f, spent: e.target.value })} /></Field>
          <div className="sm:col-span-2"><Field label="Update / notes"><textarea rows={2} className={inputCls} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field></div>
        </div>
        <div className="mt-4 flex gap-2"><Button busy={!!busy} disabled={!f.title} onClick={async () => { if (await run('action_save', { id: a?.id, ...f })) onDone(); }}>Save</Button><Button kind="ghost" onClick={onDone}>Cancel</Button></div>
        <ErrorLine error={error} />
      </div>
    </div>
  );
}

export function ActionEditor({ people }: { people: { id: string; name: string }[] }) {
  const [open, setOpen] = useState(false);
  return <>{<Button onClick={() => setOpen(true)}>+ New assignment</Button>}{open && <Editor a={null} people={people} onDone={() => setOpen(false)} />}</>;
}

export function ActionStatus({ a, people, extra }: { a: A; people: { id: string; name: string }[]; extra?: ReactNode }) {
  const [open, setOpen] = useState(false);
  return <><button onClick={() => setOpen(true)} className="text-xs font-semibold text-[#7A5C2E]">Update</button>{open && <Editor a={a} people={people} onDone={() => setOpen(false)} extra={extra} />}</>;
}

/** Opened from a link to one assignment (?item=<id>): bring that row into view. The row itself is highlighted on the server. */
export function ScrollToItem({ id }: { id: string }) {
  useEffect(() => {
    const el = document.getElementById(`a-${id}`);
    if (el) el.scrollIntoView({ block: 'center' });
  }, [id]);
  return null;
}

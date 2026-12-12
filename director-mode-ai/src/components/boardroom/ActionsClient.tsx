'use client';

import { useEffect, useState, type MouseEvent, type ReactNode } from 'react';
import { Badge, Button, ErrorLine, Field, btnCls, inputCls, useAct } from './ui';

type A = { id?: string; title: string; owner_id: string | null; owner_name?: string | null; due_date: string | null; status: string; notes: string | null; budget: number | null; spent: number | null };
type P = { id: string; name: string };

function Editor({ a, people, onDone, extra }: { a: A | null; people: P[]; onDone: () => void; extra?: ReactNode }) {
  const { run, busy, error } = useAct();
  const [f, setF] = useState({ title: a?.title ?? '', owner_id: a?.owner_id ?? '', due_date: a?.due_date ?? '', status: a?.status ?? 'open', notes: a?.notes ?? '', budget: a?.budget != null ? String(a.budget / 100) : '', spent: a?.spent != null ? String(a.spent / 100) : '' });
  // The picker lists people serving now. An assignment still owned by someone whose term ended keeps that owner
  // as an option (marked), so saving an update never silently unassigns it.
  const keep = a?.owner_id && !people.some((p) => p.id === a.owner_id) ? [{ id: a.owner_id, name: `${a.owner_name ?? 'Former owner'} (term ended)` }] : [];
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4" onClick={(e) => { e.stopPropagation(); onDone(); }}>
      <div role="dialog" aria-modal="true" aria-label={a ? 'Update assignment' : 'New assignment'} className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-xl bg-white p-6 shadow-xl" onClick={(e) => e.stopPropagation()}>
        <p className="mb-4 font-br-serif text-xl font-semibold text-[#0B1B2B]">{a ? 'Update assignment' : 'New assignment'}</p>
        {extra && <div className="mb-4 rounded-lg border border-[#E3D2B0] bg-[#FBF7EE] p-3 text-sm"><p className="font-semibold">Finish it by attaching the paper</p>{extra}</div>}
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2"><Field label="Assignment"><input className={inputCls} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field></div>
          <Field label="Owner"><select className={inputCls} value={f.owner_id} onChange={(e) => setF({ ...f, owner_id: e.target.value })}><option value="">Unassigned</option>{[...people, ...keep].map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>
          <Field label="Due"><input type="date" className={inputCls} value={f.due_date} onChange={(e) => setF({ ...f, due_date: e.target.value })} /></Field>
          <Field label="Status"><select className={inputCls} value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })}><option value="open">Open</option><option value="blocked">Blocked</option><option value="completed">Completed</option></select></Field>
          <Field label="Budget ($)"><input className={inputCls} value={f.budget} onChange={(e) => setF({ ...f, budget: e.target.value })} inputMode="decimal" /></Field>
          <Field label="Spent so far ($)"><input className={inputCls} value={f.spent} onChange={(e) => setF({ ...f, spent: e.target.value })} inputMode="decimal" /></Field>
          <div className="sm:col-span-2"><Field label="Update / notes"><textarea rows={2} className={inputCls} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field></div>
        </div>
        <div className="mt-5 flex gap-2"><Button busy={!!busy} disabled={!f.title} onClick={async () => { if (await run('action_save', { id: a?.id, ...f })) onDone(); }}>Save</Button><Button kind="ghost" onClick={onDone}>Cancel</Button></div>
        <ErrorLine error={error} />
      </div>
    </div>
  );
}

export function ActionEditor({ people }: { people: P[] }) {
  const [open, setOpen] = useState(false);
  return <><Button onClick={() => setOpen(true)}>New assignment</Button>{open && <Editor a={null} people={people} onDone={() => setOpen(false)} />}</>;
}

export function ActionStatus({ a, people, extra, label = 'Update' }: { a: A; people: P[]; extra?: ReactNode; label?: string }) {
  const [open, setOpen] = useState(false);
  return <><button type="button" onClick={() => setOpen(true)} className={actionBtn}>{label}</button>{open && <Editor a={a} people={people} onDone={() => setOpen(false)} extra={extra} />}</>;
}

/** Opened from a link to one assignment (?item=<id>): bring that row into view. The row itself is highlighted and opened. */
export function ScrollToItem({ id }: { id: string }) {
  useEffect(() => {
    const el = document.getElementById(`a-${id}`);
    if (el) el.scrollIntoView({ block: 'center' });
  }, [id]);
  return null;
}

/* ---------------- the assignments table ---------------- */

const actionBtn = btnCls('secondary', 'min-w-[5.5rem]');

export type FilterKey = 'mine' | 'open' | 'overdue' | 'blocking' | 'completed';
const FILTERS: { key: FilterKey; label: string }[] = [
  { key: 'mine', label: 'My assignments' },
  { key: 'open', label: 'All open' },
  { key: 'overdue', label: 'Overdue' },
  { key: 'blocking', label: 'Blocking decisions' },
  { key: 'completed', label: 'Completed' },
];

export type AssignmentRow = {
  id: string;
  title: string;
  owner: string;
  due: string;
  /** A key from the kit's status map: completed, overdue, required, blocked, open. */
  status: string;
  in: Record<FilterKey, boolean>;
  /** What the action cell does: open the attach controls in the row, open the update form, or just show details. */
  action: 'attach' | 'update' | 'view';
  /** The Update button + form (client component rendered on the server), when this person may update it. */
  update?: ReactNode;
  /** The expanded panel: explanation, originating decision or motion, attachments, history. */
  detail: ReactNode;
};

export function AssignmentsTable({ rows, focus, initial }: { rows: AssignmentRow[]; focus: string | null; initial: FilterKey }) {
  const [filter, setFilter] = useState<FilterKey>(initial);
  const [openId, setOpenId] = useState<string | null>(focus);
  const shown = rows.filter((r) => r.in[filter]);
  const count = (k: FilterKey) => rows.filter((r) => r.in[k]).length;
  const toggle = (id: string) => setOpenId((cur) => (cur === id ? null : id));
  // Clicking anywhere on the row opens it, except on its own controls (links, buttons, form fields).
  const rowClick = (id: string) => (e: MouseEvent) => {
    if ((e.target as HTMLElement).closest('a, button, input, select, textarea, label, [role="dialog"]')) return;
    toggle(id);
  };
  const empty: Record<FilterKey, string> = {
    mine: 'Nothing is assigned to you right now.', open: 'Nothing is open.', overdue: 'Nothing is overdue.',
    blocking: 'No decision is waiting on an assignment.', completed: 'Nothing completed yet.',
  };

  return (
    <div>
      {/* Phone: one dropdown, so no chip is cut off at the screen edge. Tablet and up: the chips, wrapping if needed. */}
      <div className="mb-4 flex items-center gap-2 md:hidden">
        <label htmlFor="assign-filter" className="text-sm font-semibold text-[#55534E]">Show</label>
        <select id="assign-filter" value={filter} onChange={(e) => setFilter(e.target.value as FilterKey)}
          className="min-h-[44px] min-w-0 flex-1 rounded-lg border border-[#CFC6B5] bg-white px-3 text-base font-semibold text-[#0B1B2B] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#B08D57]">
          {FILTERS.map((f) => <option key={f.key} value={f.key}>{f.label} ({count(f.key)})</option>)}
        </select>
        {filter !== 'overdue' && count('overdue') > 0 && (
          <button type="button" onClick={() => setFilter('overdue')} className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-lg bg-[#F8E6E1] px-3 text-sm font-semibold text-[#8E3A28]">
            Overdue <span className="tabular-nums">{count('overdue')}</span>
          </button>
        )}
      </div>
      <div role="tablist" aria-label="Show assignments" className="mb-4 hidden flex-wrap gap-1 md:flex">
        {FILTERS.map((f) => {
          const on = f.key === filter;
          return (
            <button key={f.key} type="button" role="tab" aria-selected={on} onClick={() => setFilter(f.key)}
              className={`inline-flex min-h-[44px] shrink-0 items-center gap-2 rounded-lg px-3.5 text-sm font-semibold ${on ? 'bg-[#0B1B2B] text-white' : 'text-[#3F3D39] hover:bg-[#F3EFE7]'}`}>
              {f.label}
              <span className={`rounded-full px-2 py-0.5 text-[13px] tabular-nums ${on ? 'bg-white/15 text-white' : f.key === 'overdue' && count(f.key) ? 'bg-[#F8E6E1] text-[#8E3A28]' : 'bg-[#F1EEE8] text-[#5C5A55]'}`}>{count(f.key)}</span>
            </button>
          );
        })}
      </div>

      <div className="overflow-hidden rounded-xl border border-[#E4DDD0] bg-white">
        <div aria-hidden className="hidden grid-cols-[minmax(0,1fr)_10rem_6.5rem_8.5rem_7rem] gap-x-4 border-b border-[#EFE9DE] bg-[#FBF9F5] px-6 py-3 text-[13px] font-semibold text-[#6B675F] md:grid">
          <span>Assignment</span><span>Owner</span><span>Due</span><span>Status</span><span className="text-right">Action</span>
        </div>
        {shown.length === 0 ? <p className="px-6 py-10 text-center text-[15px] text-[#6B675F]">{empty[filter]}</p> : (
          <ul className="divide-y divide-[#EFE9DE]">
            {shown.map((r) => {
              const open = openId === r.id;
              const on = focus === r.id;
              return (
                <li key={r.id} id={`a-${r.id}`} aria-current={on ? 'true' : undefined} className={`scroll-mt-24 ${on ? 'bg-[#FBF6EC] shadow-[inset_3px_0_0_#B08D57]' : open ? 'bg-[#FDFCF9]' : ''}`}>
                  <div onClick={rowClick(r.id)} className="grid cursor-pointer grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-1 px-4 py-4 hover:bg-[#FBF9F5] md:grid-cols-[minmax(0,1fr)_10rem_6.5rem_8.5rem_7rem] md:items-center md:px-6">
                    <button type="button" aria-expanded={open} aria-controls={`a-${r.id}-detail`} onClick={() => toggle(r.id)}
                      className="col-start-1 row-start-1 flex min-w-0 items-start gap-2 text-left text-[16px] font-semibold leading-snug text-[#0B1B2B]">
                      <span aria-hidden className={`mt-[3px] inline-block shrink-0 text-[#6B675F] transition-transform ${open ? 'rotate-90' : ''}`}>›</span>
                      <span>{r.title}</span>
                    </button>
                    <span className="col-start-1 row-start-2 pl-5 text-[14px] text-[#3F3D39] md:col-start-2 md:row-start-1 md:pl-0"><span className="text-[#6B675F] md:hidden">Owner: </span>{r.owner}</span>
                    <span className="col-start-1 row-start-3 pl-5 text-[14px] tabular-nums text-[#3F3D39] md:col-start-3 md:row-start-1 md:pl-0"><span className="text-[#6B675F] md:hidden">Due: </span>{r.due}</span>
                    <span className="col-start-2 row-start-1 justify-self-end md:col-start-4 md:justify-self-start"><Badge status={r.status} /></span>
                    <span className="col-start-2 row-span-2 row-start-2 self-end justify-self-end md:col-start-5 md:row-span-1 md:row-start-1 md:self-center">
                      {r.action === 'attach' ? <button type="button" className={actionBtn} onClick={() => setOpenId(r.id)} aria-controls={`a-${r.id}-detail`}>Attach</button>
                        : r.action === 'update' && r.update ? r.update
                        : <button type="button" className={actionBtn} onClick={() => toggle(r.id)} aria-expanded={open}>{open ? 'Collapse' : 'View'}</button>}
                    </span>
                  </div>
                  <div id={`a-${r.id}-detail`} hidden={!open} className="border-t border-[#EFE9DE] px-4 pb-6 pt-4 md:px-6 md:pl-[2.75rem]">
                    {r.detail}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}

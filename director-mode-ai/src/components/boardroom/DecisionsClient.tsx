'use client';

import { useState } from 'react';
import { Button, ErrorLine, Field, fmtDate, inputCls, useAct } from './ui';

export function PendingDecision({ d }: { d: any }) {
  const { run, busy, error } = useAct();
  return (
    <li className="rounded-lg border border-[#F1DDB0] bg-[#FFFBF2] p-3">
      <p className="text-base font-semibold">{d.title}</p>
      <p className="text-[13px] text-[#6B675F]">{fmtDate(d.decided_on)}, {d.status}</p>
      <p className="mt-1 text-[15px]">{d.resolution}</p>
      {d.source_excerpt && <p className="mt-1 font-br-serif text-sm italic text-[#5C5A55]">From the minutes: “{d.source_excerpt}”</p>}
      <div className="mt-2 flex gap-2">
        <Button busy={busy === 'approve'} onClick={() => run('decision_review', { id: d.id }, { key: 'approve' })}>Approve into the log</Button>
        <Button kind="ghost" busy={busy === 'reject'} onClick={() => run('decision_review', { id: d.id, reject: true }, { key: 'reject' })}>Discard</Button>
      </div>
      <ErrorLine error={error} />
    </li>
  );
}

export function DecisionAdd() {
  const { run, busy, error } = useAct();
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ title: '', resolution: '', rationale: '', decided_on: '', status: 'adopted', tags: '', amount: '' });
  if (!open) return <Button kind="secondary" onClick={() => setOpen(true)}>+ Record a past decision</Button>;
  return (
    <div className="w-full rounded-xl border border-[#E4DDD0] bg-white p-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Title"><input className={inputCls} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field>
        <Field label="Date decided"><input type="date" className={inputCls} value={f.decided_on} onChange={(e) => setF({ ...f, decided_on: e.target.value })} /></Field>
        <div className="sm:col-span-2"><Field label="Resolution"><textarea rows={2} className={inputCls} value={f.resolution} onChange={(e) => setF({ ...f, resolution: e.target.value })} /></Field></div>
        <Field label="Why"><input className={inputCls} value={f.rationale} onChange={(e) => setF({ ...f, rationale: e.target.value })} /></Field>
        <Field label="Status"><select className={inputCls} value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })}>{['adopted', 'defeated', 'amended', 'rescinded', 'superseded', 'expired', 'withdrawn'].map((x) => <option key={x}>{x}</option>)}</select></Field>
        <Field label="Topics (comma-separated)"><input className={inputCls} value={f.tags} onChange={(e) => setF({ ...f, tags: e.target.value })} /></Field>
        <Field label="Amount ($)"><input className={inputCls} value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} /></Field>
      </div>
      <div className="mt-3 flex gap-2"><Button busy={!!busy} disabled={!f.title || !f.resolution || !f.decided_on} onClick={async () => { if (await run('decision_add', f)) setOpen(false); }}>Save</Button><Button kind="ghost" onClick={() => setOpen(false)}>Cancel</Button></div>
      <ErrorLine error={error} />
    </div>
  );
}

export function DecisionActions({ d, canWrite, canStatus, others }: { d: { id: string; status: string; restricted: boolean }; canWrite: boolean; canStatus: boolean; others: { id: string; title: string }[] }) {
  const { run, busy, error } = useAct();
  const [comm, setComm] = useState<any>(null);
  const [facts, setFacts] = useState('');
  const [openComm, setOpenComm] = useState(false);
  const [openStatus, setOpenStatus] = useState(false);
  const [st, setSt] = useState({ status: d.status, superseded_by: '' });
  return (
    <div className="mt-2">
      <div className="flex flex-wrap gap-x-4">
        {canWrite && !d.restricted && <Button kind="link" className="text-sm" aria-expanded={openComm} onClick={() => setOpenComm(!openComm)}>Write the member letter</Button>}
        {canStatus && <Button kind="link" className="text-sm" aria-expanded={openStatus} onClick={() => setOpenStatus(!openStatus)}>Change status</Button>}
      </div>
      {openStatus && (
        <div className="mt-2 flex flex-wrap items-end gap-2 rounded-lg bg-[#FBF9F5] p-3">
          <Field label="Status"><select className={inputCls} value={st.status} onChange={(e) => setSt({ ...st, status: e.target.value })}>{['adopted', 'defeated', 'amended', 'rescinded', 'superseded', 'expired', 'withdrawn', 'disputed'].map((x) => <option key={x}>{x}</option>)}</select></Field>
          {st.status === 'superseded' && <Field label="Replaced by"><select className={inputCls} value={st.superseded_by} onChange={(e) => setSt({ ...st, superseded_by: e.target.value })}><option value="">—</option>{others.map((o) => <option key={o.id} value={o.id}>{o.title}</option>)}</select></Field>}
          <Button busy={!!busy} onClick={async () => { if (await run('decision_status', { id: d.id, ...st })) setOpenStatus(false); }}>Save</Button>
        </div>
      )}
      {openComm && (
        <div className="mt-2 space-y-2 rounded-lg bg-[#FBF9F5] p-3">
          <Field label="Anything else members should know (optional)"><textarea rows={2} className={inputCls} value={facts} onChange={(e) => setFacts(e.target.value)} placeholder="Work starts March 3; courts 1–4 first, 5–8 two weeks later." /></Field>
          <Button busy={!!busy} onClick={async () => setComm(await run('gen_member_comm', { decision_id: d.id, facts }, { refresh: false }))}>Draft the email and FAQ</Button>
          {comm && (
            <div className="mt-3 space-y-3 rounded-lg bg-white p-4 ring-1 ring-[#EFE9DE]">
              <p className="text-[13px] font-semibold text-[#6B675F]">Subject</p><p className="font-semibold">{comm.subject}</p>
              <p className="text-[13px] font-semibold text-[#6B675F]">Email</p><p className="whitespace-pre-wrap text-sm">{comm.email}</p>
              {comm.faq?.length > 0 && <><p className="text-[13px] font-semibold text-[#6B675F]">FAQ</p><dl className="space-y-2 text-sm">{comm.faq.map((x: any, i: number) => <div key={i}><dt className="font-semibold">{x.q}</dt><dd className="text-[#5C5A55]">{x.a}</dd></div>)}</dl></>}
              <Button kind="secondary" onClick={() => navigator.clipboard.writeText(`${comm.subject}\n\n${comm.email}\n\n${(comm.faq ?? []).map((x: any) => `${x.q}\n${x.a}`).join('\n\n')}`)}>Copy</Button>
              <p className="text-[13px] text-[#6B675F]">A draft for the GM to edit and send from the club’s own email. Boardroom never emails members.</p>
            </div>
          )}
        </div>
      )}
      <ErrorLine error={error} />
    </div>
  );
}

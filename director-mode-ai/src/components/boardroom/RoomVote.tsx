'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button, ErrorLine, Field, inputCls, useAct } from './ui';

type P = { id: string; name: string };
const CHOICES: [string, string][] = [['yes', 'Yes'], ['no', 'No'], ['abstain', 'Abstain'], ['recuse', 'Recused'], ['absent', 'Absent']];

/**
 * "Record a vote taken at the meeting": for boards that vote in the room. The secretary enters
 * how each director voted (or the ballot count), and Boardroom applies quorum and the bylaws'
 * threshold, files the decision and keeps the permanent record.
 */
export default function RoomVote({ voters, meetings, categories, motion }: { voters: P[]; meetings: { id: string; label: string }[]; categories: [string, string][]; motion?: { id: string; title: string; method: string } }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button kind={motion ? 'brass' : 'secondary'} onClick={() => setOpen(true)}>{motion ? 'Record the vote taken at the meeting' : 'Record a vote taken at a meeting'}</Button>
      {open && <Editor voters={voters} meetings={meetings} categories={categories} motion={motion} onDone={() => setOpen(false)} />}
    </>
  );
}

function Editor({ voters, meetings, categories, motion, onDone }: { voters: P[]; meetings: { id: string; label: string }[]; categories: [string, string][]; motion?: { id: string; title: string; method: string }; onDone: () => void }) {
  const { run, busy, error } = useAct();
  const router = useRouter();
  const [f, setF] = useState({ meeting_id: meetings[0]?.id ?? '', title: '', body: '', category: 'general', amount: '', moved_by: '', seconded_by: '' });
  const [secret, setSecret] = useState(motion?.method === 'secret_ballot');
  const [choices, setChoices] = useState<Record<string, string>>(Object.fromEntries(voters.map((v) => [v.id, 'yes'])));
  const [counts, setCounts] = useState({ yes: '', no: '', abstain: '' });
  const set = (id: string, c: string) => setChoices((x) => ({ ...x, [id]: c }));
  const n = (c: string) => Object.values(choices).filter((x) => x === c).length;
  const needMeeting = !motion && meetings.length === 0;

  async function save() {
    const r = await run('motion_record_room', motion ? { id: motion.id, choices: secret ? {} : choices, counts } : { ...f, method: secret ? 'secret_ballot' : 'roll_call', choices: secret ? {} : choices, counts }, { refresh: false });
    if (r) { onDone(); r.id && !motion ? router.push(`/boardroom/app/motions/${r.id}`) : router.refresh(); }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4" onClick={onDone}>
      <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-xl bg-white p-5 shadow-xl" onClick={(e) => e.stopPropagation()}>
        <p className="font-br-serif text-lg font-semibold">{motion ? `Record the vote: ${motion.title}` : 'Record a vote taken at a meeting'}</p>
        <p className="mt-1 text-sm text-[#5C5A55]">Enter the vote as it was taken in the room. Boardroom checks quorum and the threshold in your bylaws, files the decision, and keeps it in the board’s permanent record.</p>
        {needMeeting ? <p className="mt-4 rounded-lg bg-[#FFF8EC] p-3 text-sm">First add the meeting on the Meetings page (past meetings count). Then record its votes here.</p> : (
          <>
            {!motion && (
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                <Field label="Meeting"><select className={inputCls} value={f.meeting_id} onChange={(e) => setF({ ...f, meeting_id: e.target.value })}>{meetings.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}</select></Field>
                <Field label="Type"><select className={inputCls} value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>{categories.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
                <div className="sm:col-span-2"><Field label="Motion (short name)"><input className={inputCls} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="Approve the court resurfacing contract" /></Field></div>
                <div className="sm:col-span-2"><Field label="Resolution, as it was read"><textarea rows={2} className={inputCls} value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} placeholder="RESOLVED, that the club engage … for $120,000 …" /></Field></div>
                <Field label="Amount, if any ($)"><input className={inputCls} value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} /></Field>
                <div className="grid grid-cols-2 gap-2">
                  <Field label="Moved by"><select className={inputCls} value={f.moved_by} onChange={(e) => setF({ ...f, moved_by: e.target.value })}><option value="">—</option>{voters.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}</select></Field>
                  <Field label="Seconded by"><select className={inputCls} value={f.seconded_by} onChange={(e) => setF({ ...f, seconded_by: e.target.value })}><option value="">—</option>{voters.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}</select></Field>
                </div>
              </div>
            )}
            {!motion && (
              <div className="mt-4 flex gap-1 text-xs">
                <button onClick={() => setSecret(false)} className={`rounded-full px-3 py-1 font-semibold ${!secret ? 'bg-[#0B1B2B] text-white' : 'bg-[#F1EEE8]'}`}>By name (roll call or hands)</button>
                <button onClick={() => setSecret(true)} className={`rounded-full px-3 py-1 font-semibold ${secret ? 'bg-[#0B1B2B] text-white' : 'bg-[#F1EEE8]'}`}>Paper secret ballot (counts only)</button>
              </div>
            )}
            {secret ? (
              <div className="mt-4 grid grid-cols-3 gap-3">
                {(['yes', 'no', 'abstain'] as const).map((k) => <Field key={k} label={k === 'yes' ? 'Yes ballots' : k === 'no' ? 'No ballots' : 'Abstain / blank'}><input inputMode="numeric" className={inputCls} value={counts[k]} onChange={(e) => setCounts({ ...counts, [k]: e.target.value.replace(/\D/g, '') })} /></Field>)}
              </div>
            ) : (
              <div className="mt-4">
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="text-[#6B675F]">{n('yes')} yes · {n('no')} no · {n('abstain')} abstain{n('recuse') ? ` · ${n('recuse')} recused` : ''}{n('absent') ? ` · ${n('absent')} absent` : ''}</span>
                  <span className="flex gap-2"><button className="font-semibold text-[#7A5C2E]" onClick={() => setChoices(Object.fromEntries(voters.map((v) => [v.id, 'yes'])))}>Everyone yes</button></span>
                </div>
                <ul className="divide-y divide-[#EFE9DE] rounded-lg border border-[#EFE9DE]">
                  {voters.map((v) => (
                    <li key={v.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                      <span className="text-sm font-semibold">{v.name}</span>
                      <span className="flex gap-1">{CHOICES.map(([k, l]) => <button key={k} onClick={() => set(v.id, k)} className={`rounded-md px-2 py-1 text-xs font-semibold ${choices[v.id] === k ? (k === 'yes' ? 'bg-[#3E7C4F] text-white' : k === 'no' ? 'bg-[#A24936] text-white' : 'bg-[#0B1B2B] text-white') : 'bg-[#F1EEE8] text-[#5C5A55]'}`}>{l}</button>)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <div className="mt-5 flex gap-2">
              <Button busy={!!busy} disabled={!motion && (!f.title || !f.body || !f.meeting_id)} onClick={save}>Record the vote</Button>
              <Button kind="ghost" onClick={onDone}>Cancel</Button>
            </div>
          </>
        )}
        <ErrorLine error={error} />
      </div>
    </div>
  );
}

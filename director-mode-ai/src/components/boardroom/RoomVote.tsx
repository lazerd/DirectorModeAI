'use client';

import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import { Button, ErrorLine, Field, inputCls, useAct } from './ui';

type P = { id: string; name: string };
type MotionRef = { id: string; title: string; method: string; version: number; body: string };
const VOTES: [string, string][] = [['yes', 'Yes'], ['no', 'No'], ['abstain', 'Abstain'], ['recuse', 'Recused']];
const NOT_VOTING: [string, string][] = [['absent', 'Absent'], ['left', 'Left before the vote']];
// Kinds that need a recorded review first, so they can't be recorded straight from the floor.
const FLOOR_EXCLUDED = new Set(['discipline', 'bylaw_amendment']);

/**
 * "Record the vote taken at the meeting": for boards that vote in the room. Available once the
 * meeting has started. The secretary marks every director (vote, absent, or left before the vote)
 * and confirms each vote as it was given in the room. Advance indications only prefill the form.
 * A paper secret ballot records totals only, with an attestation of who counted.
 */
export default function RoomVote(props: { voters: P[]; meetings: { id: string; label: string }[]; categories: [string, string][]; motion?: MotionRef; prefill?: Record<string, string>; attendance?: Record<string, 'present' | 'absent' | 'left'> }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button kind={props.motion ? 'brass' : 'secondary'} onClick={() => setOpen(true)}>{props.motion ? 'Record the vote taken at the meeting' : 'Record a vote taken at a meeting'}</Button>
      {open && <Editor {...props} onDone={() => setOpen(false)} />}
    </>
  );
}

function Editor({ voters, meetings, categories, motion, prefill = {}, attendance = {}, onDone }: { voters: P[]; meetings: { id: string; label: string }[]; categories: [string, string][]; motion?: MotionRef; prefill?: Record<string, string>; attendance?: Record<string, 'present' | 'absent' | 'left'>; onDone: () => void }) {
  const { run, busy, error } = useAct();
  const router = useRouter();
  const requestId = useMemo(() => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`), []);
  const [f, setF] = useState({ meeting_id: meetings[0]?.id ?? '', title: '', body: '', category: 'general', amount: '', moved_by: '', seconded_by: '' });
  const [secret, setSecret] = useState(motion?.method === 'secret_ballot');
  const initial = (id: string) => attendance[id] === 'absent' ? 'absent' : attendance[id] === 'left' ? 'left' : prefill[id] ?? '';
  const [choices, setChoices] = useState<Record<string, string>>(Object.fromEntries(voters.map((v) => [v.id, initial(v.id)])));
  const [confirmed, setConfirmed] = useState<Set<string>>(new Set());
  const [att, setAtt] = useState<Record<string, string>>(Object.fromEntries(voters.map((v) => [v.id, attendance[v.id] ?? 'present'])));
  const [counts, setCounts] = useState({ yes: '', no: '', abstain: '' });
  const [paper, setPaper] = useState({ counted_by: '', total_ballots: '', attested: false });

  const set = (id: string, c: string) => { setChoices((x) => ({ ...x, [id]: c })); setConfirmed((s) => new Set(s).add(id)); };
  const confirm = (id: string) => setConfirmed((s) => new Set(s).add(id));
  const n = (c: string) => Object.values(choices).filter((x) => x === c).length;
  const isVote = (c: string) => ['yes', 'no', 'abstain', 'recuse'].includes(c);
  const unmarked = voters.filter((v) => !choices[v.id]).length;
  const unconfirmed = voters.filter((v) => isVote(choices[v.id]) && !confirmed.has(v.id)).length;
  const needMeeting = !motion && meetings.length === 0;
  const sum = (Number(counts.yes) || 0) + (Number(counts.no) || 0) + (Number(counts.abstain) || 0);
  const ready = secret ? sum > 0 && !!paper.counted_by.trim() && Number(paper.total_ballots) === sum && paper.attested : unmarked === 0 && unconfirmed === 0 && n('yes') + n('no') + n('abstain') + n('recuse') > 0;

  async function save() {
    const common = { request_id: requestId, counts, attestation: { ...paper, total_ballots: Number(paper.total_ballots) }, attendance: secret ? att : undefined, choices: secret ? {} : choices, confirmed: secret ? [] : Array.from(confirmed) };
    const r = await run('motion_record_room', motion ? { id: motion.id, version: motion.version, ...common } : { ...f, method: secret ? 'secret_ballot' : 'roll_call', ...common }, { refresh: false });
    if (r) { onDone(); r.id && !motion ? router.push(`/boardroom/app/motions/${r.id}`) : router.refresh(); }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4" onClick={onDone}>
      <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-xl bg-white p-5 shadow-xl" onClick={(e) => e.stopPropagation()}>
        <p className="font-br-serif text-lg font-semibold">{motion ? `Record the vote: ${motion.title}` : 'Record a vote taken at a meeting'}</p>
        <p className="mt-1 text-sm text-[#55534E]">Enter the vote as it was taken in the room, on the final text. Boardroom checks quorum (including anyone who left) and the threshold in your bylaws, files the decision, and keeps it in the board’s permanent record.</p>
        {motion && <p className="mt-3 rounded-md bg-[#FBF9F5] p-3 text-sm"><span className="text-[13px] text-[#6B675F]">Final text, version {motion.version}</span><br /><span className="font-br-serif italic">“{motion.body}”</span></p>}
        {needMeeting ? <p className="mt-4 rounded-lg bg-[#FFF8EC] p-3 text-sm">First add the meeting on the Meetings page (past meetings count). Then record its votes here.</p> : (
          <>
            {!motion && (
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                <Field label="Meeting"><select className={inputCls} value={f.meeting_id} onChange={(e) => setF({ ...f, meeting_id: e.target.value })}>{meetings.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}</select></Field>
                <Field label="Type"><select className={inputCls} value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>{categories.filter(([k]) => !FLOOR_EXCLUDED.has(k)).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
                <div className="sm:col-span-2"><Field label="Motion (short name)"><input className={inputCls} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="Approve the court resurfacing contract" /></Field></div>
                <div className="sm:col-span-2"><Field label="Resolution, as it was read"><textarea rows={2} className={inputCls} value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} placeholder="RESOLVED, that the club engage … for $120,000 …" /></Field></div>
                <Field label="Amount, if any ($)"><input className={inputCls} value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} /></Field>
                <div className="grid grid-cols-2 gap-2">
                  <Field label="Moved by"><select className={inputCls} value={f.moved_by} onChange={(e) => setF({ ...f, moved_by: e.target.value })}><option value="">—</option>{voters.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}</select></Field>
                  <Field label="Seconded by"><select className={inputCls} value={f.seconded_by} onChange={(e) => setF({ ...f, seconded_by: e.target.value })}><option value="">—</option>{voters.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}</select></Field>
                </div>
                <p className="text-[13px] text-[#6B675F] sm:col-span-2">Member discipline and bylaw amendments need a recorded legal review first: propose them as motions, then record the vote on the motion.</p>
              </div>
            )}
            {!motion && (
              <div className="mt-4 flex gap-1 text-[13px]">
                <button onClick={() => setSecret(false)} className={`inline-flex min-h-[44px] items-center rounded-full px-3.5 font-semibold sm:min-h-[36px] ${!secret ? 'bg-[#0B1B2B] text-white' : 'bg-[#F1EEE8]'}`}>By name (roll call or hands)</button>
                <button onClick={() => setSecret(true)} className={`inline-flex min-h-[44px] items-center rounded-full px-3.5 font-semibold sm:min-h-[36px] ${secret ? 'bg-[#0B1B2B] text-white' : 'bg-[#F1EEE8]'}`}>Paper secret ballot (totals only)</button>
              </div>
            )}
            {secret ? (
              <div className="mt-4 space-y-4">
                <p className="text-[13px] text-[#55534E]">Paper ballots are counted in the room. Only the totals are recorded here, with who counted them. (A digital anonymous ballot is different: directors cast it in Boardroom during the meeting.)</p>
                <div>
                  <p className="mb-1 text-[13px] font-semibold text-[#6B675F]">Who was in the room for the ballot</p>
                  <ul className="divide-y divide-[#EFE9DE] rounded-lg border border-[#EFE9DE]">
                    {voters.map((v) => (
                      <li key={v.id} className="flex items-center justify-between gap-2 px-3 py-1.5">
                        <span className="text-sm">{v.name}</span>
                        <span className="flex gap-1">{[['present', 'Present'], ['absent', 'Absent'], ['left', 'Left']].map(([k, l]) => <button key={k} onClick={() => setAtt((x) => ({ ...x, [v.id]: k }))} className={`rounded-md px-2 py-0.5 text-[13px] font-semibold ${att[v.id] === k ? 'bg-[#0B1B2B] text-white' : 'bg-[#F1EEE8] text-[#55534E]'}`}>{l}</button>)}</span>
                      </li>
                    ))}
                  </ul>
                </div>
                <div className="grid grid-cols-3 gap-3">
                  {(['yes', 'no', 'abstain'] as const).map((k) => <Field key={k} label={k === 'yes' ? 'Yes ballots' : k === 'no' ? 'No ballots' : 'Abstain / blank'}><input inputMode="numeric" className={inputCls} value={counts[k]} onChange={(e) => setCounts({ ...counts, [k]: e.target.value.replace(/\D/g, '') })} /></Field>)}
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Counted by"><input className={inputCls} value={paper.counted_by} onChange={(e) => setPaper({ ...paper, counted_by: e.target.value })} placeholder="Two tellers, e.g. Casey Brooks and Morgan Ellis" /></Field>
                  <Field label="Total ballots"><input inputMode="numeric" className={inputCls} value={paper.total_ballots} onChange={(e) => setPaper({ ...paper, total_ballots: e.target.value.replace(/\D/g, '') })} /></Field>
                </div>
                <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={paper.attested} onChange={(e) => setPaper({ ...paper, attested: e.target.checked })} /> I attest these totals match the ballots counted in the room.</label>
              </div>
            ) : (
              <div className="mt-4">
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[13px]">
                  <span className="text-[#6B675F]">{n('yes')} yes · {n('no')} no · {n('abstain')} abstain{n('recuse') ? ` · ${n('recuse')} recused` : ''}{n('absent') ? ` · ${n('absent')} absent` : ''}{n('left') ? ` · ${n('left')} left` : ''}</span>
                  {(unmarked > 0 || unconfirmed > 0) && <span className="font-semibold text-[#8A5A00]">{unmarked ? `${unmarked} not marked` : ''}{unmarked && unconfirmed ? ' · ' : ''}{unconfirmed ? `${unconfirmed} to confirm` : ''}</span>}
                </div>
                <ul className="divide-y divide-[#EFE9DE] rounded-lg border border-[#EFE9DE]">
                  {voters.map((v) => {
                    const c = choices[v.id];
                    const fromAdvance = !!prefill[v.id] && isVote(c) && !confirmed.has(v.id);
                    return (
                      <li key={v.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                        <span className="text-sm font-semibold">{v.name}{fromAdvance && <span className="ml-2 text-[13px] font-normal text-[#8A5A00]">advance indication: {c}. Confirm in the room</span>}</span>
                        <span className="flex flex-wrap gap-1">
                          {VOTES.map(([k, l]) => <button key={k} onClick={() => set(v.id, k)} className={`inline-flex min-h-[44px] items-center rounded-md px-3 text-[13px] sm:min-h-[32px] font-semibold ${c === k && !fromAdvance ? (k === 'yes' ? 'bg-[#3E7C4F] text-white' : k === 'no' ? 'bg-[#A24936] text-white' : 'bg-[#0B1B2B] text-white') : c === k ? 'bg-[#F6E7C8] text-[#5C4518] ring-1 ring-[#D9B877]' : 'bg-[#F1EEE8] text-[#55534E]'}`}>{l}</button>)}
                          {NOT_VOTING.map(([k, l]) => <button key={k} onClick={() => set(v.id, k)} className={`inline-flex min-h-[44px] items-center rounded-md px-3 text-[13px] sm:min-h-[32px] font-semibold ${c === k ? 'bg-[#6B675F] text-white' : 'bg-[#F1EEE8] text-[#55534E]'}`}>{l}</button>)}
                          {fromAdvance && <button onClick={() => confirm(v.id)} className="rounded-md bg-[#0B1B2B] px-2 py-1 text-[13px] font-semibold text-white">Confirm {c}</button>}
                        </span>
                      </li>
                    );
                  })}
                </ul>
                <p className="mt-2 text-[13px] text-[#6B675F]">Mark every director. Advance indications are only a starting point: confirm each vote as given in the room. A director who left before the vote is recorded as having left; Boardroom rechecks quorum.</p>
              </div>
            )}
            <div className="mt-5 flex gap-2">
              <Button busy={!!busy} disabled={!ready || (!motion && (!f.title || !f.body || !f.meeting_id))} onClick={save}>Record the vote</Button>
              <Button kind="ghost" onClick={onDone}>Cancel</Button>
            </div>
          </>
        )}
        <ErrorLine error={error} />
      </div>
    </div>
  );
}

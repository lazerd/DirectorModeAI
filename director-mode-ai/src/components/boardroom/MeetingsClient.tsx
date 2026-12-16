'use client';

import { useState } from 'react';
import { Badge, Button, ErrorLine, Field, fmtDate, inputCls, useAct } from './ui';
import { titleHasDate } from '@/lib/boardroom/minutesSummary';
import KeepOutOfAi, { KeptOutBadge } from './KeepOutOfAi';

export function MeetingCreate() {
  const { run, busy, error } = useAct();
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ title: 'Regular Board Meeting', kind: 'regular', starts_at: '', location: 'Clubhouse and video' });
  if (!open) return <Button onClick={() => setOpen(true)}>+ Schedule a meeting</Button>;
  return (
    <div className="w-full rounded-xl border border-[#E4DDD0] bg-white p-4">
      <div className="grid gap-3 sm:grid-cols-4">
        <Field label="Title"><input className={inputCls} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field>
        <Field label="Kind"><select className={inputCls} value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}><option value="regular">Regular</option><option value="special">Special</option><option value="annual">Annual</option><option value="executive">Executive session</option></select></Field>
        <Field label="Starts"><input type="datetime-local" className={inputCls} value={f.starts_at} onChange={(e) => setF({ ...f, starts_at: e.target.value })} /></Field>
        <Field label="Where"><input className={inputCls} value={f.location} onChange={(e) => setF({ ...f, location: e.target.value })} /></Field>
      </div>
      <div className="mt-3 flex gap-2"><Button busy={!!busy} disabled={!f.starts_at} onClick={async () => { if (await run('meeting_create', f)) setOpen(false); }}>Schedule</Button><Button kind="ghost" onClick={() => setOpen(false)}>Cancel</Button></div>
      <ErrorLine error={error} />
    </div>
  );
}

export function AgendaAdd({ meetingId }: { meetingId: string }) {
  const { run, busy, error } = useAct();
  const [f, setF] = useState({ title: '', kind: 'discussion', presenter: '', restricted: false });
  return (
    <div className="mt-4 rounded-lg bg-[#FBF9F5] p-3">
      <div className="flex flex-wrap gap-2">
        <input className={`${inputCls} flex-1`} placeholder="Add an agenda item" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} />
        <select className={`${inputCls} w-36`} value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}><option value="information">Information</option><option value="discussion">Discussion</option><option value="decision">Decision</option><option value="consent">Consent agenda</option></select>
        <input className={`${inputCls} w-40`} placeholder="Presenter" value={f.presenter} onChange={(e) => setF({ ...f, presenter: e.target.value })} />
        <label className="flex items-center gap-1 text-[13px]"><input type="checkbox" checked={f.restricted} onChange={(e) => setF({ ...f, restricted: e.target.checked })} /> Exec. session</label>
        <Button busy={!!busy} disabled={!f.title} onClick={async () => { if (await run('agenda_add', { meeting_id: meetingId, ...f })) setF({ title: '', kind: 'discussion', presenter: '', restricted: false }); }}>Add</Button>
      </div>
      <ErrorLine error={error} />
    </div>
  );
}

export function AttendanceToggle({ meetingId, personId, present }: { meetingId: string; personId: string; present: boolean }) {
  const { run, busy } = useAct();
  return <button disabled={!!busy} onClick={() => run('attendance', { meeting_id: meetingId, person_id: personId, present: !present })} className={`min-h-[44px] rounded-full px-3 text-[13px] font-semibold sm:min-h-[32px] ${present ? 'bg-[#E7F0EA] text-[#2F5D45]' : 'bg-[#F1EEE8] text-[#6B675F]'}`}>{present ? 'Present' : 'Absent'}</button>;
}

export function MinutesDraft({ meetingId }: { meetingId: string }) {
  const { run, busy, error } = useAct();
  const [open, setOpen] = useState(false);
  const [notes, setNotes] = useState('');
  const [done, setDone] = useState(false);
  if (!open) return <div className="mt-4"><Button kind="secondary" onClick={() => setOpen(true)}>Draft minutes with AI</Button></div>;
  return (
    <div className="mt-4 space-y-2">
      <Field label="Secretary’s notes" hint="Attendance and the motions recorded in ClubMode are included automatically. Minutes record actions, not a transcript.">
        <textarea rows={6} className={inputCls} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Called to order 7:02. GM report: pool pump replaced. Courts motion discussed: concerns about timing…" />
      </Field>
      <Button busy={!!busy} onClick={async () => { if (await run('minutes_draft', { meeting_id: meetingId, notes })) { setDone(true); setOpen(false); } }}>Write the draft</Button>
      {done && <p className="text-[13px] text-[#2F5D45]">Draft saved under Minutes for your review.</p>}
      <ErrorLine error={error} />
    </div>
  );
}

export function MinutesItem({ m, canEdit, summary, canKeepOut = false }: { m: any; canEdit: boolean; summary?: string; canKeepOut?: boolean }) {
  const { run, busy, error } = useAct();
  const [open, setOpen] = useState(false);
  const [body, setBody] = useState(m.body);
  const [msg, setMsg] = useState<string | null>(null);
  const [correcting, setCorrecting] = useState(false);
  const editable = canEdit && (m.status === 'draft' || correcting);
  return (
    <li id={`minutes-${m.id}`} className="rounded-lg border border-[#EFE9DE]">
      <button onClick={() => setOpen(!open)} aria-expanded={open} className="flex min-h-[44px] w-full items-center justify-between gap-3 px-4 py-3 text-left">
        <span><span className="font-semibold">{m.title}</span><span className="block text-[13px] text-[#6B675F]">{[titleHasDate(m.title, m.meeting_date) ? '' : fmtDate(m.meeting_date), summary ?? '', m.version > 1 ? `Correction version ${m.version}` : ''].filter(Boolean).join(' · ')}</span></span>
        <span className="flex shrink-0 flex-wrap items-center justify-end gap-1">{m.ai_excluded && <KeptOutBadge />}<Badge status={m.status} /></span>
      </button>
      {open && (
        <div className="border-t border-[#EFE9DE] px-4 py-3">
          {editable ? <textarea rows={14} className={`${inputCls} font-mono text-[13px]`} value={body} onChange={(e) => setBody(e.target.value)} /> : <div className="whitespace-pre-wrap font-br-serif text-base leading-relaxed">{m.body}</div>}
          {canKeepOut && <div className="mt-3"><KeepOutOfAi kind="minutes" id={m.id} excluded={!!m.ai_excluded} canEdit /></div>}
          {canEdit && (
            <div className="mt-3 flex flex-wrap gap-2">
              {m.status === 'draft' && <Button kind="secondary" busy={busy === 'minutes_save'} onClick={() => run('minutes_save', { id: m.id, body })}>Save draft</Button>}
              {m.status === 'draft' && <Button busy={busy === 'minutes_approve'} onClick={async () => { await run('minutes_save', { id: m.id, body }, { refresh: false }); await run('minutes_approve', { id: m.id }); }}>Mark approved by the board</Button>}
              {m.status === 'approved' && !m.ai_excluded && <Button kind="secondary" busy={busy === 'minutes_extract'} onClick={async () => { const r = await run('minutes_extract', { id: m.id }); if (r) setMsg(`Found ${r.found} decision${r.found === 1 ? '' : 's'}; they’re waiting for your review in the Decision log.${r.dropped ? ` ${r.dropped} dropped because the quoted text didn’t match the minutes.` : ''}`); }}>Pull decisions into the log</Button>}
              {m.status === 'approved' && !correcting && <Button kind="ghost" onClick={() => setCorrecting(true)}>Correct (new version)</Button>}
              {m.status === 'approved' && correcting && <Button busy={busy === 'minutes_save'} onClick={async () => { if (await run('minutes_save', { id: m.id, body })) setCorrecting(false); }}>Save correction as a new draft version</Button>}
            </div>
          )}
          {msg && <p className="mt-2 text-[13px] text-[#2F5D45]">{msg}</p>}
          <ErrorLine error={error} />
        </div>
      )}
    </li>
  );
}

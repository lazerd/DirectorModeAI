'use client';

import { useState } from 'react';
import { Button, ErrorLine, Field, inputCls, useAct } from './ui';

type Need = { kind: 'discipline' | 'bylaw_amendment' | 'member_approval'; reason: string; checklist: { key: string; label: string }[] };
type Competing = { key: string; label: string; ref: string | null; thresholdText: string | null };

/** Record the review a binding outcome needs. Shown to the president and secretary. */
export function LegalReviewForm({ motionId, need, competing, existing, canRecord }: { motionId: string; need: Need; competing?: Competing[] | null; existing?: any; canRecord: boolean }) {
  const { run, busy, error } = useAct();
  const [open, setOpen] = useState(false);
  const [notes, setNotes] = useState<Record<string, string>>(existing?.notes ?? {});
  const [provision, setProvision] = useState<string>(existing?.provision_key ?? '');
  const [counsel, setCounsel] = useState<string>(existing?.counsel ?? '');
  if (existing && !open) {
    const chosen = competing?.find((c) => c.key === existing.provision_key);
    return (
      <div className="space-y-2 text-sm">
        <p>Recorded by {existing.by}, {new Date(existing.at).toLocaleDateString('en-US', { dateStyle: 'medium' })}{existing.counsel ? `, with ${existing.counsel}` : ''}.</p>
        {chosen && <p><span className="text-[#6B675F]">Governing provision:</span> {chosen.ref ?? chosen.label} ({chosen.thresholdText})</p>}
        <ul className="space-y-1 text-[13px]">{need.checklist.map((c) => <li key={c.key}><b>{c.label.split(':')[0]}:</b> {existing.notes?.[c.key]}</li>)}</ul>
        {canRecord && <Button kind="link" className="text-sm" onClick={() => setOpen(true)}>Update the review</Button>}
      </div>
    );
  }
  if (!canRecord) return <p className="text-sm text-[#55534E]">{need.reason} Not recorded yet. The president or secretary records it.</p>;
  if (!open) return <div className="space-y-2"><p className="text-sm text-[#55534E]">{need.reason}</p><Button onClick={() => setOpen(true)}>Record the legal review</Button></div>;
  return (
    <div className="space-y-3">
      <p className="text-sm text-[#55534E]">{need.reason}</p>
      {need.kind === 'bylaw_amendment' && competing?.length ? (
        <Field label="Which provision governs this amendment">
          <select className={inputCls} value={provision} onChange={(e) => setProvision(e.target.value)}>
            <option value="">Choose after review…</option>
            {competing.map((c) => <option key={c.key} value={c.key}>{c.ref ?? c.label}: {c.thresholdText}</option>)}
          </select>
        </Field>
      ) : null}
      {need.checklist.map((c) => (
        <Field key={c.key} label={c.label}><textarea rows={2} className={inputCls} value={notes[c.key] ?? ''} onChange={(e) => setNotes({ ...notes, [c.key]: e.target.value })} /></Field>
      ))}
      <Field label="Counsel consulted (name or firm, optional)"><input className={inputCls} value={counsel} onChange={(e) => setCounsel(e.target.value)} /></Field>
      <div className="flex gap-2">
        <Button busy={busy === 'motion_legal_review'} onClick={async () => { if (await run('motion_legal_review', { id: motionId, notes, provision_key: provision || null, counsel })) setOpen(false); }}>Save the review</Button>
        <Button kind="ghost" onClick={() => setOpen(false)}>Cancel</Button>
      </div>
      <ErrorLine error={error} />
    </div>
  );
}

/** Club setting: who sees named advance indications and recorded roll calls. */
export function VoteVisibilityForm({ value }: { value: { advance: string; final: string } }) {
  const { run, busy, error } = useAct();
  const [v, setV] = useState(value);
  const [saved, setSaved] = useState(false);
  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Before the meeting: named advance indications" hint="Everyone else sees counts only.">
          <select className={inputCls} value={v.advance} onChange={(e) => { setV({ ...v, advance: e.target.value }); setSaved(false); }}>
            <option value="officers">The director, the president and the secretary (recommended)</option>
            <option value="directors">All voting directors (not the GM or committee members)</option>
            <option value="self">Only the director themself</option>
          </select>
        </Field>
        <Field label="After the vote: the recorded roll call" hint="Everyone else sees totals only.">
          <select className={inputCls} value={v.final} onChange={(e) => { setV({ ...v, final: e.target.value }); setSaved(false); }}>
            <option value="everyone">Everyone with access to the motion, as in the minutes</option>
            <option value="directors">Voting directors, the president and the secretary</option>
          </select>
        </Field>
      </div>
      <div className="flex items-center gap-3">
        <Button kind="secondary" busy={busy === 'vote_visibility'} onClick={async () => { if (await run('vote_visibility', v)) setSaved(true); }}>Save</Button>
        {saved && <span className="text-[13px] text-[#2F5D45]">Saved.</span>}
      </div>
      <ErrorLine error={error} />
    </div>
  );
}

/** A director's own RSVP. Plans to attend; not attendance. */
export function RsvpButtons({ meetingId, current }: { meetingId: string; current: string | null }) {
  const { run, busy } = useAct();
  const opts: [string, string][] = [['attending', 'I plan to attend'], ['not_attending', 'I can’t attend'], ['unsure', 'Not sure']];
  return (
    <div className="flex flex-wrap gap-2" role="group" aria-label="Your RSVP">
      {opts.map(([k, l]) => <button key={k} disabled={!!busy} aria-pressed={current === k} onClick={() => run('rsvp', { meeting_id: meetingId, response: k })} className={`min-h-[44px] rounded-full px-3.5 text-[13px] font-semibold sm:min-h-[36px] ${current === k ? 'bg-[#0B1B2B] text-white' : 'bg-[#F1EEE8] text-[#55534E] hover:bg-[#E9E4DA]'}`}>{l}</button>)}
    </div>
  );
}

/** Mark actual attendance once the meeting has started: present, absent, or left during the meeting. */
export function AttendanceMark({ meetingId, personId, state }: { meetingId: string; personId: string; state: 'present' | 'absent' | 'left' | null }) {
  const { run, busy } = useAct();
  const opts: [string, string][] = [['present', 'Present'], ['absent', 'Absent'], ['left', 'Left']];
  return (
    <span className="flex flex-wrap gap-1.5" role="group" aria-label="Attendance">
      {opts.map(([k, l]) => <button key={k} disabled={!!busy} aria-pressed={state === k} onClick={() => run('attendance', { meeting_id: meetingId, person_id: personId, state: k })} className={`min-h-[44px] rounded-full px-3 text-[13px] font-semibold sm:min-h-[32px] ${state === k ? (k === 'present' ? 'bg-[#E7F0EA] text-[#2F5D45] ring-1 ring-[#2F5D45]' : 'bg-[#0B1B2B] text-white') : 'bg-[#F1EEE8] text-[#55534E]'}`}>{l}</button>)}
    </span>
  );
}

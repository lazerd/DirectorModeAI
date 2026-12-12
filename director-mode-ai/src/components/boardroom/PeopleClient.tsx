'use client';

import { useState } from 'react';
import { Button, ErrorLine, Field, inputCls, useAct } from './ui';

export function PersonAdd() {
  const { run, busy, error } = useAct();
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ name: '', email: '', role: 'director', committee: '', term_start: '', term_end: '', invite: true });
  const [note, setNote] = useState('');
  if (!open) return <div className="flex items-center gap-3">{note && <span className="text-[13px] text-[#2F5D45]">{note}</span>}<Button onClick={() => { setOpen(true); setNote(''); }}>Add a person</Button></div>;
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
      <label className="mt-3 flex items-center gap-2 text-sm"><input type="checkbox" checked={f.invite} onChange={(e) => setF({ ...f, invite: e.target.checked })} className="h-4 w-4" /> Email them an invitation (sign in, and connect Claude or ChatGPT)</label>
      <div className="mt-3 flex gap-2"><Button busy={!!busy} disabled={!f.name || !f.email} onClick={async () => {
        const r = await run<any>('person_save', f);
        if (!r) return;
        setNote(r.invited ? `Added ${f.name} and emailed the invitation.` : r.invite_error ? `Added ${f.name}. The invitation didn’t send: ${r.invite_error}` : `Added ${f.name}.`);
        setF({ ...f, name: '', email: '', committee: '', invite: true }); setOpen(false);
      }}>Add</Button><Button kind="ghost" onClick={() => setOpen(false)}>Cancel</Button></div>
      <ErrorLine error={error} />
    </div>
  );
}

/** Invitation + connection status for one person, with a (re)send button for managers. */
export function PersonStatus({ id, invitedAt, joinedAt, connectedAt, client, canInvite }: { id: string; invitedAt: string | null; joinedAt: string | null; connectedAt: string | null; client: string | null; canInvite: boolean }) {
  const { run, busy, error } = useAct();
  const [sent, setSent] = useState(false);
  const day = (d: string) => new Date(d).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  return (
    <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[14px] text-[#6B675F]">
      {joinedAt ? <span className="text-[#2F5D45]">✓ Signed in</span> : invitedAt ? <span>Invited {day(invitedAt)}</span> : <span className="text-[#8A5A00]">Not invited</span>}
      {connectedAt ? <span className="text-[#2F5D45]">✓ {client ?? 'AI'} connected</span> : <span>No AI connected</span>}
      {canInvite && !joinedAt && (sent ? <span className="text-[#2F5D45]">Sent</span> : <button disabled={!!busy} onClick={async () => { if (await run('person_invite', { id })) setSent(true); }} className="font-semibold text-[#7A5C2E] hover:underline">{invitedAt ? 'Resend invite' : 'Send invite'}</button>)}
      {error && <span className="text-[#8E3A28]">{error}</span>}
    </span>
  );
}

/**
 * The roster's three-dot menu: one explicit "End …" item per role a person holds, each with a
 * confirmation that says what ending it does. Managers only (the page decides).
 */
export function RoleMenu({ name, roles }: { name: string; roles: { id: string; label: string }[] }) {
  const { run, busy, error } = useAct();
  const [open, setOpen] = useState(false);
  const [pick, setPick] = useState<{ id: string; label: string } | null>(null);
  const close = () => { setOpen(false); setPick(null); };
  return (
    <span className="relative inline-block">
      <button type="button" aria-haspopup="menu" aria-expanded={open} aria-label={`Actions for ${name}`} onClick={() => (open ? close() : setOpen(true))}
        className="inline-flex h-11 w-11 items-center justify-center rounded-lg text-[20px] leading-none text-[#5C5A55] hover:bg-[#F3EFE7] hover:text-[#0B1B2B]">
        <span aria-hidden>⋯</span>
      </button>
      {open && (
        <>
          <button type="button" aria-label="Close menu" tabIndex={-1} onClick={close} className="fixed inset-0 z-40 cursor-default" />
          <div role="menu" aria-label={`Actions for ${name}`} className="absolute right-0 z-50 mt-1 w-72 rounded-xl border border-[#E4DDD0] bg-white p-2 text-left shadow-[0_8px_24px_rgba(11,27,43,0.12)]">
            {!pick ? roles.map((r) => (
              <button key={r.id} type="button" role="menuitem" onClick={() => setPick(r)} className="flex min-h-[44px] w-full items-center rounded-lg px-3 text-left text-[15px] text-[#8E3A28] hover:bg-[#FBF1EE]">{r.label}</button>
            )) : (
              <div className="space-y-3 p-2">
                <p className="text-[15px] text-[#3F3D39]"><b>{pick.label} for {name}, as of today?</b> Their access to board-only material through this role ends; the record of their votes stays.</p>
                <div className="flex gap-2">
                  <button type="button" disabled={!!busy} onClick={async () => { if (await run('role_end', { id: pick.id })) close(); }} className="inline-flex min-h-[44px] items-center rounded-lg bg-white px-3.5 text-sm font-semibold text-[#8E3A28] ring-1 ring-[#E3B9AD] hover:bg-[#FBF1EE] disabled:opacity-50">{busy ? 'Ending…' : 'End term'}</button>
                  <button type="button" onClick={() => setPick(null)} className="inline-flex min-h-[44px] items-center rounded-lg px-3.5 text-sm font-semibold text-[#0B1B2B] hover:bg-[#F3EFE7]">Cancel</button>
                </div>
                {error && <p role="alert" className="text-[14px] text-[#8E3A28]">{error}</p>}
              </div>
            )}
          </div>
        </>
      )}
    </span>
  );
}

export function OnboardingBrief() {
  const { run, busy, error } = useAct();
  const [r, setR] = useState<any>(null);
  return (
    <div>
      <p className="text-sm text-[#5C5A55]">A first-week briefing built from your governing rules, the decisions in force, open assignments, the latest Treasurer’s Brief and the calendar. Useful for every new director, and a good refresher.</p>
      <Button className="mt-3" busy={!!busy} onClick={async () => setR(await run('gen_onboarding', {}, { refresh: false }))}>Write my brief</Button>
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
      <Button busy={!!busy} disabled={f.notes.length < 20} onClick={async () => setR(await run('gen_committee', f, { refresh: false }))}>Draft the recommendation</Button>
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
        {ok && <span className="ml-2 text-[13px] text-[#2F5D45]">Posted to every director’s home page.</span>}
        <p className="mt-2 text-[13px] text-[#6B675F]">Anonymous and non-binding. Formal decisions are motions.</p>
      </div>
      <ErrorLine error={error} />
    </div>
  );
}

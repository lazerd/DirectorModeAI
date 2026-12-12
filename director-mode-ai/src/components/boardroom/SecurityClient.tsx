'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button, ErrorLine, inputCls } from './ui';
import { AI_MODES, PERSONAL_CATEGORIES, type AiMode, type PersonalCategory } from '@/lib/boardroom/aiPolicy';

/** Security & Access actions go to their own route, not /api/boardroom/act. */
async function sec<T = any>(op: string, body: Record<string, unknown>): Promise<T> {
  const r = await fetch('/api/boardroom/security', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ op, ...body }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'Something went wrong.');
  return j as T;
}

/* ---------------- AI permissions ---------------- */

export function AiPermissionsForm({ initial, canEdit, demo }: { initial: { mode: AiMode; personal: Record<PersonalCategory, boolean> }; canEdit: boolean; demo: boolean }) {
  const router = useRouter();
  const [mode, setMode] = useState<AiMode>(initial.mode);
  const [personal, setPersonal] = useState(initial.personal);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  // Review 9: on the sample club too, only an officer persona gets the controls (the API refuses anyone else).
  const editable = canEdit;
  const dirty = mode !== initial.mode || PERSONAL_CATEGORIES.some((c) => personal[c.key] !== initial.personal[c.key]);
  async function save() {
    setBusy(true); setMsg(null); setErr(null);
    try { const r = await sec<{ note: string }>('ai_policy_set', { mode, personal }); setMsg(r.note); if (!demo) router.refresh(); }
    catch (e: any) { setErr(e.message); }
    finally { setBusy(false); }
  }
  return (
    <div className="space-y-6">
      <fieldset disabled={!editable || busy} className="space-y-2">
        <legend className="mb-2 text-[15px] font-semibold text-[#0B1B2B]">What AI may this club use?</legend>
        {AI_MODES.map((m) => (
          <label key={m.key} className={`flex gap-3 rounded-lg border px-4 py-3 ${mode === m.key ? 'border-[#B08D57] bg-[#FBF6EC]' : 'border-[#E4DDD0]'} ${editable ? 'cursor-pointer' : 'cursor-default'}`}>
            <input type="radio" name="ai_mode" className="mt-1" checked={mode === m.key} onChange={() => setMode(m.key)} />
            <span><span className="block text-[15px] font-semibold">{m.title}</span><span className="block text-[14px] text-[#5C5A55]">{m.detail}</span></span>
          </label>
        ))}
      </fieldset>

      <fieldset disabled={!editable || busy || mode !== 'boardroom_ai_personal'} className={mode !== 'boardroom_ai_personal' ? 'opacity-60' : ''}>
        <legend className="mb-1 text-[15px] font-semibold text-[#0B1B2B]">What personal assistants may read</legend>
        <p className="mb-3 text-[14px] text-[#6B675F]">{mode === 'boardroom_ai_personal' ? 'Applies to every director’s connected ChatGPT or Claude, on top of what their own role allows.' : 'Personal assistants are off under the choice above.'}</p>
        <ul className="divide-y divide-[#EFE9DE] rounded-lg border border-[#E4DDD0]">
          {PERSONAL_CATEGORIES.map((c) => (
            <li key={c.key}>
              <label className={`flex gap-3 px-4 py-3 ${editable ? 'cursor-pointer' : ''}`}>
                <input type="checkbox" className="mt-1" checked={personal[c.key]} onChange={(e) => setPersonal({ ...personal, [c.key]: e.target.checked })} />
                <span><span className="block text-[15px] font-semibold">{c.title}</span><span className="block text-[14px] text-[#5C5A55]">{c.detail}</span></span>
              </label>
            </li>
          ))}
        </ul>
      </fieldset>

      {editable && <div className="flex flex-wrap items-center gap-3"><Button onClick={save} busy={busy} disabled={!dirty}>Save AI permissions</Button>{demo && <span className="text-[14px] text-[#6B675F]">Sample club: try it, nothing is saved.</span>}</div>}
      {!editable && <p className="text-[14px] text-[#6B675F]">Read-only. The president, secretary, GM or an administrator chooses this for the club.</p>}
      {msg && <p role="status" className="text-[14px] text-[#2F5D45]">{msg}</p>}
      <ErrorLine error={err} />
    </div>
  );
}

/* ---------------- sample club: switch to an officer ---------------- */

/** Sample club only: a regular director's read-only view offers the officer personas who can change these settings. */
export function SwitchToOfficer({ personas, roleLabel }: { personas: { id: string; name: string; role: string }[]; roleLabel: Record<string, string> }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  async function go(id: string) {
    setBusy(id); setErr(null);
    try {
      const r = await fetch('/api/boardroom/act', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ op: 'act_as', person_id: id }) });
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'Something went wrong.');
      router.refresh();
    } catch (e: any) { setErr(e.message); }
    finally { setBusy(null); }
  }
  if (!personas.length) return null;
  return (
    <div className="mt-3 flex flex-wrap items-center gap-2">
      <span className="text-[14px] text-[#5C5A55]">To try the controls on the sample club, switch to:</span>
      {personas.map((p) => <Button key={p.id} kind="secondary" onClick={() => go(p.id)} busy={busy === p.id} disabled={!!busy} className="min-h-[36px] text-[14px]">{p.name} ({roleLabel[p.role] ?? p.role})</Button>)}
      <ErrorLine error={err} />
    </div>
  );
}

/* ---------------- revoke one connection ---------------- */

export function RevokeConnection({ personId, name }: { personId: string; name: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  async function revoke() {
    if (!window.confirm(`Sign ${name}’s AI assistant out of Boardroom? Their ClubMode connector sign-in is revoked everywhere it’s used. If they still hold a role and the club allows personal assistants, they can connect again.`)) return;
    setBusy(true); setMsg(null);
    try { const r = await sec<{ note: string; preview: boolean }>('connector_revoke', { person_id: personId }); setMsg(r.note); if (!r.preview) router.refresh(); }
    catch (e: any) { setMsg(e.message); }
    finally { setBusy(false); }
  }
  return (
    <span className="inline-flex flex-col items-end gap-1">
      <Button kind="danger" onClick={revoke} busy={busy} className="min-h-[36px] text-[14px]">Revoke</Button>
      {msg && <span className="max-w-xs text-right text-[13px] text-[#5C5A55]">{msg}</span>}
    </span>
  );
}

/* ---------------- remove someone's access now ---------------- */

type Plan = { end: { id: string; role: string; term_end_before: string | null }[]; untouched: number; warnings: string[] };
type Preview = { ok: boolean; preview: boolean; blocked: boolean; person: string; plan: Plan; tokens: number; calendar: boolean; note?: string };

export function RemoveAccess({ people, demo, roleLabel }: { people: { id: string; name: string }[]; demo: boolean; roleLabel: Record<string, string> }) {
  const router = useRouter();
  const [pid, setPid] = useState('');
  const [preview, setPreview] = useState<Preview | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  async function check(id: string) {
    setPid(id); setPreview(null); setDone(null); setErr(null);
    if (!id) return;
    setBusy(true);
    try { setPreview(await sec<Preview>('access_remove', { person_id: id })); }
    catch (e: any) { setErr(e.message); }
    finally { setBusy(false); }
  }
  async function confirmRemove() {
    setBusy(true); setErr(null);
    try {
      const r = await sec<Preview>('access_remove', { person_id: pid, confirm: true });
      setDone(r.note ?? `${r.person}’s access is removed. ${r.plan.end.length} role${r.plan.end.length === 1 ? '' : 's'} ended today; ${r.tokens} connector sign-in token${r.tokens === 1 ? '' : 's'} revoked${r.calendar ? '; calendar link revoked' : ''}. Their next request to this club is refused.`);
      setPreview(null);
      if (!r.preview) router.refresh();
    } catch (e: any) { setErr(e.message); }
    finally { setBusy(false); }
  }
  return (
    <div className="space-y-4">
      <label className="block max-w-md">
        <span className="mb-1 block text-[15px] font-semibold">Whose access?</span>
        <select value={pid} onChange={(e) => check(e.target.value)} className={inputCls} disabled={busy}>
          <option value="">Choose a person…</option>
          {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </label>
      {preview && (
        <div role="alertdialog" aria-labelledby="ra-h" className="rounded-xl border border-[#EFCFC6] bg-[#FBF4F1] p-4 sm:p-5">
          <p id="ra-h" className="text-[16px] font-semibold text-[#8E3A28]">Remove {preview.person}’s access now?</p>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-[15px] text-[#3F3D39]">
            <li>{preview.plan.end.length ? <>Ends {preview.plan.end.map((r) => roleLabel[r.role] ?? r.role).join(', ')} today (term end set to today, recorded in the audit trail).</> : 'No current role to end.'}</li>
            <li>Their Boardroom pages and API calls for this club are refused from their next request.</li>
            <li>{preview.tokens ? `Revokes ${preview.tokens} AI connector sign-in token${preview.tokens === 1 ? '' : 's'}.` : 'No AI connector sign-in to revoke.'}</li>
            <li>{preview.calendar ? 'Revokes their calendar subscription link.' : 'No calendar subscription link to revoke.'}</li>
            <li>It can’t reach files they downloaded or anything already saved in their email or AI account.</li>
          </ul>
          {preview.plan.warnings.length > 0 && <ul className="mt-3 space-y-1 text-[14px] font-semibold text-[#7A4F00]">{preview.plan.warnings.map((w) => <li key={w}>{w}</li>)}</ul>}
          <div className="mt-4 flex flex-wrap gap-3">
            <Button kind="danger" onClick={confirmRemove} busy={busy} disabled={preview.blocked}>{demo ? 'Try it (sample: nothing is saved)' : 'Remove access now'}</Button>
            <Button kind="ghost" onClick={() => { setPreview(null); setPid(''); }}>Cancel</Button>
          </div>
        </div>
      )}
      {done && <p role="status" className="text-[15px] text-[#2F5D45]">{done}</p>}
      <ErrorLine error={err} />
    </div>
  );
}

/* ---------------- operator reason ---------------- */

export function OperatorReason({ club, others }: { club: string; others: { id: string; name: string }[] }) {
  const router = useRouter();
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  async function post(body: Record<string, unknown>) {
    setBusy(true); setErr(null);
    try {
      const r = await fetch('/api/boardroom/operator-reason', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || 'Something went wrong.');
      router.refresh();
    } catch (e: any) { setErr(e.message); }
    finally { setBusy(false); }
  }
  return (
    <div className="mx-auto max-w-xl rounded-xl border border-[#E4DDD0] bg-white p-6">
      <p className="text-sm font-semibold text-[#7A5C2E]">ClubMode operator access</p>
      <h1 className="mt-1 font-br-serif text-2xl font-semibold">Why are you opening {club}’s records?</h1>
      <p className="mt-2 text-[15px] text-[#5C5A55]">This is a real club. Your access is logged with this reason, and the club’s directors and GM can read the log on their Security &amp; Access page. The reason is kept for this browser for 8 hours.</p>
      <label className="mt-4 block">
        <span className="mb-1 block text-[15px] font-semibold">Reason</span>
        <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} className={inputCls} placeholder="For example: support request from the secretary about the November import" />
      </label>
      <div className="mt-4 flex flex-wrap gap-3">
        <Button onClick={() => post({ reason })} busy={busy} disabled={reason.trim().length < 8}>Continue to {club}</Button>
        {others.map((o) => <Button key={o.id} kind="secondary" onClick={() => post({ switch_to: o.id })} disabled={busy}>Go to {o.name} instead</Button>)}
      </div>
      <ErrorLine error={err} />
    </div>
  );
}

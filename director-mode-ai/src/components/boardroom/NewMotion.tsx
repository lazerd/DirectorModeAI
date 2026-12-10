'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { act, Button, Card, ErrorLine, Field, inputCls } from './ui';
import { CATEGORIES } from '@/lib/boardroom/preflight';
import PreflightPanel from './PreflightPanel';

const METHODS = [
  ['roll_call', 'Roll call at a meeting (named votes)'],
  ['counted', 'Counted vote at a meeting'],
  ['written_consent', 'Written consent, no meeting (must be unanimous)'],
  ['secret_ballot', 'Secret ballot (elections only)'],
];

export default function NewMotion({ meetings, canRestricted }: { meetings: { id: string; label: string }[]; canRestricted: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ title: '', body: '', category: 'general', amount: '', dues_pct: '', method: 'roll_call', meeting_id: meetings[0]?.id ?? '', rationale: '', restricted: false });
  const [pf, setPf] = useState<any>(null);
  const [hint, setHint] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const set = (k: string, v: any) => setF((x) => ({ ...x, [k]: v }));

  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => { act('motion_preflight', f).then(setPf).catch(() => setPf(null)); }, 350);
    return () => clearTimeout(t);
  }, [open, f.category, f.amount, f.dues_pct, f.method]); // eslint-disable-line react-hooks/exhaustive-deps

  async function suggest() {
    setBusy('suggest'); setError(null);
    try {
      const r = await act('motion_suggest', { title: f.title, body: f.body });
      setF((x) => ({ ...x, category: CATEGORIES.some(([k]) => k === r.category) ? r.category : x.category, amount: r.amount_dollars != null ? String(r.amount_dollars) : x.amount, dues_pct: r.dues_pct != null ? String(r.dues_pct) : x.dues_pct }));
      setHint(r.why || null);
    } catch (e: any) { setError(e.message); } finally { setBusy(null); }
  }
  async function save() {
    setBusy('save'); setError(null);
    try {
      const r = await act('motion_create', f);
      router.push(`/boardroom/app/motions/${r.id}`);
    } catch (e: any) { setError(e.message); setBusy(null); }
  }

  if (!open) return <Button onClick={() => setOpen(true)}>+ Propose a motion</Button>;
  return (
    <Card title="Propose a motion" action={<button onClick={() => setOpen(false)} className="text-sm text-[#7A766C]">Cancel</button>}>
      <div className="grid gap-6 lg:grid-cols-5">
        <div className="space-y-4 lg:col-span-3">
          <Field label="Title"><input className={inputCls} value={f.title} onChange={(e) => set('title', e.target.value)} placeholder="Resurface Courts 1–8" /></Field>
          <Field label="Motion text" hint="Write it the way it should appear in the minutes: “Authorize the General Manager to…”"><textarea className={inputCls} rows={4} value={f.body} onChange={(e) => set('body', e.target.value)} /></Field>
          <div className="flex items-center gap-3">
            <Button kind="secondary" onClick={suggest} busy={busy === 'suggest'} disabled={!f.title && !f.body}>Classify with AI</Button>
            {hint && <span className="text-xs text-[#5C5A55]">{hint}</span>}
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Kind of action"><select className={inputCls} value={f.category} onChange={(e) => set('category', e.target.value)}>{CATEGORIES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
            <Field label="How the board votes"><select className={inputCls} value={f.method} onChange={(e) => set('method', e.target.value)}>{METHODS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
            <Field label="Amount ($)"><input className={inputCls} value={f.amount} onChange={(e) => set('amount', e.target.value)} placeholder="121200" inputMode="decimal" /></Field>
            {f.category === 'dues_change' && <Field label="Annual dues increase (%)"><input className={inputCls} value={f.dues_pct} onChange={(e) => set('dues_pct', e.target.value)} inputMode="decimal" /></Field>}
            {f.method !== 'written_consent' && <Field label="Meeting"><select className={inputCls} value={f.meeting_id} onChange={(e) => set('meeting_id', e.target.value)}><option value="">Choose the meeting…</option>{meetings.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}</select></Field>}
          </div>
          <Field label="Why (for the record and the member letter)"><textarea className={inputCls} rows={2} value={f.rationale} onChange={(e) => set('rationale', e.target.value)} /></Field>
          {canRestricted && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.restricted} onChange={(e) => set('restricted', e.target.checked)} /> Executive session (directors only; never shared with the AI connector)</label>}
          <ErrorLine error={error} />
          <Button onClick={save} busy={busy === 'save'} disabled={!f.title || !f.body}>Save as draft</Button>
        </div>
        <div className="lg:col-span-2">
          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-[#6B675F]">Preflight: who can approve this</p>
          {pf ? <PreflightPanel pf={pf} /> : <p className="text-sm text-[#7A766C]">Checking the bylaws…</p>}
        </div>
      </div>
    </Card>
  );
}

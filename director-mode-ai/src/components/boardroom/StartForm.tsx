'use client';

import { useState } from 'react';
import { inputCls, Field } from './ui';

const ROLES: [string, string][] = [
  ['president', 'President'], ['secretary', 'Secretary'], ['treasurer', 'Treasurer'], ['vice_president', 'Vice President'],
  ['director', 'Director'], ['gm', 'General Manager'],
];

export default function StartForm({ email }: { email: string }) {
  const [f, setF] = useState({ club: '', name: '', role: 'president', state: '', entity_form: 'ca_mutual_benefit', tax_status: '501c7' });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setErr('');
    const r = await fetch('/api/boardroom/start', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(f) });
    const j = await r.json().catch(() => ({}));
    if (r.ok) { location.href = j.next ?? '/boardroom/app/setup'; return; }
    setErr(j.error ?? 'Something went wrong.'); setBusy(false);
  }
  return (
    <form onSubmit={submit} className="grid gap-4">
      <div className="grid gap-4 sm:grid-cols-4">
        <div className="sm:col-span-3"><Field label="Club name"><input required autoFocus className={inputCls} value={f.club} onChange={(e) => setF({ ...f, club: e.target.value })} placeholder="Lakeside Country Club" /></Field></div>
        <Field label="State"><input required maxLength={2} pattern="[A-Za-z]{2}" title="Two letters, like TX" className={inputCls} value={f.state} onChange={(e) => setF({ ...f, state: e.target.value.toUpperCase() })} placeholder="TX" /></Field>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Your name"><input required className={inputCls} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} autoComplete="name" /></Field>
        <Field label="Your role on the board"><select className={inputCls} value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })}>{ROLES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
      </div>
      <details className="rounded-lg bg-[#FBF9F5] px-4 py-3 text-sm">
        <summary className="cursor-pointer font-semibold text-[#5C5A55]">Legal form (optional: a nonprofit social club unless you change it)</summary>
        <div className="mt-3 grid gap-4 sm:grid-cols-2">
          <Field label="Corporation"><select className={inputCls} value={f.entity_form} onChange={(e) => setF({ ...f, entity_form: e.target.value })}>
            <option value="ca_mutual_benefit">Nonprofit (mutual benefit)</option><option value="ca_public_benefit">Nonprofit (public benefit)</option><option value="for_profit">For-profit, member-owned (equity club)</option>
            <option value="hoa_davis_stirling">HOA (Davis-Stirling)</option><option value="other">Other</option></select></Field>
          <Field label="Tax status"><select className={inputCls} value={f.tax_status} onChange={(e) => setF({ ...f, tax_status: e.target.value })}>
            <option value="501c7">501(c)(7) social club</option><option value="501c4">501(c)(4)</option><option value="501c3">501(c)(3)</option>
            <option value="501c6">501(c)(6)</option><option value="taxable">Taxable</option><option value="other">Other</option></select></Field>
        </div>
      </details>
      <p className="text-[13px] text-[#6B675F]">You’re signed in as <b>{email}</b>. That’s the email you’ll use for the board.</p>
      <button disabled={busy} className="w-full rounded-lg bg-[#0B1B2B] py-3 font-semibold text-white disabled:opacity-50">{busy ? 'Setting it up…' : 'Create our Boardroom'}</button>
      {err && <p className="text-sm text-[#8E3A28]">{err}</p>}
    </form>
  );
}

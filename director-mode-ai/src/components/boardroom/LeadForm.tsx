'use client';

import { useState } from 'react';
import { inputCls, Field } from './ui';

export default function LeadForm() {
  const [f, setF] = useState({ name: '', email: '', club: '', role: 'Board president', message: '', website: '' });
  const [state, setState] = useState<'idle' | 'busy' | 'done' | 'error'>('idle');
  const [err, setErr] = useState('');
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setState('busy');
    const r = await fetch('/api/boardroom/lead', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(f) });
    if (r.ok) setState('done'); else { setErr((await r.json().catch(() => ({}))).error ?? 'Something went wrong.'); setState('error'); }
  }
  if (state === 'done') return <div className="text-center"><p className="font-br-serif text-2xl font-semibold">Thank you.</p><p className="mt-2 text-[#5C5A55]">We’ll be in touch within a business day. In the meantime, <a href="/boardroom/demo" className="font-semibold text-[#7A5C2E] underline">try the demo board</a>.</p></div>;
  return (
    <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
      <Field label="Your name"><input required className={inputCls} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
      <Field label="Email"><input required type="email" className={inputCls} value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
      <Field label="Club"><input required className={inputCls} value={f.club} onChange={(e) => setF({ ...f, club: e.target.value })} /></Field>
      <Field label="Your role"><select className={inputCls} value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })}>{['Board president', 'Board secretary', 'Treasurer', 'Director', 'General manager', 'Other'].map((x) => <option key={x}>{x}</option>)}</select></Field>
      <div className="sm:col-span-2"><Field label="Anything we should know (optional)"><textarea rows={3} className={inputCls} value={f.message} onChange={(e) => setF({ ...f, message: e.target.value })} placeholder="Board size, club type, the thing that keeps going wrong…" /></Field></div>
      <input tabIndex={-1} autoComplete="off" className="hidden" value={f.website} onChange={(e) => setF({ ...f, website: e.target.value })} aria-hidden />
      <div className="sm:col-span-2">
        <button disabled={state === 'busy'} className="w-full rounded-lg bg-[#0B1B2B] py-3 font-semibold text-white disabled:opacity-50">{state === 'busy' ? 'Sending…' : 'Start my club’s Boardroom'}</button>
        {state === 'error' && <p className="mt-2 text-sm text-[#8E3A28]">{err}</p>}
      </div>
    </form>
  );
}

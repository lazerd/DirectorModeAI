'use client';

import { useEffect, useRef, useState } from 'react';
import { btnCls, inputCls } from './kit';

async function post(body: Record<string, unknown>) {
  const r = await fetch('/api/boardroom/signin-code', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'Something went wrong.');
  return j;
}

/** The code screen shown before Boardroom opens, when this person needs a sign-in code on this device (boardroom_024). */
export function SigninCodeScreen({ email, club, why }: { email: string; club: string; why: 'role' | 'club' | 'self' | null }) {
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState<'send' | 'verify' | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const sent = useRef(false);
  async function send() {
    setBusy('send'); setError(null);
    try { await post({ op: 'send' }); setMsg(`We emailed a 6-digit code to ${email}. It expires in 10 minutes.`); }
    catch (e: any) { setError(e.message); } finally { setBusy(null); }
  }
  useEffect(() => { if (!sent.current) { sent.current = true; send(); } }, []); // eslint-disable-line react-hooks/exhaustive-deps
  async function verify() {
    setBusy('verify'); setError(null);
    try { await post({ op: 'verify', code }); window.location.reload(); }
    catch (e: any) { setError(e.message); setBusy(null); }
  }
  const reason = why === 'role' ? 'Your role on the board needs a sign-in code.' : why === 'club' ? `${club} asks everyone to use a sign-in code.` : 'You turned on sign-in codes for your account.';
  return (
    <main className="mx-auto max-w-md px-6 py-20">
      <p className="text-sm font-semibold uppercase tracking-wide text-[#7A5C2E]">{club}</p>
      <h1 className="mt-2 font-br-serif text-3xl font-semibold">Enter your sign-in code</h1>
      <p className="mt-3 text-[#5C5A55]">{reason} We’ll remember this device for 30 days.</p>
      <form className="mt-6 space-y-3" onSubmit={(e) => { e.preventDefault(); if (!busy) verify(); }}>
        <label className="block text-sm font-semibold text-[#55534E]" htmlFor="br-code">6-digit code</label>
        <input id="br-code" autoFocus inputMode="numeric" autoComplete="one-time-code" maxLength={7} className={`${inputCls} text-center font-mono text-2xl tracking-[0.4em]`} value={code} onChange={(e) => setCode(e.target.value)} />
        <button type="submit" disabled={!!busy || code.replace(/\D/g, '').length !== 6} className={btnCls('primary', 'w-full')}>{busy === 'verify' ? 'Checking…' : 'Continue'}</button>
      </form>
      {msg && !error && <p className="mt-4 text-sm text-[#2F5D45]" aria-live="polite">{msg}</p>}
      {error && <p role="alert" className="mt-4 rounded-lg bg-[#FBF1EE] px-3 py-2 text-sm text-[#8E3A28]">{error}</p>}
      <p className="mt-6 text-sm text-[#6B675F]">No email? Check your spam folder, or <button type="button" disabled={!!busy} onClick={send} className="font-semibold text-[#7A5C2E] underline disabled:opacity-50">{busy === 'send' ? 'sending…' : 'send a new code'}</button>.</p>
      <p className="mt-2 text-sm text-[#6B675F]">Signed in as {email}. <button type="button" onClick={async () => { await post({ op: 'sign_out' }).catch(() => {}); window.location.href = '/login?next=/boardroom/app'; }} className="underline">Not you? Sign out</button></p>
    </main>
  );
}

/** Security page: this person's own sign-in code setting and "Sign out of all devices". */
export function SigninCodeSettings({ required, why, optIn }: { required: boolean; why: 'role' | 'club' | 'self' | null; optIn: boolean }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [on, setOn] = useState(optIn);
  const [confirmOut, setConfirmOut] = useState(false);
  async function run(key: string, body: Record<string, unknown>, after?: () => void) {
    setBusy(key); setError(null);
    try { await post(body); after?.(); } catch (e: any) { setError(e.message); } finally { setBusy(null); }
  }
  const forced = required && why !== 'self';
  return (
    <div className="space-y-4">
      <p className="text-[15px] text-[#5C5A55]">
        {forced
          ? why === 'role' ? 'Your role needs a code: after you sign in, we email you a 6-digit code before Boardroom opens. A device is remembered for 30 days.' : 'Your club asks everyone to use a code: after you sign in, we email you a 6-digit code before Boardroom opens. A device is remembered for 30 days.'
          : on ? 'On for your account: after you sign in, we email you a 6-digit code before Boardroom opens. A device is remembered for 30 days.' : 'Off for your account. Turn it on and, after you sign in, we’ll email you a 6-digit code before Boardroom opens.'}
      </p>
      <div className="flex flex-wrap gap-2">
        {!forced && <button type="button" disabled={!!busy} onClick={() => run('opt', { op: 'opt_in', on: !on }, () => setOn(!on))} className={btnCls('secondary')}>{busy === 'opt' ? 'Saving…' : on ? 'Turn off sign-in codes' : 'Turn on sign-in codes'}</button>}
        {!confirmOut
          ? <button type="button" onClick={() => setConfirmOut(true)} className={btnCls('secondary')}>Sign out of all devices</button>
          : <button type="button" disabled={!!busy} onClick={() => run('out', { op: 'sign_out_everywhere' }, () => { window.location.href = '/login?next=/boardroom/app'; })} className={btnCls('danger')}>{busy === 'out' ? 'Signing out…' : 'Yes, sign me out everywhere'}</button>}
      </div>
      {confirmOut && <p className="text-[14px] text-[#6B675F]">This signs you out here and on every other phone and computer, and forgets every remembered device, so you’ll need a new code next time.</p>}
      {error && <p role="alert" className="text-sm text-[#8E3A28]">{error}</p>}
    </div>
  );
}

/** Security page, officers: "Require a sign-in code for everyone". */
export function RequireCodeForEveryone({ initial, canEdit }: { initial: boolean; canEdit: boolean }) {
  const [on, setOn] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function toggle() {
    setBusy(true); setError(null);
    try {
      const r = await fetch('/api/boardroom/act', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ op: 'signin_code_policy', require_all: !on }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || 'Something went wrong.');
      setOn(!on);
    } catch (e: any) { setError(e.message); } finally { setBusy(false); }
  }
  return (
    <div className="mt-5 border-t border-[#EFE9DE] pt-4">
      <h3 className="text-[15px] font-semibold text-[#0B1B2B]">Require a sign-in code for everyone</h3>
      <p className="mt-1 text-[15px] text-[#5C5A55]">{on ? 'On: every director and officer gets a code by email after signing in.' : 'Off: the president, GM and administrators always need a code; directors choose for themselves.'}</p>
      {canEdit && <button type="button" disabled={busy} onClick={toggle} className={btnCls('secondary', 'mt-3')}>{busy ? 'Saving…' : on ? 'Turn off for everyone' : 'Require it for everyone'}</button>}
      {error && <p role="alert" className="mt-2 text-sm text-[#8E3A28]">{error}</p>}
    </div>
  );
}

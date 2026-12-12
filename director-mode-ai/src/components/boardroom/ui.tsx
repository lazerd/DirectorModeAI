'use client';

import { useRouter } from 'next/navigation';
import { useState, type ReactNode } from 'react';

export * from './kit';
import { btnCls, type ButtonKind } from './kit';

/**
 * Round 10: on a demo board, the persona this page was rendered for ("Act as"). Every action sends it, and the
 * server refuses one whose session persona differs (another tab switched persona), so the page never shows Pat
 * selected while the server records Morgan. Who confirms is always the server session, never this value.
 */
let actingAsShown: string | undefined;
export function setActingAsShown(id: string | null | undefined) { actingAsShown = id ?? ''; }
export async function act<T = any>(op: string, body: Record<string, unknown> = {}): Promise<T> {
  const r = await fetch('/api/boardroom/act', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ op, ...body, ...(actingAsShown !== undefined && op !== 'act_as' ? { _as: actingAsShown } : {}) }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'Something went wrong.');
  return j as T;
}

/** Run an op, show its error, refresh the server data on success. */
export function useAct() {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  async function run<T = any>(op: string, body: Record<string, unknown> = {}, opts: { refresh?: boolean; key?: string } = {}): Promise<T | null> {
    setBusy(opts.key ?? op); setError(null);
    try {
      const r = await act<T>(op, body);
      if (opts.refresh !== false) router.refresh();
      return r;
    } catch (e: any) { setError(e.message); return null; } finally { setBusy(null); }
  }
  return { run, busy, error, setError };
}

export function Button({ children, onClick, kind = 'primary', disabled, type = 'button', busy, className = '', ...rest }: { children: ReactNode; onClick?: () => void; kind?: ButtonKind; disabled?: boolean; type?: 'button' | 'submit'; busy?: boolean; className?: string; 'aria-label'?: string; 'aria-expanded'?: boolean; 'aria-controls'?: string }) {
  return <button type={type} onClick={onClick} disabled={disabled || busy} aria-busy={busy || undefined} className={btnCls(kind, className)} {...rest}>{busy ? 'Working…' : children}</button>;
}

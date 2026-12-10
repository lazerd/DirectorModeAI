'use client';

import { useRouter } from 'next/navigation';
import { useState, type ReactNode } from 'react';

export * from './kit';

export async function act<T = any>(op: string, body: Record<string, unknown> = {}): Promise<T> {
  const r = await fetch('/api/boardroom/act', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ op, ...body }) });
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

export function Button({ children, onClick, kind = 'primary', disabled, type = 'button', busy, className = '' }: { children: ReactNode; onClick?: () => void; kind?: 'primary' | 'secondary' | 'ghost' | 'danger' | 'brass'; disabled?: boolean; type?: 'button' | 'submit'; busy?: boolean; className?: string }) {
  const k = {
    primary: 'bg-[#0B1B2B] text-white hover:bg-[#1A2F45]', brass: 'bg-[#B08D57] text-white hover:bg-[#9A7843]',
    secondary: 'bg-white text-[#0B1B2B] ring-1 ring-[#D9D1C2] hover:bg-[#FAF7F1]', ghost: 'text-[#0B1B2B] hover:bg-[#F3EFE7]', danger: 'bg-white text-[#8E3A28] ring-1 ring-[#EFCFC6] hover:bg-[#FBF1EE]',
  }[kind];
  return <button type={type} onClick={onClick} disabled={disabled || busy} className={`inline-flex items-center justify-center gap-2 rounded-lg px-3.5 py-2 text-sm font-semibold transition disabled:opacity-50 ${k} ${className}`}>{busy ? 'Working…' : children}</button>;
}


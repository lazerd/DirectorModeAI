'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { act } from './ui';

const NAV = [
  { href: '/boardroom/app', label: 'Home', icon: 'M3 11l9-7 9 7v9a1 1 0 01-1 1h-5v-6H9v6H4a1 1 0 01-1-1z' },
  { href: '/boardroom/app/ask', label: 'Ask the Club', icon: 'M4 5h16v11H8l-4 4z' },
  { href: '/boardroom/app/meetings', label: 'Meetings & Minutes', icon: 'M4 6h16M4 6v14h16V6M8 3v6m8-6v6' },
  { href: '/boardroom/app/motions', label: 'Motions & Votes', icon: 'M5 12l4 4L19 6' },
  { href: '/boardroom/app/decisions', label: 'Decisions', icon: 'M6 4h12v16l-6-4-6 4z' },
  { href: '/boardroom/app/governance', label: 'Governance', icon: 'M12 3l8 4v2H4V7zM5 10v8m4-8v8m6-8v8m4-8v8M3 20h18' },
  { href: '/boardroom/app/financials', label: 'Financials', icon: 'M4 19V9m6 10V5m6 14v-7m6 7H2', finance: true },
  { href: '/boardroom/app/capital', label: 'Capital & Reserves', icon: 'M3 21h18M5 21V10l7-5 7 5v11M9 21v-6h6v6', finance: true },
  { href: '/boardroom/app/benchmarks', label: 'Benchmarks', icon: 'M4 20h16M7 16v-4m5 4V8m5 8v-6', finance: true },
  { href: '/boardroom/app/objectives', label: 'Strategic Plan', icon: 'M12 21a9 9 0 100-18 9 9 0 000 18zm0-4a5 5 0 100-10 5 5 0 000 10zm0-4a1 1 0 100-2 1 1 0 000 2z' },
  { href: '/boardroom/app/actions', label: 'Assignments', icon: 'M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01' },
  { href: '/boardroom/app/people', label: 'Board & Onboarding', icon: 'M16 11a4 4 0 10-8 0 4 4 0 008 0zM4 21a8 8 0 0116 0' },
];

export function BoardNav({ finance, mobile }: { finance: boolean; mobile?: boolean }) {
  const path = usePathname();
  const items = NAV.filter((n) => !n.finance || finance);
  const isActive = (href: string) => (href === '/boardroom/app' ? path === href : path.startsWith(href));
  if (mobile) {
    return (
      <nav className="flex gap-1 overflow-x-auto border-b border-[#E4DDD0] bg-[#0B1B2B] px-3 py-2">
        {items.map((n) => <Link key={n.href} href={n.href} className={`whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-semibold ${isActive(n.href) ? 'bg-white text-[#0B1B2B]' : 'text-white/80'}`}>{n.label}</Link>)}
      </nav>
    );
  }
  return (
    <nav className="mt-4 space-y-0.5 px-3">
      {items.map((n) => (
        <Link key={n.href} href={n.href} className={`flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition ${isActive(n.href) ? 'bg-white/10 font-semibold text-white' : 'text-white/70 hover:bg-white/5 hover:text-white'}`}>
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={n.icon} /></svg>
          {n.label}
        </Link>
      ))}
    </nav>
  );
}

export function OrgSwitcher({ orgs, current }: { orgs: { id: string; name: string }[]; current: string }) {
  const router = useRouter();
  if (orgs.length < 2) return <div className="rounded-lg bg-white/5 px-3 py-2 text-sm font-semibold">{orgs[0]?.name}</div>;
  return (
    <select value={current} onChange={async (e) => { await act('switch_org', { org_id: e.target.value }); router.refresh(); }} className="w-full rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-sm font-semibold text-white">
      {orgs.map((o) => <option key={o.id} value={o.id} className="text-black">{o.name}</option>)}
    </select>
  );
}

export function ActAsBar({ personas, acting }: { personas: { id: string; name: string; role: string }[]; acting: string | null }) {
  const router = useRouter();
  return (
    <span className="ml-3 inline-flex items-center gap-2">
      <span>Act as:</span>
      <select value={acting ?? ''} onChange={async (e) => { await act('act_as', { person_id: e.target.value || null }); router.refresh(); }} className="rounded border border-[#E3D2B0] bg-white px-2 py-0.5 text-xs">
        <option value="">Myself (administrator)</option>
        {personas.map((p) => <option key={p.id} value={p.id}>{p.name}{p.role ? ` · ${p.role}` : ''}</option>)}
      </select>
    </span>
  );
}

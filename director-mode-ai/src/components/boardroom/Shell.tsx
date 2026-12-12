'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useId, useState } from 'react';
import { act } from './ui';

type NavItem = { href: string; label: string; icon: string; finance?: boolean };

/** Four groups instead of a flat list of twelve, so a volunteer director can find their way on day one. */
const GROUPS: { label: string; items: NavItem[] }[] = [
  { label: 'Board business', items: [
    { href: '/boardroom/app', label: 'Home', icon: 'M3 11l9-7 9 7v9a1 1 0 01-1 1h-5v-6H9v6H4a1 1 0 01-1-1z' },
    { href: '/boardroom/app/meetings', label: 'Meetings', icon: 'M4 6h16M4 6v14h16V6M8 3v6m8-6v6' },
    { href: '/boardroom/app/motions', label: 'Motions & votes', icon: 'M5 12l4 4L19 6' },
    { href: '/boardroom/app/actions', label: 'Assignments', icon: 'M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01' },
  ] },
  { label: 'Club knowledge', items: [
    { href: '/boardroom/app/ask', label: 'Ask the Club', icon: 'M4 5h16v11H8l-4 4z' },
    { href: '/boardroom/app/decisions', label: 'Decisions', icon: 'M6 4h12v16l-6-4-6 4z' },
    { href: '/boardroom/app/decisions/in-force', label: 'In force now', icon: 'M7 3h10v18H7zM10 12l2 2 4-4' },
    { href: '/boardroom/app/governance', label: 'Governance', icon: 'M12 3l8 4v2H4V7zM5 10v8m4-8v8m6-8v8m4-8v8M3 20h18' },
  ] },
  { label: 'Planning', items: [
    { href: '/boardroom/app/financials', label: 'Financials', icon: 'M4 19V9m6 10V5m6 14v-7m6 7H2', finance: true },
    { href: '/boardroom/app/capital', label: 'Capital & reserves', icon: 'M3 21h18M5 21V10l7-5 7 5v11M9 21v-6h6v6', finance: true },
    { href: '/boardroom/app/benchmarks', label: 'Benchmarks', icon: 'M4 20h16M7 16v-4m5 4V8m5 8v-6', finance: true },
    { href: '/boardroom/app/objectives', label: 'Strategic plan', icon: 'M12 21a9 9 0 100-18 9 9 0 000 18zm0-4a5 5 0 100-10 5 5 0 000 10zm0-4a1 1 0 100-2 1 1 0 000 2z' },
  ] },
  { label: 'Administration', items: [
    { href: '/boardroom/app/people', label: 'Board & onboarding', icon: 'M16 11a4 4 0 10-8 0 4 4 0 008 0zM4 21a8 8 0 0116 0' },
    { href: '/boardroom/app/setup', label: 'Setup', icon: 'M12 15a3 3 0 100-6 3 3 0 000 6zM12 3v2m0 14v2M3 12h2m14 0h2M5.6 5.6L7 7m10 10l1.4 1.4M5.6 18.4L7 17M17 7l1.4-1.4' },
    { href: '/boardroom/app/connect', label: 'Connect AI', icon: 'M10 14a4 4 0 005.66 0l3-3a4 4 0 00-5.66-5.66l-1 1M14 10a4 4 0 00-5.66 0l-3 3a4 4 0 005.66 5.66l1-1' },
  ] },
];

/** The most specific nav entry that contains this path (so "In force now" wins over "Decisions"). */
function activeHref(path: string, hrefs: string[]) {
  let best = '';
  for (const h of hrefs) if ((path === h || (h !== '/boardroom/app' && path.startsWith(h + '/'))) && h.length > best.length) best = h;
  return best;
}

export function BoardNav({ finance, mobile }: { finance: boolean; mobile?: boolean }) {
  const path = usePathname() ?? '';
  const groups = GROUPS.map((g) => ({ ...g, items: g.items.filter((n) => !n.finance || finance) })).filter((g) => g.items.length);
  const all = groups.flatMap((g) => g.items);
  const current = activeHref(path, all.map((n) => n.href));
  const [open, setOpen] = useState(false);
  const menuId = useId();
  useEffect(() => setOpen(false), [path]);

  const list = (dark: boolean) => groups.map((g, gi) => (
    <div key={g.label} role="group" aria-labelledby={`${menuId}-g${gi}`} className={gi ? 'mt-5' : ''}>
      <p id={`${menuId}-g${gi}`} className={`px-3 pb-1 text-xs font-semibold ${dark ? 'text-[#C9B48C]' : 'text-[#8A6A3A]'}`}>{g.label}</p>
      <ul className="space-y-0.5">
        {g.items.map((n) => {
          const on = n.href === current;
          return (
            <li key={n.href}>
              <Link href={n.href} aria-current={on ? 'page' : undefined} className={`flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#D8BE8C] ${on ? 'bg-white/10 font-semibold text-white' : 'text-white/70 hover:bg-white/5 hover:text-white'}`}>
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={n.icon} /></svg>
                {n.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  ));

  if (mobile) {
    const here = all.find((n) => n.href === current)?.label ?? 'Boardroom';
    return (
      <nav aria-label="Boardroom" className="border-b border-[#E4DDD0] bg-[#0B1B2B] text-white">
        <div className="flex items-center justify-between px-4 py-2.5">
          <span className="font-br-serif text-base font-semibold">{here}</span>
          <button type="button" aria-expanded={open} aria-controls={`${menuId}-menu`} onClick={() => setOpen(!open)} className="rounded-md px-3 py-1.5 text-sm font-semibold ring-1 ring-white/25 hover:bg-white/5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#D8BE8C]">
            {open ? 'Close' : 'Menu'}
          </button>
        </div>
        <div id={`${menuId}-menu`} hidden={!open} className="max-h-[75vh] overflow-y-auto border-t border-white/10 px-3 pb-4 pt-3">{list(true)}</div>
      </nav>
    );
  }
  return <nav aria-label="Boardroom" className="mt-5 px-3">{list(true)}</nav>;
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

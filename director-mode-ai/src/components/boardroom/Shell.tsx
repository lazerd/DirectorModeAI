'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useId, useState } from 'react';
import { setActingAsShown, act } from './ui';

type NavItem = { href: string; label: string; icon: string; finance?: boolean; security?: boolean };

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
    { href: '/boardroom/app/security', label: 'Security & access', icon: 'M12 3l7 3v6c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6zM9 12l2 2 4-4', security: true },
  ] },
];

/** The most specific nav entry that contains this path (so "In force now" wins over "Decisions"). */
function activeHref(path: string, hrefs: string[]) {
  let best = '';
  for (const h of hrefs) if ((path === h || (h !== '/boardroom/app' && path.startsWith(h + '/'))) && h.length > best.length) best = h;
  return best;
}

/** Phone tabs: the four places a director goes most, with Ask in the centre. Everything else lives under More. */
const TABS: { href: string; label: string; icon: string }[] = [
  { href: '/boardroom/app', label: 'Home', icon: GROUPS[0].items[0].icon },
  { href: '/boardroom/app/meetings', label: 'Meetings', icon: GROUPS[0].items[1].icon },
  { href: '/boardroom/app/ask', label: 'Ask', icon: GROUPS[1].items[0].icon },
  { href: '/boardroom/app/actions', label: 'Tasks', icon: GROUPS[0].items[3].icon },
];

function Icon({ d, size = 20 }: { d: string; size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={d} /></svg>;
}

export function BoardNav({ finance, security = false, mobile, person, role }: { finance: boolean; security?: boolean; mobile?: boolean; person?: string; role?: string }) {
  const path = usePathname() ?? '';
  const groups = GROUPS.map((g) => ({ ...g, items: g.items.filter((n) => (!n.finance || finance) && (!n.security || security)) })).filter((g) => g.items.length);
  const all = groups.flatMap((g) => g.items);
  const current = activeHref(path, all.map((n) => n.href));
  const [open, setOpen] = useState(false);
  const menuId = useId();
  useEffect(() => setOpen(false), [path]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  const list = () => groups.map((g, gi) => (
    <div key={g.label} role="group" aria-labelledby={`${menuId}-g${gi}`} className={gi ? 'mt-5' : ''}>
      <p id={`${menuId}-g${gi}`} className="px-3 pb-1 text-[13px] font-semibold text-[#C9B48C]">{g.label}</p>
      <ul className="space-y-0.5">
        {g.items.map((n) => {
          const on = n.href === current;
          return (
            <li key={n.href}>
              <Link href={n.href} aria-current={on ? 'page' : undefined} className={`flex min-h-[44px] items-center gap-3 rounded-lg px-3 py-2 text-[15px] transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#D8BE8C] lg:min-h-[40px] ${on ? 'bg-white/10 font-semibold text-white' : 'text-white/75 hover:bg-white/5 hover:text-white'}`}>
                <Icon d={n.icon} size={18} />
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
    const tab = TABS.find((t) => t.href === current)?.href ?? (current ? 'more' : '');
    return (
      <>
        {/* Top bar: where you are. */}
        <div className="sticky top-0 z-30 flex min-h-[52px] items-center gap-2.5 border-b border-white/10 bg-[#0B1B2B] px-4 text-white">
          <Link href="/boardroom/app" aria-label="Boardroom home" className="flex h-11 w-11 shrink-0 items-center justify-center -ml-2"><MiniMark /></Link>
          <span className="truncate font-br-serif text-lg font-semibold">{here}</span>
        </div>

        {/* More: the full grouped navigation, as a sheet above the tab bar. */}
        {open && <button type="button" aria-label="Close menu" tabIndex={-1} onClick={() => setOpen(false)} className="fixed inset-0 z-40 bg-[#0B1B2B]/40" />}
        <div id={`${menuId}-menu`} hidden={!open} role="dialog" aria-label="All sections" className="fixed inset-x-0 bottom-[calc(64px+env(safe-area-inset-bottom))] z-50 max-h-[70vh] overflow-y-auto rounded-t-2xl border-t border-white/10 bg-[#0B1B2B] px-3 pb-5 pt-4 text-white">
          {list()}
          {person && (
            <div className="mt-5 border-t border-white/10 px-3 pt-4 text-sm">
              <p className="font-semibold">{person}</p>
              {role && <p className="text-white/65">{role}</p>}
              <p className="mt-2 text-white/65"><Link href="/boardroom/privacy" className="inline-block py-2 hover:underline">Privacy</Link> · <Link href="/boardroom/security" className="inline-block py-2 hover:underline">Security</Link> · <Link href="/boardroom/terms" className="inline-block py-2 hover:underline">Terms</Link> · <Link href="/boardroom/support" className="inline-block py-2 hover:underline">Support</Link></p>
            </div>
          )}
        </div>

        {/* Tab bar: Home · Meetings · Ask · Tasks · More, Ask in the centre. */}
        <nav aria-label="Boardroom" className="fixed inset-x-0 bottom-0 z-50 border-t border-white/10 bg-[#0B1B2B] pb-[env(safe-area-inset-bottom)] text-white">
          <ul className="mx-auto grid h-16 max-w-md grid-cols-5">
            {TABS.map((t, i) => {
              const on = tab === t.href && !open;
              const ask = i === 2;
              return (
                <li key={t.href}>
                  <Link href={t.href} aria-current={on ? 'page' : undefined} className={`relative flex h-full min-w-[44px] flex-col items-center justify-center gap-0.5 text-[13px] focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#D8BE8C] ${on ? 'font-semibold text-white' : 'text-white/70'}`}>
                    {/* Where you are: a short gold bar above the active tab, separate from Ask's always-gold circle. */}
                    {on && <span aria-hidden className="absolute left-1/2 top-0 h-[3px] w-8 -translate-x-1/2 rounded-b-full bg-[#D8BE8C]" />}
                    {ask ? (
                      <span className={`flex h-9 w-9 items-center justify-center rounded-full ${on ? 'bg-[#D8BE8C]' : 'bg-[#B08D57]'} text-[#0B1B2B]`}><Icon d={t.icon} size={18} /></span>
                    ) : (
                      <span className={`flex h-7 items-center ${on ? 'text-[#D8BE8C]' : ''}`}><Icon d={t.icon} /></span>
                    )}
                    {t.label}
                  </Link>
                </li>
              );
            })}
            <li>
              <button type="button" aria-expanded={open} aria-controls={`${menuId}-menu`} onClick={() => setOpen(!open)} className={`relative flex h-full w-full min-w-[44px] flex-col items-center justify-center gap-0.5 text-[13px] focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#D8BE8C] ${open || tab === 'more' ? 'font-semibold text-white' : 'text-white/70'}`}>
                {(open || tab === 'more') && <span aria-hidden className="absolute left-1/2 top-0 h-[3px] w-8 -translate-x-1/2 rounded-b-full bg-[#D8BE8C]" />}
                <span className={`flex h-7 items-center ${open || tab === 'more' ? 'text-[#D8BE8C]' : ''}`}><Icon d={open ? 'M6 6l12 12M18 6L6 18' : 'M4 7h16M4 12h16M4 17h16'} /></span>
                {open ? 'Close' : 'More'}
              </button>
            </li>
          </ul>
        </nav>
      </>
    );
  }
  return <nav aria-label="Boardroom" className="mt-5 px-3">{list()}</nav>;
}

function MiniMark() {
  return (
    <svg width="26" height="26" viewBox="0 0 32 32" aria-hidden>
      <rect x="1" y="1" width="30" height="30" rx="7" fill="#B08D57" />
      <path d="M8 22h16M10 22V13m4 9V13m4 9V13m4 9V13M7 12l9-5 9 5" stroke="#0B1B2B" strokeWidth="2" fill="none" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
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
  // Round 10: every action from this page says which persona it was shown for (the server refuses a mismatch).
  setActingAsShown(acting);
  return (
    <label className="inline-flex items-center gap-2">
      <span>Act as</span>
      <select value={acting ?? ''} onChange={async (e) => { await act('act_as', { person_id: e.target.value || null }); router.refresh(); }} className="min-h-[44px] rounded-md border border-[#E3D2B0] bg-white px-2 py-1 text-base sm:min-h-[36px] sm:text-[13px]">
        <option value="">Myself (administrator)</option>
        {personas.map((p) => <option key={p.id} value={p.id}>{p.name}{p.role ? ` · ${p.role}` : ''}</option>)}
      </select>
    </label>
  );
}

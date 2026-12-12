import Link from 'next/link';

/** The two ways into the decision log: everything ever decided, or only what's in force today. */
export function DecisionTabs({ active }: { active: 'all' | 'in_force' }) {
  const tab = (on: boolean) => `inline-flex min-h-[40px] items-center rounded-md px-4 text-[15px] font-semibold ${on ? 'bg-[#0B1B2B] text-white' : 'text-[#55534E] hover:bg-[#F3EFE7]'}`;
  return (
    <nav aria-label="Decision views" className="inline-flex gap-1 rounded-lg bg-white p-1 ring-1 ring-[#E4DDD0]">
      <Link href="/boardroom/app/decisions" aria-current={active === 'all' ? 'page' : undefined} className={tab(active === 'all')}>All decisions</Link>
      <Link href="/boardroom/app/decisions/in-force" aria-current={active === 'in_force' ? 'page' : undefined} className={tab(active === 'in_force')}>In force now</Link>
    </nav>
  );
}

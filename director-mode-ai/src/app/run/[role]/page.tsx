import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { SectionShell, ToolCard } from '@/components/shared/SectionLanding';
import { findRole, type Section } from '@/config/nav';

// Role landing (/run/gm, /run/tennis, /run/swim): every tool a role uses,
// grouped the way the rail groups them. Static /run/* section pages win over
// this dynamic segment, so /run/courts etc. are untouched. See ROLES in nav.ts.


export async function generateMetadata({ params }: { params: Promise<{ role: string }> }): Promise<Metadata> {
  const r = findRole((await params).role);
  return { title: r ? `${r.label} — ClubMode AI` : 'ClubMode AI' };
}

export default async function RolePage({ params }: { params: Promise<{ role: string }> }) {
  const role = findRole((await params).role);
  if (!role) notFound();
  const shell = { ...role, tools: [] } as unknown as Section;
  return (
    <SectionShell section={shell}>
      {role.groups.map((g, i) => (
        <div key={g.heading ?? i} className="mt-10">
          {g.heading && (
            <p className="mb-3 text-[11px] font-semibold uppercase tracking-[0.16em] text-white/35">{g.heading}</p>
          )}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {g.tools.map((t) => <ToolCard key={t.href + t.name} tool={t} />)}
          </div>
        </div>
      ))}
    </SectionShell>
  );
}

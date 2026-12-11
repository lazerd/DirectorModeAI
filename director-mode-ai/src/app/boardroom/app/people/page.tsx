import { getSession, activeRole, ROLE_LABEL } from '@/lib/boardroom/access';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { Badge, Card, PageHead, fmtDate } from '@/components/boardroom/kit';
import { CommitteeTool, OnboardingBrief, PersonAdd, PersonStatus, PollCreate, RoleEnd } from '@/components/boardroom/PeopleClient';

export const dynamic = 'force-dynamic';

export default async function People() {
  const s = await getSession();
  if (!s) return null;
  const db = getSupabaseAdmin();
  const { data: people } = await db.from('br_people').select('id, name, email, is_demo_persona, invited_at, joined_at, mcp_connected_at, mcp_client, br_roles(id, role, committee, voting, term_start, term_end)').eq('org_id', s.org.id).order('name');
  // Demo-board guests are prospects trying the product: never list them to each other.
  const visibleRoles = (p: any) => (p.br_roles ?? []).filter((r: any) => r.role !== 'guest' || s.can.owner);
  const rows = (people ?? []).map((p: any) => ({ ...p, active: visibleRoles(p).filter((r: any) => activeRole(r)), past: visibleRoles(p).filter((r: any) => !activeRole(r)) }));
  const current = rows.filter((p) => p.active.length).sort((a, b) => rank(a.active) - rank(b.active));
  const former = rows.filter((p) => !p.active.length && p.past.length);

  return (
    <div className="space-y-6">
      <PageHead eyebrow="Board & Onboarding" title="The board">{s.can.manage && <PersonAdd />}</PageHead>
      <Card title="Current board and staff">
        <ul className="divide-y divide-[#EFE9DE]">
          {current.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div>
                <p className="font-semibold">{p.name} {p.id === s.person.id && <span className="text-xs font-normal text-[#7A766C]">(you)</span>}</p>
                <p className="text-xs text-[#7A766C]">{s.can.manage && !p.is_demo_persona ? p.email : p.is_demo_persona ? 'Demo persona' : ''}</p>
                {s.can.manage && !p.is_demo_persona && !s.org.is_demo && <PersonStatus id={p.id} invitedAt={p.invited_at} joinedAt={p.joined_at} connectedAt={p.mcp_connected_at} client={p.mcp_client} canInvite={p.id !== s.realPerson?.id} />}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {p.active.map((r: any) => (
                  <span key={r.id} className="flex items-center gap-1">
                    <Badge tone={r.voting ? 'ink' : 'gray'}>{ROLE_LABEL[r.role] ?? r.role}{r.committee ? ` · ${r.committee}` : ''}</Badge>
                    {r.term_end && <span className="text-[11px] text-[#7A766C]">to {fmtDate(r.term_end)}</span>}
                    {s.can.manage && <RoleEnd id={r.id} />}
                  </span>
                ))}
              </div>
            </li>
          ))}
        </ul>
        {s.can.manage && !s.org.is_demo && <p className="mt-3 text-xs"><a href="/api/boardroom/export" className="font-semibold text-[#7A5C2E] underline">Download all of {s.org.name}’s Boardroom records</a> <span className="text-[#7A766C]">(one file, everything the board has put in)</span></p>}
        <p className="mt-3 text-xs text-[#7A766C]">Dark badges are voting seats. When a term ends, access to board-only material ends with it; the record of their votes stays.</p>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Your onboarding brief"><OnboardingBrief /></Card>
        <Card title="Committee recommendation"><CommitteeTool /></Card>
      </div>
      {s.can.manage && <Card title="Temperature check"><PollCreate /></Card>}

      {former.length > 0 && (
        <Card title="Former members">
          <ul className="space-y-1 text-sm">{former.map((p) => <li key={p.id}>{p.name} · {p.past.map((r: any) => `${ROLE_LABEL[r.role] ?? r.role} ${r.term_start.slice(0, 4)}–${r.term_end?.slice(0, 4) ?? ''}`).join(', ')}</li>)}</ul>
        </Card>
      )}
    </div>
  );
}

const ORDER = ['president', 'vice_president', 'secretary', 'treasurer', 'director', 'gm', 'committee_member', 'admin', 'guest'];
function rank(roles: any[]) { return Math.min(...roles.map((r) => (ORDER.indexOf(r.role) + 1) || 99)); }

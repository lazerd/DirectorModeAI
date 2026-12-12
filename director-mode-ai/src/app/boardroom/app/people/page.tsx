import Link from 'next/link';
import type { ReactNode } from 'react';
import { getSession, activeRole, ROLE_LABEL } from '@/lib/boardroom/access';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { Badge, Card, Empty, PageHead, T, fmtDate, linkCls } from '@/components/boardroom/kit';
import { CommitteeTool, OnboardingBrief, PersonAdd, PersonStatus, PollCreate, RoleMenu } from '@/components/boardroom/PeopleClient';
import { OFFICER_ROLES, rosterCheck, termRulesFrom } from '@/lib/boardroom/terms';
import { roleSurvivesRemoval } from '@/lib/boardroom/security';

export const dynamic = 'force-dynamic';

const TABS = [
  { key: 'board', label: 'Board & staff' },
  { key: 'terms', label: 'Terms & succession' },
  { key: 'invitations', label: 'Invitations' },
  { key: 'onboarding', label: 'Onboarding' },
] as const;
type TabKey = (typeof TABS)[number]['key'];

const OFFICES = new Set<string>(OFFICER_ROLES);
const SEATS = new Set<string>(['director', ...OFFICER_ROLES]);
/** "Oct 2027": term ends are read at a glance; the full date is in the details. */
const monthYear = (d: string | null | undefined) => (d ? new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' }) : '—');
const longMonthYear = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const initials = (name: string) => name.split(/\s+/).filter(Boolean).map((w) => w[0]).slice(0, 2).join('').toUpperCase();

type Line = {
  id: string; name: string; email: string; you: boolean; demo: boolean;
  boardRole: string; committee: string | null; directorEnds: string | null; officerEnds: string | null;
  seat: boolean; staff: boolean;
  roles: { id: string; label: string }[];
  person: any;
};

export default async function People({ searchParams }: { searchParams?: { tab?: string } }) {
  const s = await getSession();
  if (!s) return null;
  const tab: TabKey = (TABS.find((t) => t.key === searchParams?.tab)?.key ?? 'board') as TabKey;
  const db = getSupabaseAdmin();
  const { data: people } = await db.from('br_people').select('id, name, email, is_demo_persona, invited_at, joined_at, mcp_connected_at, mcp_client, access_removed_on, br_roles(id, role, committee, voting, term_start, term_end)').eq('org_id', s.org.id).order('name');
  // Demo-board guests are prospects trying the product: never list them to each other.
  const visibleRoles = (p: any) => (p.br_roles ?? []).filter((r: any) => r.role !== 'guest' || s.can.owner);
  const rows = (people ?? []).map((p: any) => ({ ...p, active: visibleRoles(p).filter((r: any) => activeRole(r) && roleSurvivesRemoval(r, p.access_removed_on)), past: visibleRoles(p).filter((r: any) => !(activeRole(r) && roleSurvivesRemoval(r, p.access_removed_on))) }));
  const current = rows.filter((p) => p.active.length).sort((a, b) => rank(a.active) - rank(b.active) || a.name.localeCompare(b.name));
  const former = rows.filter((p) => !p.active.length && p.past.length);
  // Terms check: does the roster match the club's own term rules (staggered director terms, one-year officers)?
  const { data: termRuleRows } = await db.from('br_rules').select('key, params, section_ref').eq('org_id', s.org.id).in('key', ['director_terms', 'officer_terms']);
  const termRules = termRulesFrom((termRuleRows ?? []) as any[]);
  const terms = rosterCheck(current.flatMap((p) => p.active.map((r: any) => ({ person_id: p.id, name: p.name, role: r.role, voting: r.voting, term_start: r.term_start, term_end: r.term_end }))), termRules);

  // One line per person: the seat (director role, or a voting office recorded as the seat), the office, the committee.
  const lines: Line[] = current.map((p) => {
    const seatRoles = p.active.filter((r: any) => r.voting && SEATS.has(r.role));
    const seat = seatRoles.find((r: any) => r.role === 'director') ?? seatRoles[0] ?? null;
    const office = p.active.find((r: any) => OFFICES.has(r.role)) ?? null;
    const committee = p.active.find((r: any) => r.committee)?.committee ?? null;
    const staff = !seat && p.active.some((r: any) => r.role === 'gm' || r.role === 'admin');
    const boardRole = office ? ROLE_LABEL[office.role] : seat ? 'Director' : ROLE_LABEL[p.active[0].role] ?? p.active[0].role;
    return {
      id: p.id, name: p.name, email: p.email, you: p.id === s.person.id, demo: !!p.is_demo_persona,
      boardRole, committee, directorEnds: seat?.term_end ?? null, officerEnds: office?.term_end ?? null, seat: !!seat, staff,
      roles: p.active.map((r: any) => ({ id: r.id, label: endLabel(r) })),
      person: p,
    };
  });
  const directors = lines.filter((l) => l.seat);
  const staff = lines.filter((l) => l.staff);
  const others = lines.filter((l) => !l.seat && !l.staff);
  const officers = current.filter((p) => p.active.some((r: any) => OFFICES.has(r.role))).length;
  // The next director seats to expire: the earliest month any seat ends.
  const upcoming = directors.map((d) => d.directorEnds).filter((d): d is string => !!d).sort();
  const nextMonth = upcoming[0]?.slice(0, 7);
  const expiring = nextMonth ? upcoming.filter((d) => d.startsWith(nextMonth)).length : 0;
  const summary = [
    `${directors.length} director${directors.length === 1 ? '' : 's'}`,
    `${officers} officer${officers === 1 ? '' : 's'}`,
    ...(nextMonth ? [`${expiring} seat${expiring === 1 ? '' : 's'} expiring in ${longMonthYear(`${nextMonth}-01`)}`] : []),
  ].join(' · ');
  const manageInvites = s.can.manage && !s.org.is_demo;

  const Avatar = ({ name, staff: st }: { name: string; staff?: boolean }) => (
    <span aria-hidden className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full font-br-serif text-[14px] font-semibold ${st ? 'bg-[#F1EEE8] text-[#5C5A55]' : 'bg-[#0B1B2B] text-[#E9D9B8]'}`}>{initials(name)}</span>
  );
  const Name = ({ l }: { l: Line }) => (
    <span className="min-w-0">
      <span className="block truncate text-[16px] font-semibold text-[#0B1B2B]">{l.name}{l.you && <span className="ml-1.5 text-[14px] font-normal text-[#6B675F]">(you)</span>}</span>
      {s.can.manage && !l.demo && <span className="block truncate text-[14px] text-[#6B675F]">{l.email}</span>}
    </span>
  );
  const COLS = 'md:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_minmax(0,1fr)_8.5rem_8.5rem_2.75rem]';
  const Roster = ({ title, list, note }: { title: string; list: Line[]; note?: string }) => (
    <section aria-label={title} className="overflow-hidden rounded-xl border border-[#E4DDD0] bg-white">
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[#EFE9DE] px-4 py-4 md:px-6">
        <h2 className={T.card}>{title}</h2>
        {note && <p className="text-[14px] text-[#6B675F]">{note}</p>}
      </div>
      <div aria-hidden className={`hidden gap-x-4 border-b border-[#EFE9DE] bg-[#FBF9F5] px-6 py-2.5 text-[13px] font-semibold text-[#6B675F] md:grid ${COLS}`}>
        <span>Person</span><span>Board role</span><span>Committee</span><span>Director term ends</span><span>Officer term ends</span><span />
      </div>
      <ul className="divide-y divide-[#EFE9DE]">
        {list.map((l) => {
          const menu = s.can.manage ? <RoleMenu name={l.name} roles={l.roles} /> : null;
          return (
            <li key={l.id}>
              {/* Desktop: one structured row. */}
              <div className={`hidden items-center gap-x-4 px-6 py-3.5 text-[15px] md:grid ${COLS}`}>
                <span className="flex min-w-0 items-center gap-3"><Avatar name={l.name} staff={l.staff} /><Name l={l} /></span>
                <span className="text-[#0B1B2B]">{l.boardRole}</span>
                <span className="text-[#3F3D39]">{l.committee ?? <span className="text-[#6B675F]">—</span>}</span>
                <span className="tabular-nums text-[#3F3D39]" title={l.directorEnds ? fmtDate(l.directorEnds, 'long') : undefined}>{l.directorEnds ? monthYear(l.directorEnds) : <span className="text-[#6B675F]">—</span>}</span>
                <span className="tabular-nums text-[#3F3D39]" title={l.officerEnds ? fmtDate(l.officerEnds, 'long') : undefined}>{l.officerEnds ? monthYear(l.officerEnds) : <span className="text-[#6B675F]">—</span>}</span>
                <span className="justify-self-end">{menu}</span>
              </div>
              {/* Phone: name and role; tap for terms. */}
              <details className="group md:hidden">
                <summary className="flex min-h-[56px] cursor-pointer list-none items-center gap-3 px-4 py-3 [&::-webkit-details-marker]:hidden">
                  <Avatar name={l.name} staff={l.staff} />
                  <span className="min-w-0 flex-1"><span className="block truncate text-[16px] font-semibold text-[#0B1B2B]">{l.name}{l.you && <span className="ml-1 text-[14px] font-normal text-[#6B675F]">(you)</span>}</span><span className="block text-[14px] text-[#5C5A55]">{l.boardRole}{l.committee ? ` · ${l.committee}` : ''}</span></span>
                  <span aria-hidden className="text-[#6B675F] transition-transform group-open:rotate-90">›</span>
                </summary>
                <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 px-4 pb-4 pl-[4.25rem] text-[15px]">
                  <dt className="text-[#6B675F]">Board role</dt><dd>{l.boardRole}</dd>
                  <dt className="text-[#6B675F]">Committee</dt><dd>{l.committee ?? '—'}</dd>
                  <dt className="text-[#6B675F]">Director term ends</dt><dd>{l.directorEnds ? fmtDate(l.directorEnds, 'long') : '—'}</dd>
                  <dt className="text-[#6B675F]">Officer term ends</dt><dd>{l.officerEnds ? fmtDate(l.officerEnds, 'long') : '—'}</dd>
                  {s.can.manage && !l.demo && <><dt className="text-[#6B675F]">Email</dt><dd className="break-all">{l.email}</dd></>}
                  {menu && <dd className="col-span-2 pt-1">{menu}</dd>}
                </dl>
              </details>
            </li>
          );
        })}
      </ul>
    </section>
  );

  const termStatus = !termRules
    ? <span className="text-[#6B675F]">Term rules aren’t on file yet</span>
    : terms.problems.length
      ? <Link href="?tab=terms" className="font-semibold text-[#8E3A28] underline underline-offset-2">{terms.problems.length} term {terms.problems.length === 1 ? 'issue' : 'issues'}: see Terms &amp; succession</Link>
      : <span className="font-semibold text-[#2F5D45]">✓ Terms match the bylaws</span>;

  let panel: ReactNode;
  if (tab === 'board') {
    panel = (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 rounded-xl border border-[#E4DDD0] bg-white px-4 py-4 md:px-6">
          <p className="font-br-serif text-[20px] font-semibold text-[#0B1B2B]">{summary}</p>
          <p className="text-[15px]">{termStatus}</p>
        </div>
        {s.org.is_demo && <p className="text-[14px] text-[#6B675F]"><Badge tone="brass">Sample roster</Badge> <span className="ml-1">Everyone listed here is fictional. Use “Act as” at the top of the page to see Boardroom as any of them.</span></p>}
        {directors.length > 0 && <Roster title="Voting directors" list={directors} note="Officers are elected from the directors, for their own terms." />}
        {staff.length > 0 && <Roster title="Staff" list={staff} note="Non-voting. Sees board material, never votes." />}
        {others.length > 0 && <Roster title="Committee members and guests" list={others} note="Non-voting." />}
        {former.length > 0 && <Former list={former} />}
        <p className="text-[14px] text-[#6B675F]">When a term ends, access to board-only material ends with it; the record of that person’s votes stays.{s.can.manage && <> <a href="/api/boardroom/export" className={`${linkCls} underline`}>Download all of {s.org.name}’s Boardroom records</a> (one file, everything the board has put in).</>}</p>
      </div>
    );
  } else if (tab === 'terms') {
    const byYear = new Map<string, string[]>();
    for (const d of directors) if (d.directorEnds) byYear.set(d.directorEnds.slice(0, 4), [...(byYear.get(d.directorEnds.slice(0, 4)) ?? []), d.name]);
    const officerLines = lines.filter((l) => l.officerEnds);
    panel = (
      <div className="space-y-6">
        <Card title="Terms check">
          {!termRules ? <p className="text-[15px] text-[#6B675F]">The bylaws’ term rules (how long directors and officers serve, and whether terms are staggered) aren’t on file, so terms aren’t checked yet.</p> : (
            <div className="space-y-2 text-[15px]">
              {terms.problems.length > 0 && (
                <>
                  <p className="font-semibold text-[#8E3A28]">{terms.problems.length} place{terms.problems.length === 1 ? '' : 's'} where the roster doesn’t match the bylaws</p>
                  <ul className="list-disc space-y-1 pl-5 text-[#3F3D39]">{terms.problems.map((t, i) => <li key={i}>{t}</li>)}</ul>
                  {s.can.manage && <p className="text-[14px] text-[#6B675F]">Fix the term dates on each role, or check the rule on the Governance page if the bylaws say something different.</p>}
                </>
              )}
              {terms.ok.map((t, i) => <p key={i} className="text-[#2F5D45]">✓ {t}</p>)}
            </div>
          )}
        </Card>
        <div className="grid gap-6 lg:grid-cols-2">
          <Card title="Director seats by year">
            {byYear.size === 0 ? <Empty>No director term end dates are on file.</Empty> : (
              <ul className="divide-y divide-[#EFE9DE] text-[15px]">
                {Array.from(byYear.entries()).sort().map(([y, names]) => (
                  <li key={y} className="flex gap-4 py-2.5"><span className="w-12 shrink-0 font-semibold tabular-nums text-[#0B1B2B]">{y}</span><span className="text-[#3F3D39]">{names.length} seat{names.length === 1 ? '' : 's'}: {names.join(', ')}</span></li>
                ))}
              </ul>
            )}
          </Card>
          <Card title="Officer terms">
            {officerLines.length === 0 ? <Empty>No officers are on file.</Empty> : (
              <ul className="divide-y divide-[#EFE9DE] text-[15px]">
                {officerLines.map((l) => <li key={l.id} className="flex justify-between gap-4 py-2.5"><span><span className="font-semibold text-[#0B1B2B]">{l.boardRole}</span> <span className="text-[#3F3D39]">{l.name}</span></span><span className="tabular-nums text-[#5C5A55]">ends {fmtDate(l.officerEnds, 'long')}</span></li>)}
              </ul>
            )}
            <p className="mt-3 text-[14px] text-[#6B675F]">An office is a separate appointment from a director seat, with its own term.</p>
          </Card>
        </div>
        {former.length > 0 && <Former list={former} open />}
      </div>
    );
  } else if (tab === 'invitations') {
    panel = (
      <Card title="Invitations and sign-in">
        {s.org.is_demo ? <Empty>On your own club, this is where you invite each director and see who has signed in and connected ChatGPT or Claude. The sample club’s people are fictional, so there’s no one to invite.</Empty>
          : !s.can.manage ? <Empty>The president, secretary or an administrator invites people to Boardroom.</Empty> : (
            <ul className="divide-y divide-[#EFE9DE]">
              {lines.map((l) => (
                <li key={l.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <span className="flex min-w-0 items-center gap-3"><Avatar name={l.name} staff={l.staff} /><span className="min-w-0"><span className="block text-[16px] font-semibold">{l.name}</span><span className="block text-[14px] text-[#6B675F]">{l.boardRole} · {l.email}</span></span></span>
                  {manageInvites && !l.demo && <PersonStatus id={l.id} invitedAt={l.person.invited_at} joinedAt={l.person.joined_at} connectedAt={l.person.mcp_connected_at} client={l.person.mcp_client} canInvite={l.id !== s.realPerson?.id} />}
                </li>
              ))}
            </ul>
          )}
      </Card>
    );
  } else {
    panel = (
      <div className="space-y-6">
        <div className="grid gap-6 lg:grid-cols-2">
          <Card title="Your onboarding brief"><OnboardingBrief /></Card>
          <Card title="Committee recommendation"><CommitteeTool /></Card>
        </div>
        {s.can.manage && <Card title="Temperature check"><PollCreate /></Card>}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHead eyebrow="Your club" title="Board & onboarding">{s.can.manage && <PersonAdd />}</PageHead>
      <nav aria-label="Board & onboarding sections" className="-mx-1 flex gap-1 overflow-x-auto border-b border-[#E4DDD0] px-1">
        {TABS.map((t) => {
          const on = t.key === tab;
          return (
            <Link key={t.key} href={t.key === 'board' ? '?' : `?tab=${t.key}`} aria-current={on ? 'page' : undefined} scroll={false}
              className={`-mb-px inline-flex min-h-[44px] shrink-0 items-center border-b-2 px-3.5 text-[15px] font-semibold ${on ? 'border-[#B08D57] text-[#0B1B2B]' : 'border-transparent text-[#6B675F] hover:text-[#0B1B2B]'}`}>
              {t.label}
            </Link>
          );
        })}
      </nav>
      {panel}
    </div>
  );
}

/** Former directors and officers: kept for the record, collapsed so they don't read as the current board. */
function Former({ list, open = false }: { list: any[]; open?: boolean }) {
  const span = (r: any) => `${ROLE_LABEL[r.role] ?? r.role} ${r.term_start.slice(0, 4)}–${r.term_end?.slice(0, 4) ?? ''}`;
  return (
    <details open={open} className="group rounded-xl border border-[#E4DDD0] bg-white">
      <summary className="flex min-h-[52px] cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 md:px-6 [&::-webkit-details-marker]:hidden">
        <span className="font-br-serif text-[18px] font-semibold text-[#0B1B2B]">Former directors <span className="font-sans text-[15px] font-normal text-[#6B675F]">({list.length})</span></span>
        <span aria-hidden className="text-[#6B675F] transition-transform group-open:rotate-90">›</span>
      </summary>
      <ul className="divide-y divide-[#EFE9DE] border-t border-[#EFE9DE] px-4 md:px-6">
        {list.map((p) => <li key={p.id} className="flex flex-wrap justify-between gap-2 py-2.5 text-[15px]"><span className="font-semibold text-[#3F3D39]">{p.name}</span><span className="text-[#6B675F]">{p.past.map(span).join(', ')}</span></li>)}
      </ul>
      <p className="border-t border-[#EFE9DE] px-4 py-3 text-[14px] text-[#6B675F] md:px-6">No access to board material. Their votes stay in the record.</p>
    </details>
  );
}

/** The explicit menu item that ends one role: "End director term", "End term as Treasurer". */
function endLabel(r: any) {
  if (r.role === 'director') return 'End director term';
  if (OFFICES.has(r.role)) return `End term as ${ROLE_LABEL[r.role]}`;
  if (r.role === 'committee_member') return `End ${r.committee ?? 'committee'} membership`;
  return `End ${ROLE_LABEL[r.role] ?? r.role} role`;
}

const ORDER = ['president', 'vice_president', 'secretary', 'treasurer', 'director', 'gm', 'committee_member', 'admin', 'guest'];
function rank(roles: any[]) { return Math.min(...roles.map((r) => (ORDER.indexOf(r.role) + 1) || 99)); }

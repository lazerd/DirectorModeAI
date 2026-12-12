import Link from 'next/link';
import { activeRole, getSession, todayISO } from '@/lib/boardroom/access';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { PageHead, fmtDate, linkCls, usd } from '@/components/boardroom/kit';
import { ActionEditor, ActionStatus, AssignmentsTable, ScrollToItem, type AssignmentRow, type FilterKey } from '@/components/boardroom/ActionsClient';
import { AttachForAssignment, ResetSample } from '@/components/boardroom/AttachMissing';
import { sampleHint } from '@/lib/boardroom/demo/hint';
import { assignmentsForVisitor } from '@/lib/boardroom/demo/visitor';
import { budgetLabel } from '@/lib/boardroom/assignmentText';
import { DEMO_PAPERS, PAPER_FOR_ASSIGNMENT, kindForAssignment, visibleToVisitor } from '@/lib/boardroom/demo/visible';

export const dynamic = 'force-dynamic';

/** Short due date for the table: "Dec 12", with the year only when it isn't this year. */
const shortDue = (d: string | null, today: string) => {
  if (!d) return 'No date';
  const opts: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric', timeZone: 'UTC', ...(d.slice(0, 4) !== today.slice(0, 4) ? { year: 'numeric' } : {}) };
  return new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', opts);
};

export default async function Actions({ searchParams }: { searchParams?: { item?: string } }) {
  const s = await getSession();
  if (!s) return null;
  // Linked from Home or a motion (one of "your" assignments): open on that assignment and highlight it.
  const focus = typeof searchParams?.item === 'string' ? searchParams.item : null;
  const db = getSupabaseAdmin();
  const [{ data: rawItems }, { data: people }] = await Promise.all([
    db.from('br_action_items').select('*, br_people(name), br_decisions(title, decided_on)').eq('org_id', s.org.id).order('due_date', { nullsFirst: false }),
    db.from('br_people').select('id, name, br_roles(role, term_start, term_end)').eq('org_id', s.org.id).order('name'),
  ]);
  // Sample board: a visitor's own sample paper closes the matching assignment, for that visitor only.
  const items = (await assignmentsForVisitor(s.org.id, s.org.is_demo, s.demoVisitor, (rawItems ?? []) as any[])) as any[];
  // Assignments linked to a motion (e.g. papers "Ready to decide?" is waiting for). Executive-session motions stay hidden.
  const motionIds = Array.from(new Set(items.map((a) => a.motion_id).filter(Boolean)));
  const [{ data: motions }, { data: papers }] = motionIds.length
    ? await Promise.all([
      db.from('br_motions').select('id, title, restricted, status').in('id', motionIds),
      db.from('br_attachments').select('id, motion_id, kind, title, url, created_at, demo_visitor').eq('org_id', s.org.id).eq('restricted', false).in('motion_id', motionIds),
    ])
    : [{ data: [] as any[] }, { data: [] as any[] }];
  const liveMotion = new Set(((motions ?? []) as any[]).filter((m) => ['draft', 'open'].includes(m.status) && (!m.restricted || s.can.restricted)).map((m) => m.id));
  const motionOf = new Map(((motions ?? []) as any[]).filter((m) => !m.restricted || s.can.restricted).map((m) => [m.id, m.title]));
  const visiblePapers = visibleToVisitor((papers ?? []) as any[], s.demoVisitor);
  const today = todayISO();
  // The owner picker lists only people serving now: directors whose terms ended (and demo guests) aren't offered.
  const P = ((people ?? []) as any[])
    .filter((p) => (p.br_roles ?? []).some((r: any) => r.role !== 'guest' && activeRole(r)))
    .map((p) => ({ id: p.id, name: p.name }));
  const canAdd = s.can.manage || s.can.vote || s.can.gm;

  const isReadiness = (a: any) => String(a.source_key ?? '').startsWith('readiness:');
  const blocking = (a: any) => a.status !== 'completed' && isReadiness(a) && liveMotion.has(a.motion_id);
  // How the paper an assignment waits for can be attached here. On the sample club, someone else's paper can't be
  // attached by this persona: that note moves out of the row into one demo hint above the table.
  const attachMode = (a: any): 'real' | 'demo' | 'demo_hint' | 'none' => {
    if (!blocking(a) || !kindForAssignment(a.source_key)) return 'none';
    if (s.org.is_demo) return a.owner_id === s.person.id && DEMO_PAPERS[a.source_key] ? 'demo' : 'demo_hint';
    return (a.owner_id === s.person.id || s.can.manage) && (s.can.manage || s.can.gm || s.can.treasurer) ? 'real' : 'none';
  };
  const attachFor = (a: any, compact = false) => {
    const mode = attachMode(a);
    if (mode === 'none' || mode === 'demo_hint') return null;
    return <AttachForAssignment motionId={a.motion_id} sourceKey={a.source_key} kind={kindForAssignment(a.source_key)!} motionTitle={motionOf.get(a.motion_id) ?? ''} mode={mode} ownerName={a.br_people?.name ?? null} compact={compact} />;
  };
  // Sample club: one line that speaks to whoever is acting (their own missing paper, else whom to switch to, else reset).
  const hint = s.org.is_demo ? sampleHint(s.person.id, items.filter((a) => DEMO_PAPERS[a.source_key] && liveMotion.has(a.motion_id))
    .map((a) => ({ ownerId: a.owner_id, ownerName: a.br_people?.name ?? null, done: a.status === 'completed', sourceKey: a.source_key }))) : null;
  const canReset = !!s.demoVisitor && !s.demoVisitor.startsWith('u:');

  const rows: AssignmentRow[] = items.map((a) => {
    const done = a.status === 'completed';
    const late = !done && !!a.due_date && a.due_date < today;
    const block = blocking(a);
    const mine = a.owner_id === s.person.id;
    const canUpdate = s.can.manage || mine;
    const mode = attachMode(a);
    const status = done ? 'completed' : late ? 'overdue' : block ? 'required' : a.status === 'blocked' ? 'blocked' : 'open';
    const action: AssignmentRow['action'] = mode === 'real' || mode === 'demo' ? 'attach' : canUpdate ? 'update' : 'view';
    const update = canUpdate ? (
      <ActionStatus a={{ id: a.id, title: a.title, owner_id: a.owner_id, owner_name: a.br_people?.name ?? null, due_date: a.due_date, status: a.status, notes: a.notes, budget: a.budget_cents, spent: a.spent_cents }} people={P} extra={attachFor(a, true)} />
    ) : undefined;
    const want = a.source_key ? PAPER_FOR_ASSIGNMENT[a.source_key] : null;
    const attached = a.motion_id ? visiblePapers.filter((p) => p.motion_id === a.motion_id && (want ? want.test.test(`${p.kind ?? ''} ${p.title}`) : false)) : [];
    const motionTitle = a.motion_id ? motionOf.get(a.motion_id) : null;

    const detail = (
      <div className="grid gap-6 text-[15px] leading-relaxed text-[#3F3D39] lg:grid-cols-[minmax(0,1fr)_16rem]">
        <div className="space-y-4">
          {a.notes ? <p className="max-w-prose">{a.notes}</p> : null}
          {(motionTitle || a.br_decisions?.title) && (
            <div>
              <p className="text-[13px] font-semibold text-[#6B675F]">{motionTitle ? (isReadiness(a) ? 'Needed before the board decides' : 'From the motion') : 'From the decision'}</p>
              {motionTitle
                ? <Link className={`${linkCls} underline`} href={`/boardroom/app/motions/${a.motion_id}`}>{motionTitle}</Link>
                : <p className="font-semibold text-[#0B1B2B]">{a.br_decisions.title}{a.br_decisions.decided_on ? <span className="font-normal text-[#6B675F]">, {fmtDate(a.br_decisions.decided_on)}</span> : null}</p>}
              {block && <p className="text-[14px] text-[#6B675F]">Closes by itself when the paper is attached.</p>}
            </div>
          )}
          {want && (
            <div>
              <p className="text-[13px] font-semibold text-[#6B675F]">Attachments</p>
              {attached.length
                ? <ul className="space-y-0.5">{attached.map((p) => <li key={p.id}>{p.url ? <a href={p.url} target="_blank" rel="noreferrer" className="underline">{p.title}</a> : p.title} <span className="text-[14px] text-[#6B675F]">· {fmtDate(p.created_at)}</span></li>)}</ul>
                : <p className="text-[#6B675F]">Nothing attached yet.</p>}
              {attachFor(a)}
            </div>
          )}
          {a.budget_cents ? (
            <p className="flex flex-wrap gap-x-3 gap-y-0.5">
              <span><span className="font-semibold text-[#3F3D39]">{budgetLabel(a.title)}:</span> <span className="tabular-nums">{usd(a.budget_cents)}</span></span>
              <span aria-hidden className="hidden text-[#B5AFA3] sm:inline">·</span>
              <span><span className="font-semibold text-[#3F3D39]">Spent to date:</span> <span className="tabular-nums">{usd(a.spent_cents ?? 0)}</span></span>
            </p>
          ) : null}
          {action !== 'update' && update && <div>{update}</div>}
        </div>
        <div>
          <p className="text-[13px] font-semibold text-[#6B675F]">History</p>
          <ol className="mt-1 space-y-1 border-l border-[#E4DDD0] pl-3 text-[14px]">
            {a.created_at && <li>Assigned {fmtDate(a.created_at)}{a.br_people?.name ? ` to ${a.br_people.name}` : ''}</li>}
            {a.due_date && <li className={late ? 'text-[#8E3A28]' : ''}>Due {fmtDate(a.due_date)}{late ? ' (passed)' : ''}</li>}
            {done && <li className="text-[#2F5D45]">Completed{a.completed_at ? ` ${fmtDate(a.completed_at)}` : ''}</li>}
          </ol>
        </div>
      </div>
    );

    return {
      id: a.id, title: a.title, owner: a.br_people?.name ?? 'Unassigned', due: shortDue(a.due_date, today), status, action, update, detail,
      in: { mine: mine && !done, open: !done, overdue: late, blocking: block, completed: done },
    };
  });

  const focusRow = focus ? rows.find((r) => r.id === focus) : null;
  const initial: FilterKey = focusRow ? (focusRow.in.open ? 'open' : 'completed') : 'open';

  return (
    <div className="space-y-6">
      <PageHead eyebrow="Follow-through" title="Assignments">{canAdd && <ActionEditor people={P} />}</PageHead>
      {focusRow && <ScrollToItem id={focusRow.id} />}
      {hint && (
        <div role="status" className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-[#E3D2B0] bg-[#FBF7EE] px-4 py-3 text-[15px] text-[#3F3D39]">
          <p><span className="font-semibold text-[#7A5C2E]">Sample club.</span> {hint.text}</p>
          {hint.reset && canReset && <ResetSample className="inline-flex min-h-[44px] items-center text-[#7A5C2E]" />}
        </div>
      )}
      <AssignmentsTable rows={rows} focus={focusRow?.id ?? null} initial={initial} />
    </div>
  );
}

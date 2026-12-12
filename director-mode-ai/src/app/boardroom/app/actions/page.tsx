import Link from 'next/link';
import { getSession, todayISO } from '@/lib/boardroom/access';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { Badge, Card, Empty, PageHead, STATUS_TONE, fmtDate, usd } from '@/components/boardroom/kit';
import { ActionEditor, ActionStatus, ScrollToItem } from '@/components/boardroom/ActionsClient';
import { AttachForAssignment } from '@/components/boardroom/AttachMissing';
import { assignmentsForVisitor } from '@/lib/boardroom/demo/visitor';
import { DEMO_PAPERS, kindForAssignment } from '@/lib/boardroom/demo/visible';

export const dynamic = 'force-dynamic';

export default async function Actions({ searchParams }: { searchParams?: { item?: string } }) {
  const s = await getSession();
  if (!s) return null;
  // Linked from Home (one of "your" assignments): open on that assignment and highlight it.
  const focus = typeof searchParams?.item === 'string' ? searchParams.item : null;
  const db = getSupabaseAdmin();
  const [{ data: rawItems }, { data: people }] = await Promise.all([
    db.from('br_action_items').select('*, br_people(name), br_decisions(title)').eq('org_id', s.org.id).order('due_date', { nullsFirst: false }),
    db.from('br_people').select('id, name').eq('org_id', s.org.id).order('name'),
  ]);
  // Sample board: a visitor's own sample paper closes the matching assignment, for that visitor only.
  const items = await assignmentsForVisitor(s.org.id, s.org.is_demo, s.demoVisitor, (rawItems ?? []) as any[]);
  // Assignments linked to a motion (e.g. papers "Ready to decide?" is waiting for). Executive-session motions stay hidden.
  const motionIds = Array.from(new Set((items ?? []).map((a: any) => a.motion_id).filter(Boolean)));
  const { data: motions } = motionIds.length ? await db.from('br_motions').select('id, title, restricted, status').in('id', motionIds) : { data: [] as any[] };
  const liveMotion = new Set(((motions ?? []) as any[]).filter((m) => ['draft', 'open'].includes(m.status) && (!m.restricted || s.can.restricted)).map((m) => m.id));
  const motionOf = new Map(((motions ?? []) as any[]).filter((m) => !m.restricted || s.can.restricted).map((m) => [m.id, m.title]));
  const today = todayISO();
  const open = (items ?? []).filter((a) => a.status !== 'completed');
  const done = (items ?? []).filter((a) => a.status === 'completed');
  const P = (people ?? []).map((p) => ({ id: p.id, name: p.name }));
  const canAdd = s.can.manage || s.can.vote || s.can.gm;

  // The paper a readiness-linked assignment waits for can be attached right here (and from Update); attaching it closes the assignment.
  const attachFor = (a: any) => a.status !== 'completed' && liveMotion.has(a.motion_id) && kindForAssignment(a.source_key) ? (
    <AttachForAssignment motionId={a.motion_id} sourceKey={a.source_key} kind={kindForAssignment(a.source_key)!} motionTitle={motionOf.get(a.motion_id) ?? ''}
      mode={s.org.is_demo ? (a.owner_id === s.person.id && DEMO_PAPERS[a.source_key] ? 'demo' : 'demo_hint') : (a.owner_id === s.person.id || s.can.manage) && (s.can.manage || s.can.gm || s.can.treasurer) ? 'real' : 'none'}
      ownerName={a.br_people?.name ?? null} />
  ) : null;

  const Row = ({ a }: { a: any }) => {
    const late = a.status !== 'completed' && a.due_date && a.due_date < today;
    const on = focus === a.id;
    return (
      <li id={`a-${a.id}`} aria-current={on ? 'true' : undefined} className={`flex scroll-mt-24 flex-wrap items-center justify-between gap-3 py-3 ${on ? '-mx-3 rounded-lg bg-[#FBF6EC] px-3 ring-2 ring-[#B08D57]' : ''}`}>
        <div className="min-w-0">
          <p className="font-semibold">{a.title}</p>
          {a.motion_id && motionOf.has(a.motion_id) && <p className="text-xs text-[#7A766C]">{String(a.source_key ?? '').startsWith('readiness:') ? 'Needed before the board decides ' : 'For the motion '}<Link className="font-semibold text-[#7A5C2E] hover:underline" href={`/boardroom/app/motions/${a.motion_id}`}>“{motionOf.get(a.motion_id)}”</Link>{String(a.source_key ?? '').startsWith('readiness:') ? '. Closes by itself when the paper is attached.' : ''}</p>}
          <p className="text-xs text-[#7A766C]">{a.br_people?.name ?? 'Unassigned'} · due {fmtDate(a.due_date)}{a.br_decisions?.title ? ` · from “${a.br_decisions.title}”` : ''}{a.budget_cents ? ` · ${usd(a.spent_cents ?? 0, { compact: true })} of ${usd(a.budget_cents, { compact: true })} spent` : ''}</p>
          {a.notes && <p className="mt-0.5 text-sm text-[#5C5A55]">{a.notes}</p>}
          {/* The paper this assignment waits for can be attached right here; attaching it closes the assignment. */}
          {attachFor(a)}
        </div>
        <div className="flex items-center gap-2">
          {late ? <Badge tone="red">overdue</Badge> : <Badge tone={STATUS_TONE[a.status]}>{a.status}</Badge>}
          {(s.can.manage || a.owner_id === s.person.id) && <ActionStatus a={{ id: a.id, title: a.title, owner_id: a.owner_id, due_date: a.due_date, status: a.status, notes: a.notes, budget: a.budget_cents, spent: a.spent_cents }} people={P} extra={attachFor(a)} />}
        </div>
      </li>
    );
  };

  return (
    <div className="space-y-6">
      <PageHead eyebrow="Follow-through" title="Assignments">{canAdd && <ActionEditor people={P} />}</PageHead>
      {focus && (items ?? []).some((a) => a.id === focus) && <ScrollToItem id={focus} />}
      <Card title={`Open (${open.length})`}>{open.length === 0 ? <Empty>Nothing open.</Empty> : <ul className="divide-y divide-[#EFE9DE]">{open.map((a) => <Row key={a.id} a={a} />)}</ul>}</Card>
      {done.length > 0 && <Card title={`Completed (${done.length})`}><ul className="divide-y divide-[#EFE9DE]">{done.map((a) => <Row key={a.id} a={a} />)}</ul></Card>}
    </div>
  );
}

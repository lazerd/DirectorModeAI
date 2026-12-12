import { activeRole, getSession, todayISO } from '@/lib/boardroom/access';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { Badge, Card, Empty, PageHead, T, fmtDate } from '@/components/boardroom/kit';
import { ObjectiveAdd, ObjectiveUpdate } from '@/components/boardroom/ObjectivesClient';
import { AREAS, STATUS } from '@/lib/boardroom/objectives';

export const dynamic = 'force-dynamic';
// Shared status colours, with "Completed" (not "Done") as everywhere else.
const OBJ: Record<string, { tone: string; label: string }> = { on_track: { tone: 'green', label: 'On track' }, at_risk: { tone: 'amber', label: 'At risk' }, off_track: { tone: 'red', label: 'Off track' }, done: { tone: 'gray', label: 'Completed' } };

export default async function Objectives() {
  const s = await getSession();
  if (!s) return null;
  const db = getSupabaseAdmin();
  const [{ data: rows }, { data: people }] = await Promise.all([
    db.from('br_objectives').select('*, br_people(name), br_meetings(id, title, starts_at), br_motions(id, title, status, restricted)').eq('org_id', s.org.id).order('target_date', { nullsFirst: false }),
    db.from('br_people').select('id, name, br_roles(role, term_start, term_end)').eq('org_id', s.org.id).order('name'),
  ]);
  // The owner picker lists only people serving now: directors whose terms ended (and demo guests) aren't offered.
  const P = ((people ?? []) as any[]).filter((p) => (p.br_roles ?? []).some((r: any) => r.role !== 'guest' && activeRole(r))).map((p) => ({ id: p.id, name: p.name }));
  // An objective still owned by someone whose term ended keeps that owner as an option, so an update never unassigns it.
  const pickFor = (o: any) => (o.owner_id && !P.some((p) => p.id === o.owner_id) ? [...P, { id: o.owner_id, name: `${o.br_people?.name ?? 'Former owner'} (term ended)` }] : P);
  const all = rows ?? [];
  const today = todayISO();
  const count = (k: string) => all.filter((o) => o.status === k).length;
  const areas = [...AREAS, ...new Set(all.map((o) => o.area).filter((a) => a && !AREAS.includes(a)))].filter((a) => all.some((o) => (o.area ?? 'Other') === a));
  const canEdit = (o: any) => s.can.manage || s.can.gm || o.owner_id === s.person.id;

  return (
    <div className="space-y-6">
      <PageHead eyebrow="Strategic plan" title="Board objectives">{(s.can.manage || s.can.gm) && <ObjectiveAdd people={P} />}</PageHead>
      <p className="max-w-3xl text-base text-[#55534E]">The few things this board has committed to getting done, with an owner, a target date and where each one stands. They stay here when officers rotate, so the next board picks up the plan instead of starting over. Directors can ask their AI assistant about any of them.</p>
      {all.length === 0 ? (
        <Card title="No objectives yet"><Empty>{s.can.manage || s.can.gm ? 'Add the three to six things the board most wants done this year or this plan period. Owners keep the status current; everyone sees it.' : 'The president, secretary or GM adds the board’s objectives here.'}</Empty></Card>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            {Object.entries(STATUS).map(([k, v]) => (
              <div key={k} className="rounded-xl border border-[#E4DDD0] bg-white px-4 py-4">
                <Badge tone={OBJ[k]?.tone}>{OBJ[k]?.label ?? v.label}</Badge>
                <p className={`mt-2 ${T.figure}`}>{count(k)}</p>
              </div>
            ))}
          </div>
          {areas.map((area) => (
            <Card key={area} title={area}>
              <ul className="divide-y divide-[#EFE9DE]">
                {all.filter((o) => (o.area ?? 'Other') === area).map((o) => {
                  const st = STATUS[o.status] ?? STATUS.on_track;
                  const late = o.status !== 'done' && o.target_date && o.target_date < today;
                  return (
                    <li key={o.id} className="py-4">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <p className="flex flex-wrap items-center gap-2 text-base font-semibold">{o.title}<Badge tone={OBJ[o.status]?.tone}>{OBJ[o.status]?.label ?? st.label}</Badge>{late && <Badge status="overdue">Past target</Badge>}</p>
                          {o.measure && <p className="mt-1 text-sm text-[#55534E]">Done when: {o.measure}</p>}
                          <p className="mt-0.5 text-[13px] text-[#6B675F]">{o.br_people?.name ?? 'No owner'}{o.committee ? ` · ${o.committee} committee` : ''} · target {fmtDate(o.target_date)} · updated {fmtDate(String(o.updated_at).slice(0, 10))}</p>
                          {o.blocker && o.status !== 'done' && <p className="mt-2 text-[15px] text-[#7A4F00]"><span className="font-semibold">Current blocker:</span> {o.blocker}</p>}
                          {o.update_note && <p className="mt-1 text-[15px]">{o.update_note}</p>}
                          {(o.br_meetings || (o.br_motions && (!o.br_motions.restricted || s.can.restricted))) && (
                            <p className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-[13px]">
                              <span className="text-[#6B675F]">Related decision:</span>
                              {o.br_meetings && <a className="font-semibold text-[#7A5C2E] underline underline-offset-2" href={`/boardroom/app/meetings/${o.br_meetings.id}`}>{o.br_meetings.title}, {fmtDate(o.br_meetings.starts_at)}</a>}
                              {o.br_motions && (!o.br_motions.restricted || s.can.restricted) && <a className="font-semibold text-[#7A5C2E] underline underline-offset-2" href={`/boardroom/app/motions/${o.br_motions.id}`}>Motion: {o.br_motions.title}</a>}
                            </p>
                          )}
                        </div>
                        <div className="flex w-full shrink-0 items-center gap-2 sm:w-40" aria-label={`${o.pct}% complete`}>
                          <div className="h-2 flex-1 overflow-hidden rounded-full bg-[#EFE9DE]"><div className={`h-full ${st.dot}`} style={{ width: `${o.pct}%` }} /></div>
                          <span className="w-9 text-right text-[13px] tabular-nums">{o.pct}%</span>
                        </div>
                      </div>
                      {canEdit(o) && <div className="mt-1"><ObjectiveUpdate o={{ id: o.id, title: o.title, area: o.area, measure: o.measure, owner_id: o.owner_id, committee: o.committee, status: o.status, pct: o.pct, target_date: o.target_date, update_note: o.update_note }} people={pickFor(o)} canRemove={s.can.manage} /></div>}
                    </li>
                  );
                })}
              </ul>
            </Card>
          ))}
        </>
      )}
    </div>
  );
}

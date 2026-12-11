import { getSession, todayISO } from '@/lib/boardroom/access';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { Card, Empty, PageHead, fmtDate } from '@/components/boardroom/kit';
import { ObjectiveAdd, ObjectiveUpdate } from '@/components/boardroom/ObjectivesClient';
import { AREAS, STATUS } from '@/lib/boardroom/objectives';

export const dynamic = 'force-dynamic';

export default async function Objectives() {
  const s = await getSession();
  if (!s) return null;
  const db = getSupabaseAdmin();
  const [{ data: rows }, { data: people }] = await Promise.all([
    db.from('br_objectives').select('*, br_people(name)').eq('org_id', s.org.id).order('target_date', { nullsFirst: false }),
    db.from('br_people').select('id, name').eq('org_id', s.org.id).order('name'),
  ]);
  const P = (people ?? []).map((p) => ({ id: p.id, name: p.name }));
  const all = rows ?? [];
  const today = todayISO();
  const count = (k: string) => all.filter((o) => o.status === k).length;
  const areas = [...AREAS, ...new Set(all.map((o) => o.area).filter((a) => a && !AREAS.includes(a)))].filter((a) => all.some((o) => (o.area ?? 'Other') === a));
  const canEdit = (o: any) => s.can.manage || s.can.gm || o.owner_id === s.person.id;

  return (
    <div className="space-y-6">
      <PageHead eyebrow="Strategic plan" title="Board objectives">{(s.can.manage || s.can.gm) && <ObjectiveAdd people={P} />}</PageHead>
      <p className="max-w-3xl text-sm text-[#5C5A55]">The few things this board has committed to getting done, with an owner, a target date and where each one stands. They stay here when officers rotate, so the next board picks up the plan instead of starting over. Directors can ask their AI assistant about any of them.</p>
      {all.length === 0 ? (
        <Card title="No objectives yet"><Empty>{s.can.manage || s.can.gm ? 'Add the three to six things the board most wants done this year or this plan period. Owners keep the status current; everyone sees it.' : 'The president, secretary or GM adds the board’s objectives here.'}</Empty></Card>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {Object.entries(STATUS).map(([k, v]) => (
              <div key={k} className="rounded-xl border border-[#E4DDD0] bg-white px-4 py-3">
                <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-[#6B675F]"><span className={`h-2.5 w-2.5 rounded-full ${v.dot}`} />{v.label}</p>
                <p className="mt-1 font-br-serif text-2xl font-semibold">{count(k)}</p>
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
                    <li key={o.id} className="py-3">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <p className="flex items-center gap-2 font-semibold"><span className={`h-2.5 w-2.5 shrink-0 rounded-full ${st.dot}`} title={st.label} />{o.title}</p>
                          {o.measure && <p className="mt-0.5 text-sm text-[#5C5A55]">Done when: {o.measure}</p>}
                          <p className="mt-0.5 text-xs text-[#7A766C]">{o.br_people?.name ?? 'No owner'}{o.committee ? ` · ${o.committee} committee` : ''} · target {fmtDate(o.target_date)}{late ? ' · past target' : ''} · updated {fmtDate(String(o.updated_at).slice(0, 10))}</p>
                          {o.update_note && <p className="mt-1 text-sm">{o.update_note}</p>}
                        </div>
                        <div className="flex w-40 shrink-0 items-center gap-2">
                          <div className="h-2 flex-1 overflow-hidden rounded-full bg-[#EFE9DE]"><div className={`h-full ${st.dot}`} style={{ width: `${o.pct}%` }} /></div>
                          <span className="w-9 text-right text-xs tabular-nums">{o.pct}%</span>
                        </div>
                      </div>
                      {canEdit(o) && <div className="mt-1"><ObjectiveUpdate o={{ id: o.id, title: o.title, area: o.area, measure: o.measure, owner_id: o.owner_id, committee: o.committee, status: o.status, pct: o.pct, target_date: o.target_date, update_note: o.update_note }} people={P} canRemove={s.can.manage} /></div>}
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

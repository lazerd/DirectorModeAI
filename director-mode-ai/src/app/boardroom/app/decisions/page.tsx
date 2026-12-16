import { getSession } from '@/lib/boardroom/access';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { terms } from '@/lib/boardroom/knowledge';
import { Badge, btnCls, Card, Empty, inputCls, PageHead, fmtDate, usd } from '@/components/boardroom/kit';
import { DecisionActions, DecisionAdd, PendingDecision } from '@/components/boardroom/DecisionsClient';
import KeepOutOfAi from '@/components/boardroom/KeepOutOfAi';
import { DecisionTabs } from './tabs';
import { decisionProvenance } from '@/lib/boardroom/provenance';
import { checkExcerpt, excerptLabel } from '@/lib/boardroom/excerpt';

export const dynamic = 'force-dynamic';

export default async function Decisions({ searchParams }: { searchParams: { q?: string; status?: string } }) {
  const s = await getSession();
  if (!s) return null;
  const db = getSupabaseAdmin();
  let qb = db.from('br_decisions').select('*').eq('org_id', s.org.id).order('decided_on', { ascending: false });
  if (!s.can.restricted) qb = qb.eq('restricted', false);
  const { data } = await qb;
  const all = data ?? [];
  // Minutes titles, so a decision taken from minutes links them by name.
  const minIds = Array.from(new Set(all.map((d) => d.minutes_id).filter(Boolean)));
  const { data: minRows } = minIds.length ? await db.from('br_minutes').select('id, title, meeting_date, body').in('id', minIds) : { data: [] as any[] };
  const minutesById = new Map(((minRows ?? []) as any[]).map((m) => [m.id, m]));
  const byId = new Map(all.map((d) => [d.id, d]));
  const pending = all.filter((d) => d.review_status === 'pending');
  let list = all.filter((d) => d.review_status === 'approved');
  const q = searchParams.q?.trim() ?? '';
  if (q) {
    const ts = terms(q);
    list = list.filter((d) => ts.some((t) => `${d.title} ${d.resolution} ${d.rationale ?? ''} ${(d.tags ?? []).join(' ')}`.toLowerCase().includes(t)));
  }
  if (searchParams.status === 'in_force') list = list.filter((d) => d.status === 'adopted' || d.status === 'amended');
  const earlierOf = (id: string) => all.filter((x) => x.superseded_by === id);

  return (
    <div className="space-y-6">
      <PageHead eyebrow="Institutional memory" title="Decision log">{s.can.secretary && <DecisionAdd />}</PageHead>
      <DecisionTabs active="all" />
      <form className="flex flex-wrap gap-3">
        <input name="q" defaultValue={q} aria-label="Search decisions" placeholder="Search decisions: pickleball, guest fees, reserves…" className={`${inputCls} min-w-0 flex-1 basis-full sm:basis-64`} />
        <select name="status" aria-label="Which decisions" defaultValue={searchParams.status ?? ''} className={`${inputCls} w-auto flex-1 sm:flex-none`}><option value="">All decisions</option><option value="in_force">In force only</option></select>
        <button className={btnCls('primary')}>Search</button>
      </form>

      {s.can.secretary && pending.length > 0 && (
        <Card title={`Waiting for the secretary’s review (${pending.length})`}>
          <p className="mb-4 text-[15px] text-[#55534E]">Pulled from approved minutes by AI. Each one shows the exact sentence it came from. Approve it into the permanent log or discard it.</p>
          <ul className="space-y-3">{pending.map((d) => <PendingDecision key={d.id} d={d} />)}</ul>
        </Card>
      )}

      <Card title={`${list.length} decision${list.length === 1 ? '' : 's'}`}>
        {list.length === 0 ? <Empty>No decisions match.</Empty> : (
          <ol className="relative space-y-6 border-l border-[#E4DDD0] pl-5 sm:pl-6">
            {list.map((d) => {
              const later = d.superseded_by ? byId.get(d.superseded_by) : null;
              const earlier = earlierOf(d.id);
              return (
                <li key={d.id} id={d.id} className="relative">
                  <span aria-hidden className={`absolute -left-[27px] top-2 h-3 w-3 rounded-full ring-4 ring-white sm:-left-[31px] ${d.status === 'adopted' ? 'bg-[#5B7B6A]' : 'bg-[#B5AFA3]'}`} />
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-br-serif text-xl font-semibold">{d.title}</p>
                    <Badge status={d.status} />
                    {d.restricted && <Badge status="executive" />}
                    {!d.restricted && <KeepOutOfAi kind="decision" id={d.id} excluded={!!d.ai_excluded} canEdit={(s.can.secretary || s.can.gm) && !s.org.is_demo} />}
                  </div>
                  <p className="mt-0.5 text-[13px] tabular-nums text-[#6B675F]">{fmtDate(d.decided_on, 'long')}{d.tally ? ` · ${d.tally.yes ?? 0}–${d.tally.no ?? 0}${d.tally.abstain ? `–${d.tally.abstain}` : ''}` : ''}{d.amount_cents ? ` · ${usd(d.amount_cents)}` : ''}</p>
                  <p className="mt-2 text-base">{d.resolution}</p>
                  {d.rationale && <p className="mt-1 text-sm text-[#5C5A55]"><span className="font-semibold">Why:</span> {d.rationale}</p>}
                  {(() => {
                    // Where this entry comes from: its motion, its minutes (and the sentence), or nothing attached.
                    const pv = decisionProvenance(d);
                    const mins = d.minutes_id ? minutesById.get(d.minutes_id) : null;
                    if (pv.historical) return <p className="mt-1.5 inline-flex rounded bg-[#FBF0D9] px-2 py-0.5 text-[13px] font-semibold text-[#8A5A00]">{pv.label}</p>;
                    // An excerpt is checked against the minutes it cites: continuous, or every gap marked with "…".
                    const chk = d.source_excerpt && mins?.body ? checkExcerpt(d.source_excerpt, mins.body) : null;
                    return (
                      <div className="mt-1.5 text-[13px] text-[#6B675F]">
                        <p>
                          {d.motion_id ? <a className="underline" href={`/boardroom/app/motions/${d.motion_id}`}>From the motion</a> : mins ? <a className="underline" href={`/boardroom/app/meetings#minutes-${mins.id}`}>From the {String(mins.title).replace(/^Regular Board Meeting, /, '')} minutes</a> : 'Source excerpt'}
                          {d.source_excerpt ? <>: <span className="font-br-serif italic">“{d.source_excerpt}”</span></> : null}
                        </p>
                        {chk && <p className={`mt-0.5 ${chk.kind === 'mismatch' ? 'font-semibold text-[#8E3A28]' : 'text-[#55534E]'}`}>{excerptLabel(chk)}</p>}
                      </div>
                    );
                  })()}
                  {later && <p className="mt-1.5 text-sm text-[#7A4F00]">Superseded by <a className="font-semibold underline" href={`#${later.id}`}>{later.title}</a> ({fmtDate(later.decided_on)}).</p>}
                  {earlier.map((e) => <p key={e.id} className="mt-1.5 text-[13px] text-[#6B675F]">Replaces <a className="underline" href={`#${e.id}`}>{e.title}</a> ({fmtDate(e.decided_on)}).</p>)}
                  {(d.tags ?? []).length > 0 && <div className="mt-2 flex flex-wrap gap-1">{d.tags.map((t: string) => <span key={t} className="rounded bg-[#F1EEE8] px-1.5 py-0.5 text-[13px] text-[#5C5A55]">{t}</span>)}</div>}
                  <DecisionActions d={{ id: d.id, status: d.status, restricted: d.restricted }} canWrite={s.can.gm || s.can.manage} canStatus={s.can.secretary} others={all.filter((x) => x.id !== d.id && x.review_status === 'approved').map((x) => ({ id: x.id, title: `${x.title} (${x.decided_on})` }))} />
                </li>
              );
            })}
          </ol>
        )}
      </Card>
    </div>
  );
}

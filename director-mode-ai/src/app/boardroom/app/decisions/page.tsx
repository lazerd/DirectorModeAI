import { getSession } from '@/lib/boardroom/access';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { terms } from '@/lib/boardroom/knowledge';
import { Badge, Card, Empty, PageHead, STATUS_TONE, fmtDate, label, usd } from '@/components/boardroom/kit';
import { DecisionActions, DecisionAdd, PendingDecision } from '@/components/boardroom/DecisionsClient';
import { DecisionTabs } from './tabs';

export const dynamic = 'force-dynamic';

export default async function Decisions({ searchParams }: { searchParams: { q?: string; status?: string } }) {
  const s = await getSession();
  if (!s) return null;
  const db = getSupabaseAdmin();
  let qb = db.from('br_decisions').select('*').eq('org_id', s.org.id).order('decided_on', { ascending: false });
  if (!s.can.restricted) qb = qb.eq('restricted', false);
  const { data } = await qb;
  const all = data ?? [];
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
      <form className="flex flex-wrap gap-2">
        <input name="q" defaultValue={q} placeholder="Search decisions: pickleball, guest fees, reserves…" className="min-w-[260px] flex-1 rounded-lg border border-[#D9D1C2] bg-white px-3 py-2 text-sm" />
        <select name="status" defaultValue={searchParams.status ?? ''} className="rounded-lg border border-[#D9D1C2] bg-white px-3 py-2 text-sm"><option value="">All decisions</option><option value="in_force">In force only</option></select>
        <button className="rounded-lg bg-[#0B1B2B] px-4 py-2 text-sm font-semibold text-white">Search</button>
      </form>

      {s.can.secretary && pending.length > 0 && (
        <Card title={`Waiting for the secretary’s review (${pending.length})`}>
          <p className="mb-3 text-sm text-[#5C5A55]">Pulled from approved minutes by AI. Each one shows the exact sentence it came from. Approve it into the permanent log or discard it.</p>
          <ul className="space-y-3">{pending.map((d) => <PendingDecision key={d.id} d={d} />)}</ul>
        </Card>
      )}

      <Card title={`${list.length} decision${list.length === 1 ? '' : 's'}`}>
        {list.length === 0 ? <Empty>No decisions match.</Empty> : (
          <ol className="relative space-y-5 border-l border-[#E4DDD0] pl-6">
            {list.map((d) => {
              const later = d.superseded_by ? byId.get(d.superseded_by) : null;
              const earlier = earlierOf(d.id);
              return (
                <li key={d.id} id={d.id} className="relative">
                  <span className={`absolute -left-[31px] top-1.5 h-3 w-3 rounded-full ring-4 ring-[#F7F4EE] ${d.status === 'adopted' ? 'bg-[#5B7B6A]' : d.status === 'defeated' ? 'bg-[#A24936]' : 'bg-[#B5AFA3]'}`} />
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-br-serif text-lg font-semibold">{d.title}</p>
                    <Badge tone={STATUS_TONE[d.status]}>{label(d.status)}</Badge>
                    {d.restricted && <Badge tone="red">Executive session</Badge>}
                  </div>
                  <p className="text-xs text-[#7A766C]">{fmtDate(d.decided_on, 'long')}{d.tally ? ` · ${d.tally.yes ?? 0}–${d.tally.no ?? 0}${d.tally.abstain ? `–${d.tally.abstain}` : ''}` : ''}{d.amount_cents ? ` · ${usd(d.amount_cents)}` : ''}</p>
                  <p className="mt-1.5 text-[15px]">{d.resolution}</p>
                  {d.rationale && <p className="mt-1 text-sm text-[#5C5A55]"><span className="font-semibold">Why:</span> {d.rationale}</p>}
                  {later && <p className="mt-1.5 text-sm text-[#8A5A00]">Superseded by <a className="font-semibold underline" href={`#${later.id}`}>{later.title}</a> ({fmtDate(later.decided_on)}).</p>}
                  {earlier.map((e) => <p key={e.id} className="mt-1.5 text-xs text-[#7A766C]">Replaces <a className="underline" href={`#${e.id}`}>{e.title}</a> ({fmtDate(e.decided_on)}).</p>)}
                  {(d.tags ?? []).length > 0 && <div className="mt-2 flex flex-wrap gap-1">{d.tags.map((t: string) => <span key={t} className="rounded bg-[#F1EEE8] px-1.5 py-0.5 text-[11px] text-[#5C5A55]">{t}</span>)}</div>}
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

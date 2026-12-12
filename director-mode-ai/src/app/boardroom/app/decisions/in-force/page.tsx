import Link from 'next/link';
import { getSession } from '@/lib/boardroom/access';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { groupInForce, sourceSentence, type Dec } from '@/lib/boardroom/inForce';
import { PageHead, fmtDate, usd } from '@/components/boardroom/kit';
import { DecisionTabs } from '../tabs';
import { historicalNote } from '@/lib/boardroom/provenance';

export const dynamic = 'force-dynamic';

const ASKS: Record<string, string> = {
  guests: 'What is our guest policy?',
  juniors: 'How many nonmembers can join junior programs?',
  authority: 'How much can the GM spend without the board?',
  reserves: 'What has the board committed to on reserves?',
  courts: 'What has the board agreed about courts and pickleball?',
  dues: 'Where do dues and the budget stand?',
  other: 'Everything else the board has decided and not replaced.',
};

const tally = (t: any) => (t ? `${t.yes ?? 0}–${t.no ?? 0}${t.abstain ? `, ${t.abstain} abstaining` : ''}` : null);

/** The policies in force today, by topic, with what each replaced and the sentence in the minutes behind it. */
export default async function InForce() {
  const s = await getSession();
  if (!s) return null;
  const db = getSupabaseAdmin();
  const [{ data }, { data: minutes }] = await Promise.all([
    db.from('br_decisions').select('*').eq('org_id', s.org.id).eq('restricted', false).eq('review_status', 'approved').order('decided_on', { ascending: false }),
    db.from('br_minutes').select('id, title, body').eq('org_id', s.org.id).eq('status', 'approved'),
  ]);
  const all = (data ?? []) as Dec[];
  const mins = new Map((minutes ?? []).map((m) => [m.id, m]));
  const groups = groupInForce(all);
  const source = (d: Dec) => {
    const m = d.minutes_id ? mins.get(d.minutes_id) : null;
    const text = sourceSentence(m?.body, d.resolution) || d.source_excerpt;
    return text ? { text, from: m ? m.title.replace(/^Regular Board Meeting, /, '') + ' minutes' : 'the minutes' } : null;
  };

  return (
    <div className="space-y-6">
      <PageHead eyebrow="Institutional memory" title="In force now" />
      <DecisionTabs active="in_force" />
      <p className="max-w-3xl text-base text-[#55534E]">The board’s standing decisions, by topic. Each shows the decision that set it, anything it replaced, and the sentence in the approved minutes that records it. Decisions that were later replaced appear only as history under the one that replaced them.</p>

      {groups.length === 0 ? (
        <p className="rounded-lg border border-dashed border-[#DCD4C5] bg-[#FBF9F5] px-4 py-6 text-center text-sm text-[#6B675F]">Nothing in the decision log yet. Once the secretary records decisions, the ones in force show up here by topic.</p>
      ) : (
        <>
          <nav aria-label="Topics" className="flex flex-wrap gap-2">
            {groups.map((g) => <a key={g.key} href={`#${g.key}`} className="inline-flex min-h-[44px] items-center rounded-full bg-white px-4 text-sm font-semibold ring-1 ring-[#E4DDD0] hover:ring-[#B08D57] sm:min-h-[36px]">{g.label}</a>)}
          </nav>
          {groups.map((g) => (
            <section key={g.key} id={g.key} aria-labelledby={`h-${g.key}`} className="rounded-xl border border-[#E4DDD0] bg-white">
              <div className="border-b border-[#EFE9DE] px-4 py-4 sm:px-6">
                <h2 id={`h-${g.key}`} className="font-br-serif text-xl font-semibold">{g.label}</h2>
                <p className="text-sm text-[#6B675F]">{ASKS[g.key]}</p>
              </div>
              <ul className="divide-y divide-[#EFE9DE]">
                {g.items.length === 0 && <li className="px-4 py-4 sm:px-6 text-sm text-[#6B675F]">No decision in force on this topic.</li>}
                {g.items.map(({ d, replaced }) => {
                  const src = source(d);
                  const origin = replaced.length ? replaced[replaced.length - 1] : null;
                  const why = d.rationale || origin?.rationale;
                  return (
                    <li key={d.id} className="px-4 py-5 sm:px-6">
                      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                        <Link href={`/boardroom/app/decisions#${d.id}`} className="font-br-serif text-xl font-semibold hover:underline">{d.title}</Link>
                        <span className="text-sm text-[#6B675F]">Since {fmtDate(d.decided_on, 'long')}{tally(d.tally) ? `, voted ${tally(d.tally)}` : ''}{d.amount_cents ? `, ${usd(d.amount_cents)}` : ''}</span>
                      </div>
                      <p className="mt-2 text-base">{d.resolution}</p>
                      {why && <p className="mt-1 text-sm text-[#5C5A55]"><b>Why:</b> {why}</p>}
                      {src && <p className="mt-2 text-sm text-[#5C5A55]">From the {src.from}: <span className="font-br-serif italic">“{src.text}”</span></p>}
                      {historicalNote(d as any) && <p className="mt-2 inline-flex rounded bg-[#FBF0D9] px-2 py-0.5 text-[13px] font-semibold text-[#8A5A00]">{historicalNote(d as any)}</p>}
                      {replaced.length > 0 && (
                        <div className="mt-3 rounded-lg bg-[#FBF9F5] px-4 py-3 text-sm">
                          <p className="font-semibold text-[#5C5A55]">What it replaced</p>
                          <ol className="mt-1 space-y-1">
                            {replaced.map((r) => (
                              <li key={r.id} className="text-[#5C5A55]">
                                <Link href={`/boardroom/app/decisions#${r.id}`} className="underline">{r.title}</Link>, {fmtDate(r.decided_on, 'long')}{tally(r.tally) ? `, voted ${tally(r.tally)}` : ''}. <span className="text-[#6B675F]">{r.resolution}</span>
                              </li>
                            ))}
                          </ol>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
              {g.declined.length > 0 && (
                <div className="border-t border-[#EFE9DE] px-4 py-4 sm:px-6 text-sm text-[#5C5A55]">
                  <p className="font-semibold">Considered and turned down</p>
                  <ul className="mt-1 space-y-1">
                    {g.declined.map((d) => <li key={d.id}><Link href={`/boardroom/app/decisions#${d.id}`} className="underline">{d.title}</Link>, {fmtDate(d.decided_on, 'long')}{tally(d.tally) ? `, ${tally(d.tally)}` : ''}{d.rationale ? `. ${d.rationale}` : ''}</li>)}
                  </ul>
                </div>
              )}
            </section>
          ))}
        </>
      )}
    </div>
  );
}

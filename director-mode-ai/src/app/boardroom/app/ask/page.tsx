import { getSession } from '@/lib/boardroom/access';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import AskClient from '@/components/boardroom/AskClient';
import { aiSafeText, answerReferencesRestricted } from '@/lib/boardroom/boundary';
import { rosterNames } from '@/lib/boardroom/knowledge';
import { builtInAiBlockedMessage } from '@/lib/boardroom/aiPolicy';
import { Card, PageHead } from '@/components/boardroom/kit';

export const dynamic = 'force-dynamic';

export default async function AskPage({ searchParams }: { searchParams: { q?: string } }) {
  const s = await getSession();
  if (!s) return null;
  // "Records only" (aiPolicy.ts): Ask sends text to an AI provider, so it is off for this club.
  const aiOff = builtInAiBlockedMessage(s.org);
  if (aiOff) {
    return (
      <div className="max-w-2xl">
        <PageHead eyebrow="Club knowledge" title="Ask the Club is turned off" />
        <Card><p className="text-[#5C5A55]">{aiOff}</p><p className="mt-3 text-[#5C5A55]">The bylaws, decisions and minutes are all under Governance, Decisions and Meetings.</p></Card>
      </div>
    );
  }
  let q = getSupabaseAdmin().from('br_ask_log').select('id, question, answer, created_at').eq('channel', 'portal').is('hidden_at', null).eq('org_id', s.org.id).eq('person_id', s.person.id || '00000000-0000-0000-0000-000000000000');
  // Demo visitors share one login: each sees only their own questions, never another visitor's.
  q = s.demoVisitor ? q.eq('demo_visitor', s.demoVisitor) : q.is('demo_visitor', null);
  // History obeys the AI boundary too: hidden rows never come back, and anything that still mentions a
  // restricted record (say, one marked restricted after it was asked about) is left out.
  const [{ data }, { data: restricted }, names] = await Promise.all([
    q.order('created_at', { ascending: false }).limit(8),
    getSupabaseAdmin().from('br_decisions').select('id, title, resolution').eq('org_id', s.org.id).eq('restricted', true),
    rosterNames(s.org.id).catch(() => [] as string[]),
  ]);
  // Stored answers from before the AI-safe view existed could repeat a named vote: shown AI-safe too.
  const safe = (a: any) => {
    if (!a || typeof a !== 'object') return a;
    const t = (x: any) => (typeof x === 'string' ? aiSafeText(x, names) : x);
    return { ...a, answer: t(a.answer), headline: t(a.headline), why: t(a.why), next_step: t(a.next_step), detail: t(a.detail), conflict: t(a.conflict), citations: Array.isArray(a.citations) ? a.citations.map((c: any) => ({ ...c, quote: t(c.quote) })) : a.citations };
  };
  const history = (data ?? []).filter((r) => r.answer && !answerReferencesRestricted({ q: r.question, a: r.answer }, restricted ?? [])).slice(0, 6).reverse();
  return (
    <div>
      <AskClient initialQ={searchParams.q ?? ''} sample={!!s.org.is_demo} history={history.map((r) => ({ q: r.question, a: safe(r.answer) }))} />
    </div>
  );
}

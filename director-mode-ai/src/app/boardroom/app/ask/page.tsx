import { getSession } from '@/lib/boardroom/access';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { PageHead } from '@/components/boardroom/kit';
import AskClient from '@/components/boardroom/AskClient';
import { answerReferencesRestricted } from '@/lib/boardroom/boundary';

export const dynamic = 'force-dynamic';

export default async function AskPage({ searchParams }: { searchParams: { q?: string } }) {
  const s = await getSession();
  if (!s) return null;
  let q = getSupabaseAdmin().from('br_ask_log').select('id, question, answer, created_at').eq('channel', 'portal').is('hidden_at', null).eq('org_id', s.org.id).eq('person_id', s.person.id || '00000000-0000-0000-0000-000000000000');
  // Demo visitors share one login: each sees only their own questions, never another visitor's.
  q = s.demoVisitor ? q.eq('demo_visitor', s.demoVisitor) : q.is('demo_visitor', null);
  // History obeys the AI boundary too: hidden rows never come back, and anything that still mentions a
  // restricted record (say, one marked restricted after it was asked about) is left out.
  const [{ data }, { data: restricted }] = await Promise.all([
    q.order('created_at', { ascending: false }).limit(8),
    getSupabaseAdmin().from('br_decisions').select('id, title, resolution').eq('org_id', s.org.id).eq('restricted', true),
  ]);
  const history = (data ?? []).filter((r) => r.answer && !answerReferencesRestricted({ q: r.question, a: r.answer }, restricted ?? [])).slice(0, 6).reverse();
  return (
    <div>
      <PageHead eyebrow="Ask the Club" title="What do our rules and records say?" />
      <AskClient initialQ={searchParams.q ?? ''} history={history.map((r) => ({ q: r.question, a: r.answer as any }))} />
    </div>
  );
}

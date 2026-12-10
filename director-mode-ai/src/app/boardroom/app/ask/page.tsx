import { getSession } from '@/lib/boardroom/access';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { PageHead } from '@/components/boardroom/kit';
import AskClient from '@/components/boardroom/AskClient';

export const dynamic = 'force-dynamic';

export default async function AskPage({ searchParams }: { searchParams: { q?: string } }) {
  const s = await getSession();
  if (!s) return null;
  const { data } = await getSupabaseAdmin().from('br_ask_log').select('id, question, answer, created_at').eq('org_id', s.org.id).eq('person_id', s.person.id || '00000000-0000-0000-0000-000000000000').order('created_at', { ascending: false }).limit(6);
  return (
    <div>
      <PageHead eyebrow="Ask the Club" title="What do our rules and records say?" />
      <AskClient initialQ={searchParams.q ?? ''} history={(data ?? []).reverse().map((r) => ({ q: r.question, a: r.answer as any }))} />
    </div>
  );
}

/**
 * POST { id, ok, result?, error? } — the worker reports a job. If the director stopped waiting
 * (input.notify), the result's `text` is texted to their line.
 *
 * A job can be reported once, only while it is running (claimed through /next), and only by its
 * own club's computer. A repeat or late report changes nothing and texts nobody, so a retry from
 * the club computer is always safe.
 */
import { NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { sendTo, type Channel } from '@/lib/textstaff/channels';
import { bridgeCaller, isUuid } from '@/lib/bridge/auth';

export const dynamic = 'force-dynamic';

const MAX_RESULT = 1_000_000; // characters of JSON kept per job
const MAX_TEXT = 4000;

export async function POST(req: Request) {
  const caller = await bridgeCaller(req);
  if (!caller) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  const b = await req.json().catch(() => ({}));
  if (!isUuid(b?.id)) return NextResponse.json({ error: 'id' }, { status: 400 });
  const ok = !!b.ok;
  let result: Record<string, unknown> | null = b.result && typeof b.result === 'object' && !Array.isArray(b.result) ? b.result : null;
  if (result && JSON.stringify(result).length > MAX_RESULT) result = { text: typeof result.text === 'string' ? result.text.slice(0, MAX_TEXT) : null, truncated: true };
  const db = getSupabaseAdmin();
  const { data } = await db.from('bridge_jobs')
    .update({ status: ok ? 'done' : 'failed', result, error: ok ? null : String(b.error ?? 'failed').slice(0, 500), done_at: new Date().toISOString() })
    .eq('id', b.id).eq('club_id', caller.clubId).eq('status', 'running').select('user_id, input').maybeSingle();
  const job = data as { user_id: string | null; input: Record<string, any> } | null;
  if (!job) return NextResponse.json({ ok: true, already: true });
  const text = ok ? (typeof result?.text === 'string' ? result.text.slice(0, MAX_TEXT) : '') : `That didn't work on the club computer: ${String(b.error ?? '').slice(0, 200)}`;
  if (job.user_id && job.input?.notify && text) {
    const { data: lines } = await db.from('text_lines').select('id, channel, address').eq('user_id', job.user_id).eq('status', 'active').not('address', 'is', null);
    for (const l of ((lines as { id: string; channel: Channel; address: string }[] | null) ?? [])) {
      await sendTo(l.channel, l.address, text, { userId: job.user_id, lineId: l.id, kind: 'reply' });
    }
  }
  return NextResponse.json({ ok: true });
}

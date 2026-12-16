import { NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase/admin';

/*
 * Records what a cold-email recipient did on /boardroom/video: view (page opened with their ?r= token),
 * play, complete (video reached the end), demo (clicked through to the sample club).
 * Only tokens that exist in boardroom_outreach_sends are recorded; anything else is ignored with a 204,
 * so the endpoint tells a caller nothing about which tokens are real.
 */

const KINDS = new Set(['view', 'play', 'complete', 'demo']);

export async function POST(req: Request) {
  let body: any = null;
  try {
    body = JSON.parse(await req.text());
  } catch {
    return new NextResponse(null, { status: 204 });
  }
  const token = typeof body?.r === 'string' ? body.r.slice(0, 64) : '';
  const kind = typeof body?.kind === 'string' ? body.kind : '';
  if (!token || !KINDS.has(kind)) return new NextResponse(null, { status: 204 });

  const db = getSupabaseAdmin();
  const { data } = await db.from('boardroom_outreach_sends').select('token').eq('token', token).maybeSingle();
  if (data) {
    await db.from('boardroom_video_events').insert({
      token,
      kind,
      user_agent: (req.headers.get('user-agent') || '').slice(0, 300),
    });
  }
  return new NextResponse(null, { status: 204 });
}

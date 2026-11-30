/**
 * GET ?id= — a texted photo, for the club computer. Served only while one of the caller's own
 * club's jobs that names this photo (input.mediaId) is running, so a key from one club can never
 * read another club's photos.
 */
import { NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { bridgeCaller, isUuid } from '@/lib/bridge/auth';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const caller = await bridgeCaller(req);
  if (!caller) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  const id = new URL(req.url).searchParams.get('id');
  if (!isUuid(id)) return NextResponse.json({ error: 'id' }, { status: 400 });
  const db = getSupabaseAdmin();
  const { data: jobs } = await db.from('bridge_jobs').select('id').eq('club_id', caller.clubId).eq('status', 'running').eq('input->>mediaId', id).limit(1);
  if (!((jobs as unknown[] | null) ?? []).length) return NextResponse.json({ error: 'not found' }, { status: 404 });
  const { data } = await db.from('text_media').select('mime, data').eq('id', id).maybeSingle();
  if (!data) return NextResponse.json({ error: 'not found' }, { status: 404 });
  const mime = /^image\/(jpeg|png|gif|webp|heic|heif)$/.test(String((data as any).mime)) ? (data as any).mime : 'application/octet-stream';
  return new NextResponse(Buffer.from((data as any).data, 'base64'), { headers: { 'content-type': mime, 'x-content-type-options': 'nosniff', 'cache-control': 'no-store' } });
}

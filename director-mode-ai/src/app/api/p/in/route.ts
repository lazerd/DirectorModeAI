import { NextResponse } from 'next/server';
import { oneTapJoin, PlayError } from '@/lib/play/server';

/** POST { t } → one-tap join from a game email (R4). POST only, so link scanners that GET never join anyone. */
export async function POST(req: Request) {
  try {
    const b = (await req.json().catch(() => ({}))) as { t?: string };
    return NextResponse.json(await oneTapJoin(String(b.t ?? '')), { headers: { 'Cache-Control': 'no-store' } });
  } catch (e) {
    const err = e instanceof PlayError ? e : new PlayError('Something went wrong', 500);
    return NextResponse.json({ error: err.message }, { status: err.status });
  }
}

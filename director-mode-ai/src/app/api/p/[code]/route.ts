import { NextResponse } from 'next/server';
import { act, PlayError, view } from '@/lib/play/server';

export const dynamic = 'force-dynamic';
export const maxDuration = 60; // the AI recap runs when a host ends the night
const keyOf = (req: Request) => req.headers.get('x-play-key');

export async function GET(req: Request, { params }: { params: { code: string } }) {
  const e = await view(params.code, keyOf(req));
  if (!e) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  return NextResponse.json(e, { headers: { 'Cache-Control': 'no-store' } });
}

export async function POST(req: Request, { params }: { params: { code: string } }) {
  try {
    const body = (await req.json()) as Record<string, unknown>;
    // R5: which tracked link brought them is set by /r (httpOnly cookie), never by the browser's body.
    delete body.src;
    if (body.action === 'join') { const m = /(?:^|;\s*)rirl_src_([a-z0-9]+)=([a-z])/g; for (const x of (req.headers.get('cookie') ?? '').matchAll(m)) if (x[1] === params.code) body.src = x[2]; }
    const out = await act(params.code, keyOf(req), body);
    const key = out.playerKey ?? keyOf(req);
    const e = await view(out.code && body.action !== 'runback' ? out.code : params.code, key);
    return NextResponse.json({ ...out, event: e });
  } catch (e) {
    const err = e instanceof PlayError ? e : new PlayError(e instanceof Error ? e.message : 'Something went wrong', 500);
    return NextResponse.json({ error: err.message }, { status: err.status });
  }
}

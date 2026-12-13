import { NextResponse } from 'next/server';
import { getSession } from '@/lib/boardroom/access';
import { extractFile, MAX_BYTES, type Purpose } from '@/lib/boardroom/extract';
import { isPlatformOwnerEmail } from '@/lib/platformOwner';
import { builtInAiAllowed } from '@/lib/boardroom/aiPolicy';

/** Upload → text. Nothing is saved here: the page shows the result, and the person saves it. */
export const dynamic = 'force-dynamic';
export const maxDuration = 300;

export async function POST(req: Request) {
  const s = await getSession();
  if (!s) return NextResponse.json({ error: 'Sign in first.' }, { status: 401 });
  const form = await req.formData().catch(() => null);
  const file = form?.get('file');
  // What the file is for decides who may upload it (the same checks as the act route's saves): governing documents
  // and past minutes, the secretary; statements and the reserve study, the treasurer or a manager.
  const asked = String(form?.get('purpose') ?? '');
  const use = (['financials', 'minutes', 'reserve'].includes(asked) ? asked : 'bylaws') as 'bylaws' | 'financials' | 'minutes' | 'reserve';
  const purpose: Purpose = use === 'financials' ? 'financials' : use === 'bylaws' ? 'bylaws' : 'document';
  if (!(file instanceof File)) return NextResponse.json({ error: 'Choose a file.' }, { status: 400 });
  const allowed = use === 'bylaws' || use === 'minutes' ? s.can.secretary || s.can.gm : s.can.treasurer || s.can.manage || s.can.gm;
  if (!allowed) return NextResponse.json({ error: 'You don’t have permission to do that.' }, { status: 403 });
  if (s.org.is_demo && !isPlatformOwnerEmail(s.email)) {
    return NextResponse.json({ error: 'Uploads are switched off on the demo board. On your own club’s Boardroom they work.' }, { status: 403 });
  }
  if (file.size > MAX_BYTES) return NextResponse.json({ error: 'That file is over 4 MB. Save a smaller PDF, or upload the Word or Excel version.' }, { status: 400 });
  try {
    // Records-only clubs: the file's own text only, never an AI reading (aiPolicy.ts).
    const r = await extractFile(file.name, Buffer.from(await file.arrayBuffer()), purpose, { allowAi: builtInAiAllowed(s.org) });
    return NextResponse.json({ ok: true, ...r, name: file.name });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message ?? 'Couldn’t read that file.' }, { status: 400 });
  }
}

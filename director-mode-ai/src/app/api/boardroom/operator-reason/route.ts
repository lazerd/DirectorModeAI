import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { AS_COOKIE, ORG_COOKIE, getSession } from '@/lib/boardroom/access';
import { OPERATOR_REASON_COOKIE, recordOperatorAccess } from '@/lib/boardroom/operatorLog';
import { cleanReason } from '@/lib/boardroom/security';

/**
 * ClubMode's own access to a real club starts with a reason (12/12/26). The reason is logged in
 * br_operator_access, which the club's officers can read on Security & Access, and kept in a cookie for this
 * browser session (at most 8 hours) so every page and API call after it is logged with it.
 */
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  const b = await req.json().catch(() => ({}));
  const s = await getSession();
  if (!s) return NextResponse.json({ error: 'Sign in first.' }, { status: 401 });
  // "Go to another board instead" (the regular club switcher is an API call this person can't make yet).
  if (b?.switch_to) {
    if (!s.orgs.some((o) => o.id === b.switch_to)) return NextResponse.json({ error: 'Not one of your boards.' }, { status: 403 });
    const jar = await cookies();
    jar.set(ORG_COOKIE, String(b.switch_to), { path: '/', httpOnly: true, sameSite: 'lax', maxAge: 60 * 60 * 24 * 365 });
    jar.delete(AS_COOKIE);
    return NextResponse.json({ ok: true });
  }
  if (!s.operator) return NextResponse.json({ ok: true, needed: false });
  const reason = cleanReason(b?.reason);
  if (!reason) return NextResponse.json({ error: 'Say why you need to open this club’s records (at least a few words, for example a support request).' }, { status: 400 });
  await recordOperatorAccess({ orgId: s.org.id, email: s.email, kind: s.operator.kind, path: '/api/boardroom/operator-reason', action: 'reason_given', reason });
  (await cookies()).set(OPERATOR_REASON_COOKIE(s.org.id), encodeURIComponent(reason), { path: '/', httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', maxAge: 8 * 3600 });
  return NextResponse.json({ ok: true });
}

import { NextResponse } from 'next/server';
import { currentUser, ORG_COOKIE, AS_COOKIE } from '@/lib/boardroom/access';
import { startClub } from '@/lib/boardroom/onboarding';

/** "Start your club's Boardroom": the signed-in visitor creates the board and lands on setup. */
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: 'Sign in first.' }, { status: 401 });
  const b = await req.json().catch(() => ({}));
  try {
    const id = await startClub(user, b);
    const res = NextResponse.json({ ok: true, next: '/boardroom/app/setup' });
    res.cookies.set(ORG_COOKIE, id, { path: '/', httpOnly: true, sameSite: 'lax', maxAge: 60 * 60 * 24 * 365 });
    res.cookies.set(AS_COOKIE, '', { path: '/', maxAge: 0 });
    return res;
  } catch (e: any) {
    return NextResponse.json({ error: e?.message ?? 'Something went wrong.' }, { status: 400 });
  }
}

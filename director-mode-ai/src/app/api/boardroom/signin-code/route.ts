import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { getSession, getSessionForSigninCode } from '@/lib/boardroom/access';
import { forgetAllDevices, sendSigninCode, setCodeOptIn, verifySigninCode } from '@/lib/boardroom/signinCode';

/**
 * Two-step email verification (sign-in codes) (boardroom_024).
 *   send / verify: the code screen, before Boardroom opens (the only Boardroom API usable while a code is owed).
 *   opt_in: a person turns codes on or off for themselves (off only when nothing else requires it).
 *   sign_out_everywhere: forget every remembered device and end every sign-in, including this one.
 */
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  const b = await req.json().catch(() => ({}));
  const op = String(b.op ?? '');
  if (op === 'sign_out') {
    // From the code screen ("Not you?"): end this browser's sign-in only.
    const supabase = await createClient();
    await supabase.auth.signOut({ scope: 'local' }).catch(() => {});
    return NextResponse.json({ ok: true });
  }
  if (op === 'send' || op === 'verify') {
    const s = await getSessionForSigninCode();
    if (!s) return NextResponse.json({ error: 'Sign in first.' }, { status: 401 });
    if (!s.signinCode?.required || s.signinCode.passed) return NextResponse.json({ ok: true, passed: true });
    const user = { id: s.userId, email: s.email };
    const r = op === 'send' ? await sendSigninCode(user, s.org.name) : await verifySigninCode(user, b.code);
    return r.ok ? NextResponse.json({ ok: true }) : NextResponse.json({ error: r.error }, { status: op === 'send' ? 429 : 400 });
  }
  const s = await getSession();
  if (!s) return NextResponse.json({ error: 'Sign in first.' }, { status: 401 });
  if (s.org.is_demo) return NextResponse.json({ error: 'The sample club doesn’t use sign-in codes. On your own club’s Boardroom this works.' }, { status: 403 });
  if (op === 'opt_in') {
    const on = b.on === true;
    await setCodeOptIn(s.email, on);
    return NextResponse.json({ ok: true, on });
  }
  if (op === 'sign_out_everywhere') {
    await forgetAllDevices(s.email);
    const supabase = await createClient();
    await supabase.auth.signOut({ scope: 'global' }).catch(() => {});
    return NextResponse.json({ ok: true });
  }
  return NextResponse.json({ error: 'Unknown request.' }, { status: 400 });
}

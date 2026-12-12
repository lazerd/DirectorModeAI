import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { createClient } from '@/lib/supabase/server';
import { currentUser, AS_COOKIE, ORG_COOKIE } from '@/lib/boardroom/access';
import { DEMO_VISITOR_COOKIE } from '@/lib/boardroom/demo/sample';
import { isDemoPrincipal } from '@/lib/boardroom/demo/principal';
import { resetDemoVisitor } from '@/lib/boardroom/demo/visitor';

/**
 * "Use my own email": a visitor exploring the sample club leaves it to start their own Boardroom.
 * Signs out the shared demo login (never a real person's own login), forgets the demo cookies, and
 * goes on to the Boardroom sign-up (or sign-in) page, which brings them back to /boardroom/start.
 * A form POST, so a link or prefetch can't sign anyone out.
 */
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  const form = await req.formData().catch(() => null);
  const to = form?.get('to') === 'login' ? 'login' : 'register';
  const user = await currentUser();
  // Local only: the shared demo login is used by many visitors at once, and a global sign-out would end all their sessions.
  if (user && (await isDemoPrincipal(user))) await (await createClient()).auth.signOut({ scope: 'local' });
  const jar = await cookies();
  // The visitor's sample papers go with them.
  const visitor = jar.get(DEMO_VISITOR_COOKIE)?.value;
  if (visitor) await resetDemoVisitor(visitor).catch(() => null);
  for (const c of [ORG_COOKIE, AS_COOKIE, DEMO_VISITOR_COOKIE]) jar.set(c, '', { path: '/', maxAge: 0 });
  return NextResponse.redirect(new URL(`/${to}?next=${encodeURIComponent('/boardroom/start')}`, req.url), 303);
}

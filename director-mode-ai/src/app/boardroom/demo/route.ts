import { NextResponse } from 'next/server';
import { currentUser, AS_COOKIE, ORG_COOKIE } from '@/lib/boardroom/access';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { DEMO_SLUG } from '@/lib/boardroom/demo/seed';

/**
 * "Try the demo": a signed-in visitor becomes a read-only guest on the Sleepy Hollow demo board and
 * starts out acting as its (fictional) president, so they can vote, run preflight and ask questions.
 */
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const user = await currentUser();
  if (!user) return NextResponse.redirect(new URL('/login?next=/boardroom/demo', req.url));
  const db = getSupabaseAdmin();
  const { data: org } = await db.from('br_orgs').select('id').eq('slug', DEMO_SLUG).maybeSingle();
  if (!org) return NextResponse.redirect(new URL('/boardroom', req.url));
  const { data: p } = await db.from('br_people').upsert({ org_id: org.id, email: user.email, name: user.email.split('@')[0] }, { onConflict: 'org_id,email' }).select('id').single();
  const { data: has } = await db.from('br_roles').select('id').eq('person_id', p!.id).eq('role', 'guest').is('term_end', null).maybeSingle();
  if (!has) await db.from('br_roles').insert({ org_id: org.id, person_id: p!.id, role: 'guest', voting: false, term_start: '2000-01-01' });
  const { data: pres } = await db.from('br_people').select('id, br_roles!inner(role)').eq('org_id', org.id).eq('is_demo_persona', true).eq('br_roles.role', 'president').limit(1).maybeSingle();
  const res = NextResponse.redirect(new URL('/boardroom/app', req.url));
  res.cookies.set(ORG_COOKIE, org.id, { path: '/', httpOnly: true, sameSite: 'lax', maxAge: 60 * 60 * 24 * 365 });
  if (pres) res.cookies.set(AS_COOKIE, pres.id, { path: '/', httpOnly: true, sameSite: 'lax', maxAge: 60 * 60 * 8 });
  return res;
}

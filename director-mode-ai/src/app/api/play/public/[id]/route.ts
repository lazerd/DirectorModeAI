/**
 * POST /api/play/public/[id] — a non-member joins a PUBLIC CourtConnect game
 * from the club's public page.
 *
 * { name, email, level }
 *
 * No login: they are not a member and have no account. What they get back is
 * their own link (/play/g/<token>) and, when the club charges a guest fee, a
 * pay link on the club's own Square. Members are turned away to sign in (they
 * join free). See publicJoin in lib/partnerFinder/actions.ts.
 */
import { NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { publicJoin } from '@/lib/partnerFinder/actions';
import { APP_URL } from '@/lib/appUrl';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// A public form: a few tries a minute per address is plenty for a person.
const WINDOW_MS = 60_000;
const MAX_PER_WINDOW = 8;
const buckets = new Map<string, { count: number; resetAt: number }>();
function allowed(key: string): boolean {
  const now = Date.now();
  const b = buckets.get(key);
  if (!b || b.resetAt < now) {
    buckets.set(key, { count: 1, resetAt: now + WINDOW_MS });
    return true;
  }
  if (b.count >= MAX_PER_WINDOW) return false;
  b.count += 1;
  return true;
}

export async function POST(req: Request, { params }: { params: { id: string } }) {
  if (!UUID.test(params.id)) return NextResponse.json({ error: "We couldn't find that game." }, { status: 404 });
  const ip = req.headers.get('x-forwarded-for')?.split(',')[0].trim() || req.headers.get('x-real-ip') || 'unknown';
  if (!allowed(ip)) {
    return NextResponse.json({ error: 'Too many tries. Please wait a minute and try again.' }, { status: 429 });
  }
  const body = (await req.json().catch(() => ({}))) as { name?: unknown; email?: unknown; level?: unknown };
  const outcome = await publicJoin(
    getSupabaseAdmin(),
    params.id,
    {
      name: typeof body.name === 'string' ? body.name : '',
      email: typeof body.email === 'string' ? body.email : '',
      level: body.level,
    },
    APP_URL.replace(/\/$/, ''),
  );
  return NextResponse.json(outcome);
}

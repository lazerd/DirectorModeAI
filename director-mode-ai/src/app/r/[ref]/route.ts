/**
 * R5: every tracked link. Counts the click once per visitor, remembers the channel for this
 * game (so a join is credited to it), then sends them on: the game page, or for a game email
 * the one-tap join.
 */
import { randomBytes } from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { isBot } from '@/lib/play/links';
import { resolveClick } from '@/lib/play/linksServer';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest, { params }: { params: { ref: string } }) {
  const had = req.cookies.get('rirl_v')?.value;
  const visitor = had && /^[A-Za-z0-9_-]{16,32}$/.test(had) ? had : randomBytes(12).toString('base64url');
  const r = await resolveClick(params.ref, visitor, isBot(req.headers.get('user-agent'))).catch(() => null);
  const res = NextResponse.redirect(new URL(r?.to ?? '/play/near', req.url), 302);
  res.headers.set('Cache-Control', 'no-store');
  res.cookies.set('rirl_v', visitor, { maxAge: 365 * 86400, sameSite: 'lax', path: '/', httpOnly: true, secure: true });
  if (r) res.cookies.set(`rirl_src_${r.code}`, r.ch, { maxAge: 14 * 86400, sameSite: 'lax', path: '/', httpOnly: true, secure: true });
  return res;
}

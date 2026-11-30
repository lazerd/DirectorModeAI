import { NextResponse } from 'next/server';
import { readDayEvents } from '@/lib/lessons/dayEvents';
import { bearer, isLegacySecret, isUuid } from '@/lib/bridge/auth';

/* Health check for the text staff's calendar read (Sleepy Hollow's club PC / bridge secret only;
 * a Connector key is refused): how many events the director's connected Google Calendar shows
 * on a date. No titles leave. */
export async function GET(req: Request) {
  if (!isLegacySecret(bearer(req))) return NextResponse.json({ error: 'auth' }, { status: 401 });
  const u = new URL(req.url);
  const user = u.searchParams.get('user') ?? '', date = u.searchParams.get('date') ?? '';
  if (!isUuid(user) || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return NextResponse.json({ error: 'user and date' }, { status: 400 });
  const r = await readDayEvents(user, date);
  return NextResponse.json(r.ok ? { ok: true, count: r.events.length, times: r.events.map((e) => e.start) } : r);
}

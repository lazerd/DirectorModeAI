import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { APP_URL } from '@/lib/appUrl';

/**
 * A director's personal calendar feed (Outlook, Google, Apple subscribe to it): board meetings,
 * open-vote deadlines and their own assignment due dates. The secret token in the URL is the only
 * credential, so the feed carries titles and times only: no agenda text, no restricted material.
 */
export const dynamic = 'force-dynamic';

const esc = (t: string) => t.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
const stamp = (d: Date) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
const day = (iso: string) => iso.slice(0, 10).replace(/-/g, '');
const nextDay = (iso: string) => { const d = new Date(`${iso.slice(0, 10)}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + 1); return day(d.toISOString()); };
// RFC 5545: lines longer than 75 octets are folded.
const fold = (line: string) => { const out: string[] = []; let s = line; while (s.length > 73) { out.push(s.slice(0, 73)); s = ' ' + s.slice(73); } out.push(s); return out.join('\r\n'); };

export async function GET(_req: Request, { params }: { params: { token: string } }) {
  const token = String(params.token ?? '').replace(/\.ics$/, '');
  if (!/^[a-f0-9]{32}$/.test(token)) return new Response('Not found', { status: 404 });
  const db = getSupabaseAdmin();
  const { data: p } = await db.from('br_people').select('id, org_id, br_orgs(name), br_roles(role, voting, term_start, term_end)').eq('cal_token', token).maybeSingle();
  if (!p) return new Response('Not found', { status: 404 });
  const today = new Date().toISOString().slice(0, 10);
  const live = ((p as any).br_roles ?? []).filter((r: any) => (!r.term_start || r.term_start <= today) && (!r.term_end || r.term_end >= today));
  const active = live.length > 0;
  const voting = live.some((r: any) => r.voting);
  const club = (p as any).br_orgs?.name ?? 'Board';
  const since = new Date(Date.now() - 90 * 86400_000).toISOString();
  const [{ data: meetings }, { data: motions }, { data: actions }] = active ? await Promise.all([
    db.from('br_meetings').select('id, title, kind, starts_at, location, status').eq('org_id', p.org_id).gte('starts_at', since).order('starts_at'),
    db.from('br_motions').select('id, title, closes_at, method, meeting_id').eq('org_id', p.org_id).eq('status', 'open').eq('restricted', false).not('closes_at', 'is', null),
    db.from('br_action_items').select('id, title, due_date').eq('org_id', p.org_id).eq('owner_id', p.id).neq('status', 'completed').not('due_date', 'is', null),
  ]) : [{ data: [] }, { data: [] }, { data: [] }] as any;

  const now = stamp(new Date());
  const ev: string[] = [];
  for (const m of meetings ?? []) {
    // Executive sessions: voting directors only, and never the subject (the feed lives in third-party calendars).
    if (m.kind === 'executive' && !voting) continue;
    if (m.kind === 'executive') m.title = 'Board executive session';
    const start = new Date(m.starts_at);
    ev.push('BEGIN:VEVENT', `UID:mtg-${m.id}@clubmode.ai`, `DTSTAMP:${now}`, `DTSTART:${stamp(start)}`, `DTEND:${stamp(new Date(start.getTime() + 2 * 3600_000))}`,
      fold(`SUMMARY:${esc(`${club}: ${m.title}`)}`), ...(m.location ? [fold(`LOCATION:${esc(m.location)}`)] : []),
      fold(`DESCRIPTION:${esc(`Agenda and materials: ${APP_URL}/boardroom/app/meetings`)}`), `STATUS:${m.status === 'cancelled' ? 'CANCELLED' : 'CONFIRMED'}`, 'END:VEVENT');
  }
  for (const v of motions ?? []) {
    const end = new Date(v.closes_at);
    ev.push('BEGIN:VEVENT', `UID:vote-${v.id}@clubmode.ai`, `DTSTAMP:${now}`, `DTSTART:${stamp(new Date(end.getTime() - 30 * 60_000))}`, `DTEND:${stamp(end)}`,
      // A meeting motion's early responses are advance indications, not votes; written consent is a real vote.
      ...((v.method !== 'written_consent' && v.meeting_id)
        ? [fold(`SUMMARY:${esc(`Advance indications close: ${v.title}`)}`), fold(`DESCRIPTION:${esc(`Give an advance indication (not a vote; the vote is taken at the meeting): ${APP_URL}/boardroom/app/motions/${v.id}`)}`)]
        : [fold(`SUMMARY:${esc(`Vote closes: ${v.title}`)}`), fold(`DESCRIPTION:${esc(`Cast your vote: ${APP_URL}/boardroom/app/motions/${v.id}`)}`)]),
      'END:VEVENT');
  }
  for (const a of actions ?? []) {
    ev.push('BEGIN:VEVENT', `UID:task-${a.id}@clubmode.ai`, `DTSTAMP:${now}`, `DTSTART;VALUE=DATE:${day(a.due_date)}`, `DTEND;VALUE=DATE:${nextDay(a.due_date)}`,
      fold(`SUMMARY:${esc(`Due: ${a.title}`)}`), fold(`DESCRIPTION:${esc(`${APP_URL}/boardroom/app/actions`)}`), 'END:VEVENT');
  }
  const body = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//ClubMode//Boardroom//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    fold(`X-WR-CALNAME:${esc(`${club} Board`)}`), 'X-PUBLISHED-TTL:PT1H', 'REFRESH-INTERVAL;VALUE=DURATION:PT1H', ...ev, 'END:VCALENDAR'].join('\r\n');
  return new Response(body, { headers: { 'content-type': 'text/calendar; charset=utf-8', 'cache-control': 'no-store', 'content-disposition': 'inline; filename="board.ics"' } });
}

/**
 * /api/events/[id]/email-players — MixerMode "Email players" (Darrin 12/10/26).
 *
 * GET  → { recipients: [{player_id, name, email}], subject, note, from_name, url }
 * POST { subject, note, emails?: {player_id: email}, mode: 'preview' | 'test' | 'send' }
 *   preview → { html } (nothing sent)
 *   test    → sends one copy to the director only
 *   send    → one email per player with an email, billed to the event owner
 *
 * Director-only (events.user_id). Emails typed here are saved on the player.
 */
import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { sendBilledEmail, sendBilledEmails } from '@/lib/email';
import { APP_URL } from '@/lib/appUrl';
import { defaultSubject, gameDayUrl, reminderHtml, type ReminderEvent } from '@/lib/mixer/eventReminder';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const clean = (s: unknown) => {
  const e = String(s ?? '').trim().toLowerCase();
  return EMAIL_RE.test(e) && e.length <= 200 ? e : null;
};

async function load(eventId: string) {
  const userClient = await createClient();
  const { data: { user } } = await userClient.auth.getUser();
  if (!user) return { err: NextResponse.json({ error: 'Sign in first.' }, { status: 401 }) };
  const admin = getSupabaseAdmin();
  const { data: ev } = await admin
    .from('events')
    .select('id, user_id, club_id, name, event_date, start_time, event_code, email_note')
    .eq('id', eventId)
    .maybeSingle();
  if (!ev) return { err: NextResponse.json({ error: 'Event not found' }, { status: 404 }) };
  if ((ev as any).user_id !== user.id) return { err: NextResponse.json({ error: 'Not authorized' }, { status: 403 }) };

  const { data: rows } = await admin
    .from('event_players')
    .select('player_id, strength_order, players(id, name, email, club_id)')
    .eq('event_id', eventId)
    .order('strength_order', { ascending: true });
  const players = (rows ?? [])
    .map((r: any) => r.players)
    .filter(Boolean) as { id: string; name: string; email: string | null; club_id: string | null }[];

  // The club the email is from: the event's, else the club most of its players belong to.
  let clubId: string | null = (ev as any).club_id ?? null;
  if (!clubId) {
    const counts = new Map<string, number>();
    for (const p of players) if (p.club_id) counts.set(p.club_id, (counts.get(p.club_id) ?? 0) + 1);
    clubId = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  }
  let clubName: string | null = null;
  if (clubId) {
    const { data: c } = await admin.from('cc_clubs').select('name').eq('id', clubId).maybeSingle();
    clubName = (c as any)?.name ?? null;
  }
  return { user, admin, ev: ev as any, players, clubId, clubName };
}

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const L = await load(id);
  if ('err' in L) return L.err;
  const e = L.ev as ReminderEvent & { email_note: string | null };
  return NextResponse.json({
    recipients: L.players.map((p) => ({ player_id: p.id, name: p.name, email: p.email ?? '' })),
    subject: defaultSubject(e),
    note: e.email_note ?? '',
    from_name: L.clubName,
    url: gameDayUrl(APP_URL, e.event_code),
  });
}

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const L = await load(id);
  if ('err' in L) return L.err;
  const body = await req.json().catch(() => ({}));
  const mode = body.mode === 'send' || body.mode === 'test' ? body.mode : 'preview';
  const ev = L.ev as ReminderEvent;
  const subject = String(body.subject ?? '').trim().slice(0, 200) || defaultSubject(ev);
  const note = String(body.note ?? '').slice(0, 5000);
  const url = gameDayUrl(APP_URL, ev.event_code);

  // Save the note and any emails the director typed, so the next send starts from them.
  await L.admin.from('events').update({ email_note: note }).eq('id', id);
  const typed = (body.emails && typeof body.emails === 'object') ? body.emails as Record<string, unknown> : {};
  for (const p of L.players) {
    if (!(p.id in typed)) continue;
    const raw = String(typed[p.id] ?? '').trim();
    const e = raw ? clean(raw) : null;
    if (raw && !e) return NextResponse.json({ error: `${p.name}'s email doesn't look right.` }, { status: 400 });
    if (e !== (p.email ?? null)) {
      await L.admin.from('players').update({ email: e }).eq('id', p.id);
      p.email = e;
    }
  }

  const first = (name: string) => name.trim().split(/\s+/)[0] || null;
  if (mode === 'preview') {
    const sample = L.players.find((p) => p.email) ?? L.players[0];
    return NextResponse.json({ html: reminderHtml({ event: ev, url, note, firstName: sample ? first(sample.name) : null, clubName: L.clubName }) });
  }

  const replyTo = L.user.email ?? undefined;
  const base = { subject, replyTo, fromName: L.clubName ?? undefined, clubId: L.clubId };
  if (mode === 'test') {
    if (!L.user.email) return NextResponse.json({ error: 'Your account has no email to send a test to.' }, { status: 400 });
    const r = await sendBilledEmail(L.user.id, { ...base, to: L.user.email, subject: `[Test] ${subject}`, html: reminderHtml({ event: ev, url, note, firstName: null, clubName: L.clubName }) });
    return NextResponse.json({ sent: r.sent ? 1 : 0, to: L.user.email, error: r.sent ? undefined : (r as any).error });
  }

  const seen = new Set<string>();
  const targets = L.players.filter((p) => p.email && !seen.has(p.email) && seen.add(p.email));
  if (!targets.length) return NextResponse.json({ error: 'No players have an email yet.' }, { status: 400 });
  const results = await sendBilledEmails(L.user.id, targets.map((p) => ({
    ...base,
    to: p.email!,
    html: reminderHtml({ event: ev, url, note, firstName: first(p.name), clubName: L.clubName }),
  })));
  const sent = results.filter((r) => r.sent).length;
  const failed = targets
    .map((p, i) => ({ p, r: results[i] }))
    .filter(({ r }) => !r.sent)
    .map(({ p, r }) => ({ name: p.name, why: (r as any)?.error || (r as any)?.reason || 'error' }));
  return NextResponse.json({ sent, total: targets.length, skipped_no_email: L.players.length - targets.length, failed });
}

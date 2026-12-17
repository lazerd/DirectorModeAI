/**
 * POST /api/captain/norcal-sync — receives the NorCal "Player Availability" page from a
 * captain's Chrome add-on (extensions/norcal-sync) and copies changes into CaptainMode.
 * Auth: the team's inbound_token plus its NorCal team id. See lib/captain/norcalAvailability.ts.
 */
import { NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { sendAll } from '@/lib/captain/emails';
import {
  parseNorcalAvailability,
  applyNorcalAvailability,
  type ParsedAvailability,
  type Change,
} from '@/lib/captain/norcalAvailability';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const word = (s: string | null) => (s === 'yes' ? 'Yes' : s === 'no' ? 'No' : s === 'maybe' ? 'Maybe' : 'no answer');

export async function POST(req: Request) {
  let body: { token?: string; source_team_id?: string; url?: string; html?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'bad json' }, { status: 400 });
  }
  const { token, source_team_id, url, html } = body;
  if (!token || !source_team_id || !html) return NextResponse.json({ error: 'missing fields' }, { status: 400 });
  if (html.length > 3_000_000) return NextResponse.json({ error: 'page too large' }, { status: 413 });

  const db = getSupabaseAdmin();
  const { data: team } = await db
    .from('captain_teams')
    .select('id, name, captain_user_id, source_team_id')
    .eq('inbound_token', token)
    .maybeSingle();
  if (!team || String(team.source_team_id) !== String(source_team_id)) {
    return NextResponse.json({ error: 'unknown team' }, { status: 403 });
  }

  const parsed = parseNorcalAvailability(html);
  if (parsed.note === 'not_logged_in') return NextResponse.json({ ok: false, reason: 'not_logged_in' });

  const { data: prevRow } = await db
    .from('captain_norcal_snapshots')
    .select('parsed')
    .eq('team_id', team.id)
    .not('parsed', 'is', null)
    .order('received_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  const previous = (prevRow?.parsed as ParsedAvailability | null) ?? null;
  const usable = parsed.players.length > 0;

  let result = { changes: [] as Change[], unmatchedPlayers: [] as string[], unmatchedDates: [] as string[] };
  let error: string | null = usable ? null : parsed.note || 'no players read';
  if (usable) {
    try {
      result = await applyNorcalAvailability(db, team.id, parsed, previous);
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    }
  }
  await db.from('captain_norcal_snapshots').insert({
    team_id: team.id,
    url: url || null,
    html,
    parsed: usable ? parsed : null,
    applied: result.changes.length,
    error,
  });

  if (result.changes.length) {
    const { data: staff } = await db.from('captain_team_staff').select('user_id').eq('team_id', team.id);
    const ids = [...new Set([team.captain_user_id as string, ...((staff || []).map((s) => s.user_id as string))])];
    const items = result.changes
      .map((c) => `<li style="margin:0 0 6px">${esc(c.player)}, ${esc(c.date)}: ${word(c.to)} <span style="color:#64748b">(was ${word(c.from)})</span></li>`)
      .join('');
    const html2 = `<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#111"><p>These availability changes came over from USTA NorCal and are now in CaptainMode:</p><ul>${items}</ul></div>`;
    const payloads: { to: string; subject: string; html: string }[] = [];
    for (const uid of ids) {
      const { data } = await db.auth.admin.getUserById(uid);
      if (data?.user?.email) payloads.push({ to: data.user.email, subject: `${team.name}: ${result.changes.length} availability change${result.changes.length === 1 ? '' : 's'} from NorCal`, html: html2 });
    }
    if (payloads.length) await sendAll(team.captain_user_id as string, payloads);
  }

  return NextResponse.json({
    ok: !error,
    players: parsed.players.length,
    dates: parsed.dates.length,
    changes: result.changes,
    unmatchedPlayers: result.unmatchedPlayers,
    unmatchedDates: result.unmatchedDates,
    error,
  });
}

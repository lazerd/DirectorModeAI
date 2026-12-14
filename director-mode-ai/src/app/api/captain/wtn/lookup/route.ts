/**
 * Automatic WTN lookup for a team, from the public World Tennis Number search.
 *   POST { team_id }                                   — look up the whole roster now
 *   POST { team_id, player_id, tennis_id }             — the captain picked the right person
 *
 * Unambiguous matches are written straight away; anything that could be
 * someone else comes back as candidates and is written only when picked.
 * The daily captain cron runs the same sync in the background (see cron route).
 */
import { NextResponse } from 'next/server';
import { requireTeam, isError } from '@/lib/captain/server';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { syncTeamWtn, lookupById, writeWtn } from '@/lib/captain/wtnItf';

export const maxDuration = 60;

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as {
    team_id?: string;
    player_id?: string;
    tennis_id?: string;
  };
  const ctx = await requireTeam(body.team_id || '');
  if (isError(ctx)) return ctx.error;
  const admin = getSupabaseAdmin();

  if (body.player_id && body.tennis_id) {
    const { data: p } = await ctx.db
      .from('captain_players')
      .select('id, name, master_player_id')
      .eq('id', body.player_id)
      .eq('team_id', ctx.teamId)
      .maybeSingle();
    const row = p as { id: string; name: string; master_player_id: string | null } | null;
    if (!row) return NextResponse.json({ error: 'That player is not on this team.' }, { status: 400 });
    if (!row.master_player_id) {
      return NextResponse.json({ error: `${row.name} is not linked to a player record yet.` }, { status: 409 });
    }
    try {
      const pick = await lookupById(body.tennis_id);
      if (!pick) return NextResponse.json({ error: 'That player no longer shows a rating.' }, { status: 404 });
      await writeWtn(admin, row.master_player_id, pick, { overrideManual: true });
      return NextResponse.json({ ok: true, name: row.name, singles: pick.singles, doubles: pick.doubles });
    } catch (e) {
      return NextResponse.json({ error: (e as Error).message }, { status: 502 });
    }
  }

  try {
    const result = await syncTeamWtn(admin, ctx.teamId, { force: true, budget: 40, delayMs: 350 });
    return NextResponse.json({ ok: true, ...result });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 502 });
  }
}

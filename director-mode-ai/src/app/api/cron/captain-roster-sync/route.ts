/**
 * Every two days: add players who registered on USTA NorCal since the last pass
 * to their CaptainMode team, and send them the pre-season questions.
 * Only teams with roster_autosync on. See src/lib/captain/rosterSync.ts.
 */
import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { syncTeamRoster, type SyncTeam, type SyncResult } from '@/lib/captain/rosterSync';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get('authorization') !== `Bearer ${secret}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const dryRun = new URL(request.url).searchParams.get('dry') === '1';
  const db = getSupabaseAdmin();
  const { data } = await db
    .from('captain_teams')
    .select('id, name, captain_user_id, club_id, source_team_id')
    .eq('roster_autosync', true)
    .eq('archived', false)
    .eq('source_site', 'leagues.ustanorcal.com')
    .not('source_team_id', 'is', null);

  const results: SyncResult[] = [];
  for (const team of (data as SyncTeam[]) || []) {
    try {
      results.push(await syncTeamRoster(db, team, { dryRun }));
    } catch (e) {
      results.push({ team: team.name, added: [], error: String((e as Error)?.message || e).slice(0, 200) });
    }
  }
  return NextResponse.json({ dryRun, teams: results.length, results });
}

/**
 * NorCal roster sync: players who register on USTA NorCal after a CaptainMode
 * team is set up get added automatically and sent the pre-season questions.
 * Opt-in per team (captain_teams.roster_autosync) and only for teams with a
 * NorCal source_team_id. Runs from /api/cron/captain-roster-sync every 2 days.
 *
 * Only ADDS. A player already on the team, active or not, is never touched:
 * a captain who removed someone meant it.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { scrapeUstaTeam, type UstaPlayer } from '@/lib/ustaScraper';
import { preseasonIntakeEmail, rosterSyncNoticeEmail, sendAll } from '@/lib/captain/emails';

export type SyncTeam = { id: string; name: string; captain_user_id: string; club_id: string | null; source_team_id: string };
export type SyncResult = { team: string; added: { name: string; rating: string | null; emailed: boolean }[]; error?: string };

export const nameKey = (s: string) =>
  s.toLowerCase().normalize('NFKD').replace(/[^a-z ]/g, '').replace(/\s+/g, ' ').trim();

/** "3.0C" → numeric rating + CaptainMode rating_type. S = self-rated; every other letter is a computed/earned rating. */
export function ratingOf(p: UstaPlayer): { rating: number | null; rating_type: 'self' | 'computer' } {
  const letter = (p.ntrp || '').replace(/[\d.\s]/g, '').toUpperCase();
  return { rating: p.ntrp_numeric, rating_type: letter === 'S' ? 'self' : 'computer' };
}

async function emailFor(db: SupabaseClient, clubId: string | null, name: string): Promise<string | null> {
  if (!clubId) return null;
  const { data } = await db
    .from('cc_vault_players')
    .select('full_name, email')
    .eq('club_id', clubId)
    .ilike('full_name', name)
    .not('email', 'is', null)
    .limit(2);
  // Two vault rows with the same name and different emails: don't guess.
  const emails = [...new Set((data || []).map((r) => (r.email as string).trim().toLowerCase()))];
  return emails.length === 1 ? emails[0] : null;
}

export async function syncTeamRoster(db: SupabaseClient, team: SyncTeam, opts: { dryRun?: boolean } = {}): Promise<SyncResult> {
  const scraped = await scrapeUstaTeam(`https://leagues.ustanorcal.com/teaminfo.asp?id=${encodeURIComponent(team.source_team_id)}`);
  // An empty scrape is a broken page or a site change, not an empty team.
  if (!scraped.players.length) return { team: team.name, added: [], error: 'NorCal page returned no players' };

  const { data: existing } = await db.from('captain_players').select('name').eq('team_id', team.id);
  const have = new Set((existing || []).map((p) => nameKey(p.name as string)));
  const fresh = scraped.players.filter((p) => !have.has(nameKey(p.name)));
  if (!fresh.length || opts.dryRun) {
    return { team: team.name, added: fresh.map((p) => ({ name: p.name, rating: p.ntrp, emailed: false })) };
  }

  const added: SyncResult['added'] = [];
  const intake: { idx: number; payload: ReturnType<typeof preseasonIntakeEmail> }[] = [];
  for (const p of fresh) {
    const email = await emailFor(db, team.club_id, p.name);
    const { rating, rating_type } = ratingOf(p);
    const { data: row, error } = await db
      .from('captain_players')
      .insert({
        team_id: team.id,
        name: p.name,
        email,
        rating,
        rating_type,
        gender: p.gender === 'female' ? 'F' : p.gender === 'male' ? 'M' : null,
        is_sub: false,
      })
      .select('id, name, email, player_token')
      .single();
    if (error || !row) {
      added.push({ name: p.name, rating: p.ntrp, emailed: false });
      continue;
    }
    if (row.email) {
      intake.push({ idx: added.length, payload: preseasonIntakeEmail(team.name, { playerId: row.id, name: row.name, email: row.email, token: row.player_token }) });
    }
    added.push({ name: p.name, rating: p.ntrp, emailed: false });
  }

  if (intake.length) {
    const res = await sendAll(team.captain_user_id, intake.map((x) => x.payload));
    intake.forEach((x, i) => {
      added[x.idx].emailed = !!res[i]?.sent;
    });
  }

  // Tell the captain and co-captains who was added.
  const { data: staff } = await db.from('captain_team_staff').select('user_id').eq('team_id', team.id);
  const userIds = [...new Set([team.captain_user_id, ...((staff || []).map((s) => s.user_id as string))])];
  const notices: ReturnType<typeof rosterSyncNoticeEmail>[] = [];
  for (const uid of userIds) {
    const { data } = await db.auth.admin.getUserById(uid);
    if (data?.user?.email) notices.push(rosterSyncNoticeEmail(team.name, data.user.email, added));
  }
  if (notices.length) await sendAll(team.captain_user_id, notices);

  return { team: team.name, added };
}

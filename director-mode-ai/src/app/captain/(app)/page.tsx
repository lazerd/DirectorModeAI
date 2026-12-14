import Link from 'next/link';
import { redirect } from 'next/navigation';
import { createClient, createServiceClient } from '@/lib/supabase/server';
import { listCaptainTeams, MAX_TEAMS_PER_CAPTAIN } from '@/lib/captain/access';
import NewTeamForm from '@/components/captain/NewTeamForm';
import { CLUB_TZ, CLUB_TZ_EMBED, clubTimeZoneOf } from '@/lib/captain/clubTime';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { leagueLabel } from '@/lib/captain/leagues';
import { SHARED_DEMO_EMAIL } from '@/lib/boardroom/demo/sample';

export const dynamic = 'force-dynamic';

type Team = {
  id: string;
  name: string;
  level: string | null;
  league_type: string;
  captain_user_id: string;
};


export default async function CaptainHome() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect('/login?redirect=/captain');

  // CaptainMode is free: no paywall, just the owned-team limit below.
  const teams = (await listCaptainTeams(user.id)) as unknown as Team[];
  const owned = teams.filter((t) => t.captain_user_id === user.id).length;

  // Next match per team, so the list is useful at a glance.
  const db = await createServiceClient();
  const nextByTeam = new Map<string, { match_at: string; opponent: string | null }>();
  if (teams.length) {
    const { data: upcoming } = await db
      .from('captain_matches')
      .select('team_id, match_at, opponent')
      .in(
        'team_id',
        teams.map((t) => t.id),
      )
      .eq('status', 'scheduled')
      .gte('match_at', new Date().toISOString())
      .order('match_at');
    for (const m of (upcoming as { team_id: string; match_at: string; opponent: string | null }[]) ||
      []) {
      if (!nextByTeam.has(m.team_id)) nextByTeam.set(m.team_id, m);
    }
  }

  // Each team in its own club's zone. Admin read: cc_clubs is RLS-scoped, and
  // these ids are already limited to the viewer's own teams.
  const tzByTeam = new Map<string, string>();
  if (teams.length) {
    const { data: zones } = await getSupabaseAdmin()
      .from('captain_teams')
      .select(`id, ${CLUB_TZ_EMBED}`)
      .in(
        'id',
        teams.map((t) => t.id),
      );
    for (const z of (zones as { id: string }[]) || []) tzByTeam.set(z.id, clubTimeZoneOf(z));
  }

  return (
    <div className="p-6 md:p-10 max-w-4xl">
      <h1 className="text-3xl font-display text-white">My Teams</h1>
      <p className="text-white/50 mt-1">
        Free · {owned} of {MAX_TEAMS_PER_CAPTAIN} teams used · Signed in as {user.email}
      </p>
      {/* Opening the Boardroom sample while signed out signs the browser in to its shared
          account, which owns no teams. Say so instead of showing an empty list. */}
      {(user.email ?? '').toLowerCase() === SHARED_DEMO_EMAIL && (
        <p className="mt-4 rounded-xl border border-amber-300/30 bg-amber-300/10 p-4 text-sm text-amber-100">
          You&apos;re signed in to the Boardroom sample account, not your own, so no teams show
          here.{' '}
          <a href="/login?redirect=/captain" className="underline">Sign in with your own email</a>
        </p>
      )}

      <div className="mt-8 space-y-3">
        {teams.length === 0 && (
          <p className="text-white/50">
            No teams yet. Create one below and add your roster to get started.
          </p>
        )}

        {teams.map((t) => {
          const next = nextByTeam.get(t.id);
          return (
            <Link
              key={t.id}
              href={`/captain/${t.id}`}
              className="block rounded-2xl border border-white/[0.08] bg-[#002838] p-5 hover:border-[#D3FB52]/40 transition-colors"
            >
              <div className="flex items-start justify-between gap-4">
                <div>
                  <div className="text-white font-semibold text-lg">{t.name}</div>
                  <div className="text-white/40 text-sm mt-0.5">
                    {leagueLabel(t.league_type)}
                    {t.level ? ` · ${t.level}` : ''}
                    {t.captain_user_id !== user.id ? ' · co-captain' : ''}
                  </div>
                </div>
                <div className="text-right text-sm shrink-0">
                  {next ? (
                    <>
                      <div className="text-[#D3FB52] font-medium">
                        {/* Vercel runs UTC. Without an explicit zone a 9:30am
                            match renders as 4:30 PM. */}
                        {new Intl.DateTimeFormat('en-US', {
                          month: 'short',
                          day: 'numeric',
                          hour: 'numeric',
                          minute: '2-digit',
                          timeZone: tzByTeam.get(t.id) ?? CLUB_TZ,
                        }).format(new Date(next.match_at))}
                      </div>
                      <div className="text-white/40">{next.opponent || 'next match'}</div>
                    </>
                  ) : (
                    <div className="text-white/30">no matches scheduled</div>
                  )}
                </div>
              </div>
            </Link>
          );
        })}
      </div>

      {owned < MAX_TEAMS_PER_CAPTAIN ? (
        <NewTeamForm />
      ) : (
        <p className="mt-8 text-white/40 text-sm">
          You can run up to {MAX_TEAMS_PER_CAPTAIN} teams of your own. Archive one to add another.
        </p>
      )}
    </div>
  );
}

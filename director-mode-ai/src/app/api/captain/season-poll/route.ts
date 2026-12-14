/**
 * Season availability request.
 *   GET  ?team_id=…                       — per-player answered/total, so the
 *                                            captain can see who is still out.
 *   POST { team_id, only_missing?, include_subs?, preview?, player_ids? }
 *          `player_ids` narrows the send to specific people — a late addition
 *          gets caught up without re-emailing the whole team.
 *        — email the roster ONE message covering every upcoming match.
 *          `preview:true` builds the identical payload and returns it WITHOUT
 *          sending, so the captain sees the real thing before it leaves.
 *
 * Mirrors /api/captain/poll, which does the same job one match at a time.
 */
import { NextResponse } from 'next/server';
import { requireTeam, isError, type CaptainCtx } from '@/lib/captain/server';
import { seasonAvailabilityEmail, sendAll, type MatchInfo } from '@/lib/captain/emails';
import {
  teamCcRecipients,
  ccPayloads,
  withSecondContact,
  recipientRows,
} from '@/lib/captain/teamContacts';
import { CreditLimitError } from '@/lib/billing';
import { creditLimitResponse } from '@/lib/email';
import { resolveClubTimeZone } from '@/lib/captain/clubTime';
import { getSupabaseAdmin } from '@/lib/supabase/admin';

type Player = {
  id: string;
  name: string;
  email: string | null;
  contact2_name?: string | null;
  contact2_email?: string | null;
  player_token: string;
  is_sub: boolean;
};

/**
 * Upcoming scheduled matches, using the same window the player page shows.
 * Matches with no date yet (date_tbd) are left out: nobody can say whether they
 * can play a day that doesn't exist. They come back once the captain sets it.
 */
async function upcoming(db: CaptainCtx['db'], teamId: string) {
  return (await upcomingAll(db, teamId)).filter((m) => !m.dateTbd);
}

async function upcomingAll(db: CaptainCtx['db'], teamId: string) {
  const { data } = await db
    .from('captain_matches')
    .select('id, match_at, is_home, opponent, location, date_tbd')
    .eq('team_id', teamId)
    .eq('status', 'scheduled')
    .gte('match_at', new Date(Date.now() - 12 * 60 * 60 * 1000).toISOString())
    .order('match_at');
  return ((data as Record<string, unknown>[]) || []).map(
    (m): MatchInfo => ({
      id: m.id as string,
      matchAt: m.match_at as string,
      isHome: m.is_home as boolean,
      opponent: (m.opponent as string) || null,
      location: (m.location as string) || null,
      dateTbd: !!m.date_tbd,
    }),
  );
}

export async function GET(req: Request) {
  const teamId = new URL(req.url).searchParams.get('team_id');
  if (!teamId) return NextResponse.json({ error: 'team_id is required.' }, { status: 400 });

  const ctx = await requireTeam(teamId);
  if (isError(ctx)) return ctx.error;
  const { db } = ctx;

  const matches = await upcoming(db, teamId);
  const { data: players } = await db
    .from('captain_players')
    .select('id, name, email, is_sub')
    .eq('team_id', teamId)
    .eq('active', true)
    .order('is_sub')
    .order('name');
  const roster = (players as Omit<Player, 'player_token'>[]) || [];

  const matchIds = matches.map((m) => m.id);
  const counts: Record<string, number> = {};
  if (matchIds.length) {
    const { data: avail } = await db
      .from('captain_availability')
      .select('player_id, match_id')
      .in('match_id', matchIds);
    for (const a of (avail as { player_id: string }[]) || []) {
      counts[a.player_id] = (counts[a.player_id] ?? 0) + 1;
    }
  }

  return NextResponse.json({
    total_matches: matches.length,
    players: roster.map((p) => ({
      id: p.id,
      name: p.name,
      email: p.email,
      is_sub: p.is_sub,
      answered: counts[p.id] ?? 0,
    })),
  });
}

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as {
    team_id?: string;
    only_missing?: boolean;
    include_subs?: boolean;
    preview?: boolean;
    player_ids?: string[];
    /** Ask about only these matches (e.g. the next two). Omitted = every dated match. */
    match_ids?: string[];
  };
  if (!body.team_id) return NextResponse.json({ error: 'team_id is required.' }, { status: 400 });

  const ctx = await requireTeam(body.team_id);
  if (isError(ctx)) return ctx.error;
  const { db, team, teamId } = ctx;
  const tz = await resolveClubTimeZone(getSupabaseAdmin(), team.club_id);

  const all = await upcomingAll(db, teamId);
  const picked = body.match_ids?.length ? new Set(body.match_ids) : null;
  const matches = all.filter((m) => !m.dateTbd && (!picked || picked.has(m.id)));
  // A chosen subset is its own question; listing the undated weeks under it would
  // read as if those were being asked about too.
  const pending = picked ? [] : all.filter((m) => m.dateTbd);
  if (picked && !matches.length) {
    return NextResponse.json({ error: 'None of the ticked matches is upcoming with a date.' }, { status: 400 });
  }
  if (!matches.length) {
    return NextResponse.json(
      {
        error: pending.length
          ? 'None of the upcoming matches has a date yet. Set the dates first, then ask.'
          : 'No upcoming matches on the schedule to ask about.',
      },
      { status: 400 },
    );
  }

  const { data: players } = await db
    .from('captain_players')
    .select('id, name, email, player_token, is_sub, contact2_name, contact2_email')
    .eq('team_id', teamId)
    .eq('active', true);

  let roster = ((players as Player[]) || []).filter((p) => !!p.email);
  if (!body.include_subs) roster = roster.filter((p) => !p.is_sub);

  // Who has already answered every upcoming match? Nobody needs to be nagged twice.
  const answeredCount: Record<string, number> = {};
  const { data: avail } = await db
    .from('captain_availability')
    .select('player_id')
    .in(
      'match_id',
      matches.map((m) => m.id),
    );
  for (const a of (avail as { player_id: string }[]) || []) {
    answeredCount[a.player_id] = (answeredCount[a.player_id] ?? 0) + 1;
  }

  if (body.only_missing) {
    roster = roster.filter((p) => (answeredCount[p.id] ?? 0) < matches.length);
  }

  // Targeted send — someone who joined after the blast went out shouldn't cost
  // the rest of the roster another email. Applied last so it always wins.
  if (body.player_ids?.length) {
    const want = new Set(body.player_ids);
    roster = roster.filter((p) => want.has(p.id));
    if (!roster.length) {
      return NextResponse.json(
        { error: 'Those players are not on the active roster, or have no email on file.' },
        { status: 400 },
      );
    }
  }

  if (!roster.length) return NextResponse.json({ ok: true, sent: 0, skipped: 'everyone answered' });

  const payloads = roster.flatMap((p) =>
    withSecondContact(
      seasonAvailabilityEmail(
        team.name,
        matches,
        { playerId: p.id, name: p.name, email: p.email as string, token: p.player_token },
        { tz, reminder: !!body.only_missing, answered: answeredCount[p.id] ?? 0, pending, subset: !!picked },
      ),
      p.contact2_email,
    ),
  );

  /*
   * Coaches and other team contacts are copied on the whole-team send only —
   * never on a targeted one. A targeted send exists to chase one player without
   * bothering anybody else, and copying the coaching staff on it defeats the
   * entire point.
   */
  /*
   * A reminder (only_missing) copies nobody either. Its "copy" is one family's
   * personal chase — "Jacob Chiu, we still need 5 dates" — with that child's
   * live answer links in it, which is exactly what went to Ben Harmsen and got
   * forwarded on (9/21/26).
   */
  const ccs = body.player_ids?.length || body.only_missing
    ? []
    : await teamCcRecipients(ctx.db, ctx.teamId, payloads.map((p) => p.to));
  const ccMail = payloads.length ? ccPayloads(payloads[0], ccs, team.name) : [];

  // Show, then send. The preview is the first real payload — same builder, same
  // data — so what the captain approves is literally what goes out.
  if (body.preview) {
    return NextResponse.json({
      preview: true,
      subject: payloads[0].subject,
      html: payloads[0].html,
      sample_for: roster[0].name,
      count: payloads.length,
      matches: matches.length,
      recipients: roster.flatMap(recipientRows),
      copied_to: ccs.map((c) => ({ name: c.name, email: c.email })),
    });
  }

  try {
    const results = await sendAll(ctx.userId, [...payloads, ...ccMail]);
    return NextResponse.json({
      ok: true,
      sent: results.filter((r) => r.sent).length,
      copied: ccMail.length,
      matches: matches.length,
    });
  } catch (err) {
    if (err instanceof CreditLimitError) return creditLimitResponse(err);
    return NextResponse.json({ error: 'Could not send the request.' }, { status: 502 });
  }
}

import 'server-only';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { bindPack } from '@/lib/assistant/framework';
import { captainPack, pickTeam, type CaptainPackCtx } from '@/lib/assistant/packs/captain';
import { parseLineRules, describeRule } from './lineRules';

/**
 * CaptainMode MCP server: the captain's own Claude (or ChatGPT) runs their team through the same
 * tools as the in-app assistant (lib/assistant/packs/captain.ts), with the same rules: reads are
 * free; anything that saves a lineup, records availability, adds a player or emails anyone returns
 * a preview first and only happens when called again with confirm:true after the person says yes.
 *
 * Who they are comes from the ClubMode sign-in (emailed code). The email must belong to a
 * CaptainMode account; they see the teams they captain or co-captain (directors: read only).
 */

const INSTRUCTIONS = `CaptainMode runs this captain's tennis teams: roster, schedule, availability, lineups, and team emails.

How to use it:
- Start with captain_team_overview for the team: roster with NTRP rating, rating type (s = self-rated), singles and doubles WTN (lower is stronger), strength orders, player preferences, playoff rules, line rules, and the league's rules and deadlines.
- Tools that save, record or send (build/edit lineup, set availability, add player, send lineup, ask to confirm, email the opposing captain) first return a preview. Show the person the preview in plain words (who plays where, who gets the email and what it says), and call again with confirm:true only after they say yes to that exact preview.
- Saving a lineup never emails anyone. Sending is a separate step.
- Line rules from the league are hard rules (for example "line 2 doubles must be 2.5-rated players"). Never suggest a lineup that breaks one.
- A WTN is not an NTRP rating. Never call a WTN a rating, and never guess someone's NTRP.
- Nothing here posts scores to TennisLink or USTA, or sends texts.`;

const T_OVERVIEW = {
  name: 'captain_team_overview',
  description:
    "Everything about one team in one call: format, captaining style, playoff qualification rule, league line rules, the league's rules and deadlines, and the roster (rating, rating type, singles + doubles WTN, doubles and singles strength order, singles/doubles preference, deuce/ad, days they can't play, partner preferences, captain notes).",
  input_schema: {
    type: 'object' as const,
    properties: { team: { type: 'string', description: 'Team name or id. Omit if they run only one team.' } },
  },
};

async function userIdForEmail(email: string): Promise<string | null> {
  const { data } = await getSupabaseAdmin().rpc('auth_user_id_for_email', { p_email: email });
  return typeof data === 'string' ? data : null;
}

const STYLE_TEXT: Record<string, string> = {
  play_to_win: 'Play to win: strongest available lineup every match.',
  equal_play: 'Equal play: everyone plays about the same number of matches.',
  qualify_then_win:
    'Qualify players, then win: strongest available side every match, except anyone who still needs matches for playoffs is put in before the season runs out of chances for them.',
};

async function teamOverview(input: { team?: string }, ctx: CaptainPackCtx) {
  const ref = pickTeam(ctx, input?.team);
  if ('error' in ref) return { ok: false, ...ref };
  const db = ctx.db;
  const [{ data: team }, { data: players }, { data: prefs }] = await Promise.all([
    db
      .from('captain_teams')
      .select(
        'id, name, league_type, level, season_start, season_end, captaining_style, eligibility_enabled, min_matches_default, min_matches_self_rated, default_singles_courts, default_doubles_courts, league_info, line_rules',
      )
      .eq('id', ref.id)
      .single(),
    db
      .from('captain_players')
      .select(
        'id, name, rating, rating_type, gender, wtn, wtn_doubles, sort_order, singles_order, court_limit, return_side, unavailable_days, max_lines, notes, court_note, is_sub, active, intake_completed_at',
      )
      .eq('team_id', ref.id)
      .order('sort_order', { ascending: true, nullsFirst: false }),
    db.from('captain_partner_prefs').select('player_id, preferred_player_id, rank').eq('team_id', ref.id),
  ]);
  if (!team) return { ok: false, error: 'Team not found.' };
  type P = Record<string, any>;
  const roster = ((players as P[]) || []).filter((p) => p.active !== false);
  const nameOf = new Map(roster.map((p) => [p.id, p.name]));
  const partnersOf = new Map<string, string[]>();
  for (const r of ((prefs as P[]) || []).sort((a, b) => (a.rank ?? 0) - (b.rank ?? 0))) {
    const n = nameOf.get(r.preferred_player_id);
    if (!n) continue;
    partnersOf.set(r.player_id, [...(partnersOf.get(r.player_id) ?? []), n]);
  }
  const singlesCourts = Number(team.default_singles_courts ?? 0);
  const rules = parseLineRules(team.line_rules);
  const singlesRank = [...roster]
    .sort((a, b) => (a.singles_order ?? 999) - (b.singles_order ?? 999))
    .map((p) => p.id);

  return {
    ok: true,
    team: {
      name: team.name,
      level: team.level,
      season: `${team.season_start ?? '?'} to ${team.season_end ?? '?'}`,
      format: `${singlesCourts} singles + ${team.default_doubles_courts ?? 0} doubles`,
      captaining_style: STYLE_TEXT[team.captaining_style as string] ?? team.captaining_style,
      playoff_rule: team.eligibility_enabled
        ? `Playoff eligibility: ${team.min_matches_default} matches played (${team.min_matches_self_rated} for self-rated players).`
        : 'Playoff eligibility not tracked.',
      line_rules: rules.map((r) => describeRule(r, singlesCourts) + '.'),
      league_rules_and_deadlines: team.league_info ?? null,
    },
    roster: roster.map((p) => ({
      name: p.name,
      rating: p.rating == null ? null : `${Number(p.rating).toFixed(1)}${p.rating_type === 'self' ? ' (self-rated)' : p.rating_type === 'appeal' ? ' (appeal)' : ''}`,
      wtn_singles: p.wtn == null ? null : Number(p.wtn),
      wtn_doubles: p.wtn_doubles == null ? null : Number(p.wtn_doubles),
      doubles_strength_order: p.sort_order,
      singles_strength_order: singlesRank.indexOf(p.id) + 1,
      plays: p.court_limit === 'singles_only' ? 'singles only' : p.court_limit === 'doubles_only' ? 'doubles only' : 'singles or doubles',
      side: p.return_side ?? null,
      cant_play_days: p.unavailable_days ?? null,
      max_lines_per_match: p.max_lines ?? null,
      preferred_partners: partnersOf.get(p.id) ?? [],
      answered_preseason_questions: !!p.intake_completed_at,
      sub: !!p.is_sub,
      captain_notes: [p.notes, p.court_note].filter(Boolean).join(' / ') || null,
    })),
    note: 'WTN: lower is stronger. Strength order 1 = strongest; the captain can drag to change it on the Strength order screen.',
  };
}

export async function buildCaptainServer(email: string): Promise<Server> {
  const server = new Server({ name: 'clubmode-captainmode', version: '1.0.0' }, { capabilities: { tools: {} }, instructions: INSTRUCTIONS });

  const userId = await userIdForEmail(email);
  const ctx = userId ? await captainPack.resolve(userId, undefined) : null;
  const bound = ctx ? bindPack(captainPack, ctx) : null;

  const tools = bound
    ? [T_OVERVIEW, ...bound.toolSchemas].map((t) => ({ name: t.name, description: t.description ?? '', inputSchema: t.input_schema }))
    : [
        {
          name: 'captain_teams',
          description: 'The CaptainMode teams this person runs.',
          inputSchema: { type: 'object' as const, properties: {} },
        },
      ];

  server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools }));

  server.setRequestHandler(CallToolRequestSchema, async (req) => {
    const name = req.params.name;
    const args = (req.params.arguments ?? {}) as Record<string, unknown>;
    let out: unknown;
    if (!bound || !ctx) {
      out = {
        ok: false,
        error: userId
          ? `No CaptainMode teams for ${email}. A captain adds you as co-captain, or you create a team at clubmode.ai/captain.`
          : `${email} has no CaptainMode account. Sign in at clubmode.ai/captain with this email first, then reconnect.`,
      };
    } else {
      try {
        out = name === T_OVERVIEW.name ? await teamOverview(args, ctx) : await bound.execute(name, args);
      } catch (err) {
        out = { ok: false, error: err instanceof Error ? err.message : 'Something went wrong.' };
      }
    }
    const isError = (out as { ok?: boolean })?.ok === false;
    return { content: [{ type: 'text' as const, text: JSON.stringify(out, null, 1) }], isError };
  });

  return server;
}

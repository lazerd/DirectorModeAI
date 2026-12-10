import { NextResponse } from 'next/server';
import Anthropic from '@anthropic-ai/sdk';
import { utcToLocalDate } from '@/lib/courtsheet/timezones';
import {
  requireCalendarContext, isAuthError, loadPlan, buildScoreContext, ITEM_COLUMNS,
} from '@/lib/calendar/server';
import { recordAiUsage } from '@/lib/billing';
import { CATALOG, catalogEntry } from '@/lib/calendar/catalog';
import { itemFromCatalog } from '@/lib/calendar/promote';
import { buildYearPlan, summarizePlan } from '@/lib/calendar/plan';
import { toPlanItem, type CalendarItemRow } from '@/lib/calendar/server';
import { regionLabel, outdoorMonths } from '@/lib/calendar/climate';
import { monthName } from '@/lib/calendar/dates';
import type { PlanItem } from '@/lib/calendar/types';

// POST /api/calendar/build — "build my year".
//
// The division of labour that makes this trustworthy:
//   Claude picks the SLATE — which events suit this club, how many, what mix
//         of departments and audiences, and what to invent beyond the catalog.
//   The engine picks the DATES — deterministically, explainably, against real
//         constraints and court load.
//
// Asking a model to also choose dates would produce a calendar that changes
// every time you ask and can't explain itself to a board. Asking the engine to
// choose the events would produce a calendar with no taste.
//
// Nothing is written until the director accepts: this returns a proposal.
export const dynamic = 'force-dynamic';

const MODEL = process.env.AI_MODEL_AGENT ?? 'claude-sonnet-4-6';
const ANTHROPIC_KEY = process.env.ANTHROPIC_API_KEY ?? process.env.AI_API_KEY;

const RATE_WINDOW_MS = 60_000;
const RATE_MAX = 4;
const buckets = new Map<string, { count: number; resetAt: number }>();
function rateOk(key: string): boolean {
  const now = Date.now();
  const b = buckets.get(key);
  if (!b || b.resetAt < now) { buckets.set(key, { count: 1, resetAt: now + RATE_WINDOW_MS }); return true; }
  if (b.count >= RATE_MAX) return false;
  b.count++; return true;
}

export async function POST(req: Request) {
  const ctx = await requireCalendarContext({ requirePro: true });
  if (isAuthError(ctx)) return ctx.error;
  if (!rateOk(ctx.user.id)) {
    return NextResponse.json({ error: 'Give it a moment — building a year is a big ask.' }, { status: 429 });
  }

  const body = await req.json().catch(() => null);
  const planId = String(body?.planId || '');
  if (!planId) return NextResponse.json({ error: 'Missing planId.' }, { status: 400 });

  const plan = await loadPlan(ctx.db, ctx.club.id, planId);
  if (!plan) return NextResponse.json({ error: 'Plan not found.' }, { status: 404 });

  const target = Math.min(40, Math.max(4, Number(body?.targetCount) || 18));
  const brief = String(body?.brief ?? '').slice(0, 2000);

  // What's already on the calendar — the AI must not propose duplicates.
  const { data: existingRows } = await ctx.db
    .from('calendar_items')
    .select(ITEM_COLUMNS)
    .eq('plan_id', planId)
    .neq('status', 'dropped');
  const existing = ((existingRows ?? []) as unknown as CalendarItemRow[]).map(toPlanItem);
  const existingKeys = new Set(existing.map((i) => i.catalog_key).filter(Boolean) as string[]);

  const today = utcToLocalDate(new Date(), ctx.club.timezone);
  const scoreCtx = await buildScoreContext({
    db: ctx.db,
    clubId: ctx.club.id,
    planId,
    year: plan.year,
    goals: (plan.goals ?? {}) as any,
    seasonWindows: (plan.season_windows ?? []) as any,
    today: String(plan.year) === today.slice(0, 4) ? today : undefined,
    includeCourtLoad: true,
  });

  // ---- 1. Claude picks the slate ----
  let chosen: Array<{ catalogKey?: string; title?: string; why?: string }> = [];
  let narrative = '';
  let usage: any = null;

  if (ANTHROPIC_KEY) {
    const anthropic = new Anthropic({ apiKey: ANTHROPIC_KEY });
    const menu = CATALOG.map((c) =>
      `${c.key} | ${c.title} | ${c.department} | ${c.audience.join('/')} | ${c.effort} | ${
        c.idealMonths.length ? c.idealMonths.map((m) => monthName(m).slice(0, 3)).join(',') : 'any month'
      }`,
    ).join('\n');

    const climate = scoreCtx.climateRegion
      ? `The club is in ${regionLabel(scoreCtx.climateRegion)}. Comfortable outdoor months: ${outdoorMonths(scoreCtx.climateRegion).map((m) => monthName(m).slice(0, 3)).join(', ')}.`
      : 'No location on file, so assume a temperate climate.';

    const alreadyThere = existing.length
      ? `Already on this calendar (do NOT propose these again): ${existing.map((i) => i.title).join('; ')}.`
      : 'The calendar is empty.';

    try {
      const msg = await anthropic.messages.create({
        model: MODEL,
        max_tokens: 4096,
        tools: [
          {
            name: 'propose_calendar',
            description: 'Propose the slate of events for the club year.',
            input_schema: {
              type: 'object',
              properties: {
                narrative: {
                  type: 'string',
                  description: 'Two or three sentences on the shape of the year you are proposing and why.',
                },
                events: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: {
                      catalogKey: { type: 'string', description: 'A key from the catalog. Omit only for an event you are inventing.' },
                      title: { type: 'string', description: 'Required only for an invented event.' },
                      department: { type: 'string', enum: ['tennis', 'pickleball', 'swim', 'fitness', 'social', 'other'] },
                      audience: { type: 'array', items: { type: 'string' } },
                      why: { type: 'string', description: 'One short sentence: why this club, this year.' },
                    },
                  },
                },
              },
              required: ['events'],
            },
          },
        ],
        tool_choice: { type: 'tool', name: 'propose_calendar' } as any,
        messages: [{
          role: 'user',
          content:
            `You are helping the director of ${ctx.club.name} plan their ${plan.year} event calendar.\n\n` +
            `${climate}\n${alreadyThere}\n\n` +
            `Choose about ${target} events. Build a calendar a real club would be proud of:\n` +
            `- Spread across the whole year, not bunched in summer.\n` +
            `- A mix of audiences: adults, juniors, families, ladies, men. Do not over-serve one group.\n` +
            `- A few flagship events, plenty of easy socials, and at least one charity or community event.\n` +
            `- Cover more than tennis if the club plausibly has other departments.\n` +
            `- Prefer catalog entries by key. Invent an event only where the catalog genuinely has a gap, ` +
            `and say what makes it worth adding.\n\n` +
            (brief ? `The director adds: "${brief}"\n\n` : '') +
            `CATALOG (key | title | department | audience | effort | months):\n${menu}\n\n` +
            `Do not choose dates — dates are computed separately. Call propose_calendar once.`,
        }],
      } as any);

      const block: any = (msg.content || []).find((b: any) => b.type === 'tool_use');
      chosen = Array.isArray(block?.input?.events) ? block.input.events : [];
      narrative = String(block?.input?.narrative ?? '');
      usage = msg?.usage;
    } catch {
      chosen = [];
    }
  }

  // Falling back to a balanced catalog slate keeps "build my year" working when
  // the AI is unavailable or unconfigured, rather than showing an error on the
  // headline feature.
  if (chosen.length === 0) {
    chosen = fallbackSlate(target, existingKeys);
    narrative = narrative || 'A balanced starter calendar drawn from the event library.';
  }

  // ---- 2. Turn the slate into plan items ----
  const proposed: PlanItem[] = [];
  const rows: Record<string, unknown>[] = [];
  let n = 0;

  for (const c of chosen) {
    const key = typeof c.catalogKey === 'string' ? c.catalogKey : null;
    const cat = key ? catalogEntry(key) : null;
    if (key && !cat) continue;                    // hallucinated key
    if (key && existingKeys.has(key)) continue;   // already on the calendar
    if (key) existingKeys.add(key);

    const id = `__proposed_${n++}__`;
    const seeded = key ? (itemFromCatalog(key, planId, ctx.club.id) as any) : null;

    const title = (cat?.title ?? c.title ?? '').trim();
    if (!title) continue;

    proposed.push({
      id,
      title,
      catalog_key: key,
      department: (seeded?.department ?? (c as any).department ?? 'tennis') as PlanItem['department'],
      audience: (seeded?.audience ?? (c as any).audience ?? []) as PlanItem['audience'],
      anchor_rule: cat?.anchor ?? null,
      target_date: null,
      target_end_date: null,
      duration_minutes: cat?.durationMinutes ?? 180,
      courts_needed: cat?.courtsNeeded ?? 6,
      staff_needed: cat?.staffNeeded ?? 2,
      expected_attendance: cat?.typicalAttendance ?? 32,
      expected_revenue_cents: cat ? cat.typicalFeeCents * cat.typicalAttendance : null,
      effort: cat?.effort ?? 'medium',
      outdoor: cat?.outdoor ?? true,
      idealMonths: cat?.idealMonths ?? [],
      status: 'idea',
    });

    rows.push(
      seeded ?? {
        plan_id: planId,
        club_id: ctx.club.id,
        title,
        catalog_key: null,
        description: c.why ?? null,
        department: (c as any).department ?? 'tennis',
        audience: (c as any).audience ?? [],
        status: 'idea',
      },
    );
  }

  // ---- 3. The engine places them ----
  const placement = buildYearPlan(proposed, scoreCtx);
  const byId = new Map(placement.placements.map((p) => [p.itemId, p]));

  const preview = proposed.map((p, i) => {
    const placed = byId.get(p.id);
    const why = chosen.find((c) =>
      (c.catalogKey && c.catalogKey === p.catalog_key) || c.title === p.title,
    )?.why;
    return {
      index: i,
      title: p.title,
      catalogKey: p.catalog_key,
      department: p.department,
      audience: p.audience,
      effort: p.effort,
      why: why ?? null,
      date: placed?.date ?? null,
      score: placed?.score ?? null,
      reasons: placed?.reasons ?? [],
      unplaced: placement.unplaced.find((u) => u.itemId === p.id)?.reason ?? null,
    };
  });

  if (usage) {
    recordAiUsage(ctx.user.id, usage.input_tokens ?? 0, usage.output_tokens ?? 0).catch(() => {});
  }

  return NextResponse.json({
    narrative,
    proposed: preview,
    // Insert payloads the client posts back to /api/calendar/items on accept,
    // with dates already filled in from the engine's placement.
    rows: rows.map((r, i) => ({
      ...r,
      target_date: preview[i]?.date ?? null,
      status: preview[i]?.date ? 'scheduled' : 'idea',
      score: preview[i]?.score ?? null,
      score_breakdown: { reasons: preview[i]?.reasons ?? [] },
    })),
    unplaced: placement.unplaced,
    summary: summarizePlan([
      ...existing,
      ...proposed.map((p) => ({ ...p, target_date: byId.get(p.id)?.date ?? null })),
    ]),
  });
}

/**
 * A defensible calendar without the model: take the seasonal spine (anchored
 * events spread across the year) and fill with the easiest high-turnout
 * socials, one per month where possible.
 */
function fallbackSlate(target: number, exclude: Set<string>): Array<{ catalogKey: string }> {
  const available = CATALOG.filter((c) => !exclude.has(c.key));
  const picked: string[] = [];
  const usedMonths = new Set<number>();

  // Anchored events first — they give the year its shape.
  for (const c of available.filter((x) => x.anchor)) {
    if (picked.length >= target) break;
    const m = c.idealMonths[0];
    if (m && usedMonths.has(m)) continue;
    if (m) usedMonths.add(m);
    picked.push(c.key);
  }

  // Then fill with low-effort socials that suit any month.
  for (const c of available.filter((x) => !x.anchor && x.effort !== 'flagship')) {
    if (picked.length >= target) break;
    if (picked.includes(c.key)) continue;
    picked.push(c.key);
  }

  return picked.slice(0, target).map((catalogKey) => ({ catalogKey }));
}

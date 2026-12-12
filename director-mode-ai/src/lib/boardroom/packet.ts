/**
 * The board packet's reasoning, kept pure so it can be tested: which agenda item a motion belongs
 * to, which earlier decisions bear on it, and what still has to happen before the board can decide.
 *
 * Readiness is deliberately separate from authority. Preflight says who may decide and by what vote;
 * readiness says whether the papers the board asked for are actually in the packet. Anything the
 * packet can't see is "unconfirmed", never assumed done.
 */

export const AGENDA_KIND: Record<string, string> = {
  consent: 'Consent', information: 'For information', discussion: 'For discussion', decision: 'For decision',
};

export const ATTACHMENT_KIND: Record<string, string> = {
  bid: 'Vendor bid', recommendation: 'GM recommendation', funding_plan: 'Funding plan', report: 'Report', other: 'Supporting paper',
};

const STOP = new Set(['the', 'a', 'an', 'and', 'or', 'of', 'to', 'for', 'in', 'on', 'at', 'by', 'with', 'from', 'be', 'is', 'are', 'that', 'this', 'its', 'it', 'as', 'than', 'not', 'no', 'all', 'any', 'each', 'may', 'shall', 'will', 'board', 'club', 'approve', 'approved', 'motion', 'general', 'manager', 'cost', 'exceed', 'up', 'into', 'before', 'after']);

/** Content words, lightly stemmed, plus number tokens like "1–8" or "2027". */
export function tokens(text: string): Set<string> {
  const out = new Set<string>();
  for (const raw of text.toLowerCase().replace(/[–—]/g, '-').split(/[^a-z0-9-]+/)) {
    const w = raw.replace(/^-+|-+$/g, '');
    if (!w || STOP.has(w)) continue;
    if (/\d/.test(w)) { out.add(w); continue; }
    if (w.length < 3) continue;
    out.add(w.replace(/(ing|ed|es|s)$/, '').slice(0, 7));
  }
  return out;
}

export function overlap(a: string, b: string): number {
  const A = tokens(a);
  let n = 0;
  for (const t of tokens(b)) if (A.has(t)) n++;
  return n;
}

type MotionLite = { id: string; title: string; body: string; meeting_id: string | null; status: string; restricted: boolean };
type AgendaLite = { id: string; title: string; kind: string; motion_id?: string | null; restricted: boolean };

/** Which motion each agenda item takes up. Explicit links win; otherwise the closest title on this meeting, then a draft on file. */
export function matchMotions<M extends MotionLite>(items: AgendaLite[], motions: M[], meetingId: string): Map<string, M> {
  const out = new Map<string, M>();
  const used = new Set<string>();
  for (const a of items) {
    const m = a.motion_id ? motions.find((x) => x.id === a.motion_id) : null;
    if (m) { out.set(a.id, m); used.add(m.id); }
  }
  for (const pass of ['meeting', 'draft'] as const) {
    for (const a of items) {
      if (out.has(a.id) || a.restricted || !['decision', 'discussion', 'consent'].includes(a.kind)) continue;
      let best: M | null = null, score = 0;
      for (const m of motions) {
        if (used.has(m.id) || m.restricted) continue;
        if (pass === 'meeting' ? m.meeting_id !== meetingId : m.meeting_id || !['draft', 'open'].includes(m.status)) continue;
        const sc = overlap(a.title, `${m.title} ${m.body}`);
        if (sc > score) { best = m; score = sc; }
      }
      if (best && score >= 2) { out.set(a.id, best); used.add(best.id); }
    }
  }
  return out;
}

export type DecisionLite = { id: string; title: string; resolution: string; decided_on: string; status: string; tags: string[] | null; superseded_by: string | null; restricted: boolean; tally?: any; minutes_id?: string | null; rationale?: string | null; source_excerpt?: string | null };

/** Earlier decisions that bear on a motion: the same subject, plus the standing policies its category touches. */
export function relatedDecisions(m: { title: string; body: string; category: string; amount_cents: number | null }, decisions: DecisionLite[]): { d: DecisionLite; why: string }[] {
  const out: { d: DecisionLite; why: string }[] = [];
  const seen = new Set<string>();
  const add = (d: DecisionLite, why: string) => { if (!seen.has(d.id)) { seen.add(d.id); out.push({ d, why }); } };
  const live = decisions.filter((d) => !d.restricted);
  const text = `${m.title} ${m.body}`;
  const scored = live.map((d) => ({ d, s: overlap(text, `${d.title} ${d.resolution} ${(d.tags ?? []).join(' ')}`) })).filter((x) => x.s >= 3).sort((a, b) => b.s - a.s || b.d.decided_on.localeCompare(a.d.decided_on));
  for (const { d } of scored.slice(0, 4)) add(d, authorizedStepOnly(d.resolution) ? 'Earlier step on this same matter' : 'Same subject');
  const inForce = (d: DecisionLite) => (d.status === 'adopted' || d.status === 'amended') && !d.superseded_by;
  const has = (d: DecisionLite, ...t: string[]) => (d.tags ?? []).some((x) => t.includes(x));
  if (['spend', 'budget', 'assessment', 'borrowing'].includes(m.category) && m.amount_cents) {
    for (const d of live) if (inForce(d) && has(d, 'authority', 'spending')) add(d, 'Spending authority in force');
  }
  if (/reserve/i.test(m.body) || m.category === 'assessment') {
    for (const d of live) if (inForce(d) && has(d, 'reserves')) add(d, 'Reserve policy in force');
  }
  if (m.category === 'dues_change') {
    for (const d of live) if (inForce(d) && has(d, 'dues')) add(d, 'Earlier dues decision');
  }
  return out;
}

/** "Get three bids and bring a recommendation before the contract is awarded": authorized a step, not the spend. */
export function authorizedStepOnly(resolution: string): boolean {
  return /\b(obtain|get|request|solicit|seek)\b[^.]*\bbids?\b/i.test(resolution) || /before the contract is (awarded|signed|approved)/i.test(resolution);
}

const WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5 };
/** How many bids an earlier decision asked for ("three bids" → 3), if any. */
export function bidsRequired(resolutions: string[]): number | null {
  for (const r of resolutions) {
    const m = /\b(\d|one|two|three|four|five)\s+(?:written\s+|competitive\s+)?(?:bids|quotes|proposals)\b/i.exec(r);
    if (m) return WORDS[m[1].toLowerCase()] ?? Number(m[1]);
  }
  return null;
}

export type ReadyState = 'done' | 'missing' | 'unconfirmed';
export type ReadinessItem = { label: string; state: ReadyState; detail?: string; owner?: string | null; todo?: string };

export type ReadinessInput = {
  category: string;
  draft?: boolean;
  amount_cents: number | null;
  rulesUnresolved: string[];
  rulesStatus: string;
  priorStep: { title: string; decided_on: string; resolution: string } | null;
  bidsWanted: number | null;
  bids: number;
  wantsRecommendation: boolean;
  hasRecommendation: boolean;
  fromReserve: boolean;
  /** Cents the reserve would fall below its floor; 0 = stays above; null = can't tell (no reserve figures, or no finance access). */
  floorGapCents: number | null;
  hasFundingPlan: boolean;
  owners: { gm: string | null; treasurer: string | null; secretary: string | null };
};

const NUM: Record<number, string> = { 2: 'two', 3: 'three', 4: 'four', 5: 'five' };
const money = (c: number) => '$' + Math.round(c / 100).toLocaleString('en-US');

/**
 * What must be true before the board can responsibly decide this item.
 * (Computed here for the packet. If motions.ts grows a shared motionReadiness, the packet should use it.)
 */
export function packetReadiness(i: ReadinessInput): { items: ReadinessItem[]; outstanding: number } {
  const items: ReadinessItem[] = [];
  const rulesOk = i.rulesUnresolved.length === 0 && i.rulesStatus === 'eligible';
  items.push({
    label: 'The rules for this decision are on file and verified',
    state: rulesOk ? 'done' : 'unconfirmed',
    detail: rulesOk ? undefined : i.rulesUnresolved[0] ?? 'The secretary hasn’t confirmed which rules apply.',
    owner: rulesOk ? undefined : i.owners.secretary,
    todo: 'confirm which rules apply',
  });
  if (i.draft) items.push({ label: 'The motion’s wording is final', state: 'missing', detail: 'It is still a draft.', owner: i.owners.secretary, todo: 'settle the motion’s wording' });
  const spend = i.category === 'spend' && i.amount_cents != null;
  if (spend) {
    const wanted = i.bidsWanted ?? 1;
    const n = NUM[wanted] ?? String(wanted);
    items.push({
      label: wanted > 1 ? `${n.charAt(0).toUpperCase() + n.slice(1)} vendor bids attached` : 'A written bid or quote attached',
      todo: wanted > 1 ? `attach the ${n} vendor bids` : 'attach the written bid or quote',
      state: i.bids >= wanted ? 'done' : 'missing',
      detail: i.bids >= wanted ? undefined : `${i.bids} of ${wanted} attached.${i.priorStep && i.bidsWanted ? ` The ${i.priorStep.decided_on} decision asked for them.` : ''}`,
      owner: i.bids >= wanted ? undefined : i.owners.gm,
    });
    if (i.wantsRecommendation) {
      items.push({ label: 'The GM’s recommendation attached', state: i.hasRecommendation ? 'done' : 'missing', owner: i.hasRecommendation ? undefined : i.owners.gm, todo: 'attach a written recommendation' });
    }
    if (i.fromReserve) {
      if (i.floorGapCents == null) items.push({ label: 'Effect on the reserve floor checked', state: 'unconfirmed', detail: 'Reserve figures aren’t available here, so the effect on the floor can’t be confirmed.', owner: i.owners.treasurer, todo: 'check the effect on the reserve floor' });
      else if (i.floorGapCents > 0) items.push({ label: 'Funding plan for the shortfall below the reserve floor', state: i.hasFundingPlan ? 'done' : 'missing', detail: i.hasFundingPlan ? undefined : `Paying this from reserves leaves them ${money(i.floorGapCents)} below the floor.`, owner: i.hasFundingPlan ? undefined : i.owners.treasurer, todo: 'attach a funding plan for the shortfall' });
      else items.push({ label: 'Reserves stay above the floor after this', state: 'done' });
    }
  }
  return { items, outstanding: items.filter((x) => x.state !== 'done').length };
}

/** Pull the date a consent item names ("Approve minutes of November 18, 2026") as YYYY-MM-DD. */
export function dateInTitle(title: string): string | null {
  const m = /([A-Z][a-z]+ \d{1,2}, \d{4})/.exec(title);
  if (!m) return null;
  const t = Date.parse(m[1] + ' 12:00 UTC');
  return Number.isNaN(t) ? null : new Date(t).toISOString().slice(0, 10);
}

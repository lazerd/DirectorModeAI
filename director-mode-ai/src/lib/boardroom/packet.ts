/**
 * The board packet's reasoning, kept pure so it can be tested: which agenda item a motion belongs
 * to, which earlier decisions bear on it, and what still has to happen before the board can decide.
 *
 * Readiness is deliberately separate from authority. Preflight says who may decide and by what vote;
 * readiness (motionReadiness, shared with the motion page) says whether the papers the board asked
 * for are actually there. Anything the packet can't see is "not confirmed", never assumed done.
 */

export const AGENDA_KIND: Record<string, string> = {
  consent: 'Consent', information: 'For information', discussion: 'For discussion', decision: 'For decision',
};

/** A paper's title as people say it: "Bid: Briarwood Court Surfaces" → "Briarwood Court Surfaces" (the kind is shown separately). */
export const paperTitle = (title: string) => title.replace(/^(\s*(vendor bid|bid|quote|proposal|gm recommendation|recommendation|funding plan|report)\s*[:\-–—]\s*)+/i, '').trim() || title;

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

/**
 * Readiness lives in ONE place: motionReadiness (preflight.ts), reached through readinessFor
 * (motions.ts). The motion page and this packet both use it, so they can't disagree.
 */
export { bidsRequired } from './preflight';

/** Pull the date a consent item names ("Approve minutes of November 18, 2026") as YYYY-MM-DD. */
export function dateInTitle(title: string): string | null {
  const m = /([A-Z][a-z]+ \d{1,2}, \d{4})/.exec(title);
  if (!m) return null;
  const t = Date.parse(m[1] + ' 12:00 UTC');
  return Number.isNaN(t) ? null : new Date(t).toISOString().slice(0, 10);
}

/* ---------- readiness counts, by kind ---------- */

/** The four kinds of open readiness work. Counting them together ("3 outstanding documents") misleads. */
export type OpenWork = { documents: number; wording: number; deadline: number; rules: number };
type OpenItemLite = { key: string; state: string; kind?: 'paper' | 'warning' };

const isOpen = (i: OpenItemLite) => i.state === 'missing' || i.state === 'not_confirmed';

/** Open readiness items, split into papers someone brings, unfinished wording, deadline conflicts and unverified rules. */
export function openWork(items: OpenItemLite[] | null | undefined): OpenWork {
  const w: OpenWork = { documents: 0, wording: 0, deadline: 0, rules: 0 };
  for (const i of items ?? []) {
    if (!isOpen(i)) continue;
    if (i.kind === 'warning') w.deadline++;
    else if (i.key === 'wording') w.wording++;
    else if (i.key === 'rules') w.rules++;
    else w.documents++;
  }
  return w;
}

export const addWork = (a: OpenWork, b: OpenWork): OpenWork => ({ documents: a.documents + b.documents, wording: a.wording + b.wording, deadline: a.deadline + b.deadline, rules: a.rules + b.rules });

const n = (k: number, one: string, many = `${one}s`) => `${k} ${k === 1 ? one : many}`;

/** One agenda item's open work as short tags: "2 documents missing", "Draft incomplete", "Deadline conflict". */
export function workTags(w: OpenWork): string[] {
  return [
    w.documents ? `${n(w.documents, 'document')} missing` : null,
    w.wording ? 'Draft incomplete' : null,
    w.deadline ? (w.deadline === 1 ? 'Deadline conflict' : `${w.deadline} deadline conflicts`) : null,
    w.rules ? 'Rules not verified' : null,
  ].filter(Boolean) as string[];
}

/** The whole packet's open work for the summary line: "1 outstanding document · 1 draft incomplete · 1 deadline conflict". */
export function workSummary(w: OpenWork): string[] {
  return [
    w.documents ? n(w.documents, 'outstanding document') : null,
    w.wording ? (w.wording === 1 ? '1 draft incomplete' : `${w.wording} drafts incomplete`) : null,
    w.deadline ? n(w.deadline, 'deadline conflict') : null,
    w.rules ? (w.rules === 1 ? '1 decision with unverified rules' : `${w.rules} decisions with unverified rules`) : null,
  ].filter(Boolean) as string[];
}

export const workTotal = (w: OpenWork) => w.documents + w.wording + w.deadline + w.rules;

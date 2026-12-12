/**
 * Pure helpers for Ask the Club's context and answer text (no database, no server-only), so the
 * same formatting runs in the in-app Ask, the AI connector and the unit tests:
 *  - the board-packet view an AI may read (papers attached, what's still missing, who owes it);
 *  - financial findings checked against the CURRENT approved mapping, never a stale stored figure;
 *  - answer clean-up: a conflict is explained once, not in every paragraph.
 */
import { ATTACHMENT_KIND } from './packet';

const money = (c: number | null | undefined) => (c == null ? '' : `$${Math.round(Number(c) / 100).toLocaleString('en-US')}`);
const day = (iso: string) => new Date(iso).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric', timeZone: 'America/Los_Angeles' });

/* ---------------- board packet ---------------- */

export type PacketPaper = { kind: string; title: string; amount_cents?: number | null; body?: string | null };
export type PacketReadinessItem = { key: string; label: string; state: string; detail: string; owner: string | null };
export type PacketMotion = {
  title: string; status: string; method?: string | null; amount_cents?: number | null;
  meeting?: { title: string; starts_at: string } | null;
  agendaTitle?: string | null;
  papers: PacketPaper[];
  readiness?: { status: string; summary: string; items: PacketReadinessItem[] } | null;
};

/** Readiness lines whose detail is a reserve or cash figure: only for people (and channels) allowed financials. */
const FINANCIAL_ITEM = /^(funding|funding_plan|reserve)/;

const STATE: Record<string, string> = { met: 'In place', missing: 'MISSING', not_confirmed: 'NOT CONFIRMED (not in the packet)', info: 'For information' };

/** "Funding plan" → "funding plan", but "GM recommendation" stays as written. */
const lowerFirst = (s: string) => (/^[A-Z][a-z]/.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s);
/** ", for the $1,200 shortfall below the reserve floor" when the readiness detail names one. */
const shortfall = (detail: string) => { const m = /(\$[\d,]+) below the (\$[\d,]+ )?floor/.exec(detail); return m ? `, for the ${m[1]} shortfall below the reserve floor` : ''; };

/** Strip a leading "Bid:" etc. so "Vendor bid: Bid: Briarwood" reads "Vendor bid: Briarwood". */
const paperTitle = (p: PacketPaper) => p.title.replace(/^(bid|quote|proposal|recommendation|funding plan|report)\s*:\s*/i, '');

/**
 * One motion's packet, in plain words for an AI: where it's on the agenda, every paper attached
 * (kind, title, amount, short summary), and the readiness check with owners. `finance` false
 * replaces reserve figures with a pointer, for roles or connectors without financial access.
 */
export function packetText(m: PacketMotion, opts: { finance: boolean }): string {
  const lines: string[] = [];
  const where = m.meeting ? ` It is in the board packet for the ${m.meeting.title}, ${day(m.meeting.starts_at)}${m.agendaTitle ? `, agenda item “${m.agendaTitle}”` : ''}.` : ' It is not yet on a meeting agenda.';
  const st = m.status === 'draft' ? 'draft motion, not yet open' : m.status === 'open' ? 'motion awaiting the board’s decision' : `motion (${m.status})`;
  lines.push(`Board packet: “${m.title}” (${st}${m.amount_cents ? `, ${money(m.amount_cents)}` : ''}).${where}`);
  if (m.papers.length) {
    lines.push(`Papers attached in the packet (${m.papers.length}):`);
    for (const p of m.papers) {
      const sum = (p.body ?? '').replace(/\s+/g, ' ').trim();
      lines.push(`- ${ATTACHMENT_KIND[p.kind] ?? 'Supporting paper'}: ${paperTitle(p)}${p.amount_cents != null ? `, ${money(p.amount_cents)}` : ''}${sum ? `. ${sum.length > 220 ? sum.slice(0, 219) + '…' : sum}` : ''}`);
    }
  } else lines.push('Papers attached in the packet: none.');
  const r = m.readiness;
  if (r && r.items.length) {
    lines.push(`Ready to decide? ${r.status === 'ready' ? 'Yes.' : r.summary}`);
    for (const i of r.items) {
      const hideMoney = !opts.finance && FINANCIAL_ITEM.test(i.key);
      const detail = hideMoney ? 'The reserve figures are in the financial records, which this role or channel can’t see.' : i.detail;
      lines.push(`- ${i.label}: ${STATE[i.state] ?? i.state}${i.owner && i.state !== 'met' && i.state !== 'info' ? `. Owner: ${i.owner}` : ''}${detail ? `. ${detail.replace(/\.$/, '')}` : ''}.`);
    }
    const owed = r.items.filter((i) => i.state === 'missing' || i.state === 'not_confirmed');
    if (owed.length) lines.push(`Still to bring before the board can decide: ${owed.map((i) => `${lowerFirst(i.label.replace(/ attached$/i, ''))}${i.owner ? ` (${i.owner})` : ''}${!opts.finance || !FINANCIAL_ITEM.test(i.key) ? '' : shortfall(i.detail)}`).join('; ')}.`);
  }
  return lines.join('\n');
}

/* ---------------- financial findings vs the current mapping ---------------- */

export type StoredInsight = { id?: string; finding: string; action?: string; metric_id?: string; value?: number | null; severity?: string };
export type LiveMetric = { id: string; value: number | null; state: string };

/**
 * Keep a stored brief finding only if the figure behind it still matches the figure recomputed from
 * the current lines and approved mapping. A remapped account (say, swim lessons moved from racquets to
 * aquatics) silently changes a department's result; the stale finding must not be repeated.
 */
export function currentInsights(stored: StoredInsight[], live: LiveMetric[], toleranceCents = 100): { keep: StoredInsight[]; dropped: StoredInsight[] } {
  const by = new Map(live.map((m) => [m.id, m]));
  const keep: StoredInsight[] = [], dropped: StoredInsight[] = [];
  for (const i of stored ?? []) {
    const m = i.metric_id ? by.get(i.metric_id) : undefined;
    if (!m || i.value == null) { keep.push(i); continue; }
    if (m.value == null || m.state !== 'verified') { dropped.push(i); continue; }
    const tol = Math.abs(i.value) < 10 ? 0.0005 : toleranceCents; // ratios vs cents
    (Math.abs(m.value - i.value) <= tol ? keep : dropped).push(i);
  }
  return { keep, dropped };
}

/* ---------------- answer text ---------------- */

const STOPW = new Set('the a an and or of to in on for is are was were be by with can we our do does did has have had what when who how why which this that it its from at as any all may shall should would could will about there their than then not no yes if into under over more less one two'.split(' '));
const words = (s: string) => new Set(s.toLowerCase().replace(/[–—]/g, '-').split(/[^a-z0-9§%/-]+/).filter((w) => w && !STOPW.has(w)));
export const sentences = (t: string) => (t.match(/[^.!?]+[.!?]+(?=\s|$)|[^.!?]+$/g) ?? []).map((x) => x.trim()).filter(Boolean);

/** Numbers and fractions a threshold sentence turns on: "6", "five", "two-thirds", "2/3". */
const NUMS = /\b(\d+(?:\/\d+)?|two-thirds|three-fourths|two|three|four|five|six|seven|eight|nine|ten)\b/gi;
const numsOf = (s: string) => new Set((s.match(NUMS) ?? []).map((x) => x.toLowerCase()));

/**
 * Drop sentences of `text` that repeat what `refs` already say: near-identical wording, or a
 * sentence that restates the same competing thresholds (two or more of the same numbers) as a
 * conflict explained elsewhere. Keeps the original order and never rewrites words.
 */
export function dedupeAgainst(text: string, refs: string[]): string {
  if (!text.trim()) return text;
  const refSents = refs.flatMap((r) => sentences(r ?? ''));
  if (!refSents.length) return text;
  const refNums = numsOf(refs.join(' '));
  const out = sentences(text).filter((s) => {
    const w = words(s);
    for (const r of refSents) {
      const rw = words(r);
      let inter = 0;
      for (const x of w) if (rw.has(x)) inter++;
      const union = w.size + rw.size - inter;
      if (union && inter / union >= 0.6) return false;
    }
    const n = [...numsOf(s)];
    const digits = n.filter((x) => /\d/.test(x));
    if (digits.length >= 2 && n.filter((x) => refNums.has(x)).length / n.length >= 0.75) return false;
    return true;
  });
  return out.join(' ');
}


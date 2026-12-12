/**
 * Pure helpers for Ask the Club's context and answer text (no database, no server-only), so the
 * same formatting runs in the in-app Ask, the AI connector and the unit tests:
 *  - the board-packet view an AI may read (papers attached, what's still missing, who owes it);
 *  - financial findings checked against the CURRENT approved mapping, never a stale stored figure;
 *  - answer clean-up: a conflict is explained once, not in every paragraph.
 */
import { ATTACHMENT_KIND, paperTitle as cleanTitle } from './packet';
import { readinessLine } from './preflight';
import { bestExcerpt } from './boundary';

const money = (c: number | null | undefined) => (c == null ? '' : `$${Math.round(Number(c) / 100).toLocaleString('en-US')}`);
const day = (iso: string) => new Date(iso).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric', timeZone: 'America/Los_Angeles' });

/* ---------------- board packet ---------------- */

export type PacketPaper = { kind: string; title: string; amount_cents?: number | null; body?: string | null };
export type PacketReadinessItem = { key: string; label: string; state: string; detail: string; owner: string | null; ownerName?: string | null; due?: string | null; kind?: 'paper' | 'warning' };
export type PacketMotion = {
  title: string; status: string; method?: string | null; amount_cents?: number | null;
  meeting?: { title: string; starts_at: string } | null;
  agendaTitle?: string | null;
  papers: PacketPaper[];
  readiness?: { status: string; summary: string; items: PacketReadinessItem[] } | null;
  /** Who decides, from the same authority record the motion page shows (authorityText in preflight.ts). */
  authority?: string | null;
  /** Where the motion stands, in the motion page's words (voting.ts motionStateText). */
  state?: string | null;
};

/** Readiness lines whose detail is a reserve or cash figure: only for people (and channels) allowed financials. */
const FINANCIAL_ITEM = /^(funding|funding_plan|reserve)/;


/** "Funding plan" → "funding plan", but "GM recommendation" stays as written. */
const lowerFirst = (s: string) => (/^[A-Z][a-z]/.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s);
/** ", for the $1,200 shortfall below the reserve floor" when the readiness detail names one. */
export const shortfallFor = (detail: string) => {
  // Both views when the readiness has them: paid today vs paid on the scheduled date.
  const today = /If paid today: (\$[\d,]+) (below|above) the/.exec(detail);
  const sch = /On the (.+?) schedule[^:]*: (\$[\d,]+) (below|above) the floor/.exec(detail);
  if (today && sch) return `, for the reserve floor (if paid today, ${today[1]} ${today[2]} it; on the ${sch[1]} schedule, ${sch[2]} ${sch[3]} it at the low point)`;
  const m = /(\$[\d,]+) below the (\$[\d,]+ )?floor/.exec(detail);
  return m ? `, for the ${m[1]} shortfall below the reserve floor` : '';
};

/** Strip a leading "Bid:" etc. so "Vendor bid: Bid: Briarwood" reads "Vendor bid: Briarwood". */
const paperTitle = (p: PacketPaper) => cleanTitle(p.title);

/** A paper this short goes to the AI whole; a longer one by the passages that match the question. */
export const PAPER_FULL_TEXT_MAX = 6000;
const PAPER_EXCERPT_MAX = 3000;

const SENTENCE_RE = new RegExp('[^.!?]+[.!?]+["\u201d\u2019)]?\\s*|[^.!?]+$', 'g');
const splitPassage = (p: string): string[] => p.match(SENTENCE_RE) ?? [p];
/** A paper's text for an AI: complete when short, otherwise the opening plus the passages that match the question. */
export function paperTextForAi(body: string | null | undefined, question = ''): string {
  const t = String(body ?? '').replace(/[ \t]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim();
  if (t.length <= PAPER_FULL_TEXT_MAX) return t.replace(/\n/g, ' ');
  // Sentences become passages, so a long single-paragraph paper still yields the matching sentences.
  const passages = t.split(/\n+/).flatMap((p) => (p.length > 600 ? splitPassage(p) : [p])).map((p) => p.trim()).filter(Boolean);
  return `${bestExcerpt(passages.join('\n'), question, PAPER_EXCERPT_MAX).replace(/\n/g, ' ')} [Excerpt: the passages of this paper that match the question; the full paper is in the board packet.]`;
}

/**
 * One motion's packet, in plain words for an AI: where it's on the agenda, every paper attached
 * (kind, title, amount, its text: complete when short, the matching passages when long), and the
 * readiness check with owners. `finance` false replaces reserve figures with a pointer, for roles or
 * connectors without financial access.
 */
export function packetText(m: PacketMotion, opts: { finance: boolean; question?: string }): string {
  const lines: string[] = [];
  const where = m.meeting ? ` It is in the board packet for the ${m.meeting.title}, ${day(m.meeting.starts_at)}${m.agendaTitle ? `, agenda item “${m.agendaTitle}”` : ''}.` : ' It is not yet on a meeting agenda.';
  const st = m.status === 'draft' ? 'draft motion, not yet put to a vote' : m.status === 'open' ? 'motion not yet decided' : `motion (${m.status})`;
  lines.push(`Board packet: “${m.title}” (${st}${m.amount_cents ? `, ${money(m.amount_cents)}` : ''}).${where}`);
  // Review 9: the same state words as the motion page and the packet (voting.ts motionStateText).
  if (m.state) lines.push(`State: ${m.state}`);
  if (m.authority) lines.push(`Who decides: ${m.authority}`);
  if (m.papers.length) {
    lines.push(`Papers attached in the packet (${m.papers.length}):`);
    for (const p of m.papers) {
      const text = paperTextForAi(p.body, opts.question ?? '');
      lines.push(`- ${ATTACHMENT_KIND[p.kind] ?? 'Supporting paper'}: ${paperTitle(p)}${p.amount_cents != null ? `, ${money(p.amount_cents)}` : ''}${text ? `. Text of the paper: ${text}` : ''}`);
    }
  } else lines.push('Papers attached in the packet: none.');
  const r = m.readiness;
  if (r && r.items.length) {
    lines.push(`Ready to decide? ${r.status === 'ready' ? 'Yes.' : 'No.'}`);
    for (const i of r.items) {
      const hideMoney = !opts.finance && FINANCIAL_ITEM.test(i.key);
      const detail = hideMoney ? 'The reserve figures are in the financial records, which this role or channel can’t see.' : i.detail;
      // The same line the motion page shows: "Missing: GM’s written recommendation — Chris Walker, due Dec 12".
      lines.push(`- ${i.state === 'info' ? 'From the record' : readinessLine(i)}.${i.owner && i.ownerName && i.owner !== i.ownerName && i.state !== 'met' && i.state !== 'info' ? ` Owner: ${i.owner}.` : ''}${detail ? ` ${detail.replace(/\.$/, '')}.` : ''}`);
    }
    for (const w of r.items.filter((i) => i.kind === 'warning' && i.state !== 'met')) lines.push(`Deadline problem: ${w.label}. Say this when asked whether the board can act on time.`);
    const owed = r.items.filter((i) => (i.state === 'missing' || i.state === 'not_confirmed') && i.kind !== 'warning');
    if (owed.length) lines.push(`Still to bring before the board can decide: ${owed.map((i) => `${lowerFirst(i.label.replace(/ attached$/i, ''))}${(i.ownerName ?? i.owner) ? ` (${i.ownerName ?? i.owner}${i.due ? `, due ${i.due}` : ''})` : ''}${!opts.finance || !FINANCIAL_ITEM.test(i.key) ? '' : shortfallFor(i.detail)}`).join('; ')}.`);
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

/* ---------------- reading the model's reply ---------------- */

export type AskReply = { headline?: string; why?: string; next_step?: string; detail?: string; conflict?: string; rule_resolved?: boolean; status?: string; answer?: string; citations?: { source_id: string; quote: string }[] };

const KEYS = ['headline', 'why', 'next_step', 'detail', 'conflict', 'rule_resolved', 'status', 'citations', 'answer'] as const;
const LABELS: Record<string, keyof AskReply> = {
  headline: 'headline', answer: 'headline', 'short answer': 'headline', why: 'why', reason: 'why', because: 'why',
  'next step': 'next_step', next_step: 'next_step', 'next steps': 'next_step', detail: 'detail', details: 'detail',
  conflict: 'conflict', 'provisions conflict': 'conflict', status: 'status', citations: 'citations', sources: 'citations', quotes: 'citations', 'rule resolved': 'rule_resolved', rule_resolved: 'rule_resolved',
};
const LABEL_RE = new RegExp(`(?:^|\\n|(?<=[.!?:"”]\\s{0,3}))[ \\t]*(?:[-*#>]+\\s*)?\\**(${Object.keys(LABELS).map((k) => k.replace(/[ _]/g, '[ _]')).join('|')})\\**\\s*:\\s*(?:\\*\\*\\s*)?`, 'gi');
/** "Headline: …" at the start of a field: an internal label, never shown. */
export const stripLabel = (s: string) => s.replace(new RegExp(`^\\s*\\**(?:${Object.keys(LABELS).map((k) => k.replace(/[ _]/g, '[ _]')).join('|')})\\**\\s*:\\s*(?:\\*\\*\\s*)?`, 'i'), '').trim();

const unescapeJson = (s: string) => s.replace(/\\n/g, '\n').replace(/\\t/g, ' ').replace(/\\"/g, '"').replace(/\\\\/g, '\\');
const quotesFrom = (s: string) => Array.from(s.matchAll(/"?source_id"?\s*:\s*"(S\d+)"\s*,\s*"?quote"?\s*:\s*"([\s\S]*?)"\s*\}/g), (m) => ({ source_id: m[1], quote: unescapeJson(m[2]) }))
  .concat(Array.from(s.matchAll(/\b(S\d+)\b[^"“\n]{0,20}["“]([^"”\n]{8,})["”]/g), (m) => ({ source_id: m[1], quote: m[2] })));

function clip(fields: AskReply): AskReply {
  const out: AskReply = { ...fields };
  for (const k of ['headline', 'why', 'next_step', 'detail', 'conflict', 'answer'] as const) if (typeof out[k] === 'string') out[k] = stripLabel(out[k] as string);
  return out;
}

/**
 * The model is asked for JSON, but a reply can arrive as JSON with an unescaped quote inside a field
 * (a quoted sentence: `"headline": "I can't find "If the contractor" …"`), or as labeled prose
 * ("Headline: No. … Why: …"). Every shape is read into fields, so a director never sees raw labels,
 * braces or a reply cut off at an arbitrary character.
 */
export function parseAskReply(text: string): AskReply | null {
  const raw = String(text ?? '').trim();
  if (!raw) return null;
  // 1. Strict JSON, fenced or bare.
  const fenced = /```(?:json)?\s*([\s\S]*?)```/.exec(raw)?.[1];
  const body = fenced ?? (raw.includes('{') ? raw.slice(raw.indexOf('{'), raw.lastIndexOf('}') + 1 || undefined) : '');
  if (body) { try { const j = JSON.parse(body); if (j && typeof j === 'object' && !Array.isArray(j)) return clip(j); } catch { /* fall through */ } }
  // 2. JSON-shaped but invalid: cut each field at the next known key.
  const keyAt = KEYS.map((k) => ({ k, m: new RegExp(`"${k}"\\s*:\\s*`).exec(raw) })).filter((x) => x.m).sort((a, b) => a.m!.index - b.m!.index);
  if (keyAt.length && keyAt.some((x) => x.k === 'headline' || x.k === 'why' || x.k === 'answer')) {
    const out: AskReply = {};
    keyAt.forEach((x, i) => {
      const start = x.m!.index + x.m![0].length;
      const end = i + 1 < keyAt.length ? keyAt[i + 1].m!.index : raw.length;
      const seg = raw.slice(start, end).trim().replace(/[,}\s]*$/, '').replace(/^```(?:json)?/, '');
      if (x.k === 'citations') { try { out.citations = JSON.parse(seg.slice(0, seg.lastIndexOf(']') + 1)); } catch { out.citations = quotesFrom(seg); } return; }
      if (x.k === 'rule_resolved') { out.rule_resolved = !/false/i.test(seg); return; }
      (out as any)[x.k] = unescapeJson(seg.replace(/^"/, '').replace(/"$/, ''));
    });
    return clip(out);
  }
  // 3. Labeled prose: "Headline: … Why: … Next step: …".
  const marks = Array.from(raw.matchAll(LABEL_RE));
  if (marks.some((m) => ['headline', 'why'].includes(LABELS[m[1].toLowerCase().replace(/_/g, ' ')] ?? LABELS[m[1].toLowerCase()]))) {
    const out: AskReply = {};
    const lead = raw.slice(0, marks[0].index).trim();
    marks.forEach((m, i) => {
      const key = LABELS[m[1].toLowerCase().replace(/_/g, ' ')] ?? LABELS[m[1].toLowerCase()];
      const seg = raw.slice(m.index! + m[0].length, i + 1 < marks.length ? marks[i + 1].index : raw.length).trim();
      if (!key || !seg) return;
      if (key === 'citations') { out.citations = [...(out.citations ?? []), ...quotesFrom(seg)]; return; }
      if (key === 'rule_resolved') { out.rule_resolved = !/false|no/i.test(seg); return; }
      if (key === 'status') { out.status = seg.split(/\s/)[0].toLowerCase(); return; }
      (out as any)[key] = (out as any)[key] ? `${(out as any)[key]} ${seg}` : seg;
    });
    if (!out.headline && lead) out.headline = lead;
    return clip(out);
  }
  // 4. Plain prose: the first sentence leads, the rest explains. Nothing is dropped.
  const prose = raw.replace(/^[{\s"]+|[}\s"]+$/g, '');
  const ss = sentences(prose.replace(/\s*\n+\s*/g, ' '));
  if (!ss.length) return null;
  return clip({ headline: ss[0], why: ss.slice(1).join(' ') });
}

/** A readable headline from text that couldn't be parsed: whole sentences only, never cut mid-sentence. */
export function readableFallback(text: string, max = 400): string {
  const ss = sentences(stripLabel(String(text ?? '')).replace(LABEL_RE, ' ').replace(/[{}]/g, ' ').replace(/\s+/g, ' ').trim());
  let out = '';
  for (const s of ss) { if (out && out.length + s.length > max) break; out = out ? `${out} ${s}` : s; }
  return out;
}

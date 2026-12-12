/**
 * "What's in force now": the board's standing decisions grouped by the questions new directors and
 * staff actually ask (guests, juniors, spending authority, reserves, courts, dues), each with the
 * chain of earlier decisions it replaced and the sentence in the minutes that records it.
 * Pure functions; the page does the fetching.
 */

export type Dec = {
  id: string; title: string; resolution: string; rationale?: string | null; decided_on: string; status: string;
  tags: string[] | null; superseded_by: string | null; restricted: boolean; review_status?: string;
  minutes_id?: string | null; source_excerpt?: string | null; tally?: any; amount_cents?: number | null;
};

export const TOPICS: { key: string; label: string; tags: string[]; words: RegExp }[] = [
  { key: 'guests', label: 'Guests', tags: ['guests', 'guest'], words: /\bguests?\b/i },
  { key: 'juniors', label: 'Juniors and nonmembers', tags: ['juniors', 'nonmembers', 'junior', 'nonmember'], words: /\b(junior|nonmember|non-member)s?\b/i },
  { key: 'authority', label: 'Spending authority', tags: ['authority', 'spending', 'purchasing'], words: /\b(spending|purchasing) authority|may approve\b/i },
  { key: 'reserves', label: 'Reserves and capital', tags: ['reserves', 'reserve', 'capital'], words: /\breserves?\b/i },
  { key: 'courts', label: 'Courts and pickleball', tags: ['courts', 'pickleball', 'court'], words: /\b(courts?|pickleball)\b/i },
  { key: 'dues', label: 'Dues and budget', tags: ['dues', 'budget', 'fees', 'assessment'], words: /\b(dues|budget|assessment)\b/i },
];

export const isInForce = (d: Dec) => (d.status === 'adopted' || d.status === 'amended') && !d.superseded_by && (d.review_status ?? 'approved') === 'approved';

// Matching order differs from display order: a court project tagged "capital" belongs with the courts.
const MATCH_ORDER = ['guests', 'juniors', 'authority', 'courts', 'reserves', 'dues'].map((k) => TOPICS.find((t) => t.key === k)!);

/** First topic whose tags match, else first whose words appear in the title or resolution. */
export function topicOf(d: Dec): string {
  const tags = (d.tags ?? []).map((t) => t.toLowerCase());
  for (const t of MATCH_ORDER) if (tags.some((x) => t.tags.includes(x))) return t.key;
  for (const t of MATCH_ORDER) if (t.words.test(`${d.title} ${d.resolution}`)) return t.key;
  return 'other';
}

/** The decisions this one replaced, newest first, following superseded_by links backwards. */
export function replacedChain(d: Dec, all: Dec[]): Dec[] {
  const out: Dec[] = [];
  const seen = new Set([d.id]);
  let frontier = [d.id];
  while (frontier.length) {
    const prev = all.filter((x) => x.superseded_by && frontier.includes(x.superseded_by) && !seen.has(x.id));
    prev.forEach((x) => seen.add(x.id));
    out.push(...prev);
    frontier = prev.map((x) => x.id);
  }
  return out.sort((a, b) => b.decided_on.localeCompare(a.decided_on));
}

const words = (s: string) => new Set(s.toLowerCase().split(/[^a-z0-9%$]+/).filter((w) => w.length > 2));

/** The sentence in the minutes that best records the decision (the motion as moved). */
export function sourceSentence(minutesBody: string | null | undefined, resolution: string): string | null {
  if (!minutesBody) return null;
  const want = words(resolution);
  let best: string | null = null, score = 0;
  for (const s of minutesBody.replace(/\r/g, '').split(/(?<=[.!?])\s+|\n+/)) {
    const got = words(s);
    let n = 0;
    for (const w of got) if (want.has(w)) n++;
    if (n > score) { score = n; best = s.trim(); }
  }
  return best && score >= Math.min(4, want.size) ? best : null;
}

export type InForceGroup = { key: string; label: string; items: { d: Dec; replaced: Dec[] }[]; declined: Dec[] };

/** Group the decisions in force by topic; defeated proposals on the same topic ride along as context. */
export function groupInForce(all: Dec[]): InForceGroup[] {
  const visible = all.filter((d) => !d.restricted && (d.review_status ?? 'approved') === 'approved');
  const groups = new Map<string, InForceGroup>();
  for (const t of [...TOPICS, { key: 'other', label: 'Other standing decisions', tags: [], words: /$^/ }]) groups.set(t.key, { key: t.key, label: t.label, items: [], declined: [] });
  for (const d of visible.filter(isInForce).sort((a, b) => b.decided_on.localeCompare(a.decided_on))) {
    groups.get(topicOf(d))!.items.push({ d, replaced: replacedChain(d, visible) });
  }
  for (const d of visible.filter((x) => x.status === 'defeated')) groups.get(topicOf(d))!.declined.push(d);
  return Array.from(groups.values()).filter((g) => g.items.length || g.declined.length);
}

import { score, terms } from './boundary';

/**
 * Reference documents (br_reference_docs: the reserve study) are searched by passage. They aren't
 * governing documents, so they are never split by section heading or mixed with the bylaws: the text is
 * cut into passages of about a page, and only passages that match the question go to Ask the Club.
 * Pure, so the tests and Ask use the same cut.
 */

export const REFERENCE_KINDS = { reserve_study: 'Reserve study' } as const;
export type ReferenceKind = keyof typeof REFERENCE_KINDS;
export const isReferenceKind = (k: unknown): k is ReferenceKind => typeof k === 'string' && k in REFERENCE_KINDS;

export type Passage = { ord: number; ref: string; body: string };

/** Paragraphs gathered into passages of up to `size` characters; a paragraph longer than that is cut at sentence ends. */
export function passages(text: string, size = 1500): Passage[] {
  const paras = String(text ?? '').replace(/\r\n?/g, '\n').split(/\n\s*\n|\n(?=[A-Z0-9][^\n]{0,80}\n)/).map((p) => p.replace(/\s+/g, ' ').trim()).filter(Boolean);
  const pieces = paras.flatMap((p) => (p.length <= size ? [p] : (p.match(/[^.!?]+[.!?]+["”’)]?\s*|[^.!?]+$/g) ?? [p]).reduce<string[]>((acc, s) => {
    const last = acc[acc.length - 1];
    if (last != null && (last + s).length <= size) acc[acc.length - 1] = last + s; else acc.push(s.length > size ? s.slice(0, size) : s);
    return acc;
  }, []).map((x) => x.trim())));
  const out: string[] = [];
  for (const p of pieces) {
    const last = out[out.length - 1];
    if (last != null && last.length + 1 + p.length <= size) out[out.length - 1] = `${last}\n${p}`; else out.push(p);
  }
  return out.map((body, i) => ({ ord: i, ref: `Part ${i + 1} of ${out.length}`, body }));
}

/**
 * The passages that answer `q`, best first. A passage must match at least two of the question's words
 * (or the only one, for a one-word question), so a reserve study isn't sent along with every bylaws question.
 */
export function matchingPassages(text: string, q: string, limit = 4): Passage[] {
  const ts = terms(q);
  if (!ts.length) return [];
  const need = Math.min(2, ts.length);
  return passages(text).map((p) => ({ p, sc: score(p.body, ts), hits: ts.filter((w) => p.body.toLowerCase().includes(w)).length }))
    .filter((x) => x.hits >= need).sort((a, b) => b.sc - a.sc || a.p.ord - b.p.ord).slice(0, limit).map((x) => x.p);
}

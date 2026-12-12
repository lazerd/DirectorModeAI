/**
 * Source excerpts on decisions: a quotation from the minutes is either continuous (one unbroken run of the
 * original text) or marks every gap with an ellipsis ("…"). Joining two sentences that weren't next to each
 * other, without a mark, misquotes the record (review 8: the 2025 dues excerpt dropped the sentence about the
 * board's 5% limit). Pure functions, used by the Decisions screen and the seed test.
 */

/** Whitespace and quote marks normalized, so line breaks and curly quotes don't count as differences. */
const norm = (s: string) => s.replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, ' ').trim();

/** The pieces of an excerpt between ellipses ("…" or "..."), trimmed, empty pieces dropped. */
export function excerptSegments(excerpt: string): string[] {
  return excerpt.split(/\s*(?:…|\.\.\.)\s*/).map((x) => x.trim()).filter(Boolean);
}

export type ExcerptCheck = {
  /** "continuous": one unbroken run of the source; "gaps_marked": every gap shows an ellipsis; "mismatch": not found as written. */
  kind: 'continuous' | 'gaps_marked' | 'mismatch';
  /** The first piece that couldn't be found in order, for a mismatch. */
  missing: string | null;
};

/**
 * Is the excerpt a faithful quotation of the source? Each piece between ellipses must appear in the source
 * in order. A piece with no ellipsis around it must be a contiguous substring, so two sentences that were
 * not adjacent in the source can't be joined silently.
 */
export function checkExcerpt(excerpt: string, source: string): ExcerptCheck {
  const src = norm(source);
  const parts = excerptSegments(excerpt).map(norm);
  if (!parts.length) return { kind: 'mismatch', missing: excerpt };
  let from = 0;
  for (const p of parts) {
    const at = src.indexOf(p, from);
    if (at < 0) return { kind: 'mismatch', missing: p };
    from = at + p.length;
  }
  return { kind: parts.length === 1 ? 'continuous' : 'gaps_marked', missing: null };
}

/** The label shown beside an excerpt on the Decisions screen. */
export function excerptLabel(c: ExcerptCheck): string {
  return c.kind === 'continuous' ? 'Continuous quotation, checked against the minutes'
    : c.kind === 'gaps_marked' ? 'Excerpt: omitted text is marked …, checked against the minutes'
      : 'Excerpt doesn’t match the minutes word for word: check the original';
}

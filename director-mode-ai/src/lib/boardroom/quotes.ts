/**
 * The "zero fabricated quotes" guard. Every quotation the AI returns must appear, word for
 * word, in the source it claims to come from. Typographic differences (curly quotes, dashes,
 * repeated spaces, line breaks) are normalized; anything else fails and is dropped.
 */

export function normalize(s: string): string {
  return s
    .replace(/[‘’‛′]/g, "'")
    .replace(/[“”‟″]/g, '"')
    .replace(/[–—−]/g, '-')
    .replace(/ /g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export type QuoteClaim = { source_id: string; quote: string };

export function verifyQuotes<T extends QuoteClaim>(claims: T[], sources: { id: string; text: string }[]) {
  const by = new Map(sources.map((s) => [s.id, normalize(s.text)]));
  const ok: T[] = [], rejected: T[] = [];
  for (const c of claims) {
    const src = by.get(c.source_id);
    const q = normalize(c.quote ?? '').replace(/^\.\.\.|\.\.\.$/g, '').trim();
    if (src && q.length >= 8 && src.includes(q)) ok.push(c); else rejected.push(c);
  }
  return { ok, rejected };
}

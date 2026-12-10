/**
 * Split a governing document's plain text into citable sections.
 *
 * Bylaws arrive as text pasted or exported from Word, where the article/section numbers are
 * often lost (Word list numbering doesn't survive a text export). So we never invent numbers:
 * a section's locator is its heading path, e.g. "Board of Directors › Meetings", plus an
 * explicit "Section 5." number when the text itself carries one.
 *
 * Pure and deterministic, so it's tested against the real Sleepy Hollow bylaws.
 */

export type ParsedSection = { ref: string; heading: string; body: string; ord: number };

const words = (s: string) => s.trim().split(/\s+/).filter(Boolean);

function isTitleCase(s: string): boolean {
  const ws = words(s.replace(/[.:]+$/, '')).filter((w) => w.length > 3 && /^[A-Za-z]/.test(w));
  if (!ws.length) return /^[A-Z]/.test(s.trim());
  const caps = ws.filter((w) => /^[A-Z]/.test(w)).length;
  return caps / ws.length >= 0.6;
}

/** "Voting." / "Section 5.  Depositories." / "Classes and Qualifications of Members." */
export function isSectionHeading(line: string): boolean {
  const t = line.trim();
  if (!t || t.length > 70 || !/^[A-Z]/.test(t)) return false;
  if (/^Section\s+\d+[A-Za-z]?\.\s+\S/.test(t)) return true;
  if (!t.endsWith('.')) return false;
  if (words(t).length > 7) return false;
  return isTitleCase(t);
}

function isArticleCandidate(line: string): boolean {
  const t = line.trim();
  if (!t || t.length > 60 || !/^[A-Z]/.test(t)) return false;
  if (/[.:;,]$/.test(t)) return false;
  if (/^(Adopted|Amended|Revised)\b/.test(t)) return false;
  return isTitleCase(t) && words(t).length <= 6;
}

export function parseSections(text: string): ParsedSection[] {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const out: ParsedSection[] = [];
  let article = '';
  let cur: { heading: string; body: string[] } | null = null;

  const nextNonEmpty = (i: number) => {
    for (let j = i + 1; j < lines.length; j++) if (lines[j].trim()) return lines[j];
    return '';
  };
  const flush = () => {
    if (!cur) return;
    const body = cur.body.join('\n').trim();
    if (body) {
      const heading = cur.heading;
      const ref = article && article !== heading ? `${article} › ${heading}` : heading;
      out.push({ ref, heading, body, ord: out.length });
    }
    cur = null;
  };

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const t = raw.trim();
    if (!t) continue;
    const next = nextNonEmpty(i);
    if (isArticleCandidate(t) && (isSectionHeading(next) || next.trim().length > 160)) {
      flush();
      article = t;
      // An article with text right under it (no sub-heading) is its own section.
      if (!isSectionHeading(next)) cur = { heading: t, body: [] };
      continue;
    }
    if (isSectionHeading(t)) {
      flush();
      cur = { heading: t.replace(/\.$/, '').replace(/^Section\s+(\d+[A-Za-z]?)\.\s+/, 'Section $1: ').replace(/\.$/, ''), body: [] };
      continue;
    }
    if (!cur) cur = { heading: article || 'Preamble', body: [] };
    cur.body.push(t);
  }
  flush();
  return out;
}

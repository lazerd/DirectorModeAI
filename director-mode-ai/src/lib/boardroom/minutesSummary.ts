/**
 * A line under each set of minutes in the Meetings list: what was discussed and how many decisions it
 * records, instead of repeating the date the heading already gives ("Regular Board Meeting, November 12, 2024").
 */

/** Opening, closing and housekeeping items, never a topic. */
const PROCEDURAL = /^(?:present|absent|also present|attendance|a quorum|call to order|calling to order|minutes|approval of (?:the )?minutes|adjournment|the meeting adjourned|the board (?:went into|returned to)|executive session|meeting called|roll call)\b/i;

/** The topics of a set of minutes: each item's lead phrase ("Court resurfacing", "2025 dues"), in order. */
export function minutesTopics(body: string | null | undefined, max = 4): string[] {
  const out: string[] = [];
  for (const raw of String(body ?? '').split(/\r?\n/)) {
    const line = raw.trim().replace(/^\d{1,2}[.)]\s*/, '');
    if (!line || PROCEDURAL.test(line)) continue;
    const m = /^([^.:]{3,60}?)[.:]\s/.exec(line);
    if (!m) continue;
    const t = m[1].trim();
    if (/\b(?:moved|seconded|reported|carried|presented)\b/i.test(t)) continue; // a sentence, not a heading
    if (!out.includes(t)) out.push(t);
  }
  return out.slice(0, max);
}

/** Does the heading already carry the meeting's date? Then the date isn't repeated under it. */
export function titleHasDate(title: string, isoDate: string | null | undefined): boolean {
  const y = String(isoDate ?? '').slice(0, 4);
  return !!y && String(title).includes(y);
}

/** "Topics: Court resurfacing, Swim team · 1 decision recorded". */
export function minutesSummaryLine(topics: string[], decisions: number): string {
  const parts = [topics.length ? `Topics: ${topics.join(', ')}` : '', `${decisions === 0 ? 'No' : decisions} decision${decisions === 1 ? '' : 's'} recorded`];
  return parts.filter(Boolean).join(' · ');
}

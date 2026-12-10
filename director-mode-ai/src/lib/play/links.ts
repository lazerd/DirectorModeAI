/**
 * R5: tracked links. Every share button and game email goes through /r/<ref>, so we can tell
 * the host "Notified · Opened · Clicked · Joined" and which channel brought people. Pure.
 *
 *   share links: /r/<code>-<ch>   (one per game per channel, nothing stored until clicked)
 *   email links: /r/e<10 chars>   (one row in play_links per email, so it knows the member)
 */
export const CHANNELS = {
  w: 'WhatsApp', c: 'Copied link', t: 'Text', s: 'Share sheet', q: 'QR code',
  h: 'Court QR', e: 'Game email', d: 'Direct',
} as const;
export type Channel = keyof typeof CHANNELS;
export const isChannel = (v: unknown): v is Channel => typeof v === 'string' && v in CHANNELS;

export const shareRef = (code: string, ch: Channel) => `${code}-${ch}`;
export const trackedUrl = (origin: string, code: string, ch: Channel) => `${origin}/r/${shareRef(code, ch)}`;

export type ParsedRef = { kind: 'share'; code: string; ch: Channel } | { kind: 'email'; ref: string } | null;
export function parseRef(ref: string): ParsedRef {
  const s = /^([a-z0-9]{4,12})-([a-z])$/.exec(ref ?? '');
  if (s) return isChannel(s[2]) && s[2] !== 'e' && s[2] !== 'd' ? { kind: 'share', code: s[1], ch: s[2] } : null;
  return /^e[A-Za-z0-9]{10}$/.test(ref ?? '') ? { kind: 'email', ref } : null;
}

/** Link checkers and previewers fetch links too; they aren't people. */
export const isBot = (ua: string | null) => !ua || /bot|crawl|spider|preview|scan|slurp|facebookexternalhit|whatsapp|telegram|discord|skype|curl|wget|python|headless|proofpoint|mimecast|barracuda|safelinks/i.test(ua);

export type Funnel = { notified: number; opened: number; clicked: number; joined: number; byChannel: { label: string; n: number }[] };
/** Counts only: never names. Joins with no tracked link count as Direct. */
export function buildFunnel(a: { sends: { opened_at: string | null }[]; clicks: { visitor: string }[]; joins: { src: string | null }[] }): Funnel {
  const by = new Map<string, number>();
  for (const j of a.joins) { const l = CHANNELS[isChannel(j.src) ? j.src : 'd']; by.set(l, (by.get(l) ?? 0) + 1); }
  return {
    notified: a.sends.length,
    opened: a.sends.filter((s) => !!s.opened_at).length,
    clicked: new Set(a.clicks.map((c) => c.visitor)).size,
    joined: a.joins.length,
    byChannel: Array.from(by, ([label, n]) => ({ label, n })).sort((x, y) => y.n - x.n || x.label.localeCompare(y.label)),
  };
}

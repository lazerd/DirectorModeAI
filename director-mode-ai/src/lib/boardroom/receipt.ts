/**
 * Round 10: the versioned authority record. Each time a motion's authority becomes "Authority confirmed", an
 * immutable receipt is appended to the motion (params.authority_receipts): the confirmed screen answers, every
 * checklist value as shown, the rules applied, the calculated result and who confirmed what, when. A receipt is
 * never edited; when the authority lapses (an edit, a withdrawn confirmation) or a new receipt replaces it, the
 * earlier one is marked superseded (with when), and stays on the motion and in the export. Pure.
 */
import { decisionOf, type Preflight } from './preflight';
import { SCREEN_QUESTIONS, type ScreenKey } from './screen';

export type AuthorityReceipt = {
  id: string;
  /** When ClubMode recorded it (the server clock). */
  recorded_at: string;
  /** The motion version (br_motion_versions) the facts were confirmed for. */
  motion_version: number | null;
  /** The wording, exactly as confirmed. */
  wording: string;
  amount_cents: number | null;
  dues_pct: number | null;
  screen: { question: string; answer: string }[];
  checklists: { kind: string; title: string; items: { label: string; value: string }[]; result: string | null; confirmed_by: string | null; confirmed_at: string | null; signature: string }[];
  rules: { key: string; label: string; ref: string | null }[];
  result: { decider: string; headline: string; route: string; threshold: string | null; quorum: string | null; votes: { body: string; rule: string }[] };
  summary: string | null;
  /** FNV-1a over everything above: two receipts with the same hash record the same authority. */
  hash: string;
  superseded_at?: string | null;
  superseded_reason?: string | null;
};

const fnv = (s: string) => { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; } return h.toString(16).padStart(8, '0'); };

/** The receipt for a preflight whose authority is confirmed (null otherwise). */
export function buildReceipt(pf: Preflight, m: { title?: string | null; body?: string | null; version?: number | null; amount_cents?: number | null; params?: Record<string, any> | null }, now: string): AuthorityReceipt | null {
  if (pf.authority?.state !== 'confirmed') return null;
  const wording = [m.title, m.body].filter(Boolean).join('. ');
  const screenG = pf.facts?.find((g) => g.kind === 'screen');
  const screen = (screenG?.items ?? []).filter((i) => (SCREEN_QUESTIONS as Record<string, string>)[i.key]).map((i) => ({ question: SCREEN_QUESTIONS[i.key as ScreenKey], answer: i.text }));
  const checklists = (pf.facts ?? []).filter((g) => g.kind !== 'screen').map((g) => ({ kind: g.kind, title: g.title, items: g.items.map((i) => ({ label: i.label, value: i.text })), result: g.result, confirmed_by: g.by ?? null, confirmed_at: g.at ?? null, signature: g.sig }));
  const d = decisionOf(pf);
  const body = {
    motion_version: m.version ?? null, wording, amount_cents: m.amount_cents ?? null, dues_pct: m.params?.dues_pct ?? null, screen, checklists,
    rules: (pf.authorities ?? []).map((a) => ({ key: a.key, label: a.label, ref: a.ref })),
    result: { decider: d.decider, headline: d.headline, route: pf.route, threshold: pf.threshold, quorum: pf.quorum, votes: (pf.votes ?? []).map((v) => ({ body: v.body, rule: v.rule })) },
    summary: pf.confirmation?.text ?? null,
  };
  const hash = fnv(JSON.stringify(body));
  return { id: `r_${hash}_${now.replace(/\D/g, '').slice(0, 14)}`, recorded_at: now, ...body, hash };
}

/**
 * The receipts after this preflight: a new confirmed authority appends a receipt (superseding the last); a lapsed
 * one marks the current receipt superseded. Returns null when nothing changes.
 */
export function nextReceipts(prev: unknown, pf: Preflight, m: Parameters<typeof buildReceipt>[1], now: string): AuthorityReceipt[] | null {
  const list: AuthorityReceipt[] = Array.isArray(prev) ? (prev as AuthorityReceipt[]).filter((r) => r && typeof r === 'object' && typeof r.hash === 'string') : [];
  const last = list.length ? list[list.length - 1] : null;
  const live = last && !last.superseded_at ? last : null;
  const r = buildReceipt(pf, m, now);
  if (r) {
    if (live && live.hash === r.hash) return null;
    const out = list.map((x) => (x === live ? { ...x, superseded_at: now, superseded_reason: 'Replaced by a later confirmed authority record' } : x));
    return [...out, r];
  }
  if (!live) return null;
  return list.map((x) => (x === live ? { ...x, superseded_at: now, superseded_reason: 'The authority is no longer confirmed (the motion or its facts changed)' } : x));
}

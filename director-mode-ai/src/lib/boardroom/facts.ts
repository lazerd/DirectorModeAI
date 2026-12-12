/**
 * Material facts (round 8). The reviewer's point: stop relying mainly on more wording patterns. For each kind of
 * motion, a handful of facts decide who can approve it. The parser and "Classify with AI" PROPOSE them, a person
 * confirms them (or fills in what the wording doesn't say), and the engine calculates:
 *  - Contract or spending: initial price, renewals the club can't cancel, costs outside the price (with a maximum
 *    or "unknown"), maximum total obligation. The delegated limit is tested on the maximum unavoidable obligation.
 *  - Dues: the fiscal-year opening amount, every dated change including the proposed one, the proposed final
 *    amount, the membership class: the cumulative percent from the fiscal-year opening.
 *  - Borrowing: what is outstanding, the draw, fees added to the principal, the peak principal.
 *  - Lease or real property: initial term, extensions the club can't end, the club's termination rights: the
 *    unavoidable term.
 *  - Discipline: who (named or by reference), which privileges, for how long, why.
 *  - Election and voting: the voting unit, and whether each ballot counts independently.
 *  - Interested director: who, the relationship, the financial interest, who may vote.
 *
 * Authority has three states (authorityState): "Likely decision maker: <body>" while facts are unconfirmed,
 * "Needs review" while anything disagrees, is missing or needs a recorded review, and "Authority confirmed" only
 * when every applicable fact is accounted for. A confirmation is for the exact facts shown (a signature over the
 * wording and every value), so any change lapses it. Pure: preflight, the gate, the screens and the tests share it.
 */
import { fmtPct, fmtUsd, type Commitment, type DuesAnalysis, type DuesStep, type DuesTimeline } from './numbers';
import type { BorrowingCheck } from './borrowing';
import { disciplineParties, leaseTerms, VOTING_UNIT, type LeaseTerm } from './elements';
import { fmtMonths, figures, splitSentences } from './text';

export type FactKind = 'screen' | 'contract' | 'dues' | 'borrowing' | 'lease' | 'discipline' | 'election' | 'interest';
/** Round 10: 'screen' is the mandatory initial screen (screen.ts): six questions every motion answers first. */
export const FACT_KINDS: FactKind[] = ['screen', 'contract', 'dues', 'borrowing', 'lease', 'discipline', 'election', 'interest'];
export const FACT_TITLES: Record<FactKind, string> = {
  screen: 'What this proposal involves', contract: 'Contract or spending', dues: 'Dues', borrowing: 'Borrowing', lease: 'Lease or real property',
  discipline: 'Discipline', election: 'Election and voting', interest: 'Interested director',
};

export type FactValue = string | number | null;
/** A fact a person can enter where the wording doesn't say: money (cents), yes/no, or text. */
export type FactInput = { kind: 'money' | 'yesno' | 'text' | 'choice'; question: string;
  /** For 'choice': the options, value and label ("yes"/"Yes", "unsure"/"Unsure"). */
  options?: { value: string; label: string }[];
  /** The value a parser or Classify suggests (shown as a suggestion, never applied by itself). */
  suggested?: string | null;
  /** For 'choice': the key the answer is stored under, when it isn't the item's own key. */
  store?: string;
};
export type FactItem = {
  key: string;
  label: string;
  /** As shown: "$6,000", "None stated", "Unknown: …". */
  text: string;
  from: 'wording' | 'field' | 'ai' | 'answer' | 'person' | 'rule' | 'computed' | null;
  /** Nothing settles it yet: blocks confirmation. */
  unknown?: boolean;
  /** Round 10: waiting for a person's answer (not unknown, just not answered yet): blocks confirmation, "Likely decision maker". */
  pending?: boolean;
  /** The calculated result the authority test uses. */
  result?: boolean;
  /** A person may fill this in (only while the wording leaves it open). */
  input?: FactInput;
};
export type FactGroup = {
  kind: FactKind;
  title: string;
  items: FactItem[];
  /** The calculation in one line: "Maximum obligation $12,000, above the $7,500 delegated limit: the board decides." */
  result: string | null;
  /** Facts nothing settles yet. Any one keeps authority from being confirmed. */
  unknown: string[];
  /** Sources that disagree about these facts (Classify vs the calculation). Any one means Needs review. */
  disputes: string[];
  /** Round 10: answers a person still has to give. Any one keeps the group from being confirmed (not Needs review). */
  pending: string[];
  /** Over the wording and every value shown: a confirmation counts only for exactly these facts. */
  sig: string;
  confirmed: boolean;
  by: string | null;
  at: string | null;
  /** Dues: every dated level, for the timeline table. */
  timeline?: DuesStep[];
};

/** What people entered, per group (stored on the motion as params.fact_values). */
export type FactValues = Partial<Record<FactKind, Record<string, FactValue>>>;
/** A person's confirmation of one group's facts (params.facts): the signature it was given for, who and when. */
export type FactConfirmation = { sig: string; by?: string | null; by_id?: string | null; at?: string | null };
export type FactConfirmations = Partial<Record<FactKind, FactConfirmation>>;

const isKind = (k: unknown): k is FactKind => typeof k === 'string' && (FACT_KINDS as string[]).includes(k);
/**
 * Round 9: the wording a group of entered values belongs to (FNV-1a over the motion's subject: title and text).
 * Stored with the values as `for`; values entered for other wording (an earlier draft, a previous proposal on
 * the form) are dropped, never carried into this motion: a $0 entered elsewhere is never a cap here.
 */
export function factBasis(subject: string): string {
  const src = String(subject ?? '').replace(/\s+/g, ' ').trim();
  let h = 0x811c9dc5;
  for (let i = 0; i < src.length; i++) { h ^= src.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return `w${h.toString(16)}${src.length.toString(16)}`;
}
/** Every group stamped with the wording it was entered for (the server stamps; the form stamps what it sends). */
export function stampFactValues(v: FactValues | null | undefined, subject: string): FactValues | null {
  if (!v) return null;
  const basis = factBasis(subject);
  const out: FactValues = {};
  for (const [k, g] of Object.entries(v) as [FactKind, Record<string, FactValue>][]) if (g && Object.keys(g).some((x) => x !== 'for')) out[k] = { ...g, for: basis };
  return Object.keys(out).length ? out : null;
}
/**
 * Cleaned values. With `subject` (every server entry point: the stored motion, the propose form), a group is
 * kept only if it is stamped with this exact wording; unstamped or stale groups are dropped (fail closed).
 */
export function cleanFactValues(raw: unknown, subject?: string): FactValues | null {
  if (!raw || typeof raw !== 'object') return null;
  const out: FactValues = {};
  const basis = subject !== undefined ? factBasis(subject) : null;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (!isKind(k) || !v || typeof v !== 'object') continue;
    if (basis != null && (v as Record<string, unknown>).for !== basis) continue;
    const g: Record<string, FactValue> = {};
    for (const [fk, fv] of Object.entries(v as Record<string, unknown>)) {
      if (!/^[a-z_]{1,40}$/.test(fk)) continue;
      if (fv === null || fv === '') continue;
      if (typeof fv === 'number' && Number.isFinite(fv) && fv >= 0) g[fk] = Math.round(fv);
      else if (typeof fv === 'string') g[fk] = fv.trim().slice(0, 300);
    }
    if (Object.keys(g).some((x) => x !== 'for')) out[k] = g;
  }
  return Object.keys(out).length ? out : null;
}
export function cleanFactConfirmations(raw: unknown): FactConfirmations | null {
  if (!raw || typeof raw !== 'object') return null;
  const out: FactConfirmations = {};
  for (const [k, v] of Object.entries(raw as Record<string, any>)) {
    if (!isKind(k) || !v || typeof v !== 'object' || typeof v.sig !== 'string') continue;
    out[k] = { sig: String(v.sig).slice(0, 40), by: v.by ? String(v.by).slice(0, 200) : null, by_id: v.by_id ? String(v.by_id).slice(0, 80) : null, at: v.at ? String(v.at).slice(0, 40) : null };
  }
  return Object.keys(out).length ? out : null;
}

/** A short, stable signature (FNV-1a) over the wording and the facts as shown. */
export function factSignature(kind: FactKind, basis: string, items: FactItem[]): string {
  const src = `${kind}\u0001${basis}\u0001${items.map((i) => `${i.key}=${i.text}`).join('\u0002')}`;
  let h = 0x811c9dc5;
  for (let i = 0; i < src.length; i++) { h ^= src.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return `f${h.toString(16)}${src.length.toString(16)}`;
}

export function finish(kind: FactKind, basis: string, items: FactItem[], result: string | null, conf: FactConfirmations | null | undefined, disputes: string[] = [], extra: Partial<FactGroup> = {}): FactGroup {
  const sig = factSignature(kind, basis, items);
  const c = conf?.[kind];
  const unknown = items.filter((i) => i.unknown).map((i) => `${FACT_TITLES[kind]}: ${i.label} — ${i.text}`);
  const pending = items.filter((i) => i.pending && !i.unknown).map((i) => `${FACT_TITLES[kind]}: ${i.label} — ${i.text}`);
  const confirmed = !!c && c.sig === sig && !unknown.length && !disputes.length && !pending.length;
  return { kind, title: FACT_TITLES[kind], items, result, unknown, disputes, pending, sig, confirmed, by: confirmed ? c!.by ?? null : null, at: confirmed ? c!.at ?? null : null, ...extra };
}
/**
 * Round 10: sign a group over the whole material record, not just the wording: the amount and dues fields
 * too, so changing a confirmed amount to a wrong one lapses the visible confirmation at once (the nested panel
 * never keeps showing an earlier signature beside "Needs review").
 */
export function resignGroup(g: FactGroup, basis: string, conf: FactConfirmations | null | undefined): FactGroup {
  const sig = factSignature(g.kind, basis, g.items);
  const c = conf?.[g.kind];
  const confirmed = !!c && c.sig === sig && !g.unknown.length && !g.disputes.length && !g.pending.length;
  return { ...g, sig, confirmed, by: confirmed ? c!.by ?? null : null, at: confirmed ? c!.at ?? null : null };
}
/** Months as a term: "6 years", "5 years and 1 day", "4 years and 3 months". */
export function fmtTerm(m: number): string {
  const whole = Math.floor(m + 1e-9);
  const days = Math.round((m - whole) * 30.4375);
  if (!days) return fmtMonths(whole);
  return `${whole ? `${fmtMonths(whole)} and ` : ''}${days} day${days === 1 ? '' : 's'}`;
}
const fmtDate = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
const addTerm = (iso: string, months: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  const whole = Math.floor(months + 1e-9);
  const days = Math.round((months - whole) * 30.4375);
  const e = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + whole, d.getUTCDate() + days));
  return e.toISOString().slice(0, 10);
};
const yes = (v: FactValue | undefined) => v === 'yes' ? true : v === 'no' ? false : null;
const cap1 = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/*
 * Round 9: a value a person enters may FILL a gap the wording leaves open; it may never CONTRADICT the wording.
 * Where the text settles a fact (no ceiling, can't be cancelled, no right to terminate, each ballot counts on
 * its own, names the member…) and the checklist says otherwise, the entry is not applied: it is a dispute, and
 * authority is "Needs review" until the wording is changed or the entry removed.
 */
/** The wording says a cost has no maximum: "no ceiling", "without any cap", "uncapped", "unlimited", "not capped". */
export const NO_CEILING = /\b(?:no|without\s+(?:a|any)?|with\s+no)\s*(?:(?:upper|dollar|spending|overall)\s+)?(?:cap|ceiling|limit|maximum|max)\b(?!\s+(?:of|at)\s+\$)|\b(?:uncapped|unlimited|unlimitedly|open[- ]ended|whatever\s+(?:it|they)\s+costs?)\b|\bnot\s+(?:be\s+)?(?:capped|limited)\b|\bhowever\s+much\b|\b(?:reimburs\w*|paid|covered|refunded)\s+in\s+full\b|\bfull\s+reimbursement\b/i;
/** The sentence holding `phrase` and the one after it (where "They will be reimbursed with no ceiling" usually sits). */
function aroundPhrase(text: string, phrase: string): string {
  const ss = splitSentences(text);
  const i = ss.findIndex((x) => x.includes(phrase));
  if (i < 0) return '';
  return ss.slice(i, i + 2).join(' ');
}
/** "City permit fees are excluded" → "city permit fees"; "plus materials" → "materials". */
const carveNoun = (phrase: string) => {
  const n = phrase.replace(/^(?:excluding|excludes|exclusive\s+of|not\s+including|plus|except(?:ing)?(?:\s+for)?|other\s+than|in\s+addition\s+to|reimburs\w*\s+(?:of|for))\s+/i, '')
    .replace(/\s+(?:(?:are|is|will\s+be|would\s+be|to\s+be|being)\s+)?(?:excluded|extra|not\s+included|additional|(?:billed|invoiced|charged|paid|reimbursed)\s+separately)\b.*$/i, '').trim();
  return /^[A-Z][a-z]/.test(n) && !/^[A-Z][a-z]+\s+[A-Z]/.test(n) ? n.charAt(0).toLowerCase() + n.slice(1) : n || phrase;
};
const DISPUTE_TAIL = 'Change the wording, or remove the entry.';
const norm = (x: string) => x.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
/** A text entry agrees with what the wording says when one contains the other ("Membership 123" in "…for Membership 123"). */
const agrees = (found: string, entered: string) => { const a = norm(found), b = norm(entered); return !b || a.includes(b) || b.includes(a); };

/**
 * The contract values a person entered, less any that contradict the wording, and the disputes that leaves.
 * Used everywhere the values are applied (the facts, the spending test, the unplaced-figure check).
 */
export function contractValuesFor(text: string, c: Commitment, v: Record<string, FactValue> | undefined): { values: Record<string, FactValue> | undefined; disputes: string[]; uncapped: string | null } {
  const renewalPhrases = new Set((c.renewals ?? []).map((r) => r.phrase));
  const carve = c.openEnded && !renewalPhrases.has(c.openEnded) ? c.openEnded : null;
  const uncapped = carve && c.openCap == null && NO_CEILING.test(aroundPhrase(text, carve)) ? carve : null;
  if (!v) return { values: v, disputes: [], uncapped };
  const out = { ...v };
  const disputes: string[] = [];
  if (uncapped && typeof v.excluded_max_cents === 'number') {
    disputes.push(`The motion says there is no ceiling on ${carveNoun(uncapped)}; the checklist says ${fmtUsd(v.excluded_max_cents)}. Change the wording to add the cap, or remove the entry.`);
    delete out.excluded_max_cents;
  }
  const cancellable = yes(v.renewal_cancellable);
  if (cancellable != null) {
    const settled = (c.renewals ?? []).filter((r) => r.mandatory !== null);
    const against = settled.find((r) => r.mandatory === cancellable);
    if (against && !(c.renewals ?? []).some((r) => r.mandatory === null)) {
      disputes.push(against.mandatory
        ? `The motion says the club can’t cancel the renewal (${against.why}); the checklist says it can. ${DISPUTE_TAIL}`
        : `The motion says the club can cancel the renewal (${against.why}); the checklist says it can’t. ${DISPUTE_TAIL}`);
      delete out.renewal_cancellable;
    }
  }
  return { values: out, disputes, uncapped };
}

/* ---------------- contract or spending ---------------- */

/**
 * What a person entered where the wording leaves the commitment open: whether the club can cancel a renewal,
 * and the maximum for costs outside the price. Applied before the delegated limit is tested.
 */
export function applyContractValues(c: Commitment, v: Record<string, FactValue> | undefined): Commitment {
  if (!v) return c;
  const out: Commitment = { ...c, renewals: c.renewals?.map((r) => ({ ...r })) };
  let total = out.total;
  const cancellable = yes(v.renewal_cancellable);
  let renewalOpen = false;
  for (const r of out.renewals ?? []) {
    if (r.mandatory !== null) continue;
    if (cancellable === false) { r.mandatory = true; r.why = 'the proposer confirmed the club can’t cancel it'; if (r.cents != null) total = (total ?? 0) + r.cents * r.count; else renewalOpen = true; }
    else if (cancellable === true) { r.mandatory = false; r.why = 'the proposer confirmed the club can cancel it'; }
    else renewalOpen = true;
  }
  const renewalWasOpen = (c.renewals ?? []).some((r) => r.mandatory === null);
  const excluded = typeof v.excluded_max_cents === 'number' ? v.excluded_max_cents : null;
  const carveOpen = c.openEnded != null && c.openCap == null && !(renewalWasOpen && c.openEnded === c.renewals?.find((r) => r.mandatory === null)?.phrase);
  if (carveOpen && excluded != null) { total = (total ?? 0) + excluded; out.openCap = excluded; out.openNote = null; }
  if (renewalWasOpen && !renewalOpen && !(carveOpen && excluded == null)) { out.openEnded = carveOpen ? c.openEnded : null; out.openCap = carveOpen ? out.openCap : null; out.openNote = carveOpen ? out.openNote : null; }
  out.total = total;
  return out;
}
/** The open part of a commitment is settled by what a person entered (so its "no cap" finding no longer applies). */
export function contractOpenSettled(c: Commitment, v: Record<string, FactValue> | undefined): boolean {
  if (!c.openEnded || c.openCap != null) return false;
  const a = applyContractValues(c, v);
  return !(a.openEnded && a.openCap == null);
}

/** Round 10: the screen's answer to "a director, officer, or their family or business receiving a financial benefit?", shown in every vendor commitment's checklist. */
export type InterestAnswer = { answer: 'yes' | 'no' | 'unsure' | null; who?: string | null };
/** Round 10: ClubMode's reading of "N things at $X each", shown (and confirmed) inside the contract facts: one calculation, one confirmation. */
export type EachReading = { phrase: string; count: number; each_cents: number; total_cents: number };
export function contractFacts(x: { text: string; c: Commitment; amount_cents: number | null; limit_cents: number | null; values?: Record<string, FactValue>; conf?: FactConfirmations | null; ai_amount_cents?: number | null; totalOverride?: { cents: number; how: string } | null; interest?: InterestAnswer | null; reading?: EachReading | null }): FactGroup {
  const c0 = x.c;
  // Round 9: an entry that contradicts the wording is not applied; it is a dispute.
  const checked = contractValuesFor(x.text, c0, x.values);
  const vals = checked.values;
  const c = applyContractValues(c0, vals);
  const items: FactItem[] = [];
  const initial = c.initial ?? (c.renewals?.length ? null : c0.total) ?? null;
  const initialCents = initial ?? x.amount_cents;
  items.push({ key: 'initial', label: 'Initial price', text: initialCents != null ? fmtUsd(initialCents) : 'Not stated', from: initial != null ? 'wording' : x.amount_cents != null ? 'field' : null, unknown: initialCents == null });
  if (x.reading) items.push({ key: 'reading', label: `ClubMode’s reading of “${x.reading.phrase}”`, text: `${x.reading.count} × ${fmtUsd(x.reading.each_cents)} = ${fmtUsd(x.reading.total_cents)} (confirming these facts confirms this reading)`, from: 'computed' });
  // Round 10: every vendor commitment asks about a director's or officer's financial interest, whatever the parser found.
  if (x.interest !== undefined) {
    const a = x.interest?.answer ?? null;
    items.push({ key: 'interest', label: 'A director or officer (or their family or business) benefits financially', from: a ? 'person' : null,
      text: a === 'yes' ? `Yes${x.interest?.who ? `: ${x.interest.who}` : ''}. Each interested director is identified and recused (Interested director facts)` : a === 'no' ? 'No (answered on the initial screen)' : a === 'unsure' ? 'Unsure: needs review before anyone relies on who decides' : 'Not answered: answer the initial screen question about a director’s or officer’s financial benefit',
      unknown: a === 'unsure', pending: a == null });
  }
  // Renewals and extensions.
  const rs = c.renewals ?? [];
  if (!rs.length) items.push({ key: 'renewals', label: 'Renewals the club can’t cancel', text: 'None stated', from: 'wording' });
  else {
    const parts = rs.map((r) => `${r.cents != null ? fmtUsd(r.cents) : 'price not stated'}${r.count > 1 ? ` × ${r.count}` : ''}: ${r.mandatory === true ? `can’t be cancelled (${r.why})` : r.mandatory === false ? `optional, not counted (${r.why})` : 'the motion doesn’t say whether the club can cancel it'}`);
    const open = rs.some((r) => r.mandatory === null);
    items.push({ key: 'renewals', label: 'Renewals or extensions', text: parts.join('; '), from: x.values?.renewal_cancellable != null ? 'person' : 'wording', unknown: open || rs.some((r) => r.mandatory === true && r.cents == null),
      ...(open || x.values?.renewal_cancellable != null ? { input: { kind: 'yesno' as const, question: 'Can the club cancel the renewal without paying for it?' } } : {}) });
  }
  // Costs outside the price.
  // A renewal left open is shown with the renewals, not as a cost outside the price (whatever was entered for it).
  const renewalPhrases = new Set((c0.renewals ?? []).map((r) => r.phrase));
  const renewalPhrase = c0.openEnded && renewalPhrases.has(c0.openEnded) ? c0.openEnded : undefined;
  const carve = c0.openEnded && c0.openEnded !== renewalPhrase ? c0.openEnded : null;
  if (!carve) items.push({ key: 'excluded', label: 'Costs outside the price', text: 'None stated', from: 'wording' });
  else {
    const raw = typeof x.values?.excluded_max_cents === 'number' ? x.values!.excluded_max_cents as number : null;
    const entered = typeof vals?.excluded_max_cents === 'number' ? vals!.excluded_max_cents as number : null;
    const capped = c0.openCap != null;
    // The wording says there is no ceiling: nothing to fill in (only an entry to remove, if one was made).
    const uncapped = !capped && checked.uncapped === carve;
    items.push({ key: 'excluded', label: 'Costs outside the price', text: capped ? `${carve}: capped (${fmtUsd(c0.openCap!)} in all)` : uncapped ? `${carve}: no ceiling, as the motion says${raw != null ? ` (the checklist says ${fmtUsd(raw)})` : ''}` : entered != null ? `${carve}: at most ${fmtUsd(entered)} (entered)` : `${carve}: maximum unknown`, from: entered != null ? 'person' : 'wording', unknown: !capped && entered == null,
      ...(!capped && (!uncapped || raw != null) ? { input: { kind: 'money' as const, question: 'Most the club could pay for the costs outside the price ($)' } } : {}) });
  }
  // The maximum unavoidable obligation.
  const open = (c.openEnded && c.openCap == null) || items.some((i) => i.unknown && i.key !== 'max' && i.key !== 'interest');
  const max = open ? null : x.totalOverride ? x.totalOverride.cents : Math.max(c.total ?? 0, x.amount_cents ?? 0) || null;
  items.push({ key: 'max', label: 'Maximum total obligation', text: max != null ? `${fmtUsd(max)}${x.totalOverride ? ` (${x.totalOverride.how})` : c.how ? ` (${c.how})` : ''}` : 'Unknown until the facts above are settled', from: 'computed', unknown: max == null, result: true });
  const disputes: string[] = [...checked.disputes];
  const ai = x.ai_amount_cents ?? null;
  if (ai != null && max != null && ai !== max && ai !== x.amount_cents && ai !== initialCents) {
    disputes.push(`Classify with AI read ${fmtUsd(ai)} as the amount. ClubMode calculates a maximum total obligation of ${fmtUsd(max)}${x.amount_cents != null ? ` and the amount field says ${fmtUsd(x.amount_cents)}` : ''}. Correct the wording or the field so they agree before relying on who decides.`);
  }
  const result = max == null ? 'The maximum total obligation is unknown, so the delegated limit can’t be tested.'
    : x.limit_cents != null ? `Maximum total obligation ${fmtUsd(max)}, ${max <= x.limit_cents ? 'within' : 'above'} the ${fmtUsd(x.limit_cents)} delegated limit.` : `Maximum total obligation ${fmtUsd(max)}.`;
  return finish('contract', x.text, items, result, x.conf, disputes);
}

/* ---------------- dues ---------------- */

export function duesFacts(x: { text: string; dues: DuesAnalysis; timeline: DuesTimeline | null; field_pct: number | null; pct: number | null; conf?: FactConfirmations | null; ai_pct?: number | null }): FactGroup {
  const items: FactItem[] = [];
  const t = x.timeline && x.dues.changes.length === 0 ? x.timeline : null;
  const cls = t?.cls ?? (x.dues.changes.some((c) => c.cls === 'regular') ? 'regular' : x.dues.changes.length && x.dues.changes.every((c) => c.cls === 'associate') ? 'associate' : 'all');
  items.push({ key: 'class', label: 'Membership class', text: cls === 'regular' ? 'Regular Memberships' : cls === 'associate' ? 'Associate Memberships only (the limit on increases applies to Regular dues)' : 'All memberships (Regular included)', from: 'wording' });
  let pct = x.pct;
  if (t) {
    items.push({ key: 'opening', label: 'Fiscal-year opening amount', text: t.opening ? `${fmtUsd(t.opening.cents)} (${t.opening.label})` : 'Not stated', from: 'wording', unknown: !t.opening });
    const changes = t.steps.filter((s) => s !== t.opening);
    items.push({ key: 'changes', label: 'Dated changes, including the proposed one', text: changes.map((s) => `${s.label}: ${fmtUsd(s.cents)}${s.proposed ? ' (proposed)' : ''}`).join('; ') || 'None stated', from: 'wording' });
    items.push({ key: 'final', label: 'Proposed final amount', text: t.final ? fmtUsd(t.final.cents) : 'Not stated', from: 'wording', unknown: !t.final });
    if (t.complete && t.pct != null) pct = t.pct;
    else pct = null;
    if (!t.complete && t.missing) items.push({ key: 'missing', label: 'Missing', text: cap1(t.missing), from: null, unknown: true });
  } else if (x.dues.changes.length) {
    const own = x.dues.changes.filter((c) => c.cls !== 'associate');
    items.push({ key: 'changes', label: 'Changes this fiscal year', text: (own.length ? own : x.dues.changes).map((c) => `${c.prior ? 'earlier: ' : ''}${c.raw}${c.fy ? ` (fiscal ${c.fy})` : ''}`).join('; '), from: 'wording' });
  } else if (x.field_pct != null) {
    items.push({ key: 'changes', label: 'Change this fiscal year', text: `${fmtPct(x.field_pct)} (the dues field; the wording states no figure)`, from: 'field' });
  }
  // Round 10: the calculation base, whenever one class changes more than once in the year.
  const pctParts = (x.dues.regularFy?.parts ?? []).filter((c) => !t);
  if (pctParts.length > 1) {
    const sum = pctParts.map((c) => c.raw).join(' + ');
    items.push({ key: 'base', label: 'How the changes combine (calculation base)', from: x.dues.base ? 'wording' : 'rule',
      text: x.dues.base === 'opening' ? `Each change is a percent of the fiscal-year opening dues, so they add (${sum})` : x.dues.base === 'compounded' ? 'Each change applies to the dues in effect before it (compounded), as the motion says' : 'Compounded: each change applies to the dues in effect before it (the motion doesn’t say; if each is a percent of the opening dues, say so in the wording)' });
  }
  items.push({ key: 'pct', label: cls === 'associate' ? 'Associate Memberships: cumulative change from the fiscal-year opening' : 'Regular Memberships: cumulative increase from the fiscal-year opening', text: pct != null ? fmtPct(pct) : 'Unknown', from: 'computed', unknown: pct == null, result: true });
  // Round 9: each membership class is reported on its own, never compounded with another class's change.
  // Round 10: on its own timeline, with its own calculated change.
  const other = t ? (t.otherClass ?? []) : x.dues.changes.some((c) => c.cls !== 'associate') ? x.dues.changes.filter((c) => c.cls === 'associate').map((c) => `${c.raw}${/^\$/.test(c.raw) ? ` (${fmtPct(c.pct)})` : ''}${c.fy ? ` (fiscal ${c.fy})` : ''}`) : [];
  if (other.length) items.push({ key: 'other_class', label: 'Associate Memberships: their own timeline (not added to the Regular total; the §3.3 limit names Regular Memberships)', text: `${other.join('; ')}${x.dues.associatePct != null && other.length > 1 ? `: ${fmtPct(x.dues.associatePct)} in the year` : ''}`, from: 'wording' });
  const disputes: string[] = [];
  if (x.ai_pct != null && pct != null && Math.abs(x.ai_pct - pct) > 0.006 && !x.dues.fieldMatches.some((m) => Math.abs(m - x.ai_pct!) < 0.006)) {
    disputes.push(`Classify with AI read a ${fmtPct(x.ai_pct)} dues change. ClubMode calculates ${fmtPct(pct)} from the fiscal-year opening. Correct the wording or the field so they agree before relying on who decides.`);
  }
  return finish('dues', x.text, items, pct != null ? `Cumulative increase ${fmtPct(pct)} from the fiscal-year opening.` : 'The cumulative increase is unknown.', x.conf, disputes, t ? { timeline: t.steps } : {});
}

/* ---------------- borrowing ---------------- */

/**
 * Round 10: the lender's fees are an explicit selection (no fees / paid separately / added to the principal, how
 * much / not known yet). "None stated" is never zero: until someone selects, the borrowing facts can't be
 * confirmed; an amount nobody knows is Needs review.
 */
function feeItem(b: BorrowingCheck): FactItem {
  const f = b.fees;
  const said = f?.said ? ` (the motion says: “${f.said}”)` : '';
  const base = { key: 'fees', label: 'Lender’s fees (added to the principal?)' };
  if (!f || f.choice == null) {
    const hint = f?.word === 'financed' ? `the motion adds ${fmtUsd(f.cents)} to the principal` : f?.word === 'financed_unknown' ? 'the motion adds fees of an unknown amount to the principal' : f?.word === 'separate' ? 'the motion says they are paid separately' : 'the motion doesn’t say';
    return { ...base, text: `Not selected yet: ${hint}${said}. Choose no fees, paid separately, added to the principal (how much) or not known yet`, from: null, pending: !f?.unknown, unknown: !!f?.unknown };
  }
  if (f.unknown) return { ...base, text: `Added to the principal, amount not known yet${said}: the peak principal can’t be tested`, from: f.choice ? 'person' : 'wording', unknown: true };
  if (f.choice === 'none') return { ...base, text: 'No fees (selected)', from: 'person' };
  if (f.choice === 'separate') return { ...base, text: 'Paid separately, not borrowed (selected)', from: 'person' };
  return { ...base, text: `${fmtUsd(f.cents)} added to the principal${f.word ? said : ' (entered)'}`, from: f.word ? 'wording' : 'person' };
}
export function borrowingFacts(x: { text: string; b: BorrowingCheck; conf?: FactConfirmations | null }): FactGroup {
  const b = x.b;
  const f = b.facts;
  const yn = (v: 'yes' | 'no' | null) => (v === 'yes' ? 'Yes' : v === 'no' ? 'No' : 'Unknown');
  const money = (v: number | null) => (v == null ? 'Unknown' : v === 0 ? '$0 (nothing outstanding)' : fmtUsd(v));
  const items: FactItem[] = [
    { key: 'existing_line', label: 'Draw on an existing operating line', text: yn(f.existing_line.value), from: f.existing_line.from === 'answer' ? 'answer' : 'wording', unknown: f.existing_line.value == null },
    { key: 'ordinary', label: 'For ordinary operating expenses', text: yn(f.ordinary.value), from: f.ordinary.from === 'answer' ? 'answer' : 'wording', unknown: f.ordinary.value == null },
    { key: 'outstanding', label: 'Outstanding balance now', text: money(f.outstanding_cents.value), from: f.outstanding_cents.from === 'answer' ? 'answer' : f.outstanding_cents.from === 'ai' ? 'ai' : 'wording', unknown: f.outstanding_cents.value == null && b.result !== 'outside' },
    { key: 'draw', label: 'Draw', text: b.draw_cents != null ? fmtUsd(b.draw_cents) : b.amount_cents != null ? fmtUsd(b.amount_cents) : 'Unknown', from: 'wording', unknown: b.amount_cents == null },
    feeItem(b),
    { key: 'peak', label: 'Peak principal outstanding', text: f.after_cents.value != null ? fmtUsd(f.after_cents.value) : 'Unknown', from: 'computed', unknown: f.after_cents.value == null && b.result !== 'outside', result: true },
  ];
  const cap = fmtUsd(b.cap_cents);
  const result = f.after_cents.value != null ? `Peak principal ${fmtUsd(f.after_cents.value)} against the ${cap} operating-line limit: ${f.after_cents.value > b.cap_cents ? 'above it' : 'within it'}.` : b.result === 'outside' ? b.message : `The peak principal is unknown, so the ${cap} operating-line limit can’t be tested.`;
  return finish('borrowing', x.text, items, result, x.conf, b.result === 'conflict' ? b.conflicts : []);
}

/* ---------------- lease or real property ---------------- */

export function leaseFacts(x: { text: string; terms: LeaseTerm[]; maxMonths: number; values?: Record<string, FactValue>; conf?: FactConfirmations | null }): FactGroup | null {
  const t = x.terms.slice().sort((a, b) => (b.initialMonths + b.mandatoryMonths + b.unknownMonths) - (a.initialMonths + a.mandatoryMonths + a.unknownMonths))[0];
  if (!t) return null;
  const entered = yes(x.values?.club_can_terminate);
  // Round 9: the wording settles every extension and says otherwise: the entry is a dispute, not applied.
  const leaseDispute = entered != null && !t.unknownMonths && t.clubCanTerminate != null && t.clubCanTerminate !== entered
    ? (t.clubCanTerminate ? `The motion says the club can end the lease early; the checklist says it can’t. ${DISPUTE_TAIL}` : `The motion says the club has no right to end the lease early; the checklist says it can. ${DISPUTE_TAIL}`) : null;
  const answer = t.unknownMonths ? entered : null;
  const unknownLeft = t.unknownMonths > 0 && answer == null;
  const mandatory = t.mandatoryMonths + (t.unknownMonths && answer === false ? t.unknownMonths : 0);
  const optional = t.optionalMonths + (t.unknownMonths && answer === true ? t.unknownMonths : 0);
  const unavoidable = t.initialMonths + mandatory;
  const m = (n: number) => (n ? fmtTerm(n) : 'None stated');
  const tenant = t.tenantMonths ?? 0;
  const dates = t.startISO && t.endISO ? ` (${fmtDate(t.startISO)} through ${fmtDate(t.endISO)})` : '';
  const items: FactItem[] = [
    { key: 'initial', label: 'Initial term', text: t.initialMonths ? `${fmtTerm(t.initialMonths)}${dates}` : 'Not stated', from: 'wording', unknown: !t.initialMonths },
    { key: 'mandatory', label: 'Extensions the club can’t end', text: `${m(mandatory)}${tenant ? ` (including ${fmtTerm(tenant)} the tenant controls: the club can’t refuse them)` : ''}`, from: answer === false && t.unknownMonths ? 'person' : 'wording' },
    { key: 'optional', label: 'Renewal options and extensions the club may end', text: m(optional), from: answer === true && t.unknownMonths ? 'person' : 'wording' },
    { key: 'termination', label: 'Club’s right to terminate early', text: t.clubCanTerminate === false ? 'None' : t.clubCanTerminate === true ? 'Yes' : t.unknownMonths ? (answer == null ? `Unknown: ${fmtMonths(t.unknownMonths)} continue automatically and the motion doesn’t say whether the club can end them` : answer ? 'Yes (entered)' : 'None (entered)') : 'Not stated', from: answer != null ? 'person' : 'wording', unknown: unknownLeft,
      ...(t.unknownMonths || entered != null ? { input: { kind: 'yesno' as const, question: 'Can the club end the automatic extension without paying for it?' } } : {}) },
    { key: 'unavoidable', label: 'Unavoidable term', text: unknownLeft ? 'Unknown until the termination right is settled' : fmtTerm(unavoidable), from: 'computed', unknown: unknownLeft, result: true },
    // Round 10: when the club gets the property back at the earliest, from the dates where the wording gives them.
    { key: 'recover', label: 'Earliest the club can recover possession', text: unknownLeft ? 'Unknown until the termination right is settled' : t.startISO ? `${fmtDate(addTerm(t.startISO, unavoidable))} (${fmtTerm(unavoidable)} after ${fmtDate(t.startISO)})` : `${fmtTerm(unavoidable)} after the lease starts`, from: 'computed' },
  ];
  const lim = fmtMonths(x.maxMonths);
  const longer = unavoidable - x.maxMonths > 1e-9;
  const result = unknownLeft ? `The unavoidable term is at least ${fmtTerm(unavoidable)}; the automatic extension decides whether it is longer than ${lim}.` : `Unavoidable term ${fmtTerm(unavoidable)}${optional ? ` (up to ${fmtTerm(unavoidable + optional)} with options)` : ''}, ${longer ? `longer than the ${lim} the board may approve alone: member approval required` : `within the ${lim} the board may approve alone`}.`;
  return finish('lease', x.text, items, result, x.conf, leaseDispute ? [leaseDispute] : []);
}

/* ---------------- discipline ---------------- */

const PRIVILEGE = /\b(?:court\s+(?:reservations?|access|bookings?|privileges)|pool\s+(?:entry|access|privileges|use)|guest\s+privileges|clubhouse(?:\s+access)?|gate\s+(?:access|credentials?|cards?)|bookings?|reservations?|events?|dining|locker|all\s+(?:club\s+)?privileges|membership\s+privileges|voting\s+rights|membership)\b/gi;
const DURATION = /\b(?:for\s+the\s+rest\s+of\s+the\s+(?:season|year)|until\s+further\s+notice|until\s+[^.;,]{3,40}|through\s+(?:[A-Z][a-z]+(?:\s+\d{1,2})?|the\s+end\s+of\s+[^.;,]{3,30})|indefinitely|permanently)\b/i;
const REASON = /\b(?:due\s+to|because\s+of|because|for\s+(?:violating|violations?\s+of|conduct|misconduct|the\s+(?:incident|conduct|violation))|the\s+purpose\s+is\s+to|in\s+order\s+to|to\s+enforce|for\s+breach)\b[^.;]*/i;

export function disciplineFacts(x: { text: string; values?: Record<string, FactValue>; conf?: FactConfirmations | null }): FactGroup {
  const text = x.text;
  const parties = disciplineParties(text);
  const privs = Array.from(new Set(Array.from(text.matchAll(PRIVILEGE)).map((m) => m[0].toLowerCase())));
  const durFig = splitSentences(text).flatMap((s) => figures(s).filter((f) => f.type === 'duration').map((f) => f.raw))[0] ?? null;
  const duration = durFig ?? DURATION.exec(text)?.[0] ?? null;
  const reason = REASON.exec(text)?.[0]?.trim() ?? null;
  const v = x.values ?? {};
  const disputes: string[] = [];
  const pick = (key: string, found: string | null, label: string, question: string): FactItem => {
    const entered = typeof v[key] === 'string' ? (v[key] as string) : null;
    // Round 9: an entry may fill what the wording leaves out, never replace what it says.
    const against = !!found && !!entered && !agrees(found, entered);
    if (against) disputes.push(`The motion says ${label.toLowerCase()}: “${found}”; the checklist says “${entered}”. ${DISPUTE_TAIL}`);
    return { key, label, text: found ?? (entered ? `${entered} (entered)` : 'Not stated'), from: found ? 'wording' : entered ? 'person' : null, unknown: !found && !entered, ...(!found || against ? { input: { kind: 'text' as const, question } } : {}) };
  };
  const items: FactItem[] = [
    pick('parties', parties, 'Affected members (named or by reference)', 'Who is affected (name, membership number, or the document that names them)'),
    pick('privileges', privs.length ? privs.join(', ') : null, 'Privileges affected', 'Which privileges are restricted'),
    pick('duration', duration, 'Duration', 'For how long'),
    pick('reason', reason, 'Reason', 'Why (the conduct or policy)'),
  ];
  return finish('discipline', text, items, 'Restricting a member’s privileges is discipline: executive session, the bylaws’ notice and hearing, and a recorded legal review.', x.conf, disputes);
}

/* ---------------- election and voting ---------------- */

const INDEPENDENT_YES = /\b(?:each|every)\s+ballot\s+(?:counts?|is\s+counted|will\s+count|will\s+be\s+counted)\s+(?:separately|independently|individually|as\s+(?:a\s+)?(?:full|separate|whole)\s+vote)|\bcounted\s+(?:separately|independently|individually)\b|\b(?:one|a\s+full)\s+vote\s+(?:per|for\s+each|each)\s+(?:adult|person|individual)\b|\b(?:every|each|all)\s+(?:returned\s+)?ballots?\s+(?:shall|will|is\s+to|are\s+to|must)\s+be\s+(?:added|counted|included|tallied)\b|\bincluding\s+multiple\s+(?:returns|ballots)\b|\bmultiple\s+(?:returns|ballots)\s+(?:under|from)\s+(?:one|a\s+single|the\s+same)\s+membership\s+(?:are|will\s+be|shall\s+be)\s+(?:counted|added|included)/i;
const INDEPENDENT_NO = /\b(?:together|combined|jointly|split|share|shared|fraction\w*|divid\w*|half)\b[^.;]{0,50}\b(?:one|the\s+membership['’]s|a\s+single|its)\s+vote\b|\b(?:one|a\s+single)\s+(?:combined\s+)?vote\s+per\s+membership\s+(?:still|continues|remains)\b|\bstill\s+(?:count|counts)\s+as\s+(?:one|a\s+single)\s+vote\b/i;
/** Does the wording change the voting unit (a counted ballot per adult instead of per membership)? */
export function votingUnitChange(text: string): { phrase: string; independent: boolean | null } | null {
  const m = VOTING_UNIT.exec(String(text ?? ''));
  if (!m) return null;
  return { phrase: m[0].trim(), independent: INDEPENDENT_NO.test(text) ? false : INDEPENDENT_YES.test(text) ? true : null };
}

export function electionFacts(x: { text: string; change: { phrase: string; independent: boolean | null }; unitText: string; ref: string | null; values?: Record<string, FactValue>; conf?: FactConfirmations | null; general?: boolean }): FactGroup {
  const answer = yes(x.values?.independent);
  if (x.general) {
    // Round 10: an election-related motion that doesn't state a new voting unit still establishes how many
    // independently counted votes each membership gets, before anyone relies on "ballot administration".
    const items: FactItem[] = [
      { key: 'unit', label: 'Voting unit in the bylaws', text: `${x.unitText}${x.ref ? ` (${x.ref})` : ''}`, from: 'rule' },
      { key: 'proposed', label: 'What the motion does', text: `“${x.change.phrase}”`, from: 'wording' },
      { key: 'independent', label: 'Independently counted votes per membership', text: answer === true ? 'More than one: some memberships could have several votes counted' : answer === false ? 'One per membership, as the bylaws give' : 'Not answered: how many votes can each membership have counted?', from: answer != null ? 'person' : null, pending: answer == null,
        input: { kind: 'yesno' as const, question: 'Could any membership have more than one vote counted (a ballot per adult, several returns under one membership)?' } },
    ];
    const result = answer === true ? 'Changes the voting unit: a voting-rights change only the members can approve.' : answer === false ? 'The voting unit is unchanged: one vote per membership.' : 'Say how many votes each membership can have counted before relying on who decides.';
    return finish('election', x.text, items, result, x.conf);
  }
  const ind = x.change.independent ?? answer;
  const electionDispute = x.change.independent != null && answer != null && answer !== x.change.independent
    ? (x.change.independent ? `The motion says each ballot counts as its own vote; the checklist says the ballots together count as the membership’s one vote. ${DISPUTE_TAIL}` : `The motion says the ballots together still count as the membership’s one vote; the checklist says each ballot counts on its own. ${DISPUTE_TAIL}`) : null;
  const items: FactItem[] = [
    { key: 'unit', label: 'Voting unit in the bylaws', text: `${x.unitText}${x.ref ? ` (${x.ref})` : ''}`, from: 'rule' },
    { key: 'proposed', label: 'What the motion does', text: `“${x.change.phrase}”`, from: 'wording' },
    { key: 'independent', label: 'Each ballot counted as an independent vote', text: ind === true ? 'Yes' : ind === false ? 'No: the ballots together still count as the membership’s one vote' : 'Unknown: the motion doesn’t say', from: x.change.independent != null ? 'wording' : answer != null ? 'person' : null, unknown: ind == null,
      ...(x.change.independent == null || answer != null ? { input: { kind: 'yesno' as const, question: 'Does each ballot count as its own vote (rather than together as the membership’s one vote)?' } } : {}) },
  ];
  const result = ind === true ? 'Changes the voting unit: a voting-rights change only the members can approve.' : ind === false ? 'The voting unit is unchanged: one vote per membership.' : 'Whether this changes the voting unit depends on whether each ballot counts independently.';
  return finish('election', x.text, items, result, x.conf, electionDispute ? [electionDispute] : []);
}

/* ---------------- interested director ---------------- */

const RELATION = /\b(?:company|firm|business|employer|agency|practice|partnership|llc|spouse|husband|wife|partner|brother|sister|son|daughter|relative|family|in-law|father|mother|nephew|niece|cousin|child|household|owns?|owned|interest|stake)\b/i;
/** Round 10: an officer named by title in the wording ("the club treasurer"), resolved to the person who holds the office. */
export function officersNamed(text: string, officers: Record<string, string> | null | undefined): string[] {
  const out: string[] = [];
  for (const [title, name] of Object.entries(officers ?? {})) {
    const t = title.replace(/_/g, '[\\s-]');
    if (name && new RegExp(`\\b(?:the\\s+|our\\s+)?(?:club['’]s\\s+|club\\s+)?${t}\\b`, 'i').test(text)) out.push(`${name} (the ${title.replace(/_/g, ' ')})`);
  }
  return out;
}
export function interestFacts(x: { text: string; directorNames: string[]; interested: number; inOffice: number; amount_cents: number | null; values?: Record<string, FactValue>; conf?: FactConfirmations | null; officers?: Record<string, string> | null }): FactGroup {
  const byName = x.directorNames.filter((n) => n && new RegExp(`\\b${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(x.text));
  // Round 10: "a company whose sole shareholder is the club treasurer": the treasurer, by name, from the roles on file.
  const byTitle = officersNamed(x.text, x.officers).filter((o) => !byName.some((n) => o.startsWith(n)));
  const named = [...byName, ...byTitle];
  const v = x.values ?? {};
  const who = named.length ? named.join(', ') : typeof v.director === 'string' ? `${v.director} (entered)` : null;
  const relSentence = splitSentences(x.text).find((s) => RELATION.test(s) && (!byName.length || byName.some((n) => s.includes(n)))) ?? splitSentences(x.text).find((s) => RELATION.test(s));
  const rel = relSentence ? relSentence.replace(/[.!?;]+$/, '') : typeof v.relationship === 'string' ? `${v.relationship} (entered)` : null;
  // Round 9: an entry that names someone (or something) other than the wording does is a dispute.
  const disputes: string[] = [];
  const dirAgainst = named.length > 0 && typeof v.director === 'string' && !named.some((n) => agrees(n.replace(/\s*\(.*\)$/, ''), v.director as string));
  if (dirAgainst) disputes.push(`The motion names ${named.join(', ')} as the interested director; the checklist says “${v.director}”. ${DISPUTE_TAIL}`);
  const relAgainst = !!relSentence && typeof v.relationship === 'string' && !agrees(relSentence, v.relationship);
  if (relAgainst) disputes.push(`The motion states the relationship: “${relSentence!.replace(/[.!?;]+$/, '')}”; the checklist says “${v.relationship}”. ${DISPUTE_TAIL}`);
  const items: FactItem[] = [
    { key: 'director', label: 'Interested director', text: who ?? 'Not stated', from: named.length ? 'wording' : who ? 'person' : null, unknown: !who, ...(!named.length || dirAgainst ? { input: { kind: 'text' as const, question: 'Which director has the interest' } } : {}) },
    { key: 'relationship', label: 'Relationship', text: rel ?? 'Not stated', from: relSentence ? 'wording' : rel ? 'person' : null, unknown: !rel, ...(!relSentence || relAgainst ? { input: { kind: 'text' as const, question: 'How the director is connected (owner, relative, employer…)' } } : {}) },
    { key: 'interest', label: 'Financial interest', text: x.amount_cents != null ? fmtUsd(x.amount_cents) : 'Not stated', from: x.amount_cents != null ? 'wording' : null },
    // Round 10: every interested director identified in the wording is recused, not just one.
    { key: 'voters', label: 'Directors eligible to vote', text: x.interested >= Math.max(1, byName.length) ? `${x.inOffice - x.interested} of ${x.inOffice} (${x.interested} recused)` : x.interested ? `Unknown: ${byName.length} directors are named as interested and ${x.interested} recusal${x.interested === 1 ? ' is' : 's are'} recorded. Record each one’s recusal` : `Unknown: record ${byName.length > 1 ? 'each interested director’s' : 'the interested director’s'} recusal`, from: x.interested ? 'answer' : null, unknown: x.interested < Math.max(1, byName.length), result: true },
  ];
  return finish('interest', x.text, items, x.interested >= Math.max(1, byName.length) ? `${x.inOffice - x.interested} disinterested directors vote; ${x.interested > 1 ? 'the interested directors disclose and don’t vote' : 'the interested director discloses and doesn’t vote'}.` : 'Record which directors have the interest (each one’s recusal) before voting.', x.conf, disputes);
}

/* ---------------- the three states ---------------- */

export type AuthorityStateKey = 'likely' | 'needs_review' | 'confirmed';
export type AuthorityState = { state: AuthorityStateKey; label: string; tone: 'green' | 'amber' | 'red'; reasons: string[] };
export const AUTHORITY_CONFIRMED = 'Authority confirmed';
export const NEEDS_REVIEW = 'Needs review';
export const deciderShort = (d: string) => (d === 'management' ? 'Management' : d === 'members' ? 'Members' : d === 'board' || d === 'board_written_consent' ? 'Board' : 'Not determined');
export const likelyLabel = (decider: string) => `Likely decision maker: ${deciderShort(decider)}`;

/** One line naming a group that still needs a person's confirmation. */
export const confirmLine = (g: FactGroup) => `Confirm the ${g.title.toLowerCase()} facts${g.result ? ` (${g.result.replace(/\.$/, '')})` : ''}.`;

/** Every warning a screen shows about authority: discrepancies, AI disagreements, facts nothing settles. Empty whenever authority is confirmed. */
export function authorityWarnings(pf: { discrepancies?: { message: string }[]; facts?: FactGroup[] }): string[] {
  const out: string[] = [];
  for (const d of pf.discrepancies ?? []) if (!out.includes(d.message)) out.push(d.message);
  for (const g of pf.facts ?? []) for (const m of [...g.disputes, ...g.unknown]) if (!out.includes(m)) out.push(m);
  return out;
}

/** Confirmations for every group as shown: tests, and "confirm" on a screen that sends one group at a time. */
export function confirmAllFacts(pf: { facts?: FactGroup[] }, by = 'Riley Chen', at = '2026-12-12T17:00:00Z'): FactConfirmations {
  return Object.fromEntries((pf.facts ?? []).map((g) => [g.kind, { sig: g.sig, by, at }]));
}

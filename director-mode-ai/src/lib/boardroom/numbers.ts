/**
 * The numbers in a motion's wording, compared with the structured fields on the form. When the wording
 * says 6% and the dues field says 4%, neither wins: the conflict is shown and authority isn't settled
 * until one is corrected. Pure: preflight, the propose form, Ask and the tests share it.
 *
 * Every figure is read by ONE parser (text.ts: digits, "$", "dollars", "USD", "k", spelled-out numbers)
 * and given a role here: a dues change, a contract total, a payment that is part of a larger total, a
 * balance on a loan, a charge to members. A figure in a governed context that gets no role is reported
 * back (unplacedFigures) and keeps "Authority clear" off: fail closed, not "nothing found, so nothing there".
 */
import { figures, numberWordRuns, splitSentences, type Figure } from './text';

/** A disagreement between the sources authority rests on. Any one keeps "Authority clear" off. */
export type Discrepancy = {
  key: string;
  /**
   * numbers: wording vs a field (or the wording against itself). element: an answer vs the wording.
   * exception: a rule's exception can't be settled. kind: the chosen kind of action vs the wording.
   * unplaced: a figure or phrase in the wording ClubMode couldn't place, so it can't vouch for the answer.
   * override: the proposer said No to explicit wording, with a reason; someone else has to accept it.
   */
  kind: 'numbers' | 'element' | 'exception' | 'kind' | 'unplaced' | 'override';
  message: string;
  /** unplaced: the phrase as written, so a confirmed proposal can resolve it. */
  phrase?: string;
  /** A proposed reading of this figure, for one-click confirmation (figureProposals). */
  proposal?: FigureProposal;
};

const sentences = splitSentences;

export const fmtPct = (n: number) => {
  if (Number.isInteger(n)) return `${n}%`;
  let d = Math.abs(n * 100 - Math.round(n * 100)) > 1e-6 ? 3 : 2;
  // Round 9: never show a figure just past a limit as the limit itself (5.0004% is not "5%").
  while (d < 6 && Number.isInteger(Number(n.toFixed(d))) && Math.abs(Number(n.toFixed(d)) - n) > 1e-9) d++;
  return `${Number(n.toFixed(d))}%`;
};
/**
 * Round 9: a percent against a limit is compared exactly, never as a rounded figure. $2,500 → $2,625.01 is
 * 5.0004%, above a 5% cap; $2,500 → $2,625 is exactly 5%, within it. The tolerance only absorbs floating-point
 * noise from compounding (1.04 × 1.02), far below one cent on any dues amount.
 */
export const pctExceeds = (pct: number, cap: number) => pct - cap > 1e-9;
export const pctAtLeast = (pct: number, cap: number) => pct - cap > -1e-9;
/** The change from one amount in cents to another, in percent: exact arithmetic first, rounding noise removed. */
export const pctChange = (fromCents: number, toCents: number) => roundExact(((toCents - fromCents) * 100) / fromCents);
export const fmtUsd = (cents: number) => '$' + (cents % 100 === 0 ? (cents / 100).toLocaleString('en-US') : (cents / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
const joinOr = (xs: string[]) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);
const round2 = (n: number) => Math.round(n * 100) / 100;
/** Totals keep enough precision that 5.001% stays above a 5% cap. */
/** Round 9: totals keep every cent (a one-cent excess over 5% on any realistic dues amount); only float noise goes. */
const roundExact = (n: number) => Math.round(n * 1e8) / 1e8;
const samePct = (a: number, b: number) => Math.abs(round2(a) - round2(b)) < 0.006;

/* ---------------- dues ---------------- */

export type DuesClass = 'regular' | 'associate' | 'all';
export type DuesChange = {
  /** The change in percent (negative for a decrease). */
  pct: number;
  /** As written: "6%", "six percent", "$4,800 to $5,100". */
  raw: string;
  cls: DuesClass;
  /** Fiscal year it takes effect in (calendar year), when stated or implied. */
  fy: number | null;
  /** An increase already adopted ("on top of the 4% approved last month"): counts toward the year, not this motion's own figure. */
  prior: boolean;
  /** Times it applies within the year ("5% per quarter" = 4). */
  periods: number;
  /** "above 5%": more than the figure. */
  above: boolean;
  sentence: string;
};
export type DuesAnalysis = {
  changes: DuesChange[];
  /** The compounded increase for Regular Memberships in the heaviest fiscal year, prior increases included. Null when the wording states none. */
  regularPct: number | null;
  /** The year that total falls in, and its parts, for the explanation. */
  regularFy: { fy: number | null; parts: DuesChange[] } | null;
  /** Figures a dues field may legitimately equal: each change of this motion and each year's total. */
  fieldMatches: number[];
  /** Dollar changes with no base to turn into a percent ("by $25 a month"). */
  unconvertible: string[];
  /** The wording gives two different figures for the same change ("5%, i.e. from $400 to $440"). */
  internal: string[];
  /** Every figure the dues reading used or deliberately set aside (negated, historical), keyed "sentence:start". */
  used: Set<string>;
  /**
   * Round 10: how several percentage changes in one year combine. 'opening': each is a percent of the fiscal-year
   * opening dues, so they add (4% then 1%, both on the opening dues, is 5%). 'compounded': each applies to the dues
   * in effect before it (4% then 1% is 5.04%). null: the wording doesn't say (compounded is used: the higher figure).
   */
  base: 'opening' | 'compounded' | null;
  /** Round 10: the Associate Membership change for its heaviest fiscal year, reported on its own (null when none). */
  associatePct: number | null;
};
/** Round 10: each change is a percent of the fiscal-year opening dues (they add, not compound). */
const OPENING_BASE = /\b(?:both|each|all|every|these|the\s+(?:two|three)\s+(?:changes|increases))\b[^.]{0,80}\b(?:on|of|against|based\s+on|calculated\s+(?:on|from|against)|measured\s+(?:on|from|against)|applied\s+to)\s+(?:the\s+)?(?:fiscal[- ]year(?:['’]s)?\s+)?(?:opening|original|starting|base|initial|beginning|january\s+1)\b|\b(?:of|on|against)\s+(?:the\s+)?(?:opening|original|starting|beginning)\s+(?:fiscal[- ]year\s+)?(?:annual\s+)?(?:dues|amount|rate|level)\b|\bnot\s+compounded\b|\bwithout\s+compounding\b|\bsimple\s+(?:percentage|increase|sum|addition)\b|\b(?:calculated|computed|measured)\s+on\s+the\s+dues\s+in\s+effect\s+at\s+the\s+(?:opening|start|beginning)\b/i;
/** Round 10: each change applies to the dues in effect before it. */
const COMPOUND_BASE = /\bcompound(?:ed|ing|s)?\b(?!\s*\))|\bon\s+(?:the\s+)?(?:then[- ]current|new|increased|prior|resulting)\s+(?:dues|amount|rate|level)\b/i;

const COST_NOUN = /\b(dues|minimums?|fees?|charges?|rates?|prices?|assessments?|surcharges?|costs?|contracts?|budget|salar(?:y|ies)|wages?|interest|fines?|deposit|bonds?|loans?|limits?)\b/gi;
/** The cost word nearest before a position: what a figure is a figure of. */
function nounBefore(s: string, pos: number): string | null {
  let last: string | null = null;
  for (const m of Array.from(s.slice(0, pos).matchAll(COST_NOUN))) last = m[1].toLowerCase();
  return last;
}
const isDuesNoun = (n: string | null) => n === 'dues';
const YEAR = /\b((?:19|20)\d\d)\b/g;
const yearsIn = (x: string) => Array.from(x.matchAll(YEAR)).map((m) => Number(m[1]));
const CUMULATIVE = /\b(?:and|plus|further|another|additional|again|then|on top of|followed by|second)\b/i;
const RESTATE = /\b(?:i\.e\.|that is|namely|meaning|or about|which is)|\(/i;
const DOWN = /\b(?:reduc\w*|decreas\w*|cut\w*|lower\w*|roll\w*\s+back|drop\w*|fall\w*|less)\b/i;
const UP = /\b(?:increas\w*|rais\w*|ris(?:e|es|ing)|hik\w*|go(?:es)?\s+up|up|add\w*|plus|further|another|additional|grow\w*)\b/i;

/** One statement of a dues change, before restatements of the same change are folded together. */
type Mention = DuesChange & { si: number; when: string | null; more: boolean; ref: boolean; joined: boolean };
/** Marks a change as on top of another: "a further 3%", "another 1.5%", "by 4.5% again". */
const MORE_LEAD = /\b(?:further|additional|another|again|second|on\s+top\s+of|followed\s+by|then|extra|subsequent)\b/i;
const MORE_TAIL = /^\s*(?:again|more|extra|further|on\s+top)\b/i;
/** Points back at a change already stated: "the 6% increase", "this 6% rise". */
const REF_LEAD = /\b(?:the|this|that|said|such|same)\s+$/i;
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
/** The effective date a stretch of wording gives a change ("on January 1", "effective July 1, 2027", "mid-year", "Q3"). */
function whenOf(x: string): string | null {
  const m = /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?(?:\s+(\d{1,2})(?:st|nd|rd|th)?\b)?/i.exec(x);
  if (m && (m[1].toLowerCase() !== 'may' || m[2])) return `${MONTHS.indexOf(m[1].toLowerCase()) + 1}-${m[2] ? Number(m[2]) : 1}`;
  const q = /\b(?:q([1-4])|(first|second|third|fourth|1st|2nd|3rd|4th)\s+quarter)\b/i.exec(x);
  if (q) return `q${q[1] ?? ({ first: 1, '1st': 1, second: 2, '2nd': 2, third: 3, '3rd': 3, fourth: 4, '4th': 4 } as Record<string, number>)[q[2].toLowerCase()]}`;
  if (/\bmid[\s-]?year\b/i.test(x)) return 'mid';
  return null;
}

/** "Regular and Associate", "Regular, Associate": one change for both classes (Regular included). */
const CLASS_LIST = /\b(?:regular|equity|associate)\s*(?:,|and|&|or|\/)\s*(?:the\s+)?(?:regular|equity|associate)\b/i;
function classOf(before: string, after: string, sentence: string): DuesClass {
  const a = /^[^%$]*?\bfor\s+(?:the\s+|all\s+)?(regular|associate|equity)\b/i.exec(after)?.[1];
  if (a) return /associate/i.test(a) ? 'associate' : 'regular';
  // "4% (Regular)", "8% (Associate)": the class named right after the figure, in parentheses.
  const paren = /^\s*\(\s*(?:for\s+)?(?:the\s+)?(regular|associate|equity)\b/i.exec(after)?.[1];
  if (paren) return /associate/i.test(paren) ? 'associate' : 'regular';
  const reg = /\b(regular|equity)\b/i.test(before), asc = /\bassociate\b/i.test(before);
  if (asc && !reg) return 'associate';
  // Round 9: both classes named before the figure. A list ("Regular and Associate dues by 4%") is one change for
  // both; otherwise the class named nearest the figure is the one it changes ("Regular … 4% and Associate … 8%").
  if (asc && reg && !CLASS_LIST.test(before)) {
    const last = Array.from(before.matchAll(/\b(regular|equity|associate)\b/gi)).pop()?.[1] ?? '';
    return /associate/i.test(last) ? 'associate' : 'regular';
  }
  if (reg) return 'regular';
  const sReg = /\b(regular|equity)\b/i.test(sentence), sAsc = /\bassociate\b/i.test(sentence);
  if (sAsc && !sReg) return 'associate';
  return sReg ? 'regular' : 'all';
}

/**
 * Every dues change the wording states, structured: class, direction, amount (a percent, or dollars from →
 * to turned into a percent), fiscal year, and whether it adds to an earlier increase. Negated figures ("not
 * the 6% the committee proposed"), comparisons with earlier years ("a 6% increase over the 2025 rate") and
 * thresholds named only to rule them out are recognized and set aside, not read as the change.
 */
export function duesAnalysis(text: string, opts: { currentDuesCents?: number | null; title?: string | null } = {}): DuesAnalysis {
  const changes: DuesChange[] = [];
  const mentions: Mention[] = [];
  const titleMentions: Mention[] = [];
  // The motion's title, when the text begins with it (motionSubject: "Title. Body"): its sentences come first.
  const title = String(opts.title ?? '').trim();
  const titleCount = title && String(text ?? '').trim().startsWith(title) && String(text ?? '').trim().length > title.length + 1 ? splitSentences(title).length : 0;
  const unconvertible: string[] = [];
  const internal: string[] = [];
  const used = new Set<string>();
  const allYears = yearsIn(String(text ?? ''));
  sentences(text).forEach((s, si) => {
    if (!/\bdues\b/i.test(s)) return;
    const figs = figures(s);
    const local: (DuesChange & { start: number; end: number; restateOf?: number })[] = [];
    const pcts = figs.filter((f) => f.type === 'pct');
    const moneys = figs.filter((f) => f.type === 'money');
    const key = (f: Figure) => `${si}:${f.start}`;
    // Percentages.
    pcts.forEach((f, i) => {
      const noun = nounBefore(s, f.start);
      const after = s.slice(f.end, f.end + 60);
      if (noun && !isDuesNoun(noun) && !/^\s*(?:to|in|on)\s+(?:annual\s+|the\s+)?dues\b/i.test(after)) return; // another cost's percent
      if (/^\s*(?:annual\s+)?(?:interest|apr)\b/i.test(after)) return;
      const prevEnd = i > 0 ? pcts[i - 1].end : 0;
      const nextStart = i < pcts.length - 1 ? pcts[i + 1].start : s.length;
      const before = s.slice(prevEnd, f.start);
      const near = s.slice(Math.max(0, f.start - 40), f.start);
      used.add(key(f));
      const upTo = /\b(?:up\s+to|not\s+more\s+than|no\s+more\s+than|at\s+most|a\s+maximum\s+of|capped\s+at)\s*$/i.test(near);
      const above = !upTo && /\b(?:above|over|more\s+than|greater\s+than|exceeding|in\s+excess\s+of|beyond)\s*$/i.test(near);
      // Ruled out: "not the 6%", "rather than 6%", "No dues increase above 5% is proposed".
      if (!upTo && /\b(?:not|rather\s+than|instead\s+of|in\s+place\s+of|than)\s+(?:the\s+|a\s+|an\s+)?(?:\w+\s+)?$/i.test(near)) return;
      const clause = s.slice(0, f.start).split(/[,;:]|\bbut\b/i).pop() ?? '';
      if (above && /\b(?:no|not|never|nothing)\b/i.test(clause)) return;
      // A comparison with an earlier year: "a 6% increase over the 2025 rate".
      if (/^\s*(?:increase|rise|more|higher)?\s*(?:over|above|from|compared\s+(?:to|with)|relative\s+to|since)\s+(?:the\s+)?(?:19|20)\d\d\b/i.test(after)) return;
      let pct = f.value;
      // "at 105.5% of the 2026 rate" is a 5.5% increase; "by 0.06 of the current rate" is 6%.
      if (/^\s*of\s+(?:the\s+)?(?:(?:19|20)\d\d\s+|current\s+|existing\s+|present\s+|prior\s+)?(?:annual\s+)?(?:rate|dues|level|amount)\b/i.test(after) && /\b(?:at|to)\s*$/i.test(near)) pct = f.value - 100;
      const segAfter = s.slice(f.end, nextStart);
      const prior = /^\s*(?:increase\s+|rise\s+)?(?:already\s+)?(?:approved|adopted|passed|voted|enacted|set|in\s+effect)\b/i.test(segAfter);
      const per = /^\s*(?:per|each|every|a)\s+(quarter|month)\b|^\s*(quarterly|monthly)\b/i.exec(segAfter);
      const periods = per ? (/quarter/i.test(per[1] ?? per[2]) ? 4 : 12) : 1;
      const verbZone = s.slice(Math.max(0, prevEnd), f.start);
      const lastDown = Math.max(-1, ...Array.from(verbZone.matchAll(new RegExp(DOWN.source, 'gi'))).map((m) => m.index ?? -1));
      const lastUp = Math.max(-1, ...Array.from(verbZone.matchAll(new RegExp(UP.source, 'gi'))).map((m) => m.index ?? -1));
      const down = lastDown > lastUp || (lastDown < 0 && lastUp < 0 && DOWN.test(s.slice(0, f.start)) && !UP.test(s.slice(0, f.start)));
      const fy = yearsIn(segAfter.split(/\band\b/i)[0])[0] ?? yearsIn(before)[0] ?? null;
      local.push({ pct: down ? -Math.abs(pct) : pct, raw: f.raw, cls: classOf(before, segAfter, s), fy, prior, periods, above, sentence: s, start: f.start, end: f.end });
    });
    // Dollars: "from $4,800 to $5,100", "at $5,100, up from $4,800", "by $300".
    const pairs: { from: Figure; to: Figure }[] = [];
    for (let i = 0; i < moneys.length - 1; i++) {
      const a = moneys[i], b = moneys[i + 1];
      const between = s.slice(a.end, b.start);
      const pre = s.slice(Math.max(0, a.start - 12), a.start);
      if (/\bfrom\s*$/i.test(pre) && /^\s*(?:per\s+\w+\s+|a\s+\w+\s+|monthly\s+|annually\s+)?(?:to|up\s+to)\s*$/i.test(between)) pairs.push({ from: a, to: b });
      else if (/^\s*(?:per\s+\w+\s*)?,?\s*(?:up|down)\s+from\s*$/i.test(between)) pairs.push({ from: b, to: a });
    }
    for (const p of pairs) {
      if (!isDuesNoun(nounBefore(s, Math.min(p.from.start, p.to.start)))) continue;
      used.add(key(p.from)); used.add(key(p.to));
      const pct = pctChange(p.from.value, p.to.value);
      const start = Math.min(p.from.start, p.to.start), end = Math.max(p.from.end, p.to.end);
      // Round 9: the class is read from the wording since the previous figure, not the whole sentence
      // ("Raise Regular dues from $2,500 to $2,600 and Associate dues from $1,000 to $1,080" is two classes).
      const prevEnd = Math.max(0, ...figs.filter((g) => g.end <= start).map((g) => g.end));
      const before = s.slice(prevEnd, start);
      const ys = yearsIn(s);
      const raw = `${fmtUsd(p.from.value)} to ${fmtUsd(p.to.value)}`;
      // A percentage in the same stretch with no "and/plus/further" between them states the same change.
      const twin = local.find((c) => c.restateOf == null && !CUMULATIVE.test(s.slice(Math.min(c.end, start), Math.max(c.start, end)).replace(RESTATE, '')));
      if (twin) {
        if (!samePct(twin.pct, pct)) internal.push(`The motion gives two figures for the same dues change: ${twin.raw} and ${raw} (${fmtPct(round2(pct))}).`);
        continue;
      }
      local.push({ pct, raw, cls: classOf(before, s.slice(end), s), fy: ys.length ? Math.max(...ys) : null, prior: false, periods: 1, above: false, sentence: s, start, end });
    }
    // Dollars with no base: "by $25 a month". A delta that matches a from → to pair is part of it.
    for (const m of moneys) {
      if (used.has(key(m))) continue;
      if (!isDuesNoun(nounBefore(s, m.start))) continue;
      used.add(key(m));
      const pair = pairs.find((p) => Math.abs(p.to.value - p.from.value - m.value) < 1);
      if (pair) continue;
      // The resulting level next to the percent that states the change ("set 2027 dues at $3,180, a 6% increase").
      if (local.some((c) => !CUMULATIVE.test(s.slice(Math.min(c.end, m.end), Math.max(c.start, m.start))))) continue;
      if (opts.currentDuesCents && opts.currentDuesCents > 0) {
        const ys = yearsIn(s);
        local.push({ pct: roundExact((m.value * 100) / opts.currentDuesCents), raw: m.raw, cls: classOf(s.slice(0, m.start), s.slice(m.end), s), fy: ys.length ? Math.max(...ys) : null, prior: false, periods: 1, above: false, sentence: s, start: m.start, end: m.end });
      } else if (classOf(s.slice(0, m.start), s.slice(m.end), s) === 'associate') {
        // Round 9: an Associate level ("Associate dues were $1,000… set at $1,080") can't move the Regular cap: it is
        // reported with the Associate class (duesTimeline otherClass), not held up as an unreadable Regular change.
      } else unconvertible.push(`${m.raw}${/^\s*(?:per|a|each)\s+(?:month|year)/i.test(s.slice(m.end)) ? ` ${/^\s*(?:per|a|each)\s+(month|year)/i.exec(s.slice(m.end))![0].trim()}` : ''}`);
    }
    // Two percentages for the same change: "by 5% (5.0% for Regular Memberships)".
    local.sort((a, b) => a.start - b.start);
    for (let i = 1; i < local.length; i++) {
      const between = s.slice(local[i - 1].end, local[i].start);
      if (RESTATE.test(between) && !CUMULATIVE.test(between.replace(RESTATE, ''))) {
        if (!samePct(local[i - 1].pct, local[i].pct)) internal.push(`The motion gives two figures for the same dues change: ${local[i - 1].raw} and ${local[i].raw}.`);
        local.splice(i, 1); i--;
      }
    }
    // Round 9: "Raise Regular and Associate dues by 4% and 8% respectively": the classes, in order, one per figure.
    if (/\brespectively\b/i.test(s) && local.length >= 2) {
      const named = Array.from(s.slice(0, local[0].start).matchAll(/\b(regular|equity|associate)\b/gi)).map((m) => (/associate/i.test(m[1]) ? 'associate' : 'regular') as DuesClass);
      if (named.length === local.length) local.forEach((c, i) => { c.cls = named[i]; });
    }
    // A change with no year of its own takes the sentence's (D17: "2.5% on January 1 and 2.5% on July 1, 2027").
    const sYears = yearsIn(s);
    local.forEach((c, i) => {
      if (c.fy == null) c.fy = local.find((o) => o.fy != null)?.fy ?? (sYears.length ? Math.max(...sYears) : allYears.length ? Math.max(...allYears) : null);
      const lead = s.slice(i > 0 ? local[i - 1].end : 0, c.start);
      const tail = s.slice(c.end, i < local.length - 1 ? local[i + 1].start : s.length);
      const ch: Mention = {
        pct: c.pct, raw: c.raw, cls: c.cls, fy: c.fy, prior: c.prior, periods: c.periods, above: c.above, sentence: c.sentence,
        si, when: whenOf(tail) ?? (i === 0 ? whenOf(lead) : null),
        more: MORE_LEAD.test(lead) || MORE_TAIL.test(tail),
        ref: REF_LEAD.test(lead), joined: /\b(?:and|plus)\b|&/i.test(lead),
      };
      (titleCount > si ? titleMentions : mentions).push(ch);
    });
  });
  // One change, stated twice, counts once (round 7: "Increase 2027 dues by 6%" as the title and "increase
  // annual dues by 6% effective January 1, 2027" as the text is ONE 6% increase, not 12.36%). A mention is
  // a restatement of an earlier one when it has the same percent, class, year and frequency, no effective
  // date of its own that differs, and nothing marks it as additional ("further", "another", "again",
  // "on top of"). Within one sentence it must also point back ("the 6% increase") or not be joined by
  // "and/plus": "3% and 3%" are two. Distinct increases with distinct effective dates are always summed.
  const dedupe = (list: Mention[], into: Mention[]) => {
    for (const m of list) {
      const twin = into.find((o) => samePct(o.pct, m.pct) && o.prior === m.prior && o.periods === m.periods && o.above === m.above
        && (o.cls === m.cls || o.cls === 'all' || m.cls === 'all')
        && (o.fy == null || m.fy == null || o.fy === m.fy)
        && (o.when == null || m.when == null || o.when === m.when)
        && !m.more
        && (o.si !== m.si || m.ref || !m.joined));
      if (twin) { if (twin.when == null && m.when != null) twin.when = m.when; if (twin.fy == null) twin.fy = m.fy; continue; }
      into.push(m);
    }
    return into;
  };
  const bodyMentions = dedupe(mentions, []);
  // The title is a label, not a second source of increases: when the text states the change, the title
  // is only checked against it; it is the source only when the text states none.
  if (bodyMentions.length && titleMentions.length) {
    const bodyFigs = bodyMentions.filter((m) => !m.prior).map((m) => m.pct);
    for (const t of dedupe(titleMentions, [])) {
      if (t.prior || bodyFigs.some((p) => samePct(p, t.pct))) continue;
      const own = bodyMentions.filter((m) => !m.prior && m.cls !== 'associate');
      const total = own.length ? roundExact((own.reduce((acc, c) => acc * Math.pow(1 + c.pct / 100, c.periods), 1) - 1) * 100) : null;
      if (total != null && samePct(total, t.pct)) continue;
      internal.push(`The title says ${t.raw}; the motion text says ${joinOr(Array.from(new Set(bodyFigs.map((p) => fmtPct(p)))))}.`);
    }
  }
  for (const m of bodyMentions.length ? bodyMentions : dedupe(titleMentions, [])) {
    changes.push({ pct: m.pct, raw: m.raw, cls: m.cls, fy: m.fy, prior: m.prior, periods: m.periods, above: m.above, sentence: m.sentence });
  }
  // The heaviest fiscal year for Regular Memberships (the class §3.3-style caps apply to): compounded, unless the
  // wording says each change is a percent of the opening dues (round 10: then they add).
  const base: DuesAnalysis['base'] = OPENING_BASE.test(String(text ?? '')) && !/\bnot\s+(?:on|of)\s+(?:the\s+)?opening\b/i.test(String(text ?? '')) ? 'opening' : COMPOUND_BASE.test(String(text ?? '')) ? 'compounded' : null;
  const combine = (parts: DuesChange[]) => base === 'opening'
    ? roundExact(parts.reduce((acc, c) => acc + c.pct * c.periods, 0))
    : roundExact((parts.reduce((acc, c) => acc * Math.pow(1 + c.pct / 100, c.periods), 1) - 1) * 100);
  const reg = changes.filter((c) => c.cls !== 'associate');
  const byFy = new Map<string, DuesChange[]>();
  for (const c of reg) byFy.set(String(c.fy), [...(byFy.get(String(c.fy)) ?? []), c]);
  let regularPct: number | null = null;
  let regularFy: DuesAnalysis['regularFy'] = null;
  const fieldMatches: number[] = [];
  for (const c of changes) if (!c.prior) fieldMatches.push(c.pct);
  for (const [fy, parts] of Array.from(byFy.entries())) {
    const total = combine(parts);
    const own = parts.filter((c) => !c.prior);
    if (own.length) fieldMatches.push(combine(own));
    fieldMatches.push(total);
    if (regularPct == null || total > regularPct) { regularPct = total; regularFy = { fy: fy === 'null' ? null : Number(fy), parts }; }
  }
  if (changes.length && !reg.length) regularPct = 0; // only another class changes
  // Round 10: the Associate class on its own timeline (its heaviest fiscal year), never added to Regular.
  const asc = changes.filter((c) => c.cls === 'associate');
  const ascFy = new Map<string, DuesChange[]>();
  for (const c of asc) ascFy.set(String(c.fy), [...(ascFy.get(String(c.fy)) ?? []), c]);
  let associatePct: number | null = null;
  for (const parts of Array.from(ascFy.values())) { const t = combine(parts); if (associatePct == null || t > associatePct) associatePct = t; }
  return { changes, regularPct, regularFy, fieldMatches, unconvertible, internal, used, base, associatePct };
}

/** Every percentage a dues change in the wording states (kept for callers that list them). */
export function duesPercents(text: string): number[] {
  const out: number[] = [];
  for (const c of duesAnalysis(text).changes) if (!c.prior && !out.includes(c.pct)) out.push(c.pct);
  return out;
}

/** "3% on January 1 and a further 3% on July 1 (6.09% in 2027)". */
export function duesTotalText(a: DuesAnalysis): string | null {
  const f = a.regularFy;
  if (!f || (f.parts.length < 2 && f.parts.every((p) => p.periods === 1))) return null;
  const parts = f.parts.map((p) => `${p.prior ? 'an earlier ' : ''}${p.raw}${p.periods > 1 ? ` ${p.periods === 4 ? 'each quarter' : 'each month'}` : ''}`);
  return `The motion raises Regular dues more than once in ${f.fy ? `fiscal year ${f.fy}` : 'the same fiscal year'} (${joinOr(parts)}): ${fmtPct(a.regularPct!)} in total, ${a.base === 'opening' ? 'each a percent of the fiscal-year opening dues (added, not compounded)' : 'compounded'}. A limit on dues increases “in any fiscal year” applies to that total.`;
}

/* ---------------- money ---------------- */

export type Money = {
  cents: number;
  /** As written: "$121,200", "twenty thousand dollars". */
  raw: string;
  /** A per-membership, per-month or dues amount ("$337 on each Regular Membership"), not the motion's total. */
  perUnit: boolean;
  /**
   * A balance on a loan or line rather than the motion's own figure: what is already outstanding
   * ("$10,001 is already outstanding", "current balance of $10,001", "we owe $10,001") or what will be
   * outstanding afterwards ("bringing the balance to $100,001", "after this draw the line will be at $100,001").
   */
  role: BalanceRole | null;
  sentence: string;
  /** Attached to a member unit ("per membership", "each household"). */
  memberUnit?: boolean;
  /** Part of a larger payment: one month's payment, one of several "each", a deposit, an installment or a phase. */
  component?: 'period' | 'each' | 'deposit' | 'installment' | 'phase' | null;
  start?: number;
  end?: number;
};
export type BalanceRole = 'outstanding' | 'after';

/* Balance roles, judged from the words right before and right after an amount (within its clause). The
   resulting balance is tested first: "the balance will be $100,001 after this draw" is not what's owed now. */
const AFTER_BEFORE: RegExp[] = [
  /\b(?:bring\w*|tak(?:e|es|ing)|rais\w*|increas\w*|push\w*|put(?:s|ting)?|grow\w*|go(?:es|ing)?\s+up)\b[^$]{0,50}?\b(?:to|at)\s+(?:a\s+(?:total|balance)\s+of\s+)?(?:about\s+|approximately\s+)?$/i,
  /\b(?:bring\w*|tak(?:e|es|ing)|leav\w*|rais\w*)\b[^$]{0,40}?\b(?:balance|total)\s+of\s+$/i,
  /\bleav(?:e|es|ing)\s+(?:a\s+(?:total|balance)\s+of\s+|the\s+(?:line|balance)\s+at\s+|(?:about|approximately)\s+)?$/i,
  /\b(?:resulting|new|ending|closing|total|combined|projected|post-draw|aggregate)\s+(?:outstanding\s+)?(?:balance|outstanding|borrowing|debt|amount\s+outstanding)(?:\s+outstanding)?(?:\s+(?:after|once|following)\s+(?:this|the)\s+(?:draw|advance|borrowing))?\s*(?:of|is|will\s+be|would\s+be|at|to|:)?\s*(?:about\s+|approximately\s+)?$/i,
  /\b(?:after|once|following|with)\s+(?:this|the)\s+(?:draw|advance|borrowing|disbursement)\b[^$]{0,60}?\b(?:will|would|shall)\s+(?:then\s+)?(?:be|stand|sit|total|reach|come\s+to)\s*(?:at|to)?\s*(?:about\s+|approximately\s+)?$/i,
  /\b(?:balance|outstanding|line|debt|owed)\b[^$]{0,40}?\b(?:will|would|shall)\s+(?:then\s+)?(?:be|stand|sit|total|reach|come\s+to)\s*(?:at|to)?\s*(?:about\s+|approximately\s+)?$/i,
  /\b(?:balance|outstanding|total)\s+(?:after|once|following)\s+(?:this|the)\s+(?:draw|advance|borrowing)\s*(?:of|is|will\s+be|would\s+be|:)?\s*$/i,
];
const AFTER_AFTER: RegExp[] = [
  /^\s*(?:in\s+)?(?:total\s+)?(?:outstanding|owed|drawn|borrowed)\s+(?:after|once|following|when|in\s+total)\b/i,
  /^\s*(?:total\s+outstanding|in\s+total\s+outstanding)\b/i,
];
const OUTSTANDING_BEFORE: RegExp[] = [
  /\b(?:current|existing|outstanding|present|prior|today['’]s|opening|starting|unpaid|remaining|old)\s+(?:outstanding\s+|unpaid\s+)?(?:balance|principal|amount\s+(?:outstanding|owed|drawn))(?:\s+(?:outstanding|owed|drawn))?(?:\s+(?:on|of|under)\s+(?:the|our|this|its)\s+(?:[\w-]+\s+){0,4}?(?:line|credit|facility))?\s*(?:of|is|stands\s+at|sits\s+at|was|currently\s+at|at|=|:)?\s*(?:currently\s+|now\s+|about\s+|approximately\s+|only\s+|just\s+)?$/i,
  /\bbalance\s+(?:currently\s+|already\s+)?(?:outstanding|drawn|owed)?\s*(?:on\s+(?:the|our|this|its)\s+(?:[\w-]+\s+){0,4}?(?:line|credit|facility)\s*)?(?:is|stands\s+at|sits\s+at|of|today\s+is|right\s+now\s+is)\s+(?:currently\s+|now\s+|already\s+|about\s+|approximately\s+)?$/i,
  /\b(?:we|the\s+club|club|it|oak\s+valley|the\s+association)\s+(?:currently\s+|already\s+|still\s+|now\s+)?(?:owes?|has\s+(?:already\s+)?(?:drawn|borrowed)|have\s+(?:already\s+)?(?:drawn|borrowed))\s*(?:about\s+|approximately\s+)?$/i,
  /\b(?:already|currently|previously)\s+(?:drawn|outstanding|borrowed|owed)\s*(?:of|is|:)?\s*$/i,
  // "the line already carries $75,000", "the line sits at $40,000", "the facility has $55,000 drawn" (amount then "drawn": OUTSTANDING_AFTER).
  /\b(?:line|facility|credit|balance)\s+(?:already\s+|currently\s+|now\s+|still\s+)?(?:carries|carrying|holds|shows|has\s+(?:used|drawn|borrowed)|sits\s+at|stands\s+at|is\s+at|is\s+carrying|runs\s+at|has\s+a\s+balance\s+of|has\s+used)\s*(?:about\s+|approximately\s+)?$/i,
  /\b(?:used|utilized|drawn\s+down|in\s+use)\s+(?:on\s+the\s+line\s+)?(?:is|of|:)?\s*$/i,
];
const OUTSTANDING_AFTER: RegExp[] = [
  /^\s*(?:is|are|was|has\s+been|have\s+been|remains?)?\s*(?:already|currently|now|presently|still|previously)?\s*(?:outstanding|drawn|owed|borrowed|used|utilized|in\s+use)\b/i,
  /^\s*(?:has|have)\s+(?:already\s+|previously\s+)?been\s+(?:drawn|borrowed|advanced|used)\b/i,
  /^\s*(?:existing|current|outstanding)\s+balance\b/i,
  /^\s*(?:(?:is|are|has\s+been)\s+(?:already\s+|currently\s+)?|(?:already|currently)\s+)(?:on|against)\s+(?:the|our|this|its)\s+(?:[\w-]+\s+){0,4}?(?:line|credit|facility)\b/i,
];

const NOT_LOAN_BALANCE = /\b(?:reserves?|fund|cash|bank|checking|savings|account|deposit)s?['’]?\s+(?:balance|holds?|has|stands)\b[^$]{0,25}$|\bbalance\s+(?:in|of)\s+(?:the\s+)?(?:\w+\s+)?(?:reserves?|fund|bank|account)\b[^$]{0,25}$/i;

/** A sentence that can talk about a balance at all: about a loan, a line, a draw or what is owed. */
export const BALANCE_CONTEXT = /\b(?:balances?|outstanding|ow(?:e|es|ed|ing)|drawn|draws?|lines?\s+of\s+credit|credit\s+(?:line|facility)|operating\s+line|the\s+line|facility|loans?|debt|borrow\w*|carries)\b/i;

/** Whether an amount is a balance (already outstanding, or after the draw), from its own clause. */
export function balanceRole(before: string, after: string): BalanceRole | null {
  // The reserve's balance, a fund's or a bank account's is not a balance on a loan or line.
  if (NOT_LOAN_BALANCE.test(before)) return null;
  if (AFTER_BEFORE.some((r) => r.test(before)) || AFTER_AFTER.some((r) => r.test(after))) return 'after';
  if (OUTSTANDING_BEFORE.some((r) => r.test(before)) || OUTSTANDING_AFTER.some((r) => r.test(after))) return 'outstanding';
  return null;
}

const PER_UNIT = /\b(per|each|every|apiece|monthly|a month|per month|annually|a year|per year|dues|installments?)\b/i;
const MEMBER_UNIT_AFTER = /^\s*(?:(?:per|from\s+each|from\s+every|on\s+each|on\s+every|to\s+each|to\s+every|for\s+each|for\s+every|each|a|an)[\s-]+(?:regular\s+|equity\s+|associate\s+|member\s+)?(?:member|membership|household|family|account)\b|-\s*(?:member|membership|household|family)\b)/i;
const PERIOD_AFTER = /^\s*(?:(?:per|a|an|each|every)\s+(month|year|quarter|week)|(monthly|annually|yearly|quarterly|weekly))\b/i;

/** Dollar amounts in the wording (any form text.ts reads), each marked as a total, a per-unit amount, or a balance (judged within its own clause). */
export function moneyInText(text: string): Money[] {
  const out: Money[] = [];
  for (const s of sentences(text)) {
    const ms = figures(s).filter((f) => f.type === 'money');
    ms.forEach((m, i) => {
      const start = m.start, end = m.end;
      const cents = m.value;
      if (!Number.isFinite(cents) || cents <= 0) return;
      // The clause around this amount, bounded by the neighbouring amounts.
      const prevEnd = i > 0 ? ms[i - 1].end : 0;
      const nextStart = i < ms.length - 1 ? ms[i + 1].start : s.length;
      const before = s.slice(Math.max(prevEnd, start - 80), start);
      const after = s.slice(end, Math.min(nextStart, end + 80));
      const role = BALANCE_CONTEXT.test(s) ? balanceRole(before, after) : null;
      const memberUnit = MEMBER_UNIT_AFTER.test(after) || /\b(?:each|every|per)[\s-]+(?:regular\s+|equity\s+)?(?:member|membership|household|family)\b[^$]{0,12}$/i.test(before);
      const component = role ? null
        : PERIOD_AFTER.test(after) || /\bmonthly\s+(?:payments?|installments?)\s+of\s*$/i.test(before) ? 'period'
        : /^\s*(?:each|apiece)\b/i.test(after) || /\beach\s+(?:at|for|of)?\s*$/i.test(before) ? 'each'
        : /^\s*(?:(?:non-?refundable|refundable|initial|upfront|up-front)\s+)?(?:deposit|down\s*payment|retainer|advance\s+payment)\b/i.test(after) || /\b(?:deposit|down\s*payment|retainer)\s+(?:of\s+)?$/i.test(before) ? 'deposit'
        : /\binstallments?\s+of\s*$/i.test(before) || /^\s*(?:per\s+)?installments?\b/i.test(after) ? 'installment'
        : /\bphase\s+(?:1|one|i)\b[^$]{0,30}$/i.test(before) ? 'phase' : null;
      out.push({ cents, raw: m.raw, perUnit: !role && (PER_UNIT.test(before) || PER_UNIT.test(after)), role, sentence: s, memberUnit, component, start, end });
    });
  }
  return out;
}

/* ---------------- the total a motion commits the club to ---------------- */

export type Commitment = {
  /** The largest total the wording implies: the contract total, monthly × term, each × count, the sum of phases. */
  total: number | null;
  /** How that total was reached, when it isn't simply stated: "$1,500 per month for 24 months". */
  how: string | null;
  /** Payments that are part of the total: a deposit, one month, one of several "each", a phase. */
  components: number[];
  /** One project split into pieces ("three contracts of $7,000 each", "the first of six identical contracts"). */
  split: string | null;
  /** A split whose total the wording doesn't give ("phases 2 and 3 will follow"). */
  unknownSplit: string | null;
  /** A recurring payment with no term ("$1,500 per month"): its total is open-ended. */
  recurring: string | null;
  /**
   * A part of the cost with no stated maximum ("plus reimbursement of materials", "time and materials",
   * "as needed", "$95 an hour", "cost-plus", "plus any overages", change orders): the most the club could
   * owe is unknown, so no spending limit can be tested on it. As written.
   */
  openEnded: string | null;
  /** The cap the wording puts on that open part ("materials not to exceed $2,000"), in cents. */
  openCap: number | null;
  /**
   * Round 8: why the total isn't capped, in plain words, when the open part is carved out of a cap
   * ("The $7,500 cap excludes permit fees, so the total commitment isn’t capped. …"). Null otherwise.
   */
  openNote: string | null;
  /**
   * Round 8: the price before renewals or extensions ("$6,000 for the initial twelve months"), when the motion
   * has any; `total` is then the maximum UNAVOIDABLE obligation: the initial price plus every renewal the club
   * can't cancel. An optional renewal (a new decision, a club right to cancel) is not committed here.
   */
  initial?: number | null;
  renewals?: Renewal[];
};

/** A renewal or extension of the agreement. mandatory: the club can't cancel it; false: it can (or a new decision is needed); null: the motion doesn't say. */
export type Renewal = { phrase: string; cents: number | null; mandatory: boolean | null; count: number; why: string };

/* ---- Round 8: renewals and extensions, the unavoidable part of a commitment ---- */
/** A clause that renews or extends the agreement for another term (not the motion's own "Renew the insurance for $18,000"). */
const RENEW_CLAUSE = /\b(?:auto(?:matic(?:ally)?)?[- ]?renew\w*|evergreen|renew(?:s|ed|al)?\s+(?:(?:automatically|itself|each\s+year|annually)\s+)?(?:for|at|on)\s+(?:an?\s+|another|additional|further|second|the\s+same)|renewal\s+(?:term|period|year|option|options)|(?:automatically\s+)?(?:extends?|extended|continues?|continued|rolls?\s+over)\s+(?:for\s+)?(?:an?\s+|another|additional|further|second)|(?:another|additional|further|second)\s+(?:\w+[\s-]+){0,2}(?:term|year|month)s?\s+(?:renewal|extension)|(?:a|the)\s+(?:second|another|additional|further|follow[- ]on)\s+(?:season|year|term|session|period|contract\s+year)\b(?=[^.;]{0,60}\b(?:mandatory|required|compulsory|obligatory|binding|must|optional|may|option|at\s+the\s+club['’]s|half|same|price|\$)))/i;
/** The club can't get out of the renewal. */
const RENEW_MANDATORY = /\bwaiv\w*\s+(?:its|the|any|their|our)\s+(?:right|option)\s+to\s+(?:cancel|terminate)|\bno\s+(?:right|option)\s+(?:for\s+the\s+club\s+)?to\s+(?:cancel|terminate)|\b(?:may|can|could|shall|will)\s+not\s+(?:cancel|terminate)|\bcannot\s+(?:cancel|terminate)|\bnon-?cancel+able\b|\bnon-?terminable\b|\bnot\s+(?:cancel+able|terminable)\b|\bwithout\s+(?:a|any)\s+(?:club\s+)?(?:right|option)\s+to\s+(?:cancel|terminate)|\bmust\s+(?:renew|pay\s+for\s+the\s+renewal)\b|\b(?:binding|guaranteed|firm|committed)\s+(?:renewal|term|commitment)\b|\b(?:is|are)\s+(?:also\s+)?(?:mandatory|required|compulsory|obligatory|binding)\b|\bthe\s+club\s+must\s+(?:take|buy|pay\s+for|purchase)\b/i;
/** The renewal is the club's choice: a new decision, an option, a right to cancel. */
const RENEW_OPTIONAL = /\b(?:may|can)\s+(?:renew|extend)\b|\boption\s+to\s+(?:renew|extend)\b|\brenewal\s+options?\b|\bat\s+the\s+club['’]s\s+(?:option|discretion|election)\b|\brequires?\s+(?:a\s+)?(?:new|separate|further)\s+(?:decision|approval|vote|board\s+(?:action|vote))\b|\b(?:club|either\s+party|we)\s+(?:may|can)\s+(?:cancel|terminate|decline|opt\s+out)\b|\bunless\s+(?:the\s+club|either\s+party|we)\s+(?:cancels?|terminates?|gives?\s+notice|opts?\s+out)\b|\bcancel\w*\s+(?:at\s+any\s+time|without\s+penalty)\b|\b(?:retains?|keeps?|has|with)\s+(?:the\s+|a\s+)?right\s+to\s+(?:cancel|terminate)\b/i;
const COUNT_WORD: Record<string, number> = { one: 1, a: 1, an: 1, another: 1, two: 2, three: 3, four: 4, five: 5 };

function renewalsIn(ss: string[], all: Money[]): { renewals: Renewal[]; money: Set<Money> } {
  const renewals: Renewal[] = [];
  const money = new Set<Money>();
  ss.forEach((s, i) => {
    const m = RENEW_CLAUSE.exec(s);
    if (!m) return;
    // Only a renewal of an agreement: a contract word here or before, or "It renews…" right after one.
    if (!SPEND_STRICT.test(s) && !ss.slice(0, i).some((x) => SPEND_STRICT.test(x) || SPEND_CTX.test(x))) return;
    const next = ss[i + 1] ?? '';
    const ctx = `${s} ${/^\s*(?:the\s+club|it|this|that|either|neither)\b/i.test(next) ? next : ''}`;
    const mandatory = RENEW_MANDATORY.test(ctx) ? true : RENEW_OPTIONAL.test(ctx) ? false : null;
    const own = all.filter((x) => x.sentence === s && x.start != null && x.start >= m.index);
    for (const x of own) money.add(x);
    const cnt = /\b(one|two|three|four|five|\d)\s+(?:more|additional|further|successive)\b/i.exec(s)?.[1]?.toLowerCase();
    const count = cnt ? COUNT_WORD[cnt] ?? Number(cnt) : 1;
    // Round 10: "at half price" / "half the price" is half the initial price (sentinel -2).
    const cents = own.length ? own[0].cents : /\b(?:same\s+(?:terms|price|rate|amount)|on\s+the\s+same\s+terms)\b/i.test(s) ? -1 : /\bhalf\s+(?:the\s+)?(?:price|rate|fee|cost)\b|\b(?:50|fifty)\s*(?:%|percent)\s+(?:of\s+the\s+)?(?:price|rate|fee|cost|initial)/i.test(s) ? -2 : null;
    const why = mandatory === true ? (RENEW_MANDATORY.exec(ctx)?.[0] ?? 'the club can’t cancel it') : mandatory === false ? (RENEW_OPTIONAL.exec(ctx)?.[0] ?? 'the club may cancel it') : 'the motion doesn’t say whether the club can cancel it';
    renewals.push({ phrase: s.replace(/[.!?;]+$/, '').trim(), cents, mandatory, count, why });
  });
  return { renewals, money };
}

/** Wording that leaves part of a commitment uncapped. */
const OPEN_PARTS: RegExp[] = [
  /\b(?:plus|together\s+with|in\s+addition\s+to|excluding|exclusive\s+of|not\s+including)\s+(?:the\s+)?(?:full\s+)?(?:reimburs\w*\s+(?:of|for)\s+)?(?:any\s+|all\s+)?(?:actual\s+)?(?:costs?\s+of\s+)?(?:materials?|expenses?|parts|supplies|travel|mileage|out[- ]of[- ]pocket(?:\s+(?:costs?|expenses?))?|disbursements?|reimbursables?|overages?|cost\s+overruns?|change\s+orders?|additional\s+(?:work|costs?|hours?|fees?)|extras?|incidentals?)(?:\s+(?:and|&)\s+(?:accommodation|lodging|hotels?|meals|per\s+diems?|expenses?))?\b/i,
  /\breimburs\w*\s+(?:of\s+|for\s+)?(?:all\s+|any\s+)?(?:the\s+)?(?:actual\s+)?(?:materials?|expenses?|costs?|parts|supplies|travel)\b/i,
  /\btime[\s-]+(?:and|&)[\s-]+materials?\b|\bT\s?&\s?M\b/i,
  /\bcost[\s-]+plus\b/i,
  /\b(?:on\s+an?\s+)?as[\s-]+(?:needed|required)(?:\s+basis)?\b/i,
  /\bplus\s+(?:any\s+)?(?:overages?|overruns?)\b/i,
  /\bchange\s+orders?\b/i,
  /\$\s?[\d,]+(?:\.\d+)?\s*(?:per|an|a|each|\/)\s*(?:hour|hr)\b|\bhourly\s+(?:rate|basis|fee)\b|\bbilled\s+hourly\b/i,
  /\b(?:at\s+cost|whatever\s+it\s+costs|open[- ]ended|uncapped|without\s+(?:a\s+)?(?:cap|limit|ceiling))\b/i,
];
/** The clause says the part is included or excluded from the deal entirely: "materials included", "no change orders". */
const CLOSED_BEFORE = /\b(?:no|not|without|including|includes|included|inclusive\s+of|covers?|covering|all[- ]inclusive)\s+(?:\w+\s+){0,2}$/i;
const CLOSED_AFTER = /^\s*(?:are\s+|is\s+)?(?:included|includ\w*\s+in|covered|at\s+no\s+(?:additional\s+|extra\s+)?(?:cost|charge))\b|^\s*(?:will\s+|shall\s+|must\s+|would\s+)?(?:require|need|go\s+to|come\s+back\s+to|be\s+(?:brought|submitted)\s+to)\b/i;
/** OPEN_PARTS indexes whose cap is added to the stated price ("plus materials not to exceed $1,000"); the others' cap is the total. */
const ADDITIVE = new Set([0, 1, 5, 6]);
/** Club spending, not a fee members pay ("$20 an hour for court lighting" sets a price; "hire an electrician at $95 an hour" commits). */
const SPEND_CTX = /\b(?:contract\w*|agreement|hire|hiring|engag\w*|retain\w*|purchas\w*|repair\w*|vendor|contractor|consultant|proposal|quote|bid|award\w*|approve|authoriz\w*|replace\w*|install\w*|services?|work)\b/i;
const MEMBER_PRICE = /\b(?:fees?|rates?|prices?|charges?)\b[^.;]{0,60}\b(?:members?|guests?|players?|households?)\b|\b(?:members?|guests?|players?)\b[^.;]{0,40}\b(?:pay|be\s+charged)\b/i;
const CAP_BEFORE = /\b(?:not\s+to\s+exceed|(?:will|shall|would|must|does|do|may)\s+not\s+exceed|not\s+exceeding|NTE|capped\s+at|(?:a\s+|with\s+a\s+)?cap\s+of|up\s+to|(?:a\s+)?maximum\s+of|max(?:imum)?\.?|no\s+more\s+than|limited\s+to|(?:a\s+)?ceiling\s+of|at\s+most|not\s+more\s+than)\s*(?:a\s+total\s+of\s+|an\s+additional\s+|a\s+further\s+)?$/i;
/** A cap named after its amount: "$6,000 total cap", "$9,000 not-to-exceed", "$6,000 maximum". */
const CAP_AFTER = /^\s*(?:(?:total|overall|all[- ]in|inclusive|aggregate|combined|hard)\s+){0,2}(?:cap|ceiling|maximum|max|limit|not[- ]to[- ]exceed(?:\s+(?:amount|price|figure|total))?)\b/i;
const CAP_TOTAL = /\b(?:total|in\s+all|all[- ]in|overall|altogether|in\s+aggregate|inclusive|combined|grand\s+total)\b/i;

/**
 * A part of the cost outside the stated price. `carve`: carved out of the price or cap by its wording
 * ("excluding permit fees", "plus applicable taxes", "disposal billed separately"), so no cap stated
 * before it covers it. `figure`: its own amount, written in the clause ("plus $500 for permits",
 * "excluding permit fees of up to $400"). `rate`: a percentage of the price ("plus 8.25% sales tax").
 */
type OpenPart = { phrase: string; noun: string; i: number; at: number; end: number; additive: boolean; carve: boolean; figure: Money | null; rate: number | null };

/* ---- Round 8: carve-outs, structurally. Not one more phrase: any exclusion word, any noun after it. ---- */
/** Words that carve something out of a price or cap, whatever follows ("excluding permit fees", "except disposal"). */
const CARVE_STRONG = /\b(?:excluding|excludes|excluded|exclusive\s+of|excl\.|not\s+including|(?:which\s+|that\s+)?(?:does|do|will|would|shall)\s+not\s+(?:include|cover)|(?:doesn['’]t|don['’]t|won['’]t)\s+(?:include|cover)|except(?:ing)?(?:\s+for)?|other\s+than|apart\s+from|aside\s+from|over\s+and\s+above|on\s+top\s+of|outside\s+of)\s+/gi;
/** Words that add something to a price, counted only before a cost ("plus applicable permits", "plus $500 for permits"). */
const CARVE_WEAK = /(?:\bplus|\+|\bin\s+addition\s+to|\btogether\s+with|\bwith\s+the\s+club\s+(?:paying|covering|responsible\s+for)|\b(?:the\s+)?club\s+(?:to\s+)?(?:pays?|paying|covers?|will\s+(?:pay|cover)|is\s+responsible\s+for)|\bbefore|\bpre-)\s*/gi;
/** Said after the thing: "disposal billed separately", "permits are extra", "taxes not included". */
const CARVE_AFTER = /\s+(?:(?:are|is|will\s+be|would\s+be|shall\s+be|to\s+be|being|get|gets)\s+)?(?:(?:billed|invoiced|charged|paid|payable|quoted|priced|reimbursed|handled|covered)\s+separately|extra|(?:an?\s+)?additional(?:\s+(?:cost|charge|fee))?(?=\s*(?:[,.;:)]|$))|excluded|not\s+included|not\s+covered|outside\s+(?:the|this|of\s+the)\s+(?:cap|limit|contract|price|total|amount|quote|bid)|(?:at|for)\s+(?:an?\s+)?(?:additional|extra)\s+(?:cost|charge|fee)s?)\b/gi;
/** What an extra costs: a fee, a tax, a permit, disposal… (a bare "plus line painting" is scope, not a cost). */
const COST_WORD = /^(?:fees?|costs?|charges?|tax(?:es)?|permits?|permitting|expenses?|disposal|dumping|haul\w*|freight|shipping|delivery|installation|install|labou?r|materials?|equipment|rentals?|surcharges?|insurance|bonds?|bonding|contingenc(?:y|ies)|overhead|mark-?ups?|mobilization|demobilization|inspections?|engineering|design|testing|utilit(?:y|ies)|tips?|gratuit(?:y|ies)|allowances?|extras?|incidentals?|reimbursables?|overages?|overruns?|travel|mileage|parts|supplies|disbursements?|royalt(?:y|ies)|licen[cs]es?|licensing|hookups?|connection|removal|cleanup|clean-up|restoration|repairs?|change|orders?|work|hours?|services?|consumables|chemicals|premiums?|commissions?)$/i;
/** Modifiers that make the following noun a charge ("plus applicable ...", "plus any related ..."). */
const COST_MOD = /^(?:applicable|any|all|related|associated|required|additional|necessary|actual|other|ancillary|third-party|third|incidental|government(?:al)?|city|county|state|local|sales|use)$/i;
/** Things a scope can leave out that the club doesn't pay for: days, people, places. */
const NOT_PAYABLE = /^(?:weekends?|weekdays?|holidays?|days?|dates?|nights?|mornings?|evenings?|afternoons?|months?|weeks?|years?|seasons?|mondays?|tuesdays?|wednesdays?|thursdays?|fridays?|saturdays?|sundays?|members?|juniors?|guests?|children|kids|staff|employees?|directors?|courts?|rooms?|areas?|lockers?|pool|clubhouse|building|lot|field|gym|those|them|it|this|that)$/i;
const NP_STOP = /^(?:up|not|no|of|to|for|from|with|which|that|who|will|would|shall|should|must|may|are|is|was|were|be|been|by|at|on|in|into|under|over|per|as|if|unless|until|when|estimated|approximately|about|capped|limited|billed|invoiced|charged|paid|payable|quoted|priced|handled|covered|separately|extra|excluded|included|the|a|an|but|so|than|then|its|their|this)$/i;
const NP_LEAD = /^(?:the|a|an|any|all|its|their|our|such|said)$/i;

/** The noun phrase starting at `rest`: "permit fees", "applicable taxes and permits". */
function nounAfter(rest: string): { np: string; len: number } | null {
  const tok = /\s*([A-Za-z][\w'’-]*|&)/y;
  const words: string[] = [];
  let len = 0, pos = 0;
  for (let k = 0; k < 8; k++) {
    tok.lastIndex = pos;
    const m = tok.exec(rest);
    if (!m) break;
    const w = m[1];
    const isJoin = /^(?:and|or|&)$/i.test(w);
    if (isJoin) {
      const peek = tok.exec(rest);
      if (!words.length || !peek || NP_STOP.test(peek[1]) || /^(?:and|or|&)$/i.test(peek[1])) break;
      words.push(w, peek[1]); pos = tok.lastIndex; len = pos;
      continue;
    }
    if (NP_STOP.test(w) && !(NP_LEAD.test(w) && !words.length)) break;
    words.push(w); pos = tok.lastIndex; len = pos;
  }
  const np = words.join(' ').replace(/^(?:(?:the|a|an|its|their|our|such|said)\s+)+/i, '').trim();
  return np ? { np, len } : null;
}
/** The noun phrase ending at `pos`: "… $7,500; permit fees| billed separately" → "permit fees". */
function nounEndingAt(s: string, pos: number): string | null {
  let head = s.slice(0, pos);
  const cut = Math.max(head.lastIndexOf(','), head.lastIndexOf(';'), head.lastIndexOf(':'), head.lastIndexOf('('), head.lastIndexOf('.'));
  if (cut >= 0) head = head.slice(cut + 1);
  const ws = head.trim().split(/\s+/).filter(Boolean);
  const out: string[] = [];
  for (let k = ws.length - 1; k >= 0 && out.length < 4; k--) {
    const w = ws[k].replace(/[^\w'’&-]/g, '');
    if (!w || /^\$|\d/.test(ws[k]) || (NP_STOP.test(w) && !/^(?:and|or|&)$/i.test(w)) || /^(?:with|plus)$/i.test(w)) break;
    out.unshift(w);
  }
  while (out.length && /^(?:and|or|&)$/i.test(out[0])) out.shift();
  return out.length ? out.join(' ') : null;
}
const costly = (np: string) => np.split(/\s+/).some((w) => COST_WORD.test(w) || COST_MOD.test(w));
/** Spending context strict enough for the generic detector: a contract, a hire, a purchase, or a figure. */
const SPEND_STRICT = /\b(?:contract\w*|agreement|hire|hiring|engag\w*|retain\w*|purchas\w*|vendor|contractor|consultant|proposal|quote|bid|award\w*|not\s+to\s+exceed|NTE|cap(?:ped)?|price|invoice)\b/i;
/** Its own amount, right after the thing carved out: "permit fees of $400", "permits, not to exceed $500". Estimates are not a maximum. */
const OWN_FIGURE = /^\s*(?:,\s*)?(?:(?:of|totall?ing|at|in\s+the\s+amount\s+of|not\s+to\s+exceed|capped\s+at|up\s+to|no\s+more\s+than|limited\s+to|(?:with\s+a\s+)?(?:cap|maximum|ceiling)\s+of|max(?:imum)?\.?)\s+){1,2}(?:up\s+to\s+)?$/i;

/** "…, which require board approval": the part comes back to the board, so it isn't committed here. */
const WHICH_CLOSED = /^\s*,?\s*(?:which|that|and\s+(?:any|all|these|those))\s+(?:will\s+|shall\s+|must\s+|would\s+|each\s+)?(?:require|need|go\s+to|come\s+back\s+to|be\s+(?:brought|submitted)\s+to)\b/i;
/** Skip a figure written before the noun: "excluding $400 in permit fees", "plus 8.25% sales tax". */
function skipLead(s: string, after: number, all: Money[]): { pos: number; fig: Money | null } {
  const lead = /^(?:an?\s+)?(?:additional\s+|further\s+)?(?:up\s+to\s+|not\s+to\s+exceed\s+)?/i.exec(s.slice(after))![0];
  const fig = all.find((x) => x.sentence === s && x.start === after + lead.length) ?? null;
  if (fig) {
    const tail = /^\s*(?:for|in|of|to\s+cover)\s+/i.exec(s.slice(fig.end!));
    return { pos: tail ? fig.end! + tail[0].length : fig.end!, fig };
  }
  const pct = /^(\d+(?:\.\d+)?)\s*(?:%|percent)\s+/i.exec(s.slice(after));
  return { pos: after + (pct?.[0].length ?? 0), fig: null };
}
const headOf = (np: string) => np.split(/\s+/).filter((w) => !/^(?:and|or|&)$/i.test(w)).pop() ?? '';
/** Something the club would pay for: a cost word anywhere, or (after a pure exclusion word) any head that isn't a day, a person or a place. */
const payableNp = (np: string, anyNoun: boolean) => costly(np) || (anyNoun && !NOT_PAYABLE.test(headOf(np)));
/** Exclusion words: whatever is excluded from a price is outside it. */
const EXCL_WORD = /^(?:excluding|excludes|excluded|exclusive|excl|not|which|that|does|do|will|would|shall|doesn|don|won)/i;

function carveParts(ss: string[], all: Money[]): OpenPart[] {
  const out: OpenPart[] = [];
  const spendy = (s: string) => !MEMBER_PRICE.test(s) && !/\bbudget\b/i.test(s) && (SPEND_STRICT.test(s) || (all.some((m) => m.sentence === s) && SPEND_CTX.test(s)));
  ss.forEach((s, i) => {
    if (MEMBER_PRICE.test(s) || /\bbudget\b/i.test(s)) return;
    // A sentence of its own after the contract ("Disposal is extra.") counts when what it carves out is a cost.
    const own = spendy(s);
    if (!own && !ss.slice(0, i).some(spendy)) return;
    const push = (at: number, end: number, noun: string, figIn: Money | null) => {
      if (!own && !costly(noun)) return;
      if (out.some((p) => p.i === i && at < p.end && end > p.at)) return;
      const rest = s.slice(end);
      // "excluding change orders, which require board approval": that part isn't the GM's to commit.
      if (CLOSED_AFTER.test(rest) || WHICH_CLOSED.test(rest)) return;
      // Its own figure, in the clause or right after it ("permit fees of up to $400"). An estimate is not a maximum.
      let figure = figIn && !/\b(?:estimated|approximately|about|roughly|around)\s*(?:at\s+)?$/i.test(s.slice(Math.max(0, figIn.start! - 25), figIn.start!)) ? figIn : null;
      if (!figure) {
        const near = all.find((m) => m.sentence === s && m.start != null && m.start >= end && m.start <= end + 40 && OWN_FIGURE.test(s.slice(end, m.start)));
        if (near) { figure = near; end = near.end ?? end; }
      }
      const pct = figure ? null : figures(s.slice(at, end)).find((f) => f.type === 'pct');
      out.push({ phrase: s.slice(at, end).trim().replace(/[,;:]$/, ''), noun, i, at, end, additive: true, carve: true, figure, rate: pct ? pct.value : null });
    };
    for (const m of Array.from(s.matchAll(CARVE_STRONG))) {
      const at = m.index ?? 0;
      if (CLOSED_BEFORE.test(s.slice(Math.max(0, at - 30), at))) continue;
      const { pos, fig } = skipLead(s, at + m[0].length, all);
      const np = nounAfter(s.slice(pos));
      if (!np || !payableNp(np.np, EXCL_WORD.test(m[0].trim()))) continue;
      push(at, pos + np.len, np.np, fig);
    }
    for (const m of Array.from(s.matchAll(CARVE_WEAK))) {
      const at = m.index ?? 0;
      const word = m[0].trim().toLowerCase();
      if (CLOSED_BEFORE.test(s.slice(Math.max(0, at - 30), at))) continue;
      const { pos, fig } = skipLead(s, at + m[0].length, all);
      const np = nounAfter(s.slice(pos));
      if (fig) {
        // "plus $500 for permits": added to the price, with its own figure.
        if (word === 'before' || word === 'pre-') continue;
        push(at, np && pos > fig.end! ? pos + np.len : fig.end!, np && pos > fig.end! ? np.np : 'an additional amount', fig);
        continue;
      }
      if (!np) continue;
      if ((word === 'before' || word === 'pre-') && !/\btax/i.test(np.np)) continue;
      if (!costly(np.np)) continue;
      push(at, pos + np.len, np.np, null);
    }
    for (const m of Array.from(s.matchAll(CARVE_AFTER))) {
      const at = m.index ?? 0;
      // "permits of $500 billed separately", "permits (estimated at $500) billed separately": the figure sits between.
      const fig = [...all].reverse().find((x) => x.sentence === s && x.end != null && x.end <= at && /^[\s),]*$/.test(s.slice(x.end, at))) ?? null;
      let nounEnd = at;
      if (fig) {
        const lead = /(?:[,(]\s*)?(?:(?:estimated|quoted|expected|projected|budgeted)\s+)?(?:(?:at|of|about|approximately|around|roughly|up\s+to|not\s+to\s+exceed)\s+)*$/i.exec(s.slice(0, fig.start!))!;
        nounEnd = fig.start! - lead[0].length;
      }
      const np = nounEndingAt(s, nounEnd);
      if (!np || !payableNp(np, true)) continue;
      const start = s.lastIndexOf(np.split(' ')[0], nounEnd);
      push(start >= 0 ? start : at, at + m[0].length, np, fig && nounEnd < fig.start! ? fig : null);
    }
  });
  return out.sort((a, b) => a.i - b.i || a.at - b.at);
}

function openParts(ss: string[], all: Money[]): OpenPart[] {
  const out: OpenPart[] = [];
  for (let i = 0; i < ss.length; i++) {
    const s = ss[i];
    if (!SPEND_CTX.test(s) || MEMBER_PRICE.test(s)) continue;
    for (const [k, re] of OPEN_PARTS.entries()) {
      const m = re.exec(s);
      if (!m) continue;
      const at = m.index;
      if (CLOSED_BEFORE.test(s.slice(Math.max(0, at - 30), at)) || CLOSED_AFTER.test(s.slice(at + m[0].length)) || WHICH_CLOSED.test(s.slice(at + m[0].length))) continue;
      // Carve-out words ("excluding change orders") carve the part out of any cap stated before it.
      const carve = /^(?:excluding|exclusive|not\s+including|plus|in\s+addition|together)/i.test(m[0].trim());
      out.push({ phrase: m[0].trim(), noun: m[0].trim().replace(/^(?:plus|together\s+with|in\s+addition\s+to|excluding|exclusive\s+of|not\s+including)\s+/i, ''), i, at, end: at + m[0].length, additive: ADDITIVE.has(k), carve, figure: null, rate: null });
      break;
    }
  }
  for (const c of carveParts(ss, all)) {
    if (out.some((p) => p.i === c.i && c.at < p.end && c.end > p.at)) continue;
    out.push(c);
  }
  return out.sort((a, b) => a.i - b.i || a.at - b.at);
}

const SPLIT_REST = /\b(?:phases?\s+(?:2|two|ii)\b[^.;]*|remaining\s+phases?|later\s+phases?|further\s+phases?|subsequent\s+(?:phases?|contracts?)|(?:the\s+)?rest\s+(?:of\s+the\s+(?:work|project))?\s+will\s+follow|will\s+follow\s+(?:next|later|in)\b|second\s+phase)/i;
const FIRST_OF_N = /\b(?:first|one)\s+of\s+(\d+|two|three|four|five|six|seven|eight|nine|ten|twelve)\s+(?:\w+\s+){0,3}?(?:contracts?|phases?|purchases?|orders?|installments?|projects?|invoices?)\b/i;
const WORDNUM: Record<string, number> = { two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12 };
const toN = (x: string) => WORDNUM[x.toLowerCase()] ?? Number(x);

export function commitment(text: string): Commitment {
  const all = moneyInText(text).filter((m) => !m.role && !m.memberUnit);
  const out: Commitment = { total: null, how: null, components: [], split: null, unknownSplit: null, recurring: null, openEnded: null, openCap: null, openNote: null };
  const totals: { cents: number; how: string | null }[] = [];
  const ss = sentences(text);
  // Each uncapped part, and the cap on it if the wording gives one: its own figure, or a cap after it (same
  // sentence or later). A cap stated BEFORE a carve-out ("not to exceed $7,500, excluding permit fees")
  // doesn't cover it: what is carved out of a cap is outside it (round 8).
  const parts = openParts(ss, all);
  const used = new Set<Money>();
  // Renewals and extensions: their price is not a second "total"; it is added when the club can't cancel it.
  const ren = renewalsIn(ss, all);
  for (const x of Array.from(ren.money)) used.add(x);
  type Resolved = { part: OpenPart; cap: Money | null; capIsTotal: boolean; capBefore: Money | null };
  const resolved: Resolved[] = [];
  parts.forEach((part, k) => {
    const next = parts[k + 1];
    let cap: Money | null = part.figure;
    let capIsTotal = false;
    let capBefore: Money | null = null;
    if (!cap && part.rate == null) {
      for (const m of all) {
        if (used.has(m) || m.start == null) continue;
        const i = ss.indexOf(m.sentence);
        if (i < part.i) continue;
        if (next && (i > next.i || (i === next.i && m.start >= next.at))) continue;
        const sameBefore = i === part.i && m.start < part.at;
        const capAfter = CAP_AFTER.test(m.sentence.slice(m.end ?? m.start, (m.end ?? m.start) + 30));
        if (!CAP_BEFORE.test(m.sentence.slice(Math.max(0, m.start - 40), m.start)) && !capAfter) continue;
        if (part.carve && sameBefore) { capBefore ??= m; continue; }
        cap = m;
        // A cap before the open part ("up to $6,000 for repairs as needed"), a cap called a total, or a cap on
        // an hourly / time-and-materials engagement caps everything; a cap on an add-on is added to the price.
        // A carve-out is covered only by a total stated in a later sentence ("the all-in total won't exceed $8,000").
        const totalWords = CAP_TOTAL.test(m.sentence.slice(Math.max(0, m.start - 40), (m.end ?? m.start) + 25));
        capIsTotal = part.carve ? i > part.i && totalWords : !part.additive || sameBefore || totalWords;
        break;
      }
    }
    if (!capBefore && part.carve) {
      // The cap the carve-out sits on, for the message ("The $7,500 cap excludes permit fees").
      capBefore = all.find((m) => m.sentence === ss[part.i] && m.start != null && m.start < part.at && (CAP_BEFORE.test(m.sentence.slice(Math.max(0, m.start - 40), m.start)) || CAP_AFTER.test(m.sentence.slice(m.end ?? m.start, (m.end ?? m.start) + 30)))) ?? null;
    }
    if (cap) used.add(cap);
    resolved.push({ part, cap, capIsTotal, capBefore });
  });
  const open = resolved.find((r) => !r.cap && r.part.rate == null) ?? null;
  if (resolved.length) {
    const first = open ?? resolved[0];
    out.openEnded = first.part.phrase;
    out.openCap = open ? null : resolved.reduce((a, r) => a + (r.cap?.cents ?? 0), 0);
    if (open?.part.carve) {
      const what = open.part.noun;
      out.openNote = open.capBefore
        ? `The ${fmtUsd(open.capBefore.cents)} cap excludes ${what}, so the total commitment isn’t capped. Add the excluded amount or a total not-to-exceed.`
        : `The motion leaves ${what} outside the stated price with no figure, so the total commitment isn’t capped. Add the excluded amount or a total not-to-exceed.`;
    }
  }
  for (const s of ss) {
    const ms = all.filter((m) => m.sentence === s && !used.has(m));
    if (!ms.length) { if (SPLIT_REST.test(s) && all.some((m) => m.component === 'phase')) out.unknownSplit ??= s.replace(/[.!?;]+$/, ''); continue; }
    const figs = figures(s);
    const term = figs.find((f) => f.type === 'duration' && /\b(?:for|over|during|across|term\s+of)\s+(?:a\s+)?(?:the\s+next\s+)?$/i.test(s.slice(Math.max(0, f.start - 20), f.start)));
    const countFig = figs.find((f) => f.type === 'count' && /^(?:contracts?|phases?|purchases?|orders?|installments?|payments?|invoices?|courts?)$/i.test(f.unit ?? ''));
    for (const m of ms) {
      const after = s.slice(m.end!, m.end! + 30);
      if (m.component === 'period') {
        const per = PERIOD_AFTER.exec(after);
        const unit = (per?.[1] ?? per?.[2] ?? 'month').toLowerCase();
        const months = /quarter/.test(unit) ? 3 : /year|annual/.test(unit) ? 12 : /week/.test(unit) ? 12 / 52 : 1;
        if (term) totals.push({ cents: Math.round(m.cents * (term.value / months)), how: `${m.raw} per ${unit.replace(/ly$/, '').replace(/^annual$/, 'year')} for ${term.raw.replace(/^(?:for|over)\s+/i, '')}` });
        else if (!ms.some((o) => !o.component && !o.perUnit && o.cents > m.cents)) out.recurring ??= `${m.raw} ${per?.[0]?.trim() ?? 'per month'}`;
        out.components.push(m.cents);
      } else if (m.component === 'each') {
        // "contracts up to $25,000 each" sets a limit per contract: nothing is spent or split.
        if (/\b(?:up\s+to|not\s+(?:to\s+)?exceed(?:ing)?|no\s+more\s+than|at\s+most|maximum\s+of|limit\s+of|under|below)\s*$/i.test(s.slice(Math.max(0, m.start! - 25), m.start!))) continue;
        const n = countFig?.value ?? null;
        if (n && n > 1) { totals.push({ cents: m.cents * n, how: `${n} × ${m.raw}` }); out.split ??= `${countFig!.raw} of ${m.raw} each`; }
        else out.unknownSplit ??= `${m.raw} each`;
        out.components.push(m.cents);
      } else if (m.component === 'deposit' || m.component === 'installment') {
        out.components.push(m.cents);
        if (m.component === 'installment' && countFig && /installments?|payments?/i.test(countFig.unit ?? '')) totals.push({ cents: m.cents * countFig.value, how: `${countFig.value} installments of ${m.raw}` });
      } else if (m.component === 'phase') {
        out.components.push(m.cents);
        if (SPLIT_REST.test(s) || SPLIT_REST.test(text)) out.unknownSplit ??= s.replace(/[.!?;]+$/, '');
        else totals.push({ cents: m.cents, how: null });
      } else {
        totals.push({ cents: m.cents, how: null });
      }
      const first = FIRST_OF_N.exec(s);
      if (first && !m.component) {
        const n = toN(first[1]);
        if (n > 1 && /\bidentical|same|equal|similar\b/i.test(s)) { totals.push({ cents: m.cents * n, how: `${n} identical contracts of ${m.raw}` }); out.components.push(m.cents); }
        out.split ??= first[0];
        if (!/\bidentical|same|equal|similar\b/i.test(s)) out.unknownSplit ??= first[0];
      }
    }
  }
  if (totals.length) {
    const best = totals.reduce((a, b) => (b.cents > a.cents ? b : a));
    out.total = best.cents; out.how = best.how;
  }
  // The price, then each capped part: a total cap replaces it, an add-on's cap or figure is added, a rate is applied.
  const stated = out.total ?? 0;
  let total = out.total;
  const how: string[] = [];
  for (const r of resolved) {
    if (!r.cap) continue;
    if (r.capIsTotal) { if (r.cap.cents >= (total ?? 0)) { total = r.cap.cents; how.splice(0, how.length, `capped at ${r.cap.raw}`); } }
    else { total = (total ?? 0) + r.cap.cents; how.push(`${r.part.phrase}${r.part.figure ? '' : ` capped at ${r.cap.raw}`}`); }
  }
  for (const r of resolved) {
    if (r.cap || r.part.rate == null || total == null) continue;
    total = Math.round(total * (1 + r.part.rate / 100));
    how.push(r.part.phrase);
  }
  if (how.length) { out.total = total; out.how = how[0].startsWith('capped at') && how.length === 1 ? how[0] : `${fmtUsd(stated)} ${how.map((h) => (h.startsWith('capped at') ? h : `plus ${h.replace(/^plus\s+/i, '')}`)).join(', ')}`; }
  // The maximum unavoidable obligation: the initial price plus every renewal the club can't cancel. A renewal
  // whose cancellation right the motion doesn't state leaves the most the club could owe unknown.
  if (ren.renewals.length) {
    out.renewals = ren.renewals;
    out.initial = out.total;
    let sum = out.total ?? 0;
    const parts2: string[] = [];
    for (const r of ren.renewals) {
      const each = r.cents === -1 ? out.initial : r.cents === -2 ? (out.initial != null ? Math.round(out.initial / 2) : null) : r.cents;
      if (r.cents === -1 || r.cents === -2) r.cents = each ?? null;
      if (r.mandatory === true && each != null) { sum += each * r.count; parts2.push(`${r.count > 1 ? `${r.count} × ` : ''}${fmtUsd(each)} renewal the club can’t cancel`); }
      else if (r.mandatory === true || r.mandatory === null) {
        out.openEnded ??= r.phrase;
        if (out.openCap == null || r.mandatory === null) out.openCap = null;
        out.openNote ??= r.mandatory === null
          ? `The agreement renews (“${r.phrase}”), and the motion doesn’t say whether the club can cancel the renewal. If it can’t, the renewal is part of what the club owes. Say whether the club can cancel it, or give the total commitment.`
          : `The agreement renews for a term the club can’t cancel (“${r.phrase}”), and the motion doesn’t give its price, so the total commitment isn’t known. Give the renewal price or the total.`;
      }
    }
    if (parts2.length && out.initial != null) { out.total = sum; out.how = `${fmtUsd(out.initial)} initial term + ${parts2.join(' + ')}`; }
  }
  return out;
}

/* ---------------- fields against the wording ---------------- */

/**
 * Where the wording's numbers and the form's fields disagree. The dues field must equal a dues change the
 * wording states (each change, or a year's total); the amount field must equal the motion's total or one
 * payment of it. A field equal to a per-membership share of a larger total is a disagreement, not a match.
 */
export function numberConflicts(x: { text: string; title?: string | null; dues_pct?: number | null; amount_cents?: number | null; ai?: { dues_pct?: number | null; amount_cents?: number | null } | null }): Discrepancy[] {
  const out: Discrepancy[] = [];
  const dues = duesAnalysis(x.text, { title: x.title ?? null });
  for (const msg of dues.internal) out.push({ key: 'dues_internal', kind: 'numbers', message: `${msg} Correct the wording before determining who can approve this motion.` });
  const said = Array.from(new Set(dues.changes.filter((c) => !c.prior).map((c) => fmtPct(c.pct))));
  if (x.dues_pct != null && Number.isFinite(x.dues_pct) && dues.changes.length && !dues.fieldMatches.some((p) => samePct(p, x.dues_pct!))) {
    out.push({ key: 'dues_pct', kind: 'numbers', message: `The motion says ${joinOr(said)}. The dues field says ${fmtPct(x.dues_pct)}. Correct one before determining who can approve this motion.` });
  } else if (x.dues_pct != null && Number.isFinite(x.dues_pct) && dues.associatePct != null && dues.changes.some((c) => c.cls !== 'associate')) {
    // Round 10: two classes change and the one dues field holds a figure that is only the Associate change. The field
    // and the text disagree about the class the §3.3 limit applies to: a dispute, never silently the Regular figure.
    const regFigs = dues.changes.filter((c) => c.cls !== 'associate' && !c.prior).map((c) => c.pct);
    const regMatch = regFigs.some((p) => samePct(p, x.dues_pct!)) || (dues.regularPct != null && samePct(dues.regularPct, x.dues_pct));
    if (!regMatch) out.push({ key: 'dues_pct', kind: 'numbers', message: `The dues field says ${fmtPct(x.dues_pct)}, which is the Associate Membership change. The motion changes Regular Membership dues by ${dues.regularPct != null ? fmtPct(dues.regularPct) : 'a different figure'}, and each class has its own timeline. One field can’t stand for both classes: clear the field or correct it so it gives the Regular change before determining who can approve this motion.` });
  }
  // Balances on a loan or line ("$10,001 is already outstanding") are not the motion's amount: the borrowing
  // check reconciles them (borrowing.ts). A field that equals a balance doesn't agree with the motion's figure.
  const all = moneyInText(x.text);
  const money = all.filter((m) => !m.role);
  const totals = money.filter((m) => !m.perUnit);
  if (x.amount_cents != null && Number.isFinite(x.amount_cents)) {
    const a = x.amount_cents;
    const c = commitment(x.text);
    const shareOnly = money.some((m) => m.memberUnit && m.cents === a) && c.total != null && c.total !== a && !money.some((m) => !m.memberUnit && m.cents === a);
    if (shareOnly) {
      out.push({ key: 'amount', kind: 'numbers', message: `The amount field says ${fmtUsd(a)}, which the motion gives as a per-membership figure. The motion’s total is ${fmtUsd(c.total!)}. Correct one before determining who can approve this motion.` });
    } else if (totals.length && !money.some((m) => m.cents === a) && c.total !== a) {
      const said$ = Array.from(new Set(totals.map((m) => fmtUsd(m.cents))));
      out.push({ key: 'amount', kind: 'numbers', message: `The motion says ${joinOr(said$)}. The amount field says ${fmtUsd(a)}. Correct one before determining who can approve this motion.` });
    }
  }
  // "Classify with AI" is a third reader of the same wording. Where the wording states the figure, the wording
  // is compared directly (above). Where it doesn't in a form the parser reads, the classifier's figure is
  // compared with the field instead, so the two never quietly differ.
  const ai = x.ai ?? null;
  if (ai?.dues_pct != null && Number.isFinite(ai.dues_pct) && !dues.changes.length && x.dues_pct != null && Number.isFinite(x.dues_pct) && Math.abs(ai.dues_pct - x.dues_pct) > 1e-9) {
    out.push({ key: 'ai_dues_pct', kind: 'numbers', message: `Classify with AI read a ${fmtPct(ai.dues_pct)} dues change in the motion. The dues field says ${fmtPct(x.dues_pct)}. Correct one before determining who can approve this motion.` });
  }
  if (ai?.amount_cents != null && Number.isFinite(ai.amount_cents) && !all.length && x.amount_cents != null && Number.isFinite(x.amount_cents) && ai.amount_cents !== x.amount_cents) {
    out.push({ key: 'ai_amount', kind: 'numbers', message: `Classify with AI read ${fmtUsd(ai.amount_cents)} in the motion. The amount field says ${fmtUsd(x.amount_cents)}. Correct one before determining who can approve this motion.` });
  }
  return out;
}

/* ---------------- fail closed: what nothing could place ---------------- */

/** A written quantity right before a unit word: digits, number words, fractions, decimals, or a vague amount. */
const QUANTITY = /\d|[½¼¾]|\b(?:zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|million|billion|half|quarter|third|point|several|few|couple|dozen|many|some|single|double|triple|extra)\b/i;
/** A percentage of a loan ("at 6% interest", "a 0% payment plan"), placed by the borrowing check. */
const FINANCE_PCT = /\b(?:interest|apr|financ\w*|payment\s+plan|loan|rate\s+of\s+interest|per\s+annum)\b/i;

/**
 * Figures and phrases in the wording no check could place. Each keeps "Authority clear" off and is
 * named back exactly, so the proposer can correct the wording or a person can review it:
 *  - a percentage that isn't a dues change, a loan's interest, or a figure set aside on purpose;
 *  - a dues change in dollars with no base to turn into a percent;
 *  - a split of one project whose total the wording doesn't give;
 *  - a number written in words, or a "dollars"/"percent" the parser couldn't read.
 * Money that sets a price, a fee or a limit, or that the board spends, is placed: the board decides it.
 */
export function unplacedFigures(text: string): Discrepancy[] {
  const out: Discrepancy[] = [];
  const dues = duesAnalysis(text);
  const seen = new Set<string>();
  const add = (key: string, phrase: string, why: string) => {
    if (seen.has(phrase)) return;
    seen.add(phrase);
    out.push({ key, kind: 'unplaced', phrase, message: `Needs review: the motion says “${phrase}”, and ${why} Correct the wording or have the secretary review it before relying on who decides.` });
  };
  splitSentences(text).forEach((s, si) => {
    const figs = figures(s);
    for (const f of figs) {
      if (f.type !== 'pct' || dues.used.has(`${si}:${f.start}`)) continue;
      if (FINANCE_PCT.test(s)) continue;
      // A percent change to a price the board sets ("raise the lesson rate 5%", "a 3% wage increase"), in a
      // sentence that charges no member: placed, the board decides it. Anything near members is not.
      const noun = nounBefore(s, f.start) ?? /^\s*(?:\w+\s+){0,2}?(fees?|rates?|prices?|salar(?:y|ies)|wages?|budget|contract)\b/i.exec(s.slice(f.end))?.[1]?.toLowerCase() ?? null;
      if (noun && /^(?:fees?|rates?|prices?|salar(?:y|ies)|wages?|budget|contracts?|costs?|fines?|limits?)$/.test(noun) && !/\b(?:members?|memberships?|households?|families|accounts?)\b/i.test(s)) continue;
      add('unplaced_pct', f.raw, 'ClubMode couldn’t tell what this percentage changes, so it can’t confirm who decides.');
    }
    // Words the parser should have read as a figure but didn't.
    for (const m of Array.from(s.matchAll(/\b(dollars?|percent|per\s+cent)\b/gi))) {
      const at = m.index ?? 0;
      if (figs.some((f) => at >= f.start && at < f.end + 1)) continue;
      const lead = /([\w,.$-]+(?:\s+[\w,.$-]+){0,3})\s*$/.exec(s.slice(0, at))?.[1] ?? '';
      // Only where a quantity is written next to the unit ("five-ish percent", "several thousand dollars"):
      // a title like "Dues in dollars" or "stated in percent" names a unit, not a figure.
      const near = /([\w,.$½¼¾-]+(?:\s+[\w,.$½¼¾-]+)?)\s*$/.exec(s.slice(0, at))?.[1] ?? '';
      if (!QUANTITY.test(near)) continue;
      add('unplaced_words', `${lead} ${m[0]}`.trim(), 'ClubMode couldn’t read the figure.');
    }
  });
  for (const u of dues.unconvertible) add('unplaced_dues', u, 'ClubMode can’t turn a dues change in dollars into a percent without the current dues, so it can’t test the limit on dues increases. Give the change in percent, or from and to amounts.');
  const c = commitment(text);
  if (c.unknownSplit) add('unplaced_split', c.unknownSplit, 'this splits one project into parts whose total the motion doesn’t give, so the spending limits can’t be tested on the whole.');
  if (c.openEnded && c.openCap == null) {
    if (c.openNote && !seen.has(c.openEnded)) { seen.add(c.openEnded); out.push({ key: 'open_commitment', kind: 'unplaced', phrase: c.openEnded, message: `Needs review: ${c.openNote}` }); }
    else add('open_commitment', c.openEnded, 'part of the cost has no cap, so the most the club could owe is unknown and no spending limit can be tested on it. Add a “not to exceed” figure for it.');
  }
  return out;
}

/** The figures "Classify with AI" read, in cents and percent, as stored with the wording they were read from. */
export type AiNumbers = { amount_cents?: number | null; dues_pct?: number | null; outstanding_cents?: number | null; after_cents?: number | null };
export function cleanAiNumbers(raw: unknown): AiNumbers | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, any>;
  const num = (v: any) => { if (v === '' || v == null) return null; const n = Number(v); return Number.isFinite(n) && n >= 0 ? n : null; };
  const out: AiNumbers = {};
  for (const k of ['amount_cents', 'outstanding_cents', 'after_cents'] as const) { const n = num(r[k]); if (n != null) out[k] = Math.round(n); }
  const d = num(r.dues_pct); if (d != null) out.dues_pct = d;
  return Object.keys(out).length ? out : null;
}
/** From the classifier's reply (dollars) to stored figures (cents). */
export const aiNumbersFromSuggest = (r: { amount_dollars?: number | null; dues_pct?: number | null; outstanding_dollars?: number | null; after_dollars?: number | null }): AiNumbers | null => cleanAiNumbers({
  amount_cents: r.amount_dollars == null ? null : Math.round(Number(r.amount_dollars) * 100),
  dues_pct: r.dues_pct,
  outstanding_cents: r.outstanding_dollars == null ? null : Math.round(Number(r.outstanding_dollars) * 100),
  after_cents: r.after_dollars == null ? null : Math.round(Number(r.after_dollars) * 100),
});

/* ---------------- proposals: what the parser can read, offered for one-click confirmation ---------------- */

/**
 * Where the parser stops short of placing a figure but can still read a definite interpretation, it proposes
 * it instead of a dead-end "Needs review": "Four pool lane reels at $2,000 each" → 4 × $2,000 = $8,000;
 * "$2,500 at fiscal-year start, $2,575 in January and $2,650 in July" → starting $2,500, final $2,650, 6%.
 * A proposal is never applied on its own: until a person confirms it (recorded, with who and when, for the
 * exact wording) the figures it covers stay unplaced and authority stays "Needs review". Once confirmed, it
 * feeds the same tests as any other figure (the delegated limit, the dues cap).
 */
export type FigureProposal = {
  /** Stable for this wording: the kind and the phrase it reads. */
  key: string;
  kind: 'each_total' | 'dues_series';
  /** The wording it reads, as written. */
  phrase: string;
  /** The unplaced phrases (unplacedFigures) it resolves once confirmed. */
  covers: string[];
  /** "Total: 4 × $2,000 = $8,000. Confirm." */
  message: string;
  total_cents?: number;
  count?: number;
  each_cents?: number;
  start_cents?: number;
  final_cents?: number;
  dues_pct?: number;
  /** dues_series: every dated level, the opening first and the proposed final level last. */
  timeline?: DuesStep[];
};

/** Marks the first figure of a dues series as the level the year starts from. */
const START_MARK = /\b(?:start\w*|beginning|begin\w*|current(?:ly)?|now|today|existing|base|was|were|opening|from)\b/i;

export function figureProposals(text: string): FigureProposal[] {
  const out: FigureProposal[] = [];
  const c = commitment(text);
  // "N <things> at $X each": the count the commitment reader couldn't attach (it only knows contracts, phases, courts…).
  if (c.unknownSplit && /\beach$/i.test(c.unknownSplit)) {
    for (const s of splitSentences(text)) {
      const each = figures(s).find((f) => f.type === 'money' && /^\s*(?:each|apiece)\b/i.test(s.slice(f.end)) && `${f.raw} each` === c.unknownSplit);
      if (!each) continue;
      const figs = figures(s);
      const inFig = (pos: number) => figs.some((f) => pos >= f.start && pos < f.end);
      const counts = [
        ...numberWordRuns(s).filter((r) => !inFig(r.start)).map((r) => ({ value: r.value, start: r.start, end: r.end, raw: r.raw })),
        ...Array.from(s.matchAll(/(?<![\w$.,])(\d{1,4})(?![\w.,%])/g)).filter((m) => !inFig(m.index!) && !/^(?:19|20)\d\d$/.test(m[1])).map((m) => ({ value: Number(m[1]), start: m.index!, end: m.index! + m[1].length, raw: m[1] })),
      ].filter((r) => r.end <= each.start && Number.isInteger(r.value) && r.value > 1 && r.value <= 1000)
        // A noun follows the count ("four pool lane reels"), not a unit or a date.
        .filter((r) => /^\s+[a-z]/i.test(s.slice(r.end)) && !/^\s*(?:percent|per\s+cent|dollars?|years?|months?|weeks?|days?|hours?|times?)\b/i.test(s.slice(r.end)));
      const n = counts.sort((a, b) => b.end - a.end)[0];
      if (!n) break;
      const phrase = s.slice(n.start, each.end + (/^\s*(?:each|apiece)\b/i.exec(s.slice(each.end))?.[0].length ?? 0)).trim();
      const total = n.value * each.value;
      out.push({ key: `each_total:${phrase}`, kind: 'each_total', phrase, covers: [c.unknownSplit], message: `Total: ${n.value} × ${fmtUsd(each.value)} = ${fmtUsd(total)}. Confirm.`, total_cents: total, count: n.value, each_cents: each.value });
      break;
    }
  }
  // A dues history in dollars (round 8): the FULL dated timeline, from the fiscal-year opening through the
  // proposed final amount, wherever in the wording each level is stated. Offered only when it is complete:
  // an opening level and the proposed final level. A history with no proposed amount is never offered.
  const tl = duesTimeline(text);
  if (tl?.complete && tl.pct != null) {
    out.push({ key: `dues_series:${tl.phrase}`, kind: 'dues_series', phrase: tl.phrase, covers: tl.covers, message: `${duesTimelineText(tl)} Confirm these figures.`, start_cents: tl.opening!.cents, final_cents: tl.final!.cents, dues_pct: tl.pct, timeline: tl.steps });
  }
  return out;
}

/* ---------------- dues timelines (round 8) ---------------- */

/** One dated dues level: the fiscal-year opening, each later change, the proposed one. */
export type DuesStep = { label: string; cents: number; raw: string; opening: boolean; proposed: boolean; pctFromOpening: number | null };
export type DuesTimeline = {
  steps: DuesStep[];
  opening: DuesStep | null;
  final: DuesStep | null;
  /** An opening level and a proposed final level, in one fiscal year. */
  complete: boolean;
  /** Why it isn't complete, in plain words. */
  missing: string | null;
  fy: number | null;
  /** Cumulative change from the fiscal-year opening to the proposed final level. */
  pct: number | null;
  cls: DuesClass;
  phrase: string;
  covers: string[];
  /** Round 9: levels stated for another membership class (Associate), kept out of the Regular timeline and reported separately. */
  otherClass: string[];
};
/** A sentence that proposes a level: "Set them at $2,650 effective July 1", "Raise them to $3,240", "will be $2,650". */
const PROPOSE_LEVEL = /^\s*(?:(?:that|resolved|the\s+board)\s+)?(?:set|raise|increase|change|adjust|make|establish|fix|move|bring)\b|\b(?:will|shall|would)\s+(?:be|become|rise\s+to|increase\s+to|go\s+(?:up\s+)?to)\b|\bto\s+be\s+(?:set|raised|increased)\b|\bpropos\w*\b/i;
/** A level already in effect: "were $2,500", "increased to $2,575 in January". */
const PAST_LEVEL = /\b(?:were|was|had\s+been|increased|rose|went\s+up|changed|adjusted|raised)\b/i;
const MONTH_RE = /\b(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.?(?:\s+\d{1,2}(?:st|nd|rd|th)?)?(?:,?\s+(?:19|20)\d\d)?\b/i;

function stepLabel(s: string, f: Figure, opening: boolean): string {
  const after = s.slice(f.end, f.end + 60);
  const before = s.slice(Math.max(0, f.start - 60), f.start);
  const start = /\b(?:at\s+the\s+)?(?:start|beginning|opening)\s+of\s+(?:the\s+)?(?:fiscal(?:\s+year)?\s+)?(?:(?:19|20)\d\d\s*)?(?:fiscal\s+year|year)?\s*(?:(?:19|20)\d\d)?|\bfiscal[- ]year\s+start\b/i.exec(after.split(/\$/)[0]) ?? (opening ? /\b(?:at\s+the\s+)?(?:start|beginning|opening)\s+of\s+(?:the\s+)?(?:fiscal(?:\s+year)?\s+)?(?:(?:19|20)\d\d)?/i.exec(before) : null);
  if (start) return start[0].replace(/^at\s+the\s+/i, '').replace(/\s+$/, '');
  const mon = MONTH_RE.exec(after.split(/[;]|\band\s+\$/i)[0]) ?? (opening ? null : MONTH_RE.exec(before));
  if (mon && (mon[0].toLowerCase() !== 'may' || /\d/.test(mon[0]))) return mon[0].replace(/[.,]$/, '');
  return opening ? 'opening' : 'date not stated';
}

/**
 * Every dues level in dollars, across sentences: a sentence about dues, then the sentences that carry it on
 * ("Set them at $2,650 effective July 1, 2027"). The level the year starts at, each later level in order,
 * and the proposed final level (a sentence that sets, raises or will be). The cumulative increase is the
 * proposed final level against the fiscal-year opening, not against the latest change.
 */
export function duesTimeline(text: string): DuesTimeline | null {
  const ss = splitSentences(text);
  const steps: (DuesStep & { year: number | null })[] = [];
  let inDues = false;
  let cls: DuesClass = 'all';
  const otherClass: string[] = [];
  for (const s of ss) {
    const dues = /\bdues\b/i.test(s);
    const carries = inDues && /\b(?:them|it|they|the\s+(?:rate|amount|level|dues))\b/i.test(s);
    if (!dues && !carries) { if (figures(s).some((f) => f.type === 'money')) inDues = false; continue; }
    if (dues && /\bassociate\b/i.test(s) && !/\b(?:regular|equity)\b/i.test(s)) { // the cap applies to Regular dues
      for (const f of figures(s)) if (f.type === 'money' && f.value > 0) otherClass.push(`${f.raw} (${stepLabel(s, f, START_MARK.test(`${s.slice(Math.max(0, f.start - 30), f.start)} ${s.slice(f.end, f.end + 30)}`))})`);
      inDues = false; continue;
    }
    if (dues) { inDues = true; if (/\b(?:regular|equity)\b/i.test(s)) cls = 'regular'; }
    const ms = figures(s).filter((f) => f.type === 'money');
    // A from → to pair or a percent already states the change: duesAnalysis reads it.
    if (figures(s).some((f) => f.type === 'pct') || /\bfrom\s+\$[\d,.]+\s+to\s+\$/i.test(s) || /\bup\s+from\s+\$/i.test(s)) return null;
    const proposeSentence = PROPOSE_LEVEL.test(s) && !(PAST_LEVEL.test(s) && !/^\s*(?:set|raise|increase|change|adjust|make|establish|fix)\b/i.test(s));
    // Round 9: a sentence naming both classes ("Set Regular dues at $2,600 and Associate dues at $1,080"): each
    // level belongs to the class named nearest before it, and only Regular levels join the Regular timeline.
    const both = /\bassociate\b/i.test(s) && /\b(?:regular|equity)\b/i.test(s);
    ms.forEach((f, k) => {
      if (f.value <= 0) return;
      if (both && /associate/i.test(Array.from(s.slice(0, f.start).matchAll(/\b(regular|equity|associate)\b/gi)).pop()?.[1] ?? '')) { otherClass.push(`${f.raw} (${stepLabel(s, f, false)})`); return; }
      const around = `${s.slice(Math.max(0, f.start - 30), f.start)} ${s.slice(f.end, f.end + 30)}`;
      const opening = steps.length === 0 && START_MARK.test(around);
      const local = s.slice(k > 0 ? ms[k - 1].end : 0, f.start);
      const proposed = proposeSentence && !/\b(?:were|was|increased|rose)\b[^$]*$/i.test(local);
      const label = stepLabel(s, f, opening);
      const year = Number(/\b((?:19|20)\d\d)\b/.exec(`${label} ${s.slice(f.end, f.end + 40)}`)?.[1] ?? NaN);
      steps.push({ label, cents: f.value, raw: f.raw, opening, proposed, pctFromOpening: null, year: Number.isFinite(year) ? year : null });
    });
  }
  if (steps.length < 2) return null;
  const opening = steps[0].opening ? steps[0] : null;
  // The proposed level: the last one a sentence proposes; with none marked, the last of a series stated together.
  const marked = [...steps].reverse().find((x) => x.proposed) ?? null;
  const anyProposal = PROPOSE_LEVEL.test(text);
  const final = marked ?? (!anyProposal && !PAST_LEVEL.test(text) ? steps[steps.length - 1] : null);
  if (final && !marked) final.proposed = true;
  for (const x of steps) x.pctFromOpening = opening && x !== opening ? pctChange(opening.cents, x.cents) : null;
  const years = Array.from(new Set(steps.map((x) => x.year).filter((y): y is number => y != null)));
  const fy = years.length ? Math.min(...years) : null;
  let missing: string | null = null;
  if (!opening) missing = 'the level dues started the fiscal year at';
  else if (!final) missing = 'the proposed dues amount';
  else if (years.length > 1) missing = 'one fiscal year for every level (the levels fall in different years)';
  const covers = steps.map((x) => x.raw);
  const phrase = steps.map((x) => `${x.raw} (${x.label})`).join(', ');
  return { steps: steps.map(({ year, ...x }) => x), opening, final, complete: !missing, missing, fy, pct: !missing && opening && final ? pctChange(opening.cents, final.cents) : null, cls, phrase, covers, otherClass };
}

/** "Dues timeline for fiscal 2027: $2,500 at the start of fiscal 2027; $2,575 from January (3% above the opening); $2,650 from July 1, 2027, proposed (6% above the opening). Cumulative increase this fiscal year: 6%." */
export function duesTimelineText(t: DuesTimeline): string {
  const parts = t.steps.map((x) => x.opening ? `${fmtUsd(x.cents)} at the ${x.label}` : `${fmtUsd(x.cents)} from ${x.label}${x.proposed ? ', proposed' : ''}${x.pctFromOpening != null ? ` (${fmtPct(x.pctFromOpening)} above the opening)` : ''}`);
  return `Dues timeline${t.fy ? ` for fiscal ${t.fy}` : ''}: ${parts.join('; ')}. Cumulative increase from the fiscal-year opening to the proposed amount: ${t.pct != null ? fmtPct(t.pct) : 'not known'}.`;
}

/** A recorded confirmation of a proposal: for the exact wording it was made on, by whom, when. */
export type FigureConfirmation = { basis: string; by?: string | null; by_id?: string | null; at?: string | null };
export function cleanFigureConfirmations(raw: unknown): Record<string, FigureConfirmation> | null {
  if (!raw || typeof raw !== 'object') return null;
  const out: Record<string, FigureConfirmation> = {};
  for (const [k, v] of Object.entries(raw as Record<string, any>)) {
    if (!/^(?:each_total|dues_series):/.test(k) || !v || typeof v !== 'object' || typeof v.basis !== 'string') continue;
    out[k.slice(0, 500)] = { basis: String(v.basis).slice(0, 6000), by: v.by ? String(v.by).slice(0, 200) : null, by_id: v.by_id ? String(v.by_id).slice(0, 80) : null, at: v.at ? String(v.at).slice(0, 40) : null };
  }
  return Object.keys(out).length ? out : null;
}

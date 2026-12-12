/**
 * ONE reader for a motion's sentences and figures, shared by every check that decides who can approve
 * it (elements.ts, numbers.ts, borrowing.ts, preflight.ts) and by Ask. Two jobs:
 *
 *  1. splitSentences: sentences and clauses, without breaking on abbreviations ("St. Mark’s", "Acme Inc.",
 *     "eff. Jan. 1", "J. Doe") or before a lowercase word or a digit.
 *  2. figures: every amount of money, percentage, duration and count in a sentence, whatever way it is
 *     written: "$121,200", "$121.2k", "$2 million", "7,900 dollars", "USD 121,200", "sixty thousand dollar",
 *     "Twenty thousand dollars", "six percent", "6pct", "66 months", "five years and one month", "five-year".
 *
 * Every figure has a span, so a check that uses a figure can say so, and the figures nothing used can be
 * reported back as "ClubMode couldn’t place this" (numbers.ts unplacedFigures). Pure: no database, no AI.
 */

/* ---------------- sentences ---------------- */

/** Words that end with a period without ending the sentence. */
const ABBREV = new Set([
  'st', 'inc', 'co', 'corp', 'ltd', 'llc', 'llp', 'no', 'nos', 'eff', 'approx', 'appx', 'est', 'dept', 'assn', 'assoc', 'bros',
  'mr', 'mrs', 'ms', 'dr', 'jr', 'sr', 'prof', 'rev', 'hon', 'gen', 'mt', 'ft', 'ave', 'blvd', 'rd', 'ln', 'hwy',
  'jan', 'feb', 'mar', 'apr', 'jun', 'jul', 'aug', 'sep', 'sept', 'oct', 'nov', 'dec',
  'vs', 'cf', 'viz', 'al', 'fig', 'sec', 'art', 'para', 'p', 'pp', 'vol', 'ed',
]);
/** Dotted abbreviations: "e.g.", "i.e.", "U.S.", "a.m.", "p.m.". */
const DOTTED = /(?:^|[\s(])(?:[A-Za-z]\.){2,}$/;

/**
 * Sentences (and semicolon clauses) of a text. A period ends a sentence only when it is followed by
 * whitespace and then something other than a lowercase letter or digit, and the word before it is not an
 * abbreviation or a single initial. "!", "?", ";" and line breaks always end one.
 */
export function splitSentences(text: string): string[] {
  const t = String(text ?? '');
  const out: string[] = [];
  let start = 0;
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (ch === '\n') { out.push(t.slice(start, i)); start = i + 1; continue; }
    if (ch !== '.' && ch !== '!' && ch !== '?' && ch !== ';') continue;
    // Closing quotes or brackets right after the mark belong to the sentence.
    let j = i + 1;
    while (j < t.length && /["”’')\]]/.test(t[j])) j++;
    if (j < t.length && !/\s/.test(t[j])) continue;
    if (ch === '.') {
      let k = j;
      while (k < t.length && /[ \t]/.test(t[k])) k++;
      const next = t[k] ?? '';
      if (/[a-z0-9$]/.test(next)) continue;
      const before = t.slice(start, i);
      const word = /([A-Za-z]+)$/.exec(before)?.[1] ?? '';
      if (word && ABBREV.has(word.toLowerCase())) continue;
      if (/(?:^|[\s(])[A-Z]$/.test(before)) continue; // an initial: "J. Doe"
      if (DOTTED.test(`${before}.`)) continue;
    }
    out.push(t.slice(start, j));
    start = j;
    i = j - 1;
  }
  out.push(t.slice(start));
  return out.map((s) => s.trim()).filter(Boolean);
}

/* ---------------- number words ---------------- */

const UNITS: Record<string, number> = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19,
};
const TENS: Record<string, number> = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
const SCALES: Record<string, number> = { hundred: 100, thousand: 1_000, million: 1_000_000, billion: 1_000_000_000 };
const NUM_WORD = new RegExp(`^(?:${[...Object.keys(UNITS), ...Object.keys(TENS), ...Object.keys(SCALES)].join('|')})$`, 'i');

/** "ninety-five thousand" → 95000; "one hundred thousand and one" → 100001; "a hundred" → 100. Null when not a number. */
export function wordsToNumber(phrase: string): number | null {
  const toks = phrase.toLowerCase().replace(/-/g, ' ').split(/\s+/).filter((w) => w && w !== 'and');
  if (!toks.length) return null;
  let total = 0, cur = 0, any = false;
  for (let i = 0; i < toks.length; i++) {
    const w = toks[i];
    if (w === 'a' && i === 0 && SCALES[toks[1] ?? '']) { cur = 1; continue; }
    if (w in UNITS) { cur += UNITS[w]; any = true; }
    else if (w in TENS) { cur += TENS[w]; any = true; }
    else if (w === 'hundred') { cur = (cur || 1) * 100; any = true; }
    else if (w in SCALES) { total += (cur || 1) * SCALES[w]; cur = 0; any = true; }
    else return null;
  }
  return any ? total + cur : null;
}

/** Runs of number words in a sentence, with their spans ("Twenty thousand", "five", "ninety-five thousand"). */
export function numberWordRuns(s0: string): { value: number; start: number; end: number; raw: string }[] {
  // "five-point-five" reads as "five point five" (same length, so every span still points into the original).
  const s = s0.replace(HYPHEN_POINT, (m) => m.replace(/-/g, ' '));
  const out: { value: number; start: number; end: number; raw: string }[] = [];
  const re = /[A-Za-z]+(?:-[A-Za-z]+)*/g;
  let run: { start: number; end: number; words: string[] } | null = null;
  const flush = () => {
    if (!run) return;
    // A trailing "and" or "a" is not part of the number.
    while (run.words.length && /^(?:and|a)$/i.test(run.words[run.words.length - 1])) run.words.pop();
    if (run.words.length) {
      const raw = s.slice(run.start, run.end);
      const trimmed = raw.replace(/(?:\s+(?:and|a))+$/i, '');
      const v = wordsToNumber(run.words.join(' '));
      if (v != null) out.push({ value: v, start: run.start, end: run.start + trimmed.length, raw: trimmed });
    }
    run = null;
  };
  for (const m of Array.from(s.matchAll(re))) {
    const w = m[0];
    const start = m.index ?? 0, end = start + w.length;
    const parts = w.split('-');
    const isNum = parts.every((p) => NUM_WORD.test(p));
    // "one-time", "one-year" (as a word, not a count), "first-of": hyphenated with a non-number word.
    const gap = run ? s.slice(run.end, start) : '';
    if (isNum && (!run || /^\s+$/.test(gap))) {
      if (!run) run = { start, end, words: [] };
      run.words.push(...parts); run.end = end;
      continue;
    }
    if (run && /^(?:and|a)$/i.test(w) && /^\s+$/.test(gap)) { run.words.push(w); run.end = end; continue; }
    flush();
    if (isNum) { run = { start, end, words: [...parts] }; }
  }
  flush();
  // Decimals and fractions in words: "five point five", "zero point nine", "two point five million",
  // "four and a half", "six and three quarters". A number followed by "point" is never read as the whole
  // number alone: if the digits after "point" can't be read, the run is dropped (so the unit next to it is
  // reported as unreadable, not misread as "five").
  const merged: typeof out = [];
  for (const r of out) {
    if (merged.length && r.start < merged[merged.length - 1].end) continue;
    // The digits after a lone "point" ("point five percent") are a decimal, read below.
    if (/\bpoint\s+$/i.test(s.slice(0, r.start))) continue;
    const after = s.slice(r.end);
    let m: RegExpExecArray | null;
    if ((m = POINT_AFTER.exec(after))) {
      const digits = m[1].trim().split(/\s+/).map((d) => (/^\d+$/.test(d) ? d : String(DIGIT_WORD[d.toLowerCase()]))).join('');
      const v = Number(`${Math.trunc(r.value)}.${digits}`) * (m[2] ? SCALES[m[2].toLowerCase()] : 1);
      const end = r.end + m[0].length;
      merged.push({ value: v, start: r.start, end, raw: s.slice(r.start, end) });
    } else if (/^\s+point\b/i.test(after)) {
      continue;
    } else if ((m = FRACTION_AFTER.exec(after))) {
      const end = r.end + m[0].length;
      merged.push({ value: r.value + fractionOf(m[0]), start: r.start, end, raw: s.slice(r.start, end) });
    } else merged.push(r);
  }
  // A fraction or decimal on its own: "half a percent", "a half percent", "one-half percent", "point five percent".
  for (const m of Array.from(s.matchAll(LONE_FRACTION))) {
    const start = m.index ?? 0, end = start + m[0].length;
    if (merged.some((o) => o.start < end && start < o.end)) continue;
    const v = m[1] ? Number(`0.${m[1].trim().split(/\s+/).map((d) => (/^\d+$/.test(d) ? d : String(DIGIT_WORD[d.toLowerCase()]))).join('')}`) : fractionOf(m[0]);
    merged.push({ value: v, start, end, raw: m[0] });
  }
  // "one" alone in "one-time" / "no one" is not a figure; keep it (callers decide by the unit that follows).
  return merged.sort((a, b) => a.start - b.start);
}

const HYPHEN_POINT = /\b(?:zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)-point(?:-(?:zero|oh|one|two|three|four|five|six|seven|eight|nine))+\b/gi;
const DIGIT_WORD: Record<string, number> = { zero: 0, oh: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9 };
const DIGIT_WORDS = String.raw`(?:zero|oh|one|two|three|four|five|six|seven|eight|nine|\d+)`;
const POINT_AFTER = new RegExp(String.raw`^\s+point((?:\s+${DIGIT_WORDS}\b)+)(?:\s+(thousand|million|billion)\b)?`, 'i');
const FRACTION_AFTER = /^\s+and\s+(?:(?:a|one)[\s-]+(?:half|quarter)|three[\s-]+quarters?|(?:one|a)[\s-]+third|two[\s-]+thirds?)\b/i;
const LONE_FRACTION = new RegExp(String.raw`(?<![\w-])(?:point((?:\s+${DIGIT_WORDS}\b)+)|(?:(?:a|one)[\s-]+)?half(?:\s+(?:a|of\s+(?:a|one)))?|(?:a|one)[\s-]+quarter(?:\s+of\s+(?:a|one))?|three[\s-]+quarters\s+of\s+(?:a|one))(?=\s*(?:percent\b|per\s+cent\b|%))`, 'gi');
function fractionOf(x: string): number {
  if (/three[\s-]+quarter/i.test(x)) return 0.75;
  if (/quarter/i.test(x)) return 0.25;
  if (/two[\s-]+thirds?/i.test(x)) return 2 / 3;
  if (/third/i.test(x)) return 1 / 3;
  return 0.5;
}

/* ---------------- figures ---------------- */

export type FigureType = 'money' | 'pct' | 'duration' | 'count';
export type Figure = {
  type: FigureType;
  /** money: cents. pct: percent. duration: months. count: the number. */
  value: number;
  /** count: the noun counted ("memberships"); duration: the unit as written. */
  unit?: string;
  raw: string;
  start: number;
  end: number;
  /** Written in words ("six percent", "twenty thousand dollars"). */
  words?: boolean;
};

const NUM = String.raw`\d[\d,]*(?:\.\d+)?|\.\d+`;
const SCALE = String.raw`(?:\s*(k|m|mm|bn|million|thousand|billion)\b)?`;
const scaleOf = (x: string | undefined) => {
  const s = (x ?? '').toLowerCase();
  return s === 'k' || s === 'thousand' ? 1_000 : s === 'm' || s === 'mm' || s === 'million' ? 1_000_000 : s === 'bn' || s === 'billion' ? 1_000_000_000 : 1;
};
const num = (x: string) => Number(x.replace(/,/g, ''));
const overlaps = (a: { start: number; end: number }, b: { start: number; end: number }) => a.start < b.end && b.start < a.end;

/** Every figure in one sentence, in order. Spans never overlap. */
export function figures(s: string): Figure[] {
  const out: Figure[] = [];
  const push = (f: Figure) => { if (!out.some((o) => overlaps(o, f))) out.push(f); };
  // Money with a symbol or a currency word.
  for (const m of Array.from(s.matchAll(new RegExp(String.raw`\$\s?(${NUM})${SCALE}`, 'gi')))) {
    push({ type: 'money', value: Math.round(num(m[1]) * scaleOf(m[2]) * 100), raw: m[0].trim(), start: m.index!, end: m.index! + m[0].length });
  }
  for (const m of Array.from(s.matchAll(new RegExp(String.raw`\bUSD\s?(${NUM})${SCALE}`, 'gi')))) {
    push({ type: 'money', value: Math.round(num(m[1]) * scaleOf(m[2]) * 100), raw: m[0].trim(), start: m.index!, end: m.index! + m[0].length });
  }
  for (const m of Array.from(s.matchAll(new RegExp(String.raw`(?<![\w$.])(${NUM})${SCALE}\s*(?:dollars?|USD|bucks)\b`, 'gi')))) {
    push({ type: 'money', value: Math.round(num(m[1]) * scaleOf(m[2]) * 100), raw: m[0].trim(), start: m.index!, end: m.index! + m[0].length });
  }
  // Percentages with a fraction: "5 1/2 percent", "5-1/2%", "5½%", "1/2 percent", "½%".
  for (const m of Array.from(s.matchAll(/(?<![\w.\/])(?:(\d+)(?:\s+|-))?(\d)\s*\/\s*(\d)\s*(?:%|percent\b|per\s+cent\b|pct\b)|(?<![\w.\/])(\d+)?\s*([½¼¾])\s*(?:%|percent\b|per\s+cent\b|pct\b)/gi))) {
    const frac = m[5] ? ({ '½': 0.5, '¼': 0.25, '¾': 0.75 } as Record<string, number>)[m[5]] : Number(m[2]) / Number(m[3]);
    if (!Number.isFinite(frac) || frac >= 1) continue;
    const whole = m[1] ?? m[4];
    push({ type: 'pct', value: (whole ? Number(whole) : 0) + frac, raw: m[0].trim(), start: m.index!, end: m.index! + m[0].length });
  }
  // Percentages: "6%", "6 percent", "6pct", "6 per cent".
  for (const m of Array.from(s.matchAll(new RegExp(String.raw`(?<![\w.])(${NUM})\s*(?:%|percent\b|per\s+cent\b|pct\b)`, 'gi')))) {
    push({ type: 'pct', value: num(m[1]), raw: m[0].trim(), start: m.index!, end: m.index! + m[0].length });
  }
  // A decimal fraction of the current rate: "by 0.06 of the current rate" (6%).
  for (const m of Array.from(s.matchAll(/(?<![\w.$])(0?\.\d+)\s+(?=of\s+(?:the\s+)?(?:current|existing|present|prior|\d{4})?\s*(?:annual\s+)?(?:rate|dues|amount|level))/gi))) {
    push({ type: 'pct', value: Number(m[1]) * 100, raw: m[0].trim(), start: m.index!, end: m.index! + m[1].length });
  }
  // Number words followed by a unit.
  for (const r of numberWordRuns(s)) {
    const after = s.slice(r.end);
    let m: RegExpExecArray | null;
    if ((m = /^\s*(?:dollars?|USD)\b/i.exec(after)) || (m = /^[\s-]*dollars?\b/i.exec(after))) {
      push({ type: 'money', value: r.value * 100, raw: s.slice(r.start, r.end + m[0].length), start: r.start, end: r.end + m[0].length, words: true });
    } else if ((m = /^\s*(?:percent\b|per\s+cent\b|%)/i.exec(after))) {
      push({ type: 'pct', value: r.value, raw: s.slice(r.start, r.end + m[0].length), start: r.start, end: r.end + m[0].length, words: true });
    } else if ((m = /^[\s-]*(years?|months?|weeks?|days?|hours?)\b/i.exec(after))) {
      push({ type: 'duration', value: toMonths(r.value, m[1]), unit: m[1].toLowerCase(), raw: s.slice(r.start, r.end + m[0].length), start: r.start, end: r.end + m[0].length, words: true });
    } else if (!/^-/.test(after) && (m = COUNT_AFTER.exec(after))) {
      push({ type: 'count', value: r.value, unit: m[1].toLowerCase(), raw: s.slice(r.start, r.end + m[0].length), start: r.start, end: r.end + m[0].length, words: true });
    }
  }
  // Durations in digits: "66 months", "10-year", "36-month".
  for (const m of Array.from(s.matchAll(/(?<![\w$.,])(\d+(?:\.\d+)?)[\s-]*(years?|yrs?|months?|mos?|weeks?|days?|hours?|hrs?)\b/gi))) {
    push({ type: 'duration', value: toMonths(Number(m[1]), m[2]), unit: m[2].toLowerCase(), raw: m[0].trim(), start: m.index!, end: m.index! + m[0].length });
  }
  // Durations in hyphenated words: "five-year", "ninety-nine-year", "twenty-four-month".
  for (const m of Array.from(s.matchAll(/\b([A-Za-z]+(?:-[A-Za-z]+)?)-(years?|months?|weeks?|days?)\b/g))) {
    const v = wordsToNumber(m[1]);
    if (v != null) push({ type: 'duration', value: toMonths(v, m[2]), unit: m[2].toLowerCase(), raw: m[0], start: m.index!, end: m.index! + m[0].length, words: true });
  }
  // Counts in digits: "360 Regular Memberships", "12 Regular Members", "three contracts" (words above). Not years.
  for (const m of Array.from(s.matchAll(new RegExp(String.raw`(?<![\w$.,])(\d[\d,]*)\s+${COUNT_NOUNS}`, 'gi')))) {
    if (/^(?:19|20)\d\d$/.test(m[1])) continue;
    push({ type: 'count', value: num(m[1]), unit: m[2].toLowerCase(), raw: m[0].trim(), start: m.index!, end: m.index! + m[0].length });
  }
  return out.sort((a, b) => a.start - b.start);
}

/** What a count counts: "N [adjective] memberships|members|directors|contracts|votes|terms…". */
const COUNT_NOUNS = String.raw`(?:(?:new|additional|more|current|existing|regular|associate|equity|[A-Z][\w’'-]+|identical|separate|equal|consecutive|full|monthly|annual|quarterly)\s+){0,3}(memberships?|members?|households?|families|directors?|contracts?|phases?|installments?|payments?|votes?|terms?|seats?|lots?|parcels?|courts?|acres?)\b`;
const COUNT_AFTER = new RegExp(String.raw`^\s+${COUNT_NOUNS}`, 'i');

export function toMonths(n: number, unit: string): number {
  const u = unit.toLowerCase();
  if (/^y/.test(u)) return n * 12;
  if (/^mo/.test(u)) return n;
  if (/^w/.test(u)) return n / 4.345;
  if (/^d/.test(u)) return n / 30.44;
  return n / 730; // hours
}

/** Figures of every sentence, keyed by sentence. */
export function sentenceFigures(text: string): { sentence: string; index: number; figures: Figure[] }[] {
  return splitSentences(text).map((sentence, index) => ({ sentence, index, figures: figures(sentence) }));
}

export const fmtMonths = (m: number) => (m % 12 === 0 ? `${m / 12} year${m === 12 ? '' : 's'}` : m > 12 ? `${Math.floor(m / 12)} years and ${Math.round(m % 12)} month${Math.round(m % 12) === 1 ? '' : 's'}` : `${Math.round(m)} months`);

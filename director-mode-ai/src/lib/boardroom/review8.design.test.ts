import { readFileSync } from 'fs';
import path from 'path';
import { describe, expect, test } from 'vitest';
import { contributionOrderText, knownPaymentMonths, monthlyProjection, planText, reservePlan, DUE_LABEL, type MonthTiming, type ReserveSettings, type YearRow } from './reserve';
import { fundingComparison } from './reserveView';
import { optionVerdicts } from './reserveTiming';
import { checkExcerpt, excerptSegments } from './excerpt';
import { withDollars, MONEY_NOTE } from './exportRecord';
import { dropVotesNote, votesNoteMaterial, VOTES_REDACTED } from './boundary';
import { setupProgress, SAMPLE_INVITES_NA } from './setupProgress';
import { minutesSummaryLine, minutesTopics, titleHasDate } from './minutesSummary';
import { budgetLabel, projectOf } from './assignmentText';
import { DEMO_MINUTES } from './demo/seed';

/**
 * Round 8 review, design and records items (sections 6–10). The authority engine items are in review8.test.ts.
 */

/* ---------- 1. Capital: one shared result for the table, the option card and Ask ---------- */
const $ = (d: number) => Math.round(d * 100);
const S: ReserveSettings = { reserve_cents: $(310000), committed_cents: $(40000), annual_contribution_cents: $(172800), floor_cents: $(150000), inflation_pct: 3.5, interest_pct: 2, member_units: 360 };
const SEED: [string, string, number, number, number, string][] = [
  ['Courts 1–8 acrylic resurfacing', 'tennis', 2018, 7, 121200, 'poor'],
  ['Court fencing & windscreens', 'tennis', 2010, 20, 95000, 'fair'],
  ['Court lighting (Courts 9–10)', 'tennis', 2004, 25, 80000, 'poor'],
  ['Pool plaster', 'aquatics', 2014, 15, 175000, 'fair'],
  ['Pool heater', 'aquatics', 2019, 12, 62000, 'good'],
  ['Pool pumps & filtration', 'aquatics', 2016, 15, 48000, 'fair'],
  ['Pool deck', 'aquatics', 2008, 25, 140000, 'fair'],
  ['Clubhouse roof', 'clubhouse', 2006, 25, 110000, 'fair'],
  ['Clubhouse HVAC', 'clubhouse', 2014, 15, 38000, 'fair'],
  ['Locker room renovation', 'clubhouse', 2008, 25, 260000, 'poor'],
  ['Parking lot reseal & stripe', 'grounds', 2022, 6, 28000, 'good'],
];
const components = SEED.map(([name, category, install_year, useful_life, cost, condition], i) => ({ id: `s${i}`, name, category, install_year, useful_life, remaining_life_override: null, cost_cents: $(cost), condition, cost_year: i === 0 ? 2027 : 2026, cost_source: i === 0 ? 'Fixed-price bid for March 2027 work (Briarwood Court Surfaces)' : 'Illustrative demo estimate' }));
const timing: MonthTiming = { assessmentMonth: 1, paymentMonths: Object.fromEntries(Object.entries(knownPaymentMonths(components)).map(([id, m]) => [id, { year: m.year, month: m.month }])) };

describe('capital: the option verdict is one shared result', () => {
  // The reviewer's case: a $400,000 quote paid March 2028. Option 2 passes both checks; 1 and 3 pass year ends only.
  const p = reservePlan(components, S, 2027, { quote: { cents: $(400000), componentId: 's0', pay: { year: 2028, month: 3 } }, timing });
  const rows = fundingComparison(p, (r: YearRow[]) => monthlyProjection(r, S, p.startCash, timing), { assessment: null, borrowing: null });
  const options = rows.filter((r) => r.id !== 'current');

  test('an option that passes both checks says exactly that, and nothing stale', () => {
    const within = options.filter((r) => r.status === 'within');
    expect(within.length).toBeGreaterThan(0);
    for (const r of within) {
      expect(r.verdict.startsWith('Passes both modeled checks. Reserves remain above the floor at all 30 annual closes and throughout the next 24 months of modeled cash flow. Monthly timing beyond December 2028 has not been tested.')).toBe(true);
      // The parking lot's payment month isn't on file (January assumed), and the verdict says so rather than hiding it.
      expect(r.verdict.endsWith(r.timingResolved ? 'has not been tested.' : 'Some project payment months are assumed: see question 4.')).toBe(true);
      expect(r.verdict).not.toMatch(/Year-end only|Intra-year timing is unresolved|only test year ends/);
    }
  });
  test('a year-end-only option names the dip, and the badge and verdict agree', () => {
    for (const r of options.filter((x) => x.status === 'year_end_only')) {
      expect(r.statusLabel).toBe('Year-end only');
      expect(r.verdict).toMatch(/^Passes the annual check only\. Reserves close at or above the floor at all 30 annual closes, but within the year cash falls to \$[\d,]+ in \w+ \d{4}, \$[\d,]+ below the floor/);
    }
  });
  test('Ask and the connector get the same sentences as the page', () => {
    const v = optionVerdicts(p, S, components as any);
    for (const r of options) expect(v[r.id]).toBe(r.verdict);
    const text = planText(p, v);
    for (const r of options) expect(text).toContain(`Result, as on the Capital & Reserves page: ${r.verdict}`);
    expect(text).not.toMatch(/Year-end only\./);
  });
  test('the page component no longer carries the stale wording', () => {
    const src = readFileSync(path.join(__dirname, '../../components/boardroom/CapitalClient.tsx'), 'utf8');
    expect(src).not.toMatch(/Intra-year timing is unresolved/);
    expect(src).not.toMatch(/only test year ends/);
    expect(src).not.toMatch(/<b>Year-end only/);
  });
  test('component status reads as one label', () => {
    expect(DUE_LABEL.past_life_poor).toBe('Past rated life · Poor condition');
  });
});

describe('payment order is spelled out', () => {
  test('March in the plan year: January and February before, March after', () => {
    expect(contributionOrderText(2027, { year: 2027, month: 3 })).toBe('January and February contributions arrive before the March payment. The March contribution arrives afterward.');
  });
  test('other months', () => {
    expect(contributionOrderText(2027, { year: 2027, month: 1 })).toBe('No contribution arrives before the January payment. The January contribution arrives afterward.');
    expect(contributionOrderText(2027, { year: 2027, month: 2 })).toBe('The January contribution arrives before the February payment. The February contribution arrives afterward.');
    expect(contributionOrderText(2027, { year: 2027, month: 6 })).toBe('January through May contributions arrive before the June payment. The June contribution arrives afterward.');
    expect(contributionOrderText(2027, { year: 2028, month: 3 })).toBe('Contributions from January 2027 through February 2028 arrive before the March 2028 payment. The March contribution arrives afterward.');
    expect(contributionOrderText(2027, { year: 2028, month: 1 })).toBe('Contributions from January 2027 through December 2027 arrive before the January 2028 payment. The January contribution arrives afterward.');
  });
});

/* ---------- 2. Decision excerpts: contiguous, or every gap marked ---------- */
describe('decision excerpts quote the minutes faithfully', () => {
  const seed = readFileSync(path.join(__dirname, 'demo/seed.ts'), 'utf8');
  const byDate = new Map(DEMO_MINUTES.map((m) => [m.date, m.body]));
  // Every source_excerpt in the seed, with the date of the minutes it cites (minId['…'], or the decided_on date).
  const found: { date: string; excerpt: string }[] = [];
  const re = /source_excerpt:\s*'((?:[^'\\]|\\.)*)'/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(seed))) {
    const before = seed.slice(Math.max(0, m.index - 1500), m.index);
    const dates = [...before.matchAll(/(?:minId\['|decided_on:\s*(?:d\()?')(\d{4}-\d{2}-\d{2})'/g)].map((x) => x[1]);
    found.push({ date: dates[dates.length - 1], excerpt: m[1].replace(/\\'/g, "'") });
  }

  test('the seed has decision excerpts to check', () => {
    expect(found.length).toBeGreaterThanOrEqual(6);
  });
  test('every excerpt is a contiguous passage of its minutes, or marks each gap with …', () => {
    for (const f of found) {
      const body = byDate.get(f.date);
      expect(body, `minutes for ${f.date}`).toBeTruthy();
      const c = checkExcerpt(f.excerpt, body!);
      expect(c.kind, `${f.date}: ${f.excerpt}`).not.toBe('mismatch');
      if (c.kind === 'gaps_marked') expect(excerptSegments(f.excerpt).length).toBeGreaterThan(1);
    }
  });
  test('the 2025 dues excerpt keeps the sentence about the 5% limit', () => {
    const dues = found.find((f) => f.date === '2024-11-12')!;
    expect(dues.excerpt).toContain('The increase is within the 5% the board may approve without a member vote.');
    expect(checkExcerpt(dues.excerpt, byDate.get('2024-11-12')!).kind).toBe('continuous');
  });
  test('joining two non-adjacent sentences without a mark is caught; with … it is accepted', () => {
    const body = byDate.get('2024-11-12')!;
    const joined = 'On motion duly made and seconded, the board increased annual dues by 4% effective January 1, 2025, to cover payroll and insurance increases. The motion carried, 7 in favor, 2 opposed.';
    expect(checkExcerpt(joined, body).kind).toBe('mismatch');
    const marked = 'On motion duly made and seconded, the board increased annual dues by 4% effective January 1, 2025, to cover payroll and insurance increases. … The motion carried, 7 in favor, 2 opposed.';
    expect(checkExcerpt(marked, body).kind).toBe('gaps_marked');
  });
});

/* ---------- 3. Export: every *_cents has a *_dollars twin, null included ---------- */
describe('export money twins', () => {
  test('a null cents field gets a null dollars field', () => {
    const out = withDollars([{ amount_cents: null, budget_cents: 17500000, spent_cents: '0', nested: { value_cents: null } }]) as any[];
    expect(out[0]).toMatchObject({ amount_cents: null, amount_dollars: null, budget_cents: 17500000, budget_dollars: 175000, spent_cents: '0', spent_dollars: 0, nested: { value_cents: null, value_dollars: null } });
    expect('amount_dollars' in out[0]).toBe(true);
  });
  test('every *_cents key has a twin, at any depth', () => {
    const walk = (v: any): void => {
      if (Array.isArray(v)) return v.forEach(walk);
      if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) { if (k.endsWith('_cents')) expect(k.replace(/_cents$/, '_dollars') in v).toBe(true); walk(x); }
    };
    walk(withDollars({ a: [{ x_cents: null }, { y_cents: 5 }], b: { c: { z_cents: undefined } } }));
  });
  test('the manifest note documents it', () => {
    expect(MONEY_NOTE).toMatch(/a null _cents field has a null _dollars field/);
  });
});

/* ---------- 4. Ask: the votes note only when it matters; who sees a question ---------- */
describe('restricted-votes note', () => {
  const NOTE = 'Individual voting choices are unavailable to Ask.';
  test('a quote request for a passage without individual votes does not get it', () => {
    const q = 'From the November 12, 2024 approved minutes quote the entire passage about the 2025 dues change, including the vote and the sentence about the 5% limit.';
    expect(votesNoteMaterial(q, ['The motion carried, 7 in favor, 2 opposed.'])).toBe(false);
    expect(dropVotesNote(`The board approved it 7–2. ${NOTE}`)).toBe('The board approved it 7–2.');
  });
  test('a question about who voted which way, or a quoted redaction, keeps it', () => {
    expect(votesNoteMaterial('Who voted against the pool season motion?')).toBe(true);
    expect(votesNoteMaterial('Why did Riley Chen vote no?')).toBe(true);
    expect(votesNoteMaterial('Was there a roll call on the dues increase?')).toBe(true);
    expect(votesNoteMaterial('How did Riley Chen vote on the pool season?')).toBe(true);
    expect(votesNoteMaterial('How did the board vote on the 2025 dues increase?')).toBe(false);
    expect(votesNoteMaterial('What did the board decide about the pool?', [`The motion carried. [${VOTES_REDACTED}.]`])).toBe(true);
  });
  test('the composer states who sees a question, matching the code', () => {
    const page = readFileSync(path.join(__dirname, '../../app/boardroom/app/ask/page.tsx'), 'utf8');
    expect(page).toMatch(/\.eq\('person_id'/); // history is per person
    const exp = readFileSync(path.join(__dirname, '../../app/api/boardroom/export/route.ts'), 'utf8');
    expect(exp).not.toMatch(/br_ask_log/); // and not in the export
    const client = readFileSync(path.join(__dirname, '../../components/boardroom/AskClient.tsx'), 'utf8');
    expect(client).toMatch(/Who sees your questions in Boardroom: only you/);
  });
});

/* ---------- 6. Setup: impossible sample steps don't count ---------- */
describe('setup progress', () => {
  test('a not-applicable step is out of the count and the percentage', () => {
    const p = setupProgress([{ done: true }, { done: true }, { done: false, notApplicable: true }, { done: true }, { done: true }, { done: false, optional: true }]);
    expect(p).toMatchObject({ done: 4, total: 4, pct: 100, ready: true, next: null });
  });
  test('the sample says why', () => {
    expect(SAMPLE_INVITES_NA).toMatch(/^Not applicable in the sample/);
  });
});

/* ---------- 7. Meetings: topics and decision counts, not repeated dates ---------- */
describe('minutes summary line', () => {
  test('topics come from item headings; procedural items are skipped', () => {
    const may = DEMO_MINUTES.find((m) => m.date === '2026-05-14')!;
    const t = minutesTopics(may.body);
    expect(t).toContain('Court resurfacing');
    expect(t).not.toContain('Minutes');
    expect(t.some((x) => /call to order|adjournment/i.test(x))).toBe(false);
    expect(minutesTopics(DEMO_MINUTES.find((m) => m.date === '2024-11-12')!.body)).toEqual(['2025 dues']);
  });
  test('a dated heading isn’t followed by its date again', () => {
    expect(titleHasDate('Regular Board Meeting, November 12, 2024', '2024-11-12')).toBe(true);
    expect(titleHasDate('Special Meeting', '2024-11-12')).toBe(false);
    expect(minutesSummaryLine(['2025 dues'], 1)).toBe('Topics: 2025 dues · 1 decision recorded');
    expect(minutesSummaryLine([], 0)).toBe('No decisions recorded');
  });
});

/* ---------- 10. Assignments: a project budget is labeled as the project's ---------- */
describe('assignment budget label', () => {
  test('pool plaster', () => {
    expect(projectOf('Get three bids for pool plaster replacement')).toBe('Pool plaster');
    expect(budgetLabel('Get three bids for pool plaster replacement')).toBe('Pool plaster project budget');
    expect(budgetLabel('Draft 2027 budget')).toBe('Project budget');
  });
});

/**
 * Reserve study math: component lifecycles, fully funded balance, percent funded, a 30-year
 * cash projection, and funding plans. Integer cents throughout; per-unit charges round UP to the
 * next cent so a scenario never under-collects.
 *
 * One projection, used everywhere. Every number the board sees (the chart, the reconciliation
 * table, the "can we afford it" answers and every funding option) comes from projectReserves()
 * with the same settings, and every funding option is proved by rerunning it.
 *
 * One set of dated cash flows. Every year is built month by month (yearMonths): the assessment in
 * the month it is collected, each project in its payment month (July, mid-year, when no payment
 * month is on file: ASSUMED_PAY_MONTH), contributions as annual ÷ 12 each month. The year-end row is the sum
 * of its twelve months, so the annual table and the month-by-month view can never disagree.
 *
 * Timing assumptions (stated on the page):
 *  - The plan starts January 1 of the plan year with reserve cash less commitments.
 *  - Contributions arrive evenly, one twelfth of the year each month (the rounding in December).
 *  - A one-time assessment arrives at the start of its collection month (MonthTiming.assessmentMonth,
 *    January by default); a project is paid at the start of its payment month.
 *  - Interest convention (the same one the month-by-month view has always used): each month earns
 *    the annual rate ÷ 12 on the balance at the start of the month plus any assessment collected that
 *    month (a negative balance earns nothing). Money collected in December earns one month of interest
 *    that year; a project paid in a month stops earning from the next month; a month's contribution
 *    starts earning the month after it arrives. The year's interest is the sum of its twelve months.
 *  - Balances are tested at each year end against the board's floor (and month by month for 24 months).
 *  - Component costs are in their cost year's dollars and grow with construction inflation; a
 *    contractor quote is a fixed price and is not inflated.
 */

export type Component = {
  id: string; name: string; category: string;
  install_year: number; useful_life: number; remaining_life_override: number | null;
  cost_cents: number; condition?: string | null; cost_year?: number | null;
};

export type ReserveSettings = {
  reserve_cents: number; committed_cents: number; annual_contribution_cents: number; floor_cents: number;
  inflation_pct: number; interest_pct: number; member_units: number; as_of?: string | null;
};

export function remainingLife(c: Component, year: number): number {
  if (c.remaining_life_override != null) return Math.max(0, c.remaining_life_override);
  return Math.max(0, c.install_year + c.useful_life - year);
}

/** Past its rated useful life by the calendar (or an inspection says replace now). Elapsed life alone is not a confirmed need. */
export function isOverdue(c: Component, year: number): boolean {
  if (c.remaining_life_override != null) return c.remaining_life_override <= 0;
  return c.install_year + c.useful_life < year;
}

export type DueStatus = 'inspected_due' | 'past_life_poor' | 'past_life' | 'due_soon' | 'ok';

/**
 * Why a component is (or isn't) due. "Past rated life" only means the calendar says so; it is a
 * verified need only when an inspection set the remaining life to zero. A poor or critical
 * condition rating supports the need but is not an inspection.
 */
export function dueStatus(c: Component, year: number): DueStatus {
  if (c.remaining_life_override != null && c.remaining_life_override <= 0) return 'inspected_due';
  if (isOverdue(c, year)) return c.condition === 'poor' || c.condition === 'critical' ? 'past_life_poor' : 'past_life';
  return remainingLife(c, year) <= 2 ? 'due_soon' : 'ok';
}

export const DUE_LABEL: Record<DueStatus, string> = {
  inspected_due: 'Inspection says replace now',
  past_life_poor: 'Past rated life · Poor condition',
  past_life: 'Past rated life (not inspected)',
  due_soon: 'Due within 2 years',
  ok: 'On schedule',
};

export function fullyFundedBalance(cs: Component[], year: number): number {
  let s = 0;
  for (const c of cs) {
    if (c.useful_life <= 0) continue;
    const effAge = Math.min(c.useful_life, c.useful_life - remainingLife(c, year));
    s += (c.cost_cents * effAge) / c.useful_life;
  }
  return Math.round(s);
}

export function deferredCents(cs: Component[], year: number): number {
  return cs.filter((c) => isOverdue(c, year)).reduce((a, c) => a + c.cost_cents, 0);
}

export type Spend = {
  name: string; cents: number; componentId: string | null; basis: string;
  /** When a quoted project is paid. null = entered as not known; absent = use the component's known month, if any. */
  pay?: YearMonth | null;
};
export type YearMonth = { year: number; month: number };
/** One year: the sum of its twelve dated months (yearMonths). interest is the sum of the monthly interest. */
export type YearRow = { year: number; start: number; oneTime: number; contribution: number; interest: number; spend: number; end: number; items: string[]; spends: Spend[] };

/**
 * A contractor quote. Linked to a component, it replaces that component's next replacement (counted once).
 * `pay` is when the contractor is paid: the whole payment lands in that month AND year, and a linked
 * component's replacement moves to that year with it. Without `pay` the work is paid in the plan year.
 */
export type ProjectQuote = { cents: number; componentId: string | null; name?: string; pay?: YearMonth | null };

/**
 * Why a payment date can't be modelled, or null if it can. Never substitute a different year: a date
 * before the plan starts is a "pay today" question (question 1), and a date past the projection is out of range.
 */
export function payMonthProblem(pay: YearMonth | null | undefined, planYear: number, years = 30): string | null {
  if (!pay) return null;
  if (!Number.isInteger(pay.year) || !Number.isInteger(pay.month) || pay.month < 1 || pay.month > 12) return 'The payment date isn’t a valid month. Use a month and year, like March 2027.';
  if (pay.year < planYear) return `The projection starts January 1, ${planYear}, so a payment in ${MONTHS[pay.month - 1]} ${pay.year} would come out of today’s cash. Question 1 shows that case. Pick a month from January ${planYear} on, or leave it blank.`;
  if (pay.year > planYear + years - 1) return `The projection runs through ${planYear + years - 1}. Pick a payment month before then.`;
  return null;
}

export type ProjectionOptions = {
  /** Level contribution, or one per year (index 0 = plan year). Defaults to the settings' contribution. */
  contribution?: number | ((year: number, index: number) => number);
  /** Collected once in the plan year, at the start of timing.assessmentMonth (January by default). */
  oneTime?: number;
  /** Component id → years its next replacement is pushed back. */
  deferrals?: Record<string, number>;
  quote?: ProjectQuote | null;
  /** When the assessment is collected and when each project is paid. The same timing must go to monthlyProjection to see these months. */
  timing?: MonthTiming;
};

const usdText = (c: number) => `${c < 0 ? '−' : ''}$${Math.round(Math.abs(c) / 100).toLocaleString('en-US')}`;

export function projectReserves(cs: Component[], s: ReserveSettings, year: number, years = 30, opts: number | ProjectionOptions = {}): YearRow[] {
  const o: ProjectionOptions = typeof opts === 'number' ? { contribution: opts } : opts;
  const contrib = o.contribution ?? s.annual_contribution_cents;
  const contributionFor = typeof contrib === 'function' ? contrib : () => contrib;
  const infl = 1 + Number(s.inflation_pct) / 100;
  const quote = o.quote && o.quote.cents > 0 ? o.quote : null;
  const linked = quote?.componentId ? cs.find((c) => c.id === quote.componentId && c.useful_life > 0) ?? null : null;
  const next = new Map(cs.map((c) => [c.id, year + remainingLife(c, year) + Math.max(0, o.deferrals?.[c.id] ?? 0)]));
  // The quoted work is paid in its payment year (the plan year if no date is given), replacing the
  // component's scheduled replacement; the next one follows a full useful life after that.
  const pay = quote?.pay && payMonthProblem(quote.pay, year, years) == null ? quote.pay : null;
  const payYear = pay?.year ?? year;
  if (linked) next.set(linked.id, payYear);
  let quotePending = !!linked;
  const paidIn = pay ? `, paid ${MONTHS[pay.month - 1]} ${pay.year}` : '';
  // Given (a date, or null for "not known") → the spend carries it; not given → the month-by-month view uses the club's notes.
  const payField = quote && quote.pay !== undefined ? { pay: pay ?? null } : {};

  const rows: YearRow[] = [];
  let bal = s.reserve_cents - s.committed_cents;
  for (let i = 0; i < years; i++) {
    const y = year + i;
    const start = bal;
    const oneTime = i === 0 ? Math.max(0, o.oneTime ?? 0) : 0;
    const spends: Spend[] = [];
    if (y === payYear && quote && !linked) spends.push({ name: quote.name || 'Quoted project', cents: quote.cents, componentId: null, basis: `Contractor quote (fixed price)${paidIn}`, ...payField });
    for (const c of cs) {
      if (next.get(c.id) !== y || c.useful_life <= 0) continue;
      if (quotePending && linked && c.id === linked.id) {
        spends.push({ name: c.name, cents: quote!.cents, componentId: c.id, basis: `Contractor quote (fixed price)${paidIn}, replaces the component estimate`, ...payField });
        quotePending = false;
      } else {
        const base = c.cost_year ?? year;
        const n = Math.max(0, y - base);
        const cents = Math.round(c.cost_cents * Math.pow(infl, n));
        const def = o.deferrals?.[c.id] && y === year + remainingLife(c, year) + o.deferrals[c.id] ? `, deferred ${o.deferrals[c.id]} yr` : '';
        spends.push({ name: c.name, cents, componentId: c.id, basis: n > 0 ? `${usdText(c.cost_cents)} in ${base} dollars + ${s.inflation_pct}% a year for ${n} yr${def}` : `${usdText(c.cost_cents)} estimate${def}` });
      }
      next.set(c.id, y + c.useful_life);
    }
    const spend = spends.reduce((a, x) => a + x.cents, 0);
    const contribution = Math.round(contributionFor(y, i));
    // The year is the sum of its dated months: interest accrues monthly on the actual balance.
    const months = yearMonths({ year: y, oneTime, contribution, spends }, start, s.interest_pct, o.timing);
    const interest = months.reduce((a, m) => a + m.interest, 0);
    bal = months[11].end;
    rows.push({ year: y, start, oneTime, contribution, interest, spend, end: bal, items: spends.map((x) => x.name), spends });
  }
  return rows;
}

export function firstYearBelow(rows: YearRow[], floor: number): number | null {
  return rows.find((r) => r.end < floor)?.year ?? null;
}

export type Check = { firstShort: number | null; worstYear: number | null; minBalance: number | null; gap: number; yearsBelow: number; spend: number; contributions: number; interest: number; passes: boolean };

/** Worst year, minimum year-end balance and the gap to the floor, over the rows given. */
export function checkRows(rows: YearRow[], floor: number): Check {
  if (!rows.length) return { firstShort: null, worstYear: null, minBalance: null, gap: 0, yearsBelow: 0, spend: 0, contributions: 0, interest: 0, passes: true };
  let worst = rows[0];
  for (const r of rows) if (r.end < worst.end) worst = r;
  const sum = (k: 'spend' | 'contribution' | 'interest') => rows.reduce((a, r) => a + r[k], 0);
  return {
    firstShort: firstYearBelow(rows, floor), worstYear: worst.year, minBalance: worst.end, gap: Math.max(0, floor - worst.end),
    yearsBelow: rows.filter((r) => r.end < floor).length, spend: sum('spend'), contributions: sum('contribution'), interest: sum('interest'),
    passes: rows.every((r) => r.end >= floor),
  };
}

const STEP = 10_000; // $100
/** Smallest x ≥ lo (in $100 steps) for which ok(x) holds, assuming ok is monotone. null if none below $10 billion. */
function smallest(ok: (x: number) => boolean, lo = 0): number | null {
  lo = Math.max(0, Math.floor(lo / STEP) * STEP);
  if (ok(lo)) return lo;
  let hi = Math.max(lo + STEP, 1_000_000);
  while (!ok(hi)) { hi = lo + (hi - lo) * 2; if (hi > 1_000_000_000_000) return null; }
  while (hi - lo > STEP) {
    const mid = lo + Math.floor((hi - lo) / 2 / STEP) * STEP;
    if (mid <= lo) break;
    if (ok(mid)) hi = mid; else lo = mid;
  }
  return Math.ceil(hi / STEP) * STEP;
}

/** Smallest level annual contribution (from the plan year) that keeps every year at or above the floor. Verified by rerunning the projection. */
export function requiredContribution(cs: Component[], s: ReserveSettings, year: number, years = 30): number | null {
  return smallest((c) => checkRows(projectReserves(cs, s, year, years, { contribution: c }), s.floor_cents).passes);
}

export type PlanOption = {
  id: 'contribution' | 'assessment' | 'assessment_and_contribution' | 'deferral';
  title: string;
  /** What the board would adopt, in one or two sentences. */
  summary: string;
  firstYearContribution: number;
  laterContribution: number;
  oneTime: number;
  oneTimePerUnit: number | null;
  increasePerUnitPerYear: number | null;
  deferred: { name: string; from: number; to: number; condition: string | null }[];
  rows: YearRow[];
  check: Check;
};

/**
 * An option's name, built from what it actually contains, so a name can never promise an assessment
 * (or a raise) the option doesn't have: "Increase annual contributions beginning in 2028",
 * "One-time assessment in 2027, then higher contributions from 2028".
 */
export function optionTitle(p: { first: number; later: number; oneTime: number; deferYears?: number }, current: number, planYear: number): string {
  const raiseFrom = p.first > current ? planYear : p.later > current ? planYear + 1 : null;
  const assess = p.oneTime > 0;
  const parts: string[] = [];
  if (p.deferYears) parts.push(`Defer calendar-only work ${p.deferYears} years`);
  if (assess) parts.push(raiseFrom == null && !p.deferYears ? 'One-time assessment only' : `${p.deferYears ? 'a one-time' : 'One-time'} assessment in ${planYear}`);
  if (raiseFrom != null) {
    const raise = p.first > current && p.later !== p.first && p.later > current ? `higher contributions from ${planYear}` : `${parts.length ? 'higher' : 'Increase annual'} contributions ${parts.length ? 'from' : 'beginning in'} ${raiseFrom}`;
    parts.push(parts.length ? `then ${raise}` : raise);
  }
  if (!parts.length) return 'Keep the current contribution';
  return parts.join(', ');
}

export type ReservePlan = {
  planYear: number; years: number; floor: number; startCash: number; currentContribution: number; units: number;
  today: { cashAfterCommitments: number; quote: number; cashAfterProject: number; gap: number } | null;
  quote: ProjectQuote | null; quoteComponent: string | null;
  baseline: { rows: YearRow[]; check: Check; fiveYear: Check };
  /** Year-end shortfall in the plan year itself at the current contribution: money that has to exist in the first year. */
  firstYearGap: number;
  options: PlanOption[];
  assumptions: string[];
  /** The timing every row above was projected with. Pass it to monthlyProjection so the months match the years. */
  timing: MonthTiming;
};

/**
 * The three questions, from one projection:
 *  1. Can we afford this one project today? (cash now, before any new contributions)
 *  2. Can we afford everything scheduled over the next 5 years (and 30) at the current contribution?
 *  3. Which contributions, assessments and deferrals keep every year at or above the floor? Each
 *     option is proved by rerunning projectReserves with it.
 */
export function reservePlan(cs: Component[], s: ReserveSettings, planYear: number, o: { years?: number; quote?: ProjectQuote | null; deferYears?: number; timing?: MonthTiming } = {}): ReservePlan {
  const years = o.years ?? 30;
  const floor = s.floor_cents;
  const quote = o.quote && o.quote.cents > 0 ? o.quote : null;
  const bad = payMonthProblem(quote?.pay, planYear, years);
  if (bad) throw new Error(bad);
  const quoteComp = quote?.componentId ? cs.find((c) => c.id === quote.componentId) ?? null : null;
  const cur = s.annual_contribution_cents;
  const units = s.member_units > 0 ? s.member_units : 0;
  const perUnit = (c: number) => (units ? Math.ceil(c / units) : null);
  // When the assessment is collected and when each project is paid: the club's notes (cost source or
  // notes, "March 2027") unless the caller passes its own timing. Every projection below, including
  // every option's minimum search, runs on these dated cash flows, so changing the collection month or
  // a payment month re-sizes the assessment and the contribution increase.
  const timing: MonthTiming = { assessmentMonth: assessmentMonthOf(o.timing), paymentMonths: o.timing?.paymentMonths ?? knownPaymentMonths(cs as any) };
  const run = (p: ProjectionOptions) => projectReserves(cs, s, planYear, years, { quote, timing, ...p });

  const baseRows = run({});
  const baseline = { rows: baseRows, check: checkRows(baseRows, floor), fiveYear: checkRows(baseRows.slice(0, 5), floor) };
  const firstYearGap = Math.max(0, floor - baseRows[0].end);
  const startCash = s.reserve_cents - s.committed_cents;
  const today = quote ? { cashAfterCommitments: startCash, quote: quote.cents, cashAfterProject: startCash - quote.cents, gap: Math.max(0, floor - (startCash - quote.cents)) } : null;

  const options: PlanOption[] = [];
  const mk = (id: PlanOption['id'], title: string, p: { first: number; later: number; oneTime: number; deferrals?: Record<string, number> }, summary: string): PlanOption => {
    const rows = run({ contribution: (_y, i) => (i === 0 ? p.first : p.later), oneTime: p.oneTime, deferrals: p.deferrals });
    const deferred = Object.entries(p.deferrals ?? {}).map(([id, n]) => {
      const c = cs.find((x) => x.id === id)!;
      const from = planYear + remainingLife(c, planYear);
      return { name: c.name, from, to: from + n, condition: c.condition ?? null };
    });
    return { id, title, summary, firstYearContribution: p.first, laterContribution: p.later, oneTime: p.oneTime, oneTimePerUnit: p.oneTime ? perUnit(p.oneTime) : null, increasePerUnitPerYear: p.later > cur ? perUnit(p.later - cur) : null, deferred, rows, check: checkRows(rows, floor) };
  };

  if (!baseline.check.passes) {
    // A. Contributions alone, level from the plan year.
    const cA = smallest((c) => checkRows(run({ contribution: c }), floor).passes, cur);
    if (cA != null) options.push(mk('contribution', optionTitle({ first: cA, later: cA, oneTime: 0 }, cur, planYear), { first: cA, later: cA, oneTime: 0 },
      `Contribute ${usdText(cA)} a year starting in ${planYear} (now ${usdText(cur)}).${firstYearGap > 0 ? ` Most of the increase is needed to cover ${planYear} alone; the same amount then continues every year.` : ''}`));

    // B. A one-time assessment alone, contribution unchanged.
    const aB = smallest((a) => checkRows(run({ oneTime: a }), floor).passes);
    if (aB != null) options.push(mk('assessment', optionTitle({ first: cur, later: cur, oneTime: aB }, cur, planYear), { first: cur, later: cur, oneTime: aB },
      assessmentOnlySummary(aB, cur, run({ oneTime: aB }), timing)));

    // C. Assessment for the first-year gap (if there is one), then the smallest contribution that holds every
    //    later year. Named from what it actually contains: with no first-year gap there is no assessment.
    const combo = (deferrals?: Record<string, number>) => {
      const y1 = run({ deferrals })[0];
      const a = Math.ceil(Math.max(0, floor - y1.end) / STEP) * STEP;
      const c = smallest((x) => checkRows(run({ oneTime: a, deferrals, contribution: (_y, i) => (i === 0 ? cur : x) }), floor).passes, cur);
      return c == null ? null : { a, c };
    };
    const cC = combo();
    // Only worth showing when the later years need more than today's contribution (otherwise B already covers it).
    if (cC && cC.c > cur) options.push(mk('assessment_and_contribution', optionTitle({ first: cur, later: cC.c, oneTime: cC.a }, cur, planYear), { first: cur, later: cC.c, oneTime: cC.a },
      cC.a ? `Collect ${usdText(cC.a)} once to cover ${planYear}, then contribute ${usdText(cC.c)} a year from ${planYear + 1} (now ${usdText(cur)}).`
        : `Keep ${usdText(cur)} in ${planYear}, then contribute ${usdText(cC.c)} a year from ${planYear + 1}. No assessment is needed.`));

    // D. Defer first-year work that is due only by the calendar (condition good or fair, no inspection), then as C.
    const deferYears = o.deferYears ?? 2;
    const firstYear = baseRows[0].spends.map((x) => x.componentId).filter(Boolean) as string[];
    const eligible = cs.filter((c) => firstYear.includes(c.id) && c.id !== quote?.componentId && c.remaining_life_override == null && (c.condition === 'good' || c.condition === 'fair'));
    if (eligible.length) {
      const deferrals = Object.fromEntries(eligible.map((c) => [c.id, deferYears]));
      const cD = combo(deferrals);
      if (cD) options.push(mk('deferral', optionTitle({ first: cur, later: cD.c, oneTime: cD.a, deferYears }, cur, planYear), { first: cur, later: cD.c, oneTime: cD.a, deferrals },
        `Defer ${eligible.map((c) => c.name).join(' and ')} to ${planYear + deferYears}${cD.a ? `, collect ${usdText(cD.a)} once` : ''}, and contribute ${usdText(cD.c)} a year from ${planYear + 1}. Only work whose condition is good or fair and that no inspection has called for is deferred; get a condition check before relying on it.`));
    }
  }

  const asOf = s.as_of ? String(s.as_of).slice(0, 10) : null;
  const assumptions = [
    `Starting cash on January 1, ${planYear}: ${usdText(startCash)} (reserve cash ${usdText(s.reserve_cents)}${asOf ? ` as of ${asOf}` : ''} less ${usdText(s.committed_cents)} already committed). Assumes no other reserve spending or deposits before then.`,
    `Contributions arrive evenly, one twelfth of the year each month, the first in January ${planYear}. A one-time assessment is collected in ${MONTHS[timing.assessmentMonth! - 1]} ${planYear} (the month chosen in question 4), and every option's assessment and contribution are sized for that month.`,
    `Interest: ${s.interest_pct}% a year, credited monthly (${s.interest_pct}% ÷ 12) on the balance at the start of each month plus any assessment collected that month. So money collected in December earns one month of interest that year, a project payment stops earning the month after it is paid, and each month's contribution starts earning the next month. Each year's interest in the year-end table is the sum of those twelve months. Construction inflation: ${s.inflation_pct}% a year from each estimate's cost year. A quote is a fixed price and is not inflated.`,
    `Each year's closing balance is tested against the ${usdText(floor)} floor. That is a year-end test only: if a project is paid before that year's contributions arrive, cash dips lower during the year. The month-by-month view covers the next 24 months.`,
    `Each project is charged in its payment month (from the quote, the motion or the club's notes). Work with no payment month on file is assumed paid in July of its year (mid-year). The year-end table and the month-by-month view add up the same dated cash flows, so their December balances match.`,
    quote ? (quoteComp ? `The ${usdText(quote.cents)} quote replaces the ${quoteComp.name} estimate, so it is counted once.` : `The ${usdText(quote.cents)} quote is not linked to a component, so it is added on top of the scheduled work in ${quote.pay ? quote.pay.year : planYear}.`) : '',
    quote?.pay ? `The contractor is paid in ${MONTHS[quote.pay.month - 1]} ${quote.pay.year}, as entered, so the whole ${usdText(quote.cents)} is charged then.${quoteComp && quote.pay.year !== planYear + remainingLife(quoteComp, planYear) ? ` The ${quoteComp.name} replacement moves from ${planYear + remainingLife(quoteComp, planYear)} to ${quote.pay.year}, and the next one is due ${quote.pay.year + quoteComp.useful_life}.` : ''}` : quote ? `No payment date entered: the quote is charged in ${planYear}, and work with no payment month is assumed paid in July ${planYear}.` : '',
  ].filter(Boolean);

  return { planYear, years, floor, startCash, currentContribution: cur, units, today, quote, quoteComponent: quoteComp?.name ?? null, baseline, firstYearGap, options, assumptions, timing };
}

/** Plain-text summary of a plan, for the AI connector and Ask the Club. Same figures as the page. */
export function planText(p: ReservePlan, verdicts: Record<string, string> = {}): string {
  const b = p.baseline;
  const y1 = b.rows[0];
  const lines = [
    `Plan starts January 1, ${p.planYear} with ${usdText(p.startCash)}; floor ${usdText(p.floor)}; current contribution ${usdText(p.currentContribution)} a year.`,
    `${p.planYear}: begins ${usdText(y1.start)}, contributions ${usdText(y1.contribution)}, interest ${usdText(y1.interest)}, spending ${usdText(y1.spend)} (${y1.spends.map((x) => `${x.name} ${usdText(x.cents)}`).join('; ') || 'none'}), closes ${usdText(y1.end)}.`,
    b.check.passes ? `At the current contribution every year through ${p.planYear + p.years - 1} stays at or above the floor (lowest ${usdText(b.check.minBalance ?? 0)} in ${b.check.worstYear}).`
      : `At the current contribution the reserve first falls below the floor in ${b.check.firstShort}; the worst year is ${b.check.worstYear} at ${usdText(b.check.minBalance ?? 0)}, ${usdText(b.check.gap)} below the floor. Next 5 years: lowest ${usdText(b.fiveYear.minBalance ?? 0)} in ${b.fiveYear.worstYear}.`,
    p.firstYearGap > 0 ? `${p.planYear} alone is ${usdText(p.firstYearGap)} short of the floor, so that money has to exist in ${p.planYear} (a contribution raise collected that year, an assessment, or deferring work).` : '',
    // With the page's comparison result (optionVerdicts) when given, so Ask says what the page says; the annual check alone otherwise.
    ...p.options.map((x) => `Option, ${x.title}: ${x.summary} ${verdicts[x.id] ? `Result, as on the Capital & Reserves page: ${verdicts[x.id]}` : `Annual check (year ends only; the month-by-month check is on the Capital & Reserves page): ${x.check.passes ? `every year stays at or above the floor (lowest ${usdText(x.check.minBalance ?? 0)} in ${x.check.worstYear})` : 'still falls short'}.`}`),
  ];
  return lines.filter(Boolean).join('\n');
}

export type FundingScenario = {
  cashAfterCommitments: number; cashAfterProject: number; gap: number;
  oneTimePerUnit: number | null; monthlyPerUnit: number | null; state: 'ok' | 'review_required';
  notes: string[];
};

/** Acceptance case 16: 180000 / 40000 / 120000 / floor 50000 / 400 units / 12 months → gap 30000, $75, $6.25. */
export function fundingScenario(i: { reserve_cents: number; committed_cents: number; quote_cents: number; floor_cents: number; units: number; months: number }): FundingScenario {
  const cashAfterCommitments = i.reserve_cents - i.committed_cents;
  const cashAfterProject = cashAfterCommitments - i.quote_cents;
  const gap = Math.max(0, i.floor_cents - cashAfterProject);
  const notes = ['Hypothetical. Paying for this project alone from today’s cash, before any new contributions; other scheduled work is in the 5-year answer. Assumes collection before the contractor is paid; excludes financing, fees and defaults. Not an approval.'];
  if (!(i.units > 0) || !(i.months > 0) || !Number.isInteger(i.months)) {
    notes.push('Membership units and months must be positive, so no per-member cost is shown.');
    return { cashAfterCommitments, cashAfterProject, gap, oneTimePerUnit: null, monthlyPerUnit: null, state: 'review_required', notes };
  }
  const oneTime = Math.ceil(gap / i.units);
  const monthly = Math.ceil(oneTime / i.months);
  return { cashAfterCommitments, cashAfterProject, gap, oneTimePerUnit: oneTime, monthlyPerUnit: monthly, state: 'ok', notes };
}

/** A quote that matches a component (by amount, or by name) is probably the same work: suggest linking it so it counts once. */
export function guessQuoteComponent(cs: Component[], quoteCents: number, name?: string | null): string | null {
  const byAmount = cs.filter((c) => c.cost_cents === quoteCents);
  if (byAmount.length === 1) return byAmount[0].id;
  if (name) {
    const words = name.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 3);
    const hit = cs.find((c) => words.some((w) => c.name.toLowerCase().includes(w)));
    if (hit) return hit.id;
  }
  return null;
}


/* ---------- Month by month: the first 24 months ---------- */

export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** "March 2027" (or "Mar 2027") anywhere in a quote, motion or cost note → { year, month }. */
export function parseMonthYear(text?: string | null): { year: number; month: number } | null {
  const m = String(text ?? '').match(/\b(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sept?|oct|nov|dec)\.?\s+(20\d\d)\b/i);
  if (!m) return null;
  return { year: Number(m[2]), month: MONTHS.findIndex((x) => x.toLowerCase().startsWith(m[1].toLowerCase())) + 1 };
}

export type MonthTiming = {
  /** When each project is paid, keyed by component id, or 'quote' for the quoted project. Anything not listed is assumed paid in July of its year (ASSUMED_PAY_MONTH). */
  paymentMonths?: Record<string, { year: number; month: number } | null | undefined>;
  /** Month (1–12) of the plan year a one-time assessment is collected. Default January. */
  assessmentMonth?: number;
};
/** One month of dated cash flows. */
export type MonthFlow = {
  year: number; month: number; label: string; start: number; assessment: number; contribution: number; interest: number; spend: number;
  items: { name: string; cents: number; known: boolean; componentId?: string | null }[];
  /** Lowest point in the month: after any assessment and project payment, before that month's contribution and interest arrive. */
  low: number; end: number;
};
export type MonthRow = MonthFlow & { below: boolean };

/** The assessment's collection month, 1–12 (January by default). */
export function assessmentMonthOf(timing?: MonthTiming): number {
  return Math.min(12, Math.max(1, Math.round(timing?.assessmentMonth ?? 1)));
}

/** Work with no payment month on file is assumed paid mid-year, in July, in both the year-end table and the month-by-month view. */
export const ASSUMED_PAY_MONTH = 7;

/** When a project is paid: the quote's own date, or the club's note for the component, if it falls in that year; otherwise July (assumed). */
function payMonthOf(x: Spend, year: number, pm: NonNullable<MonthTiming['paymentMonths']>): { month: number; known: boolean } {
  const isQuote = x.basis.startsWith('Contractor quote');
  const when = x.pay !== undefined ? x.pay : isQuote && 'quote' in pm ? pm.quote : x.componentId ? pm[x.componentId] : null;
  const known = !!when && when.year === year;
  return { month: known ? when!.month : ASSUMED_PAY_MONTH, known };
}

/**
 * One year's dated cash flows, month by month: the single engine behind both the year-end table
 * (projectReserves sums these months) and the month-by-month view (monthlyProjection). Each month:
 * the assessment (in its collection month) arrives and projects due that month are paid at the start
 * of the month; interest = annual rate ÷ 12 on the month's opening balance plus that month's assessment
 * (nothing on a negative balance); then the month's contribution (annual ÷ 12, rounding in December) arrives.
 */
export function yearMonths(y: Pick<YearRow, 'year' | 'oneTime' | 'contribution' | 'spends'>, start: number, interestPct: number, timing: MonthTiming = {}): MonthFlow[] {
  const rate = Number(interestPct) / 100 / 12;
  const aMonth = assessmentMonthOf(timing);
  const pm = timing.paymentMonths ?? {};
  const placed = y.spends.map((x) => ({ x, ...payMonthOf(x, y.year, pm) }));
  const share = Math.floor(y.contribution / 12);
  const out: MonthFlow[] = [];
  let bal = start;
  for (let month = 1; month <= 12; month++) {
    const contribution = month === 12 ? y.contribution - share * 11 : share;
    const assessment = month === aMonth ? y.oneTime : 0;
    const items = placed.filter((p) => p.month === month).map((p) => ({ name: p.x.name, cents: p.x.cents, known: p.known, componentId: p.x.componentId }));
    const spend = items.reduce((a, x) => a + x.cents, 0);
    const s0 = bal;
    const low = s0 + assessment - spend;
    const interest = Math.round(Math.max(0, s0 + assessment) * rate);
    bal = low + contribution + interest;
    out.push({ year: y.year, month, label: `${MONTHS[month - 1].slice(0, 3)} ${y.year}`, start: s0, assessment, contribution, interest, spend, items, low, end: bal });
  }
  return out;
}
export type MonthlyCheck = {
  rows: MonthRow[]; floor: number; lowest: MonthRow | null; below: MonthRow[]; passes: boolean;
  /** Every project payment month in the window is known (from a quote, motion or cost note). Contribution receipts are always an assumption. */
  resolved: boolean; unresolved: string[]; notes: string[];
};

/**
 * The first 24 months of a projection, month by month, to test a floor that must hold "at all times".
 * The same dated cash flows the year-end rows were built from (yearMonths), so with the same timing and
 * starting cash every December close equals that year's year-end close and the months' interest adds up
 * to the year's interest. Within a month the project is paid before that month's contribution arrives,
 * so the low point is never flattered.
 */
export function monthlyProjection(rows: YearRow[], s: Pick<ReserveSettings, 'interest_pct' | 'floor_cents'>, startCash: number, timing: MonthTiming = {}, months = 24): MonthlyCheck {
  const floor = s.floor_cents;
  const aMonth = assessmentMonthOf(timing);
  const out: MonthRow[] = [];
  const unresolved: string[] = [];
  let bal = startCash;
  for (let y = 0; y < Math.ceil(months / 12) && y < rows.length; y++) {
    const yr = rows[y];
    const ms = yearMonths(yr, bal, s.interest_pct, timing);
    bal = ms[11].end;
    for (const r of ms) {
      if (out.length >= months) break;
      for (const x of r.items) if (!x.known) unresolved.push(`${x.name} (${usdText(x.cents)}, ${yr.year}): no payment month on file, so it is assumed paid in July ${yr.year} (mid-year).`);
      out.push({ ...r, below: Math.min(r.low, r.end) < floor });
    }
  }
  let lowest: MonthRow | null = null;
  for (const r of out) if (!lowest || Math.min(r.low, r.end) < Math.min(lowest.low, lowest.end)) lowest = r;
  const below = out.filter((r) => r.below);
  const a = rows[0]?.oneTime ?? 0;
  const yr0 = rows[0]?.year;
  const notes = [
    'Contributions are assumed to arrive evenly, one twelfth of the annual amount each month. Actual receipt dates are not on file: if dues are billed quarterly or annually, cash is lower before each billing.',
    a > 0 ? (aMonth === 1
      ? `The ${usdText(a)} assessment is collected in January, so it can earn up to a full year of interest in ${yr0}. It earns interest only while it stays in the account: once a project is paid, only what is left earns interest.`
      : `The ${usdText(a)} assessment is collected in ${MONTHS[aMonth - 1]}, so it earns ${13 - aMonth} month${13 - aMonth === 1 ? '' : 's'} of interest at most in ${yr0}. The year-end table counts the same months.`) : '',
    `Interest is credited monthly at the annual rate ÷ 12 on the balance at the start of the month plus any assessment collected that month. The year-end table adds up these same months, so each December balance here equals that year's closing cash.`,
  ].filter(Boolean);
  return { rows: out, floor, lowest, below, passes: below.length === 0, resolved: unresolved.length === 0, unresolved: Array.from(new Set(unresolved)), notes };
}


/* ---------- Timing summary: the month-by-month view in words, for Ask, the AI connector and readiness ---------- */

/** Payment months the club has written down in a component's cost note or notes ("Fixed-price bid for March 2027 work"). */
export function knownPaymentMonths(cs: { id: string; cost_source?: string | null; notes?: string | null }[]): Record<string, YearMonth & { source: string }> {
  const out: Record<string, YearMonth & { source: string }> = {};
  for (const c of cs) {
    const m = parseMonthYear(c.cost_source) ?? parseMonthYear(c.notes);
    if (m) out[c.id] = { ...m, source: String(parseMonthYear(c.cost_source) ? c.cost_source : c.notes) };
  }
  return out;
}

const longLabel = (r: MonthRow) => `${MONTHS[r.month - 1]} ${r.year}`;

export type TimingSummary = {
  planYear: number; floor: number; startCash: number; interestPct: number;
  contribution: { annual: number; monthly: number };
  window: { from: string; to: string; months: number };
  /** Every project paid in the window, in its month. */
  payments: { name: string; cents: number; label: string; known: boolean }[];
  /** Lowest cash during a month: right after a payment, before that month's contribution and interest. */
  lowestLow: { label: string; cents: number } | null;
  /** Lowest month-end balance. */
  lowestEnd: { label: string; cents: number } | null;
  belowMonths: string[];
  /** The plan year's year-end close from the annual table, for comparison. */
  yearEnd: { year: number; cents: number } | null;
  resolved: boolean; unresolved: string[];
  /** One project seen two ways: paid today from today's cash, and on its scheduled payment date. */
  project: null | {
    name: string; cents: number;
    today: { after: number; vsFloor: number };
    scheduled: { label: string; known: boolean; low: number; monthEnd: number; vsFloor: number } | null;
    /** Scheduled after the 24-month window: only its year is shown. */
    laterYear: number | null;
  };
};

/**
 * The month-by-month check (monthlyProjection) summed up: when each project is paid, the
 * contribution assumption, the lowest points and the months below the floor, and, for one project,
 * "pay today" against "pay on schedule". Same figures as question 4 on the Capital & Reserves page.
 */
export function timingSummary(rows: YearRow[], s: ReserveSettings, startCash: number, timing: MonthTiming = {}, project?: { name: string; cents: number; componentId: string | null } | null): TimingSummary {
  const m = monthlyProjection(rows, s, startCash, timing);
  const floor = s.floor_cents;
  let lowestLow: MonthRow | null = null, lowestEnd: MonthRow | null = null;
  for (const r of m.rows) {
    if (!lowestLow || r.low < lowestLow.low) lowestLow = r;
    if (!lowestEnd || r.end < lowestEnd.end) lowestEnd = r;
  }
  const annual = rows[0]?.contribution ?? 0;
  const payments = m.rows.flatMap((r) => r.items.map((x) => ({ name: x.name, cents: x.cents, label: longLabel(r), known: x.known })));
  let proj: TimingSummary['project'] = null;
  if (project) {
    const after = s.reserve_cents - s.committed_cents - project.cents;
    const matches = (x: { name: string; componentId?: string | null }) => (project.componentId ? x.componentId === project.componentId : x.name === project.name);
    const r = m.rows.find((row) => row.items.some(matches)) ?? null;
    const later = r ? null : rows.slice(Math.ceil(m.rows.length / 12)).find((y) => y.spends.some(matches))?.year ?? null;
    proj = {
      name: project.name, cents: project.cents,
      today: { after, vsFloor: after - floor },
      scheduled: r ? { label: longLabel(r), known: r.items.find(matches)!.known, low: r.low, monthEnd: r.end, vsFloor: r.low - floor } : null,
      laterYear: later,
    };
  }
  return {
    planYear: rows[0]?.year ?? 0, floor, startCash, interestPct: Number(s.interest_pct),
    contribution: { annual, monthly: Math.floor(annual / 12) },
    window: { from: m.rows[0] ? longLabel(m.rows[0]) : '', to: m.rows.length ? longLabel(m.rows[m.rows.length - 1]) : '', months: m.rows.length },
    payments,
    lowestLow: lowestLow ? { label: longLabel(lowestLow), cents: lowestLow.low } : null,
    lowestEnd: lowestEnd ? { label: longLabel(lowestEnd), cents: lowestEnd.end } : null,
    belowMonths: m.below.map(longLabel),
    yearEnd: rows[0] ? { year: rows[0].year, cents: rows[0].end } : null,
    resolved: m.resolved, unresolved: m.unresolved,
    project: proj,
  };
}

/** One project's timing, from the same projection: the quote replaces its component (counted once) and is paid when the club says. */
export function projectTiming(cs: Component[], s: ReserveSettings, planYear: number, p: { name: string; cents: number; componentId: string | null; pay?: YearMonth | null }, known: Record<string, YearMonth>): TimingSummary {
  const pay = p.pay && payMonthProblem(p.pay, planYear) == null ? p.pay : undefined;
  const plan = reservePlan(cs, s, planYear, { quote: { cents: p.cents, componentId: p.componentId, name: p.name, pay } });
  const paymentMonths = Object.fromEntries(Object.entries(known).map(([id, x]) => [id, { year: x.year, month: x.month }]));
  const comp = p.componentId ? cs.find((c) => c.id === p.componentId) : null;
  return timingSummary(plan.baseline.rows, s, plan.startCash, { paymentMonths }, { name: comp?.name ?? p.name, cents: p.cents, componentId: p.componentId });
}

const vsFloorText = (v: number) => (v >= 0 ? `${usdText(v)} above the floor` : `${usdText(-v)} below the floor`);

/**
 * Which contributions arrive before a payment and which after, spelled out so the order can't be misread:
 * "January and February contributions arrive before the March payment. The March contribution arrives afterward."
 * Contributions start in January of the plan year; the payment month's own contribution always comes after it.
 */
export function contributionOrderText(planYear: number, pay: YearMonth): string {
  const name = MONTHS[pay.month - 1];
  const after = `The ${name} contribution arrives afterward.`;
  const listMonths = (ms: number[]) => (ms.length === 1 ? MONTHS[ms[0] - 1] : ms.length === 2 ? `${MONTHS[ms[0] - 1]} and ${MONTHS[ms[1] - 1]}` : `${MONTHS[ms[0] - 1]} through ${MONTHS[ms[ms.length - 1] - 1]}`);
  if (pay.year < planYear) return '';
  if (pay.year === planYear) {
    if (pay.month === 1) return `No contribution arrives before the January payment. ${after}`;
    const ms = Array.from({ length: pay.month - 1 }, (_, i) => i + 1);
    return `${ms.length === 1 ? 'The ' : ''}${listMonths(ms)} contribution${ms.length === 1 ? ' arrives' : 's arrive'} before the ${name} payment. ${after}`;
  }
  const prev = pay.month === 1 ? `December ${pay.year - 1}` : `${MONTHS[pay.month - 2]} ${pay.year}`;
  return `Contributions from January ${planYear} through ${prev} arrive before the ${name} ${pay.year} payment. ${after}`;
}

/** "If paid today … On the March 2027 schedule …": the two views of one project, in one sentence each. */
export function projectTimingText(t: TimingSummary): string {
  const p = t.project;
  if (!p) return '';
  const today = `If paid today from today's cash: ${usdText(p.today.after)} left, ${vsFloorText(p.today.vsFloor)}.`;
  if (p.scheduled) {
    const sc = p.scheduled;
    const [mName, yText] = sc.label.split(' ');
    const month = MONTHS.indexOf(mName as (typeof MONTHS)[number]) + 1;
    const order = month > 0 ? contributionOrderText(t.planYear, { year: Number(yText), month }) : '';
    const v = sc.vsFloor;
    const fall = `Cash briefly falls to ${usdText(sc.low)}, which is ${usdText(Math.abs(v))} ${v >= 0 ? 'above' : 'below'} the reserve floor.`;
    return `${today} On the ${sc.label} schedule${sc.known ? '' : ' (no payment month on file, so July is assumed)'}: ${order ? `${order} ` : ''}${fall} It ends ${sc.label} at ${usdText(sc.monthEnd)} once that month's contribution and interest arrive.`;
  }
  return `${today}${p.laterYear ? ` It is scheduled in ${p.laterYear}, after the 24-month window; see the year-end table.` : ''}`;
}

export function timingSummaryText(t: TimingSummary): string {
  const lines = [
    `Month-by-month reserve forecast, ${t.window.from} to ${t.window.to} (${t.window.months} months). Same projection as question 4 on the Capital & Reserves page. The annual table tests year ends only; this tests every month, as a floor that applies "at all times" requires.`,
    `Assumptions: starts January 1, ${t.planYear} with ${usdText(t.startCash)} (reserve cash after commitments). Contributions of ${usdText(t.contribution.annual)} a year are assumed to arrive evenly, ${usdText(t.contribution.monthly)} a month (annual ÷ 12); actual billing dates are not on file. Interest ${t.interestPct}% a year, credited monthly (rate ÷ 12 on the month's opening balance plus any assessment that month); the year-end table adds up the same months. Each project is paid at the start of its month, before that month's contribution arrives.`,
    t.payments.length ? `Project payments in the window: ${t.payments.map((x) => `${x.name} ${usdText(x.cents)} in ${x.label}${x.known ? '' : ' (no payment month on file, July assumed)'}`).join('; ')}.` : 'No project payments in the window.',
    t.lowestLow ? `Lowest cash during a month (right after a payment, before that month's contribution): ${usdText(t.lowestLow.cents)} in ${t.lowestLow.label}, ${vsFloorText(t.lowestLow.cents - t.floor)} (floor ${usdText(t.floor)}).` : '',
    t.lowestEnd ? `Lowest month-end balance: ${usdText(t.lowestEnd.cents)} in ${t.lowestEnd.label}.` : '',
    t.belowMonths.length ? `Months below the floor: ${t.belowMonths.join(', ')}.` : `Months below the floor: none in the ${t.window.months} months.`,
    t.yearEnd ? `For comparison, the annual table's ${t.yearEnd.year} year-end close is ${usdText(t.yearEnd.cents)}.` : '',
    ...t.unresolved,
  ];
  return lines.filter(Boolean).join('\n');
}


/* ---------- Assessment timing in words: the collection month against the first scheduled payment ---------- */

export type FirstPayment = { name: string; year: number; month: number | null; label: string };

/** The first project the plan actually pays, with its payment month if the quote or the club's notes give one. */
export function firstScheduledPayment(rows: YearRow[], timing: MonthTiming = {}): FirstPayment | null {
  const pm = timing.paymentMonths ?? {};
  for (const r of rows) {
    if (!r.spends.length) continue;
    let best: FirstPayment | null = null;
    for (const x of r.spends) {
      const isQuote = x.basis.startsWith('Contractor quote');
      const when = x.pay !== undefined ? x.pay : isQuote && 'quote' in pm ? pm.quote : x.componentId ? pm[x.componentId] : null;
      const month = when && when.year === r.year ? when.month : null;
      const cand: FirstPayment = { name: x.name, year: r.year, month, label: month ? `${MONTHS[month - 1]} ${r.year}` : String(r.year) };
      // Earliest known month wins; a payment with no month on file wins only if nothing is known.
      if (!best || (month != null && (best.month == null || month < best.month))) best = cand;
    }
    return best;
  }
  return null;
}

/**
 * The first payment as the month-by-month model charges it: a payment whose month isn't known is charged
 * in July (ASSUMED_PAY_MONTH), so it can come before a later payment whose month IS known.
 * modeled: what the model pays first (assumed: its month is the July assumption).
 * confirmed: the first payment with a known month (a quote date or the club's notes), if any.
 */
export function firstPayments(rows: YearRow[], timing: MonthTiming = {}): { modeled: (FirstPayment & { assumed: boolean }) | null; confirmed: FirstPayment | null } {
  const pm = timing.paymentMonths ?? {};
  for (const r of rows) {
    if (!r.spends.length) continue;
    let confirmed: FirstPayment | null = null, unknown: FirstPayment | null = null;
    for (const x of r.spends) {
      const isQuote = x.basis.startsWith('Contractor quote');
      const when = x.pay !== undefined ? x.pay : isQuote && 'quote' in pm ? pm.quote : x.componentId ? pm[x.componentId] : null;
      const month = when && when.year === r.year ? when.month : null;
      if (month == null) { if (!unknown) unknown = { name: x.name, year: r.year, month: null, label: String(r.year) }; continue; }
      if (!confirmed || month < confirmed.month!) confirmed = { name: x.name, year: r.year, month, label: `${MONTHS[month - 1]} ${r.year}` };
    }
    // A payment with no month on file is modeled in July, so it comes first only if the known payment is later than July.
    const modeled = unknown && (!confirmed || confirmed.month! > ASSUMED_PAY_MONTH)
      ? { ...unknown, month: ASSUMED_PAY_MONTH, label: `${MONTHS[ASSUMED_PAY_MONTH - 1]} ${r.year}`, assumed: true }
      : confirmed ? { ...confirmed, assumed: false } : null;
    return { modeled, confirmed };
  }
  return { modeled: null, confirmed: null };
}

export type AssessmentTiming = {
  collect: string; first: FirstPayment | null; beforeFirst: boolean | null; text: string;
  /** Set when the first payment the model charges is an assumed-month one ahead of the first confirmed month. */
  modeled?: FirstPayment & { assumed: boolean };
};

/**
 * "Collect it in January 2027; the first scheduled payment is Court resurfacing in March 2028."
 * Uses the collection month chosen on the page (January by default) and the first project the plan
 * actually pays, never an assumed plan-year project.
 */
export function assessmentTiming(rows: YearRow[], timing: MonthTiming = {}): AssessmentTiming {
  const planYear = rows[0]?.year ?? 0;
  const aMonth = assessmentMonthOf(timing);
  const collect = `${MONTHS[aMonth - 1]} ${planYear}`;
  const first = firstScheduledPayment(rows, timing);
  // A payment with an assumed month (modeled in July) ahead of the first confirmed month: name both,
  // so "the first payment" can't mean two different things on one page.
  const fp = firstPayments(rows, timing);
  if (first && fp.modeled?.assumed && fp.confirmed) {
    const mo = fp.modeled, c = fp.confirmed;
    const tail = `First confirmed payment month: ${c.label}, ${c.name}`;
    const head = mo.year > planYear ? `ahead of the first modeled payment, ${mo.name} in ${mo.label} (month assumed)`
      : aMonth < mo.month! ? `before the first modeled payment, ${mo.name} in ${mo.label} (month assumed)`
      : aMonth === mo.month ? `in the same month as the first modeled payment, ${mo.name} in ${mo.label} (month assumed)`
      : `after the first modeled payment, ${mo.name} in ${mo.label} (month assumed), so that payment comes out of cash before the assessment arrives`;
    return { collect, first: c, modeled: mo, beforeFirst: mo.year > planYear || aMonth <= mo.month! ? true : null, text: `in ${collect}, ${head}. ${tail}` };
  }
  if (!first) return { collect, first, beforeFirst: null, text: `in ${collect}. No project is scheduled in the projection` };
  if (first.year > planYear) return { collect, first, beforeFirst: true, text: `in ${collect}, ahead of the first scheduled payment, ${first.name} in ${first.label}` };
  if (first.month == null) return { collect, first, beforeFirst: aMonth <= ASSUMED_PAY_MONTH ? true : null, text: `in ${collect}. The first scheduled payment, ${first.name}, is due in ${first.year} but no payment month is on file, so July is assumed${aMonth <= ASSUMED_PAY_MONTH ? '' : ' and the assessment may arrive after it'}` };
  if (aMonth <= first.month) return { collect, first, beforeFirst: true, text: `in ${collect}, ${aMonth === first.month ? 'in the same month as' : 'before'} the first scheduled payment, ${first.name} in ${first.label}` };
  return { collect, first, beforeFirst: false, text: `in ${collect}, after the first scheduled payment, ${first.name} in ${first.label}, so that payment comes out of cash before the assessment arrives` };
}

/** Option B's summary, from its own rows and the chosen collection month. */
export function assessmentOnlySummary(amount: number, contribution: number, rows: YearRow[], timing: MonthTiming = {}): string {
  return `Collect ${usdText(amount)} once ${assessmentTiming(rows, timing).text}. Keep the contribution at ${usdText(contribution)}.`;
}

import { CAT } from './usfrc';

/**
 * Club financial metrics and the Treasurer's Brief triggers. Code computes every number;
 * the AI only explains. A missing input gives `null` with state 'missing', never a zero, and a
 * zero denominator gives 'undefined' rather than a made-up ratio.
 */

export type Line = { account: string; statement: 'pl' | 'bs'; category: string | null; actual_cents: number; budget_cents: number | null; prior_cents: number | null };

export type MetricState = 'verified' | 'missing' | 'undefined' | 'unreconciled';
/** Where a comparison range comes from. A range with no published source is shown as the club's own assumption, or not at all. */
export type Reference = { text: string; kind: 'source' | 'assumption'; source?: string; url?: string };
/** `healthy` is the old unsourced text kept on briefs saved before 12/2026; pages show METRIC_REFERENCE instead. */
export type Metric = { id: string; label: string; value: number | null; unit: 'USD' | 'ratio' | 'days' | 'USD_per_unit'; state: MetricState; formula: string; budget?: number | null; prior?: number | null; healthy?: string; reference?: Reference };

/**
 * The only comparison ranges Boardroom shows next to a club's own figures. Industry medians that
 * couldn't be traced to a published, checkable source were removed (12/2026): compare with the
 * club's budget and prior years, and with Form 990 peers on the Benchmarks page.
 */
export const METRIC_REFERENCE: Record<string, Reference> = {
  nonmember_share: { kind: 'source', text: 'IRS guideline for social clubs: up to 35% of gross receipts from outside sources, of which no more than 15% from nonmember use of facilities.', source: 'IRS Publication 557, Social and Recreation Clubs', url: 'https://www.irs.gov/publications/p557' },
  cash_days: { kind: 'assumption', text: 'Assumption, not a benchmark: the brief flags anything under 60 days. Set a target that fits the club’s season.' },
  reinvestment: { kind: 'assumption', text: 'Arithmetic, not a benchmark: under 1.0× means less is being spent on capital than the books depreciate.' },
  percent_funded: { kind: 'assumption', text: 'There is no published standard for clubs. Some homeowner-association reserve studies call 70% or more strong; the board’s floor and funding plan matter more.' },
  payroll_ratio: { kind: 'assumption', text: 'Employees only. Coaches or instructors paid as contractors are not in payroll, so compare with clubs that staff the same way.' },
};

export type Totals = Record<string, { actual: number; budget: number | null; prior: number | null; lines: number }>;

export function totalsByCategory(lines: Line[]): Totals {
  const t: Totals = {};
  for (const l of lines) {
    if (!l.category) continue;
    const x = (t[l.category] ??= { actual: 0, budget: null, prior: null, lines: 0 });
    x.actual += l.actual_cents;
    if (l.budget_cents != null) x.budget = (x.budget ?? 0) + l.budget_cents;
    if (l.prior_cents != null) x.prior = (x.prior ?? 0) + l.prior_cents;
    x.lines++;
  }
  return t;
}

type Which = 'actual' | 'budget' | 'prior';
const sumKind = (t: Totals, kind: string, which: Which = 'actual'): number | null => {
  let s = 0, any = false;
  for (const [k, v] of Object.entries(t)) {
    if (CAT[k]?.kind !== kind) continue;
    const val = v[which];
    if (val == null) continue;
    s += val; any = true;
  }
  return any ? s : null;
};
const get = (t: Totals, k: string, which: Which = 'actual') => (t[k] ? t[k][which] : null);
const add = (...xs: (number | null)[]) => (xs.every((x) => x == null) ? null : xs.reduce<number>((a, b) => a + (b ?? 0), 0));

function ratio(id: string, label: string, num: number | null, den: number | null, formula: string): Metric {
  const reference = METRIC_REFERENCE[id];
  if (num == null || den == null) return { id, label, value: null, unit: 'ratio', state: 'missing', formula, reference };
  if (den === 0) return { id, label, value: null, unit: 'ratio', state: 'undefined', formula, reference };
  return { id, label, value: num / den, unit: 'ratio', state: 'verified', formula, reference };
}

export type Context = { periodDays: number; memberUnits: number | null; reserveFloorCents?: number | null };

export function computeMetrics(lines: Line[], ctx: Context): { metrics: Metric[]; totals: Totals; unmapped: string[]; balanced: boolean | null } {
  const t = totalsByCategory(lines);
  const unmapped = lines.filter((l) => !l.category).map((l) => l.account);
  const opRev = sumKind(t, 'op_rev');
  const opExp = sumKind(t, 'op_exp');
  const opRevB = sumKind(t, 'op_rev', 'budget');
  const opExpB = sumKind(t, 'op_exp', 'budget');
  const capRev = sumKind(t, 'cap_rev');
  const payroll = add(get(t, 'payroll'), get(t, 'payroll_burden'));
  const payrollB = add(get(t, 'payroll', 'budget'), get(t, 'payroll_burden', 'budget'));
  const payrollP = add(get(t, 'payroll', 'prior'), get(t, 'payroll_burden', 'prior'));
  const opRevP = sumKind(t, 'op_rev', 'prior');
  const dues = get(t, 'dues');
  const opExpP = sumKind(t, 'op_exp', 'prior');
  const result = opRev != null && opExp != null ? opRev - opExp : null;
  const resultB = opRevB != null && opExpB != null ? opRevB - opExpB : null;
  const resultP = opRevP != null && opExpP != null ? opRevP - opExpP : null;

  const m: Metric[] = [];
  m.push({ id: 'operating_result', label: 'Operating result (before depreciation, interest and capital)', value: result, unit: 'USD', state: result == null ? 'missing' : 'verified', formula: 'Operating revenue − operating expenses', budget: resultB, prior: resultP });
  const margin = ratio('operating_margin', 'Operating margin', result, opRev, 'Operating result ÷ operating revenue');
  if (resultB != null && opRevB) margin.budget = resultB / opRevB;
  if (resultP != null && opRevP) margin.prior = resultP / opRevP;
  m.push(margin);
  m.push(ratio('dues_dependency', 'Dues share of operating revenue', dues, opRev, 'Dues ÷ operating revenue'));
  m.push(ratio('payroll_ratio', 'Payroll cost share of revenue', payroll, opRev, '(Wages + payroll taxes & benefits) ÷ operating revenue. Contract labor is not payroll.'));
  m.push(ratio('payroll_to_dues', 'Payroll relative to dues', payroll, dues, 'Total payroll ÷ dues'));
  m.push(ratio('capital_income_ratio', 'Capital income ÷ operating revenue', capRev, opRev, '(Initiation + capital dues + assessments) ÷ operating revenue'));
  m.push(ratio('initiation_dependency', 'Initiation share of capital income', get(t, 'initiation'), capRev, 'Initiation ÷ total capital income'));

  for (const [dept, label] of [['racquets', 'Racquets'], ['aquatics', 'Aquatics'], ['fnb', 'Food & beverage']] as const) {
    const r = get(t, `${dept}_rev`), e = get(t, `${dept}_exp`);
    const net = r == null && e == null ? null : (r ?? 0) - (e ?? 0);
    m.push({ id: `${dept}_net`, label: `${label} net (revenue − direct expense)`, value: net, unit: 'USD', state: net == null ? 'missing' : 'verified', formula: `${label} revenue − ${label.toLowerCase()} direct expense (payroll allocated separately)` });
  }

  const cashOp = get(t, 'cash_operating');
  const daily = opExp != null && ctx.periodDays > 0 ? opExp / ctx.periodDays : null;
  m.push(cashOp == null || daily == null ? { id: 'cash_days', label: 'Days of operating cash', value: null, unit: 'days', state: 'missing', formula: 'Operating cash ÷ average daily operating expense', reference: METRIC_REFERENCE.cash_days }
    : daily === 0 ? { id: 'cash_days', label: 'Days of operating cash', value: null, unit: 'days', state: 'undefined', formula: 'Operating cash ÷ average daily operating expense' }
    : { id: 'cash_days', label: 'Days of operating cash', value: cashOp / daily, unit: 'days', state: 'verified', formula: 'Operating cash ÷ average daily operating expense', reference: METRIC_REFERENCE.cash_days });

  const gross = get(t, 'fixed_assets'), acc = get(t, 'accum_depreciation');
  m.push(ratio('net_to_gross_ppe', 'Net-to-gross property & equipment', gross != null && acc != null ? gross - Math.abs(acc) : null, gross, '(Gross PP&E excl. land − accumulated depreciation) ÷ gross PP&E'));
  m.push(ratio('reinvestment', 'Capital spending vs depreciation', get(t, 'capex'), get(t, 'depreciation'), 'Capital expenditures ÷ depreciation'));

  const debt = get(t, 'debt');
  m.push(debt == null || !ctx.memberUnits ? { id: 'debt_per_unit', label: 'Debt per membership', value: null, unit: 'USD_per_unit', state: debt == null ? 'missing' : 'undefined', formula: 'Loans & mortgage ÷ membership units' }
    : { id: 'debt_per_unit', label: 'Debt per membership', value: Math.abs(debt) / ctx.memberUnits, unit: 'USD_per_unit', state: 'verified', formula: 'Loans & mortgage ÷ membership units' });

  const gross_receipts = add(opRev, capRev, get(t, 'investment_income'));
  const nonmember = add(get(t, 'nonmember_rev'), get(t, 'guest_fees'));
  m.push(ratio('nonmember_share', 'Nonmember income share of gross receipts', nonmember, gross_receipts, '(Nonmember + guest revenue) ÷ gross receipts'));

  m.push(ratio('payroll_growth', 'Payroll growth vs last year', payroll != null && payrollP ? payroll - payrollP : null, payrollP, '(Payroll − prior payroll) ÷ prior payroll'));
  m.push(ratio('revenue_growth', 'Operating revenue growth vs last year', opRev != null && opRevP ? opRev - opRevP : null, opRevP, '(Revenue − prior revenue) ÷ prior revenue'));
  m.push({ id: 'payroll_variance', label: 'Payroll vs budget', value: payroll != null && payrollB != null ? payroll - payrollB : null, unit: 'USD', state: payroll != null && payrollB != null ? 'verified' : 'missing', formula: 'Actual payroll − budgeted payroll' });

  // Balance check (balance sheet only): assets = liabilities + equity, with accumulated depreciation as a contra-asset.
  const bs = lines.filter((l) => l.statement === 'bs' && l.category);
  let balanced: boolean | null = null;
  if (bs.length) {
    let assets = 0, le = 0;
    for (const l of bs) {
      const k = CAT[l.category!]?.kind;
      if (l.category === 'accum_depreciation') assets -= Math.abs(l.actual_cents);
      else if (k === 'bs_asset') assets += l.actual_cents;
      else le += l.actual_cents;
    }
    balanced = Math.abs(assets - le) <= 100 * 100; // within $100 of rounding
  }
  return { metrics: m, totals: t, unmapped, balanced };
}

/** `basis` says, in plain words, what triggered the finding: the threshold is a starting point, not an industry standard. */
export type Insight = { id: string; severity: 'watch' | 'act' | 'good'; finding: string; action: string; metric_id: string; value: number | null; basis?: string };

const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
const usd = (c: number) => `${c < 0 ? '−' : ''}$${Math.round(Math.abs(c) / 100).toLocaleString('en-US')}`;

/** The proactive "advice moments". Deterministic triggers; thresholds are starting points a club can tune. */
export function briefInsights(metrics: Metric[], extra: { reserveFirstShortYear?: number | null; reserveWorstYear?: number | null; reserveGapCents?: number | null; reserveFirstYearGapCents?: number | null; deferredCents?: number; percentFunded?: number | null; balanced: boolean | null; unmapped: number; totals?: Totals; targets?: Targets }): Insight[] {
  const by = Object.fromEntries(metrics.map((m) => [m.id, m]));
  const out: Insight[] = [];
  const v = (id: string) => (by[id]?.state === 'verified' ? (by[id].value as number) : null);

  if (extra.unmapped > 0 || extra.balanced === false) {
    out.push({ id: 'tieout', severity: 'act', metric_id: 'tieout', value: null,
      finding: extra.balanced === false ? 'The balance sheet does not balance, so balance-sheet figures are held back from this brief.' : `${extra.unmapped} account${extra.unmapped === 1 ? ' is' : 's are'} not mapped to a category yet.`,
      action: 'Treasurer to finish the account mapping before this brief is approved.', basis: 'Every line must be mapped, and assets must equal liabilities plus equity within $100.' });
  }
  if (extra.reserveFirstShortYear) {
    out.push({ id: 'reserve_short', severity: 'act', metric_id: 'reserve_projection', value: extra.reserveFirstShortYear,
      finding: `At the current contribution, reserves drop below the board's floor in ${extra.reserveFirstShortYear}${extra.reserveGapCents ? `; the worst year is ${extra.reserveWorstYear}, ${usd(extra.reserveGapCents)} below the floor` : ''}.`,
      action: extra.reserveFirstYearGapCents ? `Capital & Reserves shows the options that keep every year above the floor. ${extra.reserveFirstShortYear} alone is ${usd(extra.reserveFirstYearGapCents)} short, so a contribution raise spread over years can’t cover it by itself; the board should choose between an assessment, deferring work and a higher contribution.` : 'Capital & Reserves shows the contribution, assessment and deferral options that keep every year above the floor.',
      basis: 'The reserve projection on Capital & Reserves, at the current settings.' });
  }
  if (extra.deferredCents && extra.deferredCents > 0) {
    out.push({ id: 'deferred', severity: 'act', metric_id: 'deferred_maintenance', value: extra.deferredCents,
      finding: `${usd(extra.deferredCents)} of components are past their rated useful life by the calendar.`,
      action: 'Ask the GM for condition reports and quotes: elapsed life alone doesn’t confirm the work is needed now.',
      basis: 'Install year + useful life has passed. Not an inspection.' });
  }
  const pg = v('payroll_growth'), rg = v('revenue_growth');
  if (pg != null && rg != null && pg - rg > 0.03) {
    out.push({ id: 'payroll_creep', severity: 'watch', metric_id: 'payroll_growth', value: pg,
      finding: `Payroll grew ${pct(pg)} while operating revenue grew ${pct(rg)}.`,
      action: 'Ask the GM to separate added hours from pay increases, by department.', basis: 'Payroll grew more than 3 points faster than revenue (a starting threshold the club can change).' });
  }
  const pv = v('payroll_variance');
  if (pv != null && pv > 0) {
    out.push({ id: 'payroll_budget', severity: 'watch', metric_id: 'payroll_variance', value: pv,
      finding: `Payroll is ${usd(pv)} over budget.`,
      action: 'Ask the GM whether the overage is seasonal staffing or a permanent change, and get a year-end forecast.', basis: 'Actual payroll above the club’s own budget.' });
  }
  // The headline: the operating result against the club's own budget first, then last year, then any
  // board target; a generic margin threshold only when the club has none of those.
  const headline = extra.totals ? operatingInsight(extra.totals, extra.targets) : null;
  const om = v('operating_margin');
  if (!headline && om != null && om < 0) {
    out.push({ id: 'op_loss', severity: 'act', metric_id: 'operating_margin', value: om,
      finding: `Operations are running at a ${pct(om)} margin (a loss before capital and depreciation).`,
      action: 'Ask the treasurer for a revised forecast and the GM for options that don’t cut member service blindly.', basis: 'Operating revenue below operating expenses for the period. No budget or prior year was imported to compare with.' });
  }
  const re = v('reinvestment');
  if (re != null && re < 1) {
    out.push({ id: 'underinvest', severity: 'watch', metric_id: 'reinvestment', value: re,
      finding: `Capital spending is ${re.toFixed(2)}× depreciation: less is being reinvested than the books depreciate this period.`,
      action: 'Compare the capital plan with the reserve study before the next budget.', basis: 'Capital spending below depreciation (1.0×). Book depreciation is an accounting estimate, not a measure of condition.' });
  }
  const ini = v('initiation_dependency');
  if (ini != null && ini > 0.5) {
    out.push({ id: 'initiation', severity: 'watch', metric_id: 'initiation_dependency', value: ini,
      finding: `${pct(ini)} of capital income comes from initiation fees, which depend on new members joining.`,
      action: 'Stress-test the capital plan with initiation income down 25% and 50%.', basis: 'More than half of capital income from initiation (a starting threshold the club can change).' });
  }
  const cd = v('cash_days');
  if (cd != null && cd < 60) {
    out.push({ id: 'liquidity', severity: 'act', metric_id: 'cash_days', value: cd,
      finding: `Operating cash covers about ${Math.round(cd)} days of expenses.`,
      action: 'Ask the treasurer to forecast cash through the low season, including payroll and large bills.', basis: 'Under 60 days of operating cash (an assumption, not a benchmark; set the club’s own target).' });
  }
  const nm = v('nonmember_share');
  if (nm != null && nm > 0.12) {
    out.push({ id: 'nonmember', severity: nm > 0.15 ? 'act' : 'watch', metric_id: 'nonmember_share', value: nm,
      finding: `Nonmember income is ${pct(nm)} of gross receipts, near the IRS social-club guideline (15% from public use).`,
      action: 'Ask the club’s CPA to review nonmember programs and camps before year end.', basis: 'IRS Publication 557: no more than 15% of gross receipts from nonmember use of facilities. Flagged from 12%.' });
  }
  if (!headline && om != null && om > 0.03) {
    out.push({ id: 'op_good', severity: 'good', metric_id: 'operating_margin', value: om,
      finding: `Operating margin is ${pct(om)} before capital.`,
      action: 'Decide whether the surplus goes to reserves before it gets absorbed into next year’s budget.', basis: 'No budget or prior year was imported, so this uses a generic starting point: an operating margin above 3%. Import the budget to compare with the club’s own plan.' });
  }
  const order = { act: 0, watch: 1, good: 2 } as const;
  const sorted = out.sort((a, b) => order[a.severity] - order[b.severity]);
  // Data problems first, then the operating result, then everything else by severity.
  const tie = sorted.filter((i) => i.id === 'tieout');
  return [...tie, ...(headline ? [headline] : []), ...sorted.filter((i) => i.id !== 'tieout')].slice(0, 5);
}

/** Board-approved financial targets, if the club has set any. */
export type Targets = { operating_result_cents?: number | null };

/** Expense categories grouped the way a GM talks about them, for "mostly payroll, repairs and utilities". */
const EXPENSE_GROUPS: [string, string[]][] = [
  ['payroll', ['payroll', 'payroll_burden']], ['repairs', ['maintenance']], ['utilities', ['utilities']], ['insurance', ['insurance']],
  ['administration', ['admin']], ['aquatics costs', ['aquatics_exp']], ['racquets costs', ['racquets_exp']], ['food & beverage costs', ['fnb_exp']],
  ['marketing', ['marketing']], ['property taxes', ['property_tax']], ['other expenses', ['other_exp']],
];
const REVENUE_GROUPS: [string, string[]][] = [
  ['dues', ['dues']], ['guest fees', ['guest_fees']], ['racquets', ['racquets_rev']], ['aquatics', ['aquatics_rev']], ['food & beverage', ['fnb_rev']],
  ['events & camps', ['events_rev']], ['nonmember programs', ['nonmember_rev']], ['other revenue', ['other_rev']],
];
const list = (xs: string[]) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);

/** The groups that explain most of a variance: up to three, each at least a tenth of it. "Mostly" only if they cover half. */
export function varianceDrivers(t: Totals, groups: [string, string[]][], direction: 1 | -1): { names: string[]; amounts: number[]; covers: number } {
  const total = groups.reduce((a, [, ks]) => a + ks.reduce((b, k) => b + (t[k] && t[k].budget != null ? t[k].actual - t[k].budget! : 0), 0), 0);
  const vs = groups.map(([name, ks]) => ({ name, v: direction * ks.reduce((b, k) => b + (t[k] && t[k].budget != null ? t[k].actual - t[k].budget! : 0), 0) }))
    .filter((x) => x.v > 0).sort((a, b) => b.v - a.v);
  const whole = Math.abs(total) || 1;
  const top = vs.filter((x) => x.v >= whole * 0.1).slice(0, 3);
  return { names: top.map((x) => x.name), amounts: top.map((x) => x.v), covers: top.reduce((a, x) => a + x.v, 0) / whole };
}

/**
 * The operating headline. Comparison order: approved budget, then the same period last year, then
 * board targets. Peer benchmarks can't be used here (Form 990s don't separate operating results),
 * and a generic margin threshold is used only when none of the club's own comparisons exist.
 * The margin is reported on its own in the basis, never as the verdict.
 */
export function operatingInsight(t: Totals, targets?: Targets): Insight | null {
  const rev = sumKind(t, 'op_rev'), exp = sumKind(t, 'op_exp');
  if (rev == null || exp == null) return null;
  const revB = sumKind(t, 'op_rev', 'budget'), expB = sumKind(t, 'op_exp', 'budget');
  const revP = sumKind(t, 'op_rev', 'prior'), expP = sumKind(t, 'op_exp', 'prior');
  const res = rev - exp;
  const resB = revB != null && expB != null ? revB - expB : null;
  const resP = revP != null && expP != null ? revP - expP : null;
  const target = targets?.operating_result_cents ?? null;
  const margin = rev ? res / rev : null;
  const noun = res >= 0 ? 'surplus' : 'loss';
  const vs = (d: number, what: string) => (d === 0 ? `on ${what}` : `${usd(Math.abs(d))} ${d < 0 ? 'below' : 'above'} ${what}`);

  const parts: string[] = [];
  if (resB != null) parts.push(vs(res - resB, 'budget'));
  if (resP != null) parts.push(vs(res - resP, 'last year'));
  if (target != null) parts.push(vs(res - target, 'the board’s target'));
  let finding = `Operating ${noun} is ${usd(Math.abs(res))}${parts.length ? `, ${list(parts)}` : ''}.`;

  if (revB != null && expB != null) {
    const rv = rev - revB, ev = exp - expB;
    const over = varianceDrivers(t, EXPENSE_GROUPS, 1), short = varianceDrivers(t, REVENUE_GROUPS, -1);
    const why = (d: ReturnType<typeof varianceDrivers>) => (d.names.length && d.covers >= 0.5 ? `, mostly ${list(d.names)}` : d.names.length ? `, spread across many lines (largest: ${d.names[0]})` : '');
    const revText = rv >= 0 ? `Revenue beat budget by ${usd(rv)}` : `Revenue came in ${usd(-rv)} under budget${why(short)}`;
    const expText = ev > 0 ? `expenses ran ${usd(ev)} over${why(over)}` : ev < 0 ? `expenses were ${usd(-ev)} under budget` : 'expenses were on budget';
    finding += ` ${revText}${(rv >= 0) === (ev > 0) ? ', but ' : ' and '}${expText}.`;
  }

  const behind = resB != null ? res < resB : resP != null ? res < resP : target != null ? res < target : null;
  const alsoBehind = resB != null && resP != null && res < resP;
  const severity: Insight['severity'] = res < 0 ? 'act' : behind == null ? (margin != null && margin > 0.03 ? 'good' : 'watch') : behind ? (alsoBehind || resP == null ? 'act' : 'watch') : 'good';
  const overrun = revB != null && expB != null && exp > expB;
  const action = behind
    ? `Ask management how much of the ${overrun ? 'expense overrun' : 'shortfall'} is temporary, and what the projected year-end ${noun === 'surplus' ? 'surplus' : 'result'} is.`
    : behind === false ? `Decide whether the ${noun === 'surplus' ? 'surplus' : 'result'} ahead of plan goes to reserves before it is absorbed into next year’s budget.`
    : res < 0 ? 'Ask the treasurer for a revised forecast and the GM for options that don’t cut member service blindly.'
    : 'Import the approved budget so the result can be judged against the club’s own plan.';
  const fmtM = (x: number | null) => (x == null ? null : pct(x));
  const mB = resB != null && revB ? fmtM(resB / revB) : null, mP = resP != null && revP ? fmtM(resP / revP) : null;
  const compared = [resB != null ? `the approved budget (${usd(resB)})` : null, resP != null ? `the same period last year (${usd(resP)})` : null, target != null ? `the board’s target (${usd(target)})` : null].filter(Boolean) as string[];
  const basis = (compared.length ? `Compared with ${list(compared)}, in that order.` : 'No budget, prior year or board target was imported, so this uses a generic starting point: an operating margin above 3%.')
    + (margin != null ? ` Operating margin ${pct(margin)}${mB || mP ? ` (${[mB ? `budget ${mB}` : null, mP ? `last year ${mP}` : null].filter(Boolean).join(', ')})` : ''}, reported separately.` : '')
    + ' Before depreciation, interest and capital.';
  return { id: 'op_result', severity, metric_id: 'operating_result', value: res, finding, action, basis };
}

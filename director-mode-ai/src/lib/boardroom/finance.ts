import { CAT } from './usfrc';

/**
 * Club financial metrics and the Treasurer's Brief triggers. Code computes every number;
 * the AI only explains. A missing input gives `null` with state 'missing', never a zero, and a
 * zero denominator gives 'undefined' rather than a made-up ratio.
 */

export type Line = { account: string; statement: 'pl' | 'bs'; category: string | null; actual_cents: number; budget_cents: number | null; prior_cents: number | null };

export type MetricState = 'verified' | 'missing' | 'undefined' | 'unreconciled';
export type Metric = { id: string; label: string; value: number | null; unit: 'USD' | 'ratio' | 'days' | 'USD_per_unit'; state: MetricState; formula: string; budget?: number | null; prior?: number | null; healthy?: string };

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

function ratio(id: string, label: string, num: number | null, den: number | null, formula: string, healthy?: string): Metric {
  if (num == null || den == null) return { id, label, value: null, unit: 'ratio', state: 'missing', formula, healthy };
  if (den === 0) return { id, label, value: null, unit: 'ratio', state: 'undefined', formula, healthy };
  return { id, label, value: num / den, unit: 'ratio', state: 'verified', formula, healthy };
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
  const result = opRev != null && opExp != null ? opRev - opExp : null;
  const resultB = opRevB != null && opExpB != null ? opRevB - opExpB : null;

  const m: Metric[] = [];
  m.push({ id: 'operating_result', label: 'Operating result (before depreciation, interest and capital)', value: result, unit: 'USD', state: result == null ? 'missing' : 'verified', formula: 'Operating revenue − operating expenses', budget: resultB });
  m.push(ratio('operating_margin', 'Operating margin', result, opRev, 'Operating result ÷ operating revenue', 'Published middle 50%: about −2% to +5%'));
  m.push(ratio('dues_dependency', 'Dues share of operating revenue', dues, opRev, 'Dues ÷ operating revenue', 'Non-golf clubs ≈ 40%; golf ≈ 50%'));
  m.push(ratio('payroll_ratio', 'Payroll cost share of revenue', payroll, opRev, '(Wages + payroll taxes & benefits) ÷ operating revenue', 'Non-golf medians ≈ 53–61%'));
  m.push(ratio('payroll_to_dues', 'Payroll relative to dues', payroll, dues, 'Total payroll ÷ dues'));
  m.push(ratio('capital_income_ratio', 'Capital income ÷ operating revenue', capRev, opRev, '(Initiation + capital dues + assessments) ÷ operating revenue', 'Non-golf ≈ 8–21%'));
  m.push(ratio('initiation_dependency', 'Initiation share of capital income', get(t, 'initiation'), capRev, 'Initiation ÷ total capital income'));

  for (const [dept, label] of [['racquets', 'Racquets'], ['aquatics', 'Aquatics'], ['fnb', 'Food & beverage']] as const) {
    const r = get(t, `${dept}_rev`), e = get(t, `${dept}_exp`);
    const net = r == null && e == null ? null : (r ?? 0) - (e ?? 0);
    m.push({ id: `${dept}_net`, label: `${label} net (revenue − direct expense)`, value: net, unit: 'USD', state: net == null ? 'missing' : 'verified', formula: `${label} revenue − ${label.toLowerCase()} direct expense (payroll allocated separately)` });
  }

  const cashOp = get(t, 'cash_operating');
  const daily = opExp != null && ctx.periodDays > 0 ? opExp / ctx.periodDays : null;
  m.push(cashOp == null || daily == null ? { id: 'cash_days', label: 'Days of operating cash', value: null, unit: 'days', state: 'missing', formula: 'Operating cash ÷ average daily operating expense', healthy: 'Suggested 60–90 days, adjusted for seasonality' }
    : daily === 0 ? { id: 'cash_days', label: 'Days of operating cash', value: null, unit: 'days', state: 'undefined', formula: 'Operating cash ÷ average daily operating expense' }
    : { id: 'cash_days', label: 'Days of operating cash', value: cashOp / daily, unit: 'days', state: 'verified', formula: 'Operating cash ÷ average daily operating expense', healthy: 'Suggested 60–90 days, adjusted for seasonality' });

  const gross = get(t, 'fixed_assets'), acc = get(t, 'accum_depreciation');
  m.push(ratio('net_to_gross_ppe', 'Net-to-gross property & equipment', gross != null && acc != null ? gross - Math.abs(acc) : null, gross, '(Gross PP&E excl. land − accumulated depreciation) ÷ gross PP&E', 'Non-golf median ≈ 47%; investigate below 40%'));
  m.push(ratio('reinvestment', 'Capital spending vs depreciation', get(t, 'capex'), get(t, 'depreciation'), 'Capital expenditures ÷ depreciation', 'Long-run ≥ 1.0×'));

  const debt = get(t, 'debt');
  m.push(debt == null || !ctx.memberUnits ? { id: 'debt_per_unit', label: 'Debt per membership', value: null, unit: 'USD_per_unit', state: debt == null ? 'missing' : 'undefined', formula: 'Loans & mortgage ÷ membership units' }
    : { id: 'debt_per_unit', label: 'Debt per membership', value: Math.abs(debt) / ctx.memberUnits, unit: 'USD_per_unit', state: 'verified', formula: 'Loans & mortgage ÷ membership units' });

  const gross_receipts = add(opRev, capRev, get(t, 'investment_income'));
  const nonmember = add(get(t, 'nonmember_rev'), get(t, 'guest_fees'));
  m.push(ratio('nonmember_share', 'Nonmember income share of gross receipts', nonmember, gross_receipts, '(Nonmember + guest revenue) ÷ gross receipts', '501(c)(7) guide: ≤15% from public use, ≤35% from all outside sources'));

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

export type Insight = { id: string; severity: 'watch' | 'act' | 'good'; finding: string; action: string; metric_id: string; value: number | null };

const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
const usd = (c: number) => `${c < 0 ? '−' : ''}$${Math.round(Math.abs(c) / 100).toLocaleString('en-US')}`;

/** The proactive "advice moments". Deterministic triggers; thresholds are starting points a club can tune. */
export function briefInsights(metrics: Metric[], extra: { reserveFirstShortYear?: number | null; deferredCents?: number; percentFunded?: number | null; balanced: boolean | null; unmapped: number }): Insight[] {
  const by = Object.fromEntries(metrics.map((m) => [m.id, m]));
  const out: Insight[] = [];
  const v = (id: string) => (by[id]?.state === 'verified' ? (by[id].value as number) : null);

  if (extra.unmapped > 0 || extra.balanced === false) {
    out.push({ id: 'tieout', severity: 'act', metric_id: 'tieout', value: null,
      finding: extra.balanced === false ? 'The balance sheet does not balance, so balance-sheet figures are held back from this brief.' : `${extra.unmapped} account${extra.unmapped === 1 ? ' is' : 's are'} not mapped to a category yet.`,
      action: 'Treasurer to finish the account mapping before this brief is approved.' });
  }
  if (extra.reserveFirstShortYear) {
    out.push({ id: 'reserve_short', severity: 'act', metric_id: 'reserve_projection', value: extra.reserveFirstShortYear,
      finding: `At the current contribution, reserves drop below the board's floor in ${extra.reserveFirstShortYear}.`,
      action: 'Ask the treasurer to model a higher capital contribution or phased projects before approving new capital work.' });
  }
  if (extra.deferredCents && extra.deferredCents > 0) {
    out.push({ id: 'deferred', severity: 'act', metric_id: 'deferred_maintenance', value: extra.deferredCents,
      finding: `${usd(extra.deferredCents)} of components are past their useful life (deferred maintenance).`,
      action: 'Ask the GM for current condition reports and quotes on the overdue items.' });
  }
  const pg = v('payroll_growth'), rg = v('revenue_growth');
  if (pg != null && rg != null && pg - rg > 0.03) {
    out.push({ id: 'payroll_creep', severity: 'watch', metric_id: 'payroll_growth', value: pg,
      finding: `Payroll grew ${pct(pg)} while operating revenue grew ${pct(rg)}.`,
      action: 'Ask the GM to separate added hours from pay increases, by department.' });
  }
  const pv = v('payroll_variance');
  if (pv != null && pv > 0) {
    out.push({ id: 'payroll_budget', severity: 'watch', metric_id: 'payroll_variance', value: pv,
      finding: `Payroll is ${usd(pv)} over budget.`,
      action: 'Ask the GM whether the overage is seasonal staffing or a permanent change, and get a year-end forecast.' });
  }
  const om = v('operating_margin');
  if (om != null && om < 0) {
    out.push({ id: 'op_loss', severity: 'act', metric_id: 'operating_margin', value: om,
      finding: `Operations are running at a ${pct(om)} margin (a loss before capital and depreciation).`,
      action: 'Ask the treasurer for a revised forecast and the GM for options that don’t cut member service blindly.' });
  }
  const re = v('reinvestment');
  if (re != null && re < 1) {
    out.push({ id: 'underinvest', severity: 'watch', metric_id: 'reinvestment', value: re,
      finding: `Capital spending is ${re.toFixed(2)}× depreciation; the facility is wearing out faster than it is being renewed.`,
      action: 'Compare the capital plan with the reserve study before the next budget.' });
  }
  const ini = v('initiation_dependency');
  if (ini != null && ini > 0.5) {
    out.push({ id: 'initiation', severity: 'watch', metric_id: 'initiation_dependency', value: ini,
      finding: `${pct(ini)} of capital income comes from initiation fees, which fall fast when the waitlist dries up.`,
      action: 'Stress-test the capital plan with initiation income down 25% and 50%.' });
  }
  const cd = v('cash_days');
  if (cd != null && cd < 60) {
    out.push({ id: 'liquidity', severity: 'act', metric_id: 'cash_days', value: cd,
      finding: `Operating cash covers about ${Math.round(cd)} days of expenses.`,
      action: 'Ask the treasurer to forecast cash through the low season, including payroll and large bills.' });
  }
  const nm = v('nonmember_share');
  if (nm != null && nm > 0.12) {
    out.push({ id: 'nonmember', severity: nm > 0.15 ? 'act' : 'watch', metric_id: 'nonmember_share', value: nm,
      finding: `Nonmember income is ${pct(nm)} of gross receipts, near the IRS social-club guideline (15% from public use).`,
      action: 'Ask the club’s CPA to review nonmember programs and camps before year end.' });
  }
  if (om != null && om > 0.03) {
    out.push({ id: 'op_good', severity: 'good', metric_id: 'operating_margin', value: om,
      finding: `Operations are ahead: a ${pct(om)} margin before capital.`,
      action: 'Decide whether the surplus goes to reserves before it gets absorbed into next year’s budget.' });
  }
  const order = { act: 0, watch: 1, good: 2 } as const;
  return out.sort((a, b) => order[a.severity] - order[b.severity]).slice(0, 5);
}

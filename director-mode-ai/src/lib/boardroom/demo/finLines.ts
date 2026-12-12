import { importFinancials, type SourceRow } from '../finImport';

/**
 * The demo club's November 2026 board package (fictional), laid out the way a controller's PDF
 * reads: page, line, account, actual, budget, prior year. The seed runs it through the real
 * importer, so every demo line carries the same audit trail a club's own upload gets: a source
 * reference ("Nov 2026 board package, Income statement p.1, line 5"), the line as written, and
 * subtotals tied back to the detail above them.
 */
const PKG = 'Nov 2026 board package';
const n = (x: number | null) => (x == null ? '' : x < 0 ? `(${Math.abs(x).toLocaleString('en-US')})` : x.toLocaleString('en-US'));

type Item = string | [string, number, number | null, number | null];
const REVENUE: Item[] = [
  ['Membership Dues', 1480000, 1470000, 1410000], ['Tennis Lessons & Programs', 210000, 195000, 188000], ['Swim Team & Lessons', 145000, 140000, 138000],
  ['Guest Fees', 38000, 40000, 36000], ['Snack Bar Sales', 62000, 65000, 60000], ['Camps & Events', 84000, 80000, 79000], ['Nonmember Program Fees', 96000, 85000, 70000],
];
const EXPENSES: Item[] = [
  ['Wages & Salaries', 960000, 925000, 890000], ['Payroll Taxes & Benefits', 132000, 125000, 118000], ['Tennis Supplies & Balls', 46000, 42000, 41000],
  ['Pool Chemicals & Supplies', 78000, 70000, 69000], ['Snack Bar Cost of Goods', 44000, 45000, 42000], ['Repairs & Maintenance', 210000, 180000, 170000],
  ['Utilities', 165000, 150000, 148000], ['Accounting & Administrative', 120000, 118000, 112000], ['Insurance', 112000, 100000, 92000],
  ['Property Taxes', 28000, 28000, 27000], ['Marketing & Member Relations', 12000, 15000, 11000],
];
const CAPITAL: Item[] = [['Initiation Fees', 120000, 150000, 165000], ['Capital Dues', 172800, 172800, 172800], ['Interest Income', 3500, 3000, 2800]];
const NONOP: Item[] = [['Interest Expense', 71000, 72000, 75000], ['Depreciation', 165000, 165000, 160000], ['Capital Expenditures', 95000, 140000, 120000]];
const ASSETS: Item[] = [['Operating Checking', 182000, null, null], ['Reserve Savings', 310000, null, null], ['Land', 400000, null, null], ['Buildings, Courts & Equipment', 4650000, null, null], ['Accumulated Depreciation', -2050000, null, null], ['Accounts Receivable', 28000, null, null]];
const LIABS: Item[] = [['Mortgage Loan', 1540000, null, null], ['Accounts Payable & Accrued', 64000, null, null], ['Deferred Dues', 41000, null, null]];
const EQUITY: Item[] = [['Net Assets', 1875000, null, null]];

const sum = (xs: Item[], i: 1 | 2 | 3) => xs.reduce((a, x) => a + (typeof x === 'string' ? 0 : (x[i] ?? 0)), 0);
const section = (title: string, xs: Item[], withTotals = true): Item[] =>
  [title, ...xs, ...(withTotals ? [[`Total ${title.toLowerCase()}`, sum(xs, 1), xs.some((x) => typeof x !== 'string' && x[2] != null) ? sum(xs, 2) : null, xs.some((x) => typeof x !== 'string' && x[3] != null) ? sum(xs, 3) : null] as Item] : [])];

const PAGES: { name: string; head: string[]; items: Item[] }[] = [
  { name: 'Income statement p.1', head: ['Account', 'Actual', 'Budget', 'Prior year'], items: [...section('Operating revenue', REVENUE), ...section('Operating expenses', EXPENSES), ['Net operating surplus', sum(REVENUE, 1) - sum(EXPENSES, 1), sum(REVENUE, 2) - sum(EXPENSES, 2), sum(REVENUE, 3) - sum(EXPENSES, 3)]] },
  { name: 'Income statement p.2', head: ['Account', 'Actual', 'Budget', 'Prior year'], items: [...section('Capital and investment income', CAPITAL), ...section('Non-operating and capital spending', NONOP)] },
  { name: 'Balance sheet p.3', head: ['Account', 'Balance'], items: [...section('Assets', ASSETS), ...section('Liabilities', LIABS), ...section('Equity', EQUITY, false), ['Total liabilities and equity', sum(LIABS, 1) + sum(EQUITY, 1), null, null]] },
];

/** The package as source rows, referenced by page and line. */
export function demoPackageRows(): SourceRow[] {
  const out: SourceRow[] = [];
  for (const p of PAGES) {
    let line = 1;
    out.push({ ref: `${PKG}, ${p.name}, line ${line++}`, cells: p.head });
    for (const it of p.items) {
      const cells = typeof it === 'string' ? [it] : p.head.length === 2 ? [it[0], n(it[1])] : [it[0], n(it[1]), n(it[2]), n(it[3])];
      out.push({ ref: `${PKG}, ${p.name}, line ${line++}`, cells });
    }
  }
  return out;
}

/** The demo package after the real importer: lines with categories and source references, and the import check. */
export function demoFinancialPackage() {
  return importFinancials(demoPackageRows(), 'auto');
}

export const DEMO_PACKAGE_FILE = `${PKG} (fictional sample).pdf`;

import { guessCategory } from './usfrc';

/**
 * Read a financial package exported to CSV (QuickBooks "Budget vs. Actuals" / P&L / Balance
 * Sheet exports, or a hand-made sheet). Finds the account column and the actual / budget /
 * prior-year columns by header name, skips total and header rows, and guesses each line's
 * category for the treasurer to confirm.
 */

export type ImportLine = { account: string; statement: 'pl' | 'bs'; category: string | null; actual_cents: number; budget_cents: number | null; prior_cents: number | null };

export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], cell = '', q = false;
  const s = text.replace(/\r\n?/g, '\n');
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) {
      if (c === '"' && s[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') q = false;
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === ',' || c === '\t') { row.push(cell); cell = ''; }
    else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((x) => x.trim()));
}

export function money(raw: string | undefined): number | null {
  if (raw == null) return null;
  let t = raw.trim();
  if (!t || t === '-' || t === '—') return null;
  const neg = /^\(.*\)$/.test(t) || t.startsWith('-');
  t = t.replace(/[()$,\s-]/g, '');
  if (!/^\d*\.?\d+$/.test(t)) return null;
  const v = Math.round(parseFloat(t) * 100);
  return neg ? -v : v;
}

export function importFinancials(text: string, statementHint: 'pl' | 'bs' | 'auto' = 'auto'): { lines: ImportLine[]; skipped: number; columns: Record<string, number> } {
  const rows = parseCsv(text);
  let headerIdx = rows.findIndex((r) => r.some((c) => /actual|amount|total|balance|ytd|budget/i.test(c)));
  if (headerIdx < 0) headerIdx = 0;
  const h = rows[headerIdx].map((c) => c.trim().toLowerCase());
  const find = (re: RegExp) => h.findIndex((c) => re.test(c));
  const cols = {
    account: Math.max(0, find(/account|description|category|name|line/)),
    actual: find(/^(actual|amount|total|balance|ytd actual|ytd)$|actual/),
    budget: find(/budget/),
    prior: find(/prior|last year|py\b|previous/),
    statement: find(/^statement$|^type$/),
  };
  if (cols.actual < 0) cols.actual = h.findIndex((_, i) => i !== cols.account && i !== cols.budget && i !== cols.prior);
  const lines: ImportLine[] = [];
  let skipped = 0;
  let section: 'pl' | 'bs' = statementHint === 'bs' ? 'bs' : 'pl';
  for (const r of rows.slice(headerIdx + 1)) {
    const account = (r[cols.account] ?? '').trim();
    if (/^(assets|liabilities|equity|liabilities and equity|balance sheet)/i.test(account) && statementHint === 'auto') section = 'bs';
    if (/^(income|revenue|expenses?|profit and loss|ordinary income)/i.test(account) && statementHint === 'auto') section = 'pl';
    const actual = money(r[cols.actual]);
    if (!account || actual == null || /^total\b|net (income|operating)|gross profit|^net\b/i.test(account)) { skipped++; continue; }
    const st = cols.statement >= 0 && /bs|balance/i.test(r[cols.statement] ?? '') ? 'bs' : cols.statement >= 0 && /pl|p&l|income/i.test(r[cols.statement] ?? '') ? 'pl' : section;
    const clean = account.replace(/^\d+[\s.-]+/, '').trim();
    lines.push({ account: clean, statement: st, category: guessCategory(clean, st), actual_cents: st === 'pl' ? Math.abs(actual) : actual, budget_cents: cols.budget >= 0 ? (money(r[cols.budget]) == null ? null : Math.abs(money(r[cols.budget])!)) : null, prior_cents: cols.prior >= 0 ? (money(r[cols.prior]) == null ? null : Math.abs(money(r[cols.prior])!)) : null });
  }
  return { lines, skipped, columns: cols };
}

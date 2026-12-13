import { CAT, guessCategory } from './usfrc';

/**
 * Read a club's financial package: CSV, Excel (.xlsx, every sheet) or a PDF with a text layer.
 * QuickBooks "Budget vs. Actuals" / P&L / Balance Sheet exports, Jonas or Clubessential reports, or a
 * hand-made sheet all work: the account column and the actual / budget / prior-year columns are found
 * by header name.
 *
 * What the importer promises (and tests in finImport.test.ts):
 *  - Every imported line keeps a source reference (sheet and row, page and line, or CSV row) and the
 *    row as written.
 *  - Headings are skipped. Subtotal and total rows are not imported: each one is tied back to the
 *    detail lines above it, and any that doesn't tie is reported.
 *  - Negative amounts keep their sign, whether written -1,200 or (1,200). If a file shows every
 *    expense as a negative number, expense signs are flipped once and the report says so.
 *  - Lines that need a look (negative amounts, an account appearing twice, no actual figure) are
 *    flagged for the treasurer rather than silently changed.
 * Duplicate periods and revised figures are handled where the import is saved (fin_import): a second
 * import of the same period is a revision, which sends the brief back for approval.
 */

export type ImportLine = {
  account: string; statement: 'pl' | 'bs'; category: string | null;
  actual_cents: number; budget_cents: number | null; prior_cents: number | null;
  source_ref: string; source_text: string; flags: string[];
};
export type SourceRow = { ref: string; cells: string[] };
export type Column = 'actual' | 'budget' | 'prior';
export type TieOut = { label: string; ref: string; column: Column; stated: number; computed: number; ok: boolean; lines: number };
export type Skipped = { ref: string; text: string; reason: string };
export type ImportReport = {
  lines: number; skipped: Skipped[]; ties: TieOut[]; untied: number;
  flagged: { ref: string; account: string; flags: string[] }[];
  signNote: string | null;
  totals: Record<'pl' | 'bs', { actual: number; budget: number | null; prior: number | null; lines: number }>;
};

/** First line of text produced by xlsxToRefCsv / pdfToRefCsv: column 1 of every row is its source reference. */
export const REF_MARKER = '#source-refs';

export function parseCsv(text: string): string[][] {
  return parseCsvRows(text).map((r) => r.cells);
}

/** CSV records with the file line each starts on (quoted cells may span lines). */
export function parseCsvRows(text: string): { line: number; cells: string[] }[] {
  const out: { line: number; cells: string[] }[] = [];
  let row: string[] = [], cell = '', q = false, line = 1, start = 1;
  const s = text.replace(/\r\n?/g, '\n');
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) {
      if (c === '"' && s[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') q = false;
      else { if (c === '\n') line++; cell += c; }
    } else if (c === '"') q = true;
    else if (c === ',' || c === '\t') { row.push(cell); cell = ''; }
    else if (c === '\n') { row.push(cell); out.push({ line: start, cells: row }); row = []; cell = ''; line++; start = line; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell); out.push({ line: start, cells: row }); }
  return out.filter((r) => r.cells.some((x) => x.trim()));
}

/** "$1,234.50", "-1,234", "(1,234)", "1,234-" and "−1,234" → cents. Blank, "-" and "—" → null. */
export function money(raw: string | number | undefined | null): number | null {
  if (raw == null) return null;
  if (typeof raw === 'number') return Number.isFinite(raw) ? Math.round(raw * 100) : null;
  let t = raw.trim().replace(/[−–]/g, '-');
  if (!t || t === '-' || t === '—') return null;
  const neg = /^\(.*\)$/.test(t) || t.startsWith('-') || /^\$?-/.test(t) || /-$/.test(t);
  t = t.replace(/[()$,\s-]/g, '');
  if (!/^\d*\.?\d+$/.test(t)) return null;
  const v = Math.round(parseFloat(t) * 100);
  return neg ? -v : v;
}

const usd = (c: number) => `${c < 0 ? '−' : ''}$${(Math.abs(c) / 100).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
const norm = (s: string) => s.toLowerCase().replace(/^\d+[\s.·:-]+/, '').replace(/[^a-z0-9&]+/g, ' ').trim();
const HEADER_WORDS = /^(actual|actuals|amount|total|balance|ytd|ytd actual|budget|prior|prior year|last year|py|previous|current|month|mtd)\b/i;
const DERIVED = /^(net (income|operating income|ordinary income|other income|surplus|loss|operating (surplus|result))|gross (profit|margin)|(increase|decrease|change) in net assets)\b/i;
const EXPENSE_KINDS = new Set(['op_exp', 'non_op_exp', 'capex']);

function toSourceRows(input: string | SourceRow[]): SourceRow[] {
  if (Array.isArray(input)) return input;
  const text = input.replace(/^﻿/, '');
  if (text.startsWith(REF_MARKER)) {
    return parseCsvRows(text.slice(text.indexOf('\n') + 1)).map((r) => ({ ref: r.cells[0] || `Row ${r.line}`, cells: r.cells.slice(1) }));
  }
  return parseCsvRows(text).map((r) => ({ ref: `Row ${r.line}`, cells: r.cells }));
}

/** Rows grouped by sheet ("Sheet1 row 4" → "Sheet1") so each sheet finds its own header row. */
function blocks(rows: SourceRow[]): SourceRow[][] {
  const out: SourceRow[][] = [];
  let key: string | null = null;
  for (const r of rows) {
    const k = r.ref.replace(/\s*(row|line)\s*\d+$/i, '').replace(/^Page \d+$/i, 'pdf');
    if (k !== key) { out.push([]); key = k; }
    out[out.length - 1].push(r);
  }
  return out;
}

function isHeaderRow(r: SourceRow): boolean {
  return r.cells.filter((c) => c.trim()).length >= 2 && r.cells.some((c) => HEADER_WORDS.test(c.trim())) && r.cells.every((c) => money(c) == null || /^(19|20)\d\d$/.test(c.trim()));
}

type Cols = { account: number; actual: number; budget: number; prior: number; statement: number };

/** A column-header cell: short, and a column word ("Actual", "Prior Year"), not a title like "Budget vs. Actuals, January – November". */
const headerCell = (c: string) => c.trim().length <= 24 && HEADER_WORDS.test(c.trim());

function findHeader(rows: SourceRow[]): { idx: number; cols: Cols } {
  // The best header row, not the first: a title split by a comma ("Budget vs. Actuals, Jan - Nov 2026")
  // can look like a header, but the real one has more column words, and usually an "Account" column.
  let idx = -1, best = 0;
  rows.forEach((r, i) => {
    if (!isHeaderRow(r)) return;
    const score = r.cells.filter(headerCell).length * 2 + (r.cells.some((c) => /^(account|description|name|line item)s?$/i.test(c.trim())) ? 1 : 0);
    if (score > best) { best = score; idx = i; }
  });
  const h = idx >= 0 ? rows[idx].cells.map((c) => c.trim().toLowerCase()) : [];
  const find = (re: RegExp) => h.findIndex((c) => re.test(c));
  let account = find(/account|description|category|name|line item|^line$/);
  if (account < 0) account = h.findIndex((c) => !c) >= 0 ? h.findIndex((c) => !c) : 0;
  const cols: Cols = {
    account,
    actual: find(/^(actual|actuals|amount|total|balance|ytd actual|ytd|current|mtd)$|actual/),
    budget: find(/budget/),
    prior: find(/prior|last year|^py\b|previous/),
    statement: find(/^statement$|^type$/),
  };
  if (cols.budget === cols.actual) cols.budget = -1;
  if (cols.prior === cols.actual) cols.prior = -1;
  if (cols.actual < 0) cols.actual = idx >= 0 ? h.findIndex((_, i) => i !== cols.account && i !== cols.budget && i !== cols.prior && i !== cols.statement) : 1;
  if (idx < 0) { idx = -1; cols.account = 0; cols.actual = 1; }
  return { idx, cols };
}

export function importFinancials(input: string | SourceRow[], statementHint: 'pl' | 'bs' | 'auto' = 'auto'): { lines: ImportLine[]; skipped: number; columns: Record<string, number>; report: ImportReport } {
  const all = toSourceRows(input);
  const lines: ImportLine[] = [];
  const skipped: Skipped[] = [];
  const ties: TieOut[] = [];
  const raw: { actual: number; budget: number | null; prior: number | null; expenseSection: boolean }[] = []; // as written, for tie-outs and sign detection
  let columns: Record<string, number> = {};

  for (const block of blocks(all)) {
    const { idx, cols } = findHeader(block);
    columns = cols;
    if (idx >= 0) for (const r of block.slice(0, idx)) skipped.push({ ref: r.ref, text: r.cells.filter(Boolean).join(' · '), reason: 'Title or heading above the column headers' });
    if (idx >= 0) skipped.push({ ref: block[idx].ref, text: block[idx].cells.filter(Boolean).join(' · '), reason: 'Column headers' });
    let section: 'pl' | 'bs' = statementHint === 'bs' ? 'bs' : 'pl';
    const blockStart = lines.length;
    const stack: { name: string; start: number }[] = [];
    let boundaries: number[] = [blockStart];

    for (const r of block.slice(idx + 1)) {
      const account = (r.cells[cols.account] ?? '').trim();
      const text = r.cells.map((c) => c.trim()).filter(Boolean).join(' · ');
      const actual = money(r.cells[cols.actual]);
      const budget = cols.budget >= 0 ? money(r.cells[cols.budget]) : null;
      const prior = cols.prior >= 0 ? money(r.cells[cols.prior]) : null;
      if (statementHint === 'auto') {
        if (/^(total )?(assets|liabilities|equity|liabilities and (equity|net assets)|balance sheet|statement of financial position)\b/i.test(account) && !/^total/i.test(account)) section = 'bs';
        if (/^(income|revenue|expenses?|profit and loss|ordinary income|statement of activities|income statement)\b/i.test(account)) section = 'pl';
      }

      if (isHeaderRow(r)) { skipped.push({ ref: r.ref, text, reason: 'Column headers (repeated)' }); continue; }
      if (account && actual == null && budget == null && prior == null) {
        stack.push({ name: norm(account), start: lines.length });
        boundaries.push(lines.length);
        skipped.push({ ref: r.ref, text, reason: 'Section heading' });
        continue;
      }
      if (!account) { skipped.push({ ref: r.ref, text, reason: actual != null ? 'Amount with no account name' : 'Blank row' }); continue; }

      if (/^total\b/i.test(account)) {
        const name = norm(account.replace(/^total\s*(for\s*)?/i, ''));
        let i = stack.length - 1;
        while (i >= 0 && stack[i].name !== name) i--;
        const spans = i >= 0 ? [stack[i].start] : [...new Set(boundaries)].sort((a, b) => b - a);
        for (const [col, stated] of [['actual', actual], ['budget', budget], ['prior', prior]] as [Column, number | null][]) {
          if (stated == null) continue;
          const sumFrom = (from: number) => raw.slice(from).reduce((a, x) => a + (col === 'actual' ? x.actual : (x[col] ?? 0)), 0);
          const hit = spans.find((from) => sumFrom(from) === stated);
          const from = hit ?? spans[0];
          ties.push({ label: account, ref: r.ref, column: col, stated, computed: sumFrom(from), ok: hit != null, lines: raw.length - from });
        }
        if (i >= 0) stack.length = i;
        boundaries.push(lines.length);
        skipped.push({ ref: r.ref, text, reason: 'Subtotal or total: tied back to the lines above, not imported' });
        continue;
      }
      if (DERIVED.test(account)) { skipped.push({ ref: r.ref, text, reason: 'Calculated line (net income, gross profit): not imported' }); continue; }

      const st: 'pl' | 'bs' = cols.statement >= 0 && /bs|balance/i.test(r.cells[cols.statement] ?? '') ? 'bs' : cols.statement >= 0 && /pl|p&l|income/i.test(r.cells[cols.statement] ?? '') ? 'pl' : section;
      const clean = account.replace(/^\d+[\s.·:-]+/, '').trim();
      const flags: string[] = [];
      const category = guessCategory(clean, st);
      if (actual == null) flags.push('No actual figure in the file; imported as $0');
      // Accumulated depreciation is normally printed as a negative (a contra-asset): not worth a flag.
      if ((actual ?? 0) < 0 && category !== 'accum_depreciation') flags.push(`Negative amount (${usd(actual!)}): check it’s a credit or refund, not a sign error`);
      if (lines.some((l) => l.statement === st && norm(l.account) === norm(clean))) flags.push('This account appears more than once in the file');
      const expenseSection = stack.some((x) => /expens|cost/.test(x.name));
      raw.push({ actual: actual ?? 0, budget, prior, expenseSection });
      lines.push({ account: clean, statement: st, category, actual_cents: actual ?? 0, budget_cents: budget, prior_cents: prior, source_ref: r.ref, source_text: text, flags });
    }
  }

  // Sign convention: some packages print every expense as a negative number. Flip those once, and say so.
  let signNote: string | null = null;
  const isExp = (l: ImportLine, i: number) => l.statement === 'pl' && ((l.category && EXPENSE_KINDS.has(CAT[l.category]?.kind)) || raw[i].expenseSection);
  const exp = lines.map((l, i) => ({ l, i })).filter(({ l, i }) => isExp(l, i) && l.actual_cents !== 0);
  if (exp.length >= 2 && exp.filter(({ l }) => l.actual_cents < 0).length > exp.length / 2) {
    for (const { l } of exp) {
      l.actual_cents = -l.actual_cents;
      if (l.budget_cents != null) l.budget_cents = -l.budget_cents;
      if (l.prior_cents != null) l.prior_cents = -l.prior_cents;
      l.flags = l.flags.filter((f) => !f.startsWith('Negative amount'));
      if (l.actual_cents < 0) l.flags.push('Shown as a positive expense in a file that prints expenses as negatives: check it');
    }
    signNote = `The file shows expenses as negative numbers, so the sign of ${exp.length} expense lines was flipped to positive. Totals are tied to the file as written.`;
  }

  const totals = { pl: { actual: 0, budget: null as number | null, prior: null as number | null, lines: 0 }, bs: { actual: 0, budget: null as number | null, prior: null as number | null, lines: 0 } };
  for (const l of lines) {
    const t = totals[l.statement];
    t.actual += l.actual_cents; t.lines++;
    if (l.budget_cents != null) t.budget = (t.budget ?? 0) + l.budget_cents;
    if (l.prior_cents != null) t.prior = (t.prior ?? 0) + l.prior_cents;
  }
  const report: ImportReport = {
    lines: lines.length, skipped, ties, untied: ties.filter((t) => !t.ok).length,
    flagged: lines.filter((l) => l.flags.length).map((l) => ({ ref: l.source_ref, account: l.account, flags: l.flags })),
    signNote, totals,
  };
  return { lines, skipped: skipped.length, columns, report };
}

const q = (v: string) => (/[",\n\t]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
/** Source rows → text the importer reads back with references intact (this is what travels from upload to import). */
export function toRefCsv(rows: SourceRow[]): string {
  return [REF_MARKER, ...rows.map((r) => [r.ref, ...r.cells].map((c) => q(String(c ?? ''))).join(','))].join('\n');
}

/** Every sheet of a workbook, one source row per non-empty row, referenced "Sheet row N". Formulas give their saved result. */
export async function xlsxRows(buf: Buffer | ArrayBuffer | Uint8Array): Promise<SourceRow[]> {
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf as any);
  const out: SourceRow[] = [];
  wb.eachSheet((ws) => {
    ws.eachRow({ includeEmpty: false }, (row, n) => {
      const cells: string[] = [];
      for (let c = 1; c <= ws.columnCount; c++) {
        const v: any = row.getCell(c).value;
        let s: any = v;
        if (v && typeof v === 'object') s = v instanceof Date ? v.toISOString().slice(0, 10) : 'result' in v ? v.result : 'richText' in v ? v.richText.map((x: any) => x.text).join('') : v.text ?? '';
        if (s && typeof s === 'object' && 'error' in s) s = '';
        cells.push(s == null ? '' : String(s).trim());
      }
      while (cells.length && !cells[cells.length - 1]) cells.pop();
      if (cells.some(Boolean)) out.push({ ref: `${ws.name} row ${n}`, cells });
    });
  });
  return out;
}

const NUMERIC = /^\(?[-−]?\$?\s?[\d,]+(\.\d+)?\)?-?$/;

/**
 * A PDF statement's text layer, line by line, split into cells by the gaps between words, with each
 * number placed under the column header it sits beneath (so a blank budget column stays blank).
 * Referenced "Page P line L". Scanned PDFs have no text layer and give no rows.
 */
export async function pdfRows(buf: Buffer | ArrayBuffer | Uint8Array): Promise<SourceRow[]> {
  const { getDocumentProxy } = await import('unpdf');
  const pdf = await getDocumentProxy(new Uint8Array(buf as any));
  const out: SourceRow[] = [];
  for (let p = 1; p <= pdf.numPages; p++) {
    const page = await pdf.getPage(p);
    const tc = await page.getTextContent();
    type It = { x: number; y: number; w: number; s: string };
    const items: It[] = (tc.items as any[]).filter((it) => typeof it.str === 'string' && it.str.trim()).map((it) => ({ x: it.transform[4], y: it.transform[5], w: it.width ?? 0, s: it.str }));
    const linesY: It[][] = [];
    for (const it of items.sort((a, b) => b.y - a.y || a.x - b.x)) {
      const l = linesY.find((xs) => Math.abs(xs[0].y - it.y) <= 2);
      if (l) l.push(it); else linesY.push([it]);
    }
    let header: { name: string; right: number }[] | null = null;
    linesY.forEach((l, li) => {
      l.sort((a, b) => a.x - b.x);
      const cells: { s: string; left: number; right: number }[] = [];
      for (const it of l) {
        const last = cells[cells.length - 1];
        const gap = last ? it.x - last.right : Infinity;
        if (last && gap < 4 && !(NUMERIC.test(it.s.trim()) && !NUMERIC.test(last.s.trim()) && gap > 1.5)) { last.s += (gap > 0.8 ? ' ' : '') + it.s; last.right = it.x + it.w; }
        else cells.push({ s: it.s, left: it.x, right: it.x + it.w });
      }
      const texts = cells.map((c) => c.s.trim());
      const ref = `Page ${p} line ${li + 1}`;
      if (texts.some(headerCell) && texts.every((t) => !NUMERIC.test(t) || /^(19|20)\d\d$/.test(t))) {
        header = cells.filter((c) => headerCell(c.s) || /^(19|20)\d\d$/.test(c.s.trim())).map((c) => ({ name: c.s.trim(), right: c.right }));
        out.push({ ref, cells: ['Account', ...header.map((h) => h.name)] });
        return;
      }
      const label = cells.filter((c) => !NUMERIC.test(c.s.trim())).map((c) => c.s.trim()).join(' ');
      const nums = cells.filter((c) => NUMERIC.test(c.s.trim()));
      if (header && nums.length) {
        const row = new Array(header.length).fill('');
        for (const n of nums) {
          let best = 0;
          header.forEach((h, i) => { if (Math.abs(h.right - n.right) < Math.abs(header![best].right - n.right)) best = i; });
          row[best] = n.s.trim();
        }
        out.push({ ref, cells: [label, ...row] });
      } else out.push({ ref, cells: [label, ...nums.map((n) => n.s.trim())] });
    });
  }
  return out;
}

type Cmp = { account: string; statement: string; actual_cents: number | string; budget_cents: number | string | null; prior_cents: number | string | null };
const lineKey = (l: { account: string; statement: string }) => `${l.statement}|${l.account.toLowerCase()}`;
/**
 * What a revised import changed, line by line (keyed by statement and account name). An account
 * listed twice is compared by its total, so removing a duplicate shows as a change, not a mystery.
 */
export function revisionDiff(before: Cmp[], after: Cmp[]) {
  const roll = (xs: Cmp[]) => {
    const m = new Map<string, { account: string; actual: number; budget: number | null; prior: number | null; n: number }>();
    for (const l of xs) {
      const k = lineKey(l);
      const x = m.get(k) ?? { account: l.account, actual: 0, budget: null as number | null, prior: null as number | null, n: 0 };
      x.actual += Number(l.actual_cents);
      if (l.budget_cents != null) x.budget = (x.budget ?? 0) + Number(l.budget_cents);
      if (l.prior_cents != null) x.prior = (x.prior ?? 0) + Number(l.prior_cents);
      x.n++;
      m.set(k, x);
    }
    return m;
  };
  const b = roll(before), a = roll(after);
  const changed = Array.from(a.entries()).filter(([k, x]) => { const o = b.get(k); return o && (o.actual !== x.actual || o.budget !== x.budget || o.prior !== x.prior || o.n !== x.n); })
    .map(([k, x]) => ({ account: x.account, before: b.get(k)!.actual, after: x.actual }));
  const added = Array.from(a.entries()).filter(([k]) => !b.has(k)).map(([, x]) => x.account);
  const removed = Array.from(b.entries()).filter(([k]) => !a.has(k)).map(([, x]) => x.account);
  return { changed, added, removed, key: lineKey };
}

/**
 * One month's statements can arrive in two files (the guided upload: the income statement, then the balance
 * sheet). fin_import with keep_other replaces only the statements in the new file and keeps the rest; this
 * keeps the import check honest for that: the report says which file each statement came from, its tie-outs
 * and flagged lines, and the combined figures the Financials page shows.
 *
 * `parts` records each file's own report and the statements it still supplies. A report from before parts
 * existed counts as one part supplying whatever statements it imported. When a part supplied both statements
 * and one is replaced, its tie-outs stay listed (they can't be told apart by statement); its totals are dropped
 * for the replaced statement.
 */
type Statement = 'pl' | 'bs';
type ReportPart = { statements: Statement[]; source: string | null; report: ImportReport };
const STATEMENTS: Statement[] = ['pl', 'bs'];
const core = (r: any): ImportReport => {
  const { parts: _p, by_statement: _b, revision: _r, ...rest } = r ?? {};
  return rest as ImportReport;
};
export function mergeStatementReports(old: any, oldSource: string | null, neu: ImportReport, newStatements: Statement[], newSource: string | null) {
  const oldParts: ReportPart[] = old?.parts ?? (old ? [{ statements: STATEMENTS.filter((st) => (old.totals?.[st]?.lines ?? 0) > 0), source: oldSource, report: core(old) }] : []);
  const parts: ReportPart[] = [
    ...oldParts.map((p) => ({ ...p, statements: p.statements.filter((st) => !newStatements.includes(st)) })).filter((p) => p.statements.length),
    { statements: newStatements, source: newSource, report: core(neu) },
  ];
  const owner = (st: Statement) => parts.find((p) => p.statements.includes(st)) ?? null;
  const zero = { actual: 0, budget: null, prior: null, lines: 0 };
  const totals = Object.fromEntries(STATEMENTS.map((st) => [st, owner(st)?.report.totals?.[st] ?? zero])) as ImportReport['totals'];
  const by_statement = Object.fromEntries(STATEMENTS.filter((st) => owner(st)).map((st) => {
    const p = owner(st)!;
    // A file that supplied both statements: its tie-outs count once, against the income statement.
    const first = p.statements[0] === st;
    return [st, { source: p.source, untied: first ? p.report.untied ?? 0 : 0, flagged: first ? (p.report.flagged ?? []).length : 0 }];
  }));
  const report: ImportReport & { parts: ReportPart[]; by_statement: typeof by_statement } = {
    lines: STATEMENTS.reduce((a, st) => a + (totals[st]?.lines ?? 0), 0),
    skipped: parts.flatMap((p) => p.report.skipped ?? []),
    ties: parts.flatMap((p) => p.report.ties ?? []),
    untied: parts.reduce((a, p) => a + (p.report.untied ?? 0), 0),
    flagged: parts.flatMap((p) => p.report.flagged ?? []),
    signNote: Array.from(new Set(parts.map((p) => p.report.signNote).filter(Boolean))).join(' ') || null,
    totals, parts, by_statement,
  };
  const sources = Array.from(new Set(parts.map((p) => p.source).filter(Boolean))) as string[];
  return { report, sourceLabel: sources.join(' and ').slice(0, 200) || null };
}

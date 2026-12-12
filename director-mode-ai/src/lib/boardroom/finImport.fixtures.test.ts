import { readFileSync } from 'fs';
import { join } from 'path';
import { describe, expect, test } from 'vitest';
import { importFinancials, pdfRows, revisionDiff, toRefCsv, xlsxRows } from './finImport';

/**
 * The synthetic statements in __fixtures__ (made by scripts/boardroom-fin-fixtures.mjs), read the way
 * an upload is: Excel and PDF go through xlsxRows / pdfRows → toRefCsv, a CSV as text. All three carry
 * a wrong total, two negatives, a duplicate account, and swim revenue named "...Lessons".
 */
const F = join(__dirname, '__fixtures__');
const $ = (d: number) => Math.round(d * 100);
const P_AND_L = ['Membership Dues', 'Dues Refunds', 'Tennis Lessons', 'Swim Team & Lessons', 'Guest Fees', 'Wages', 'Payroll Taxes', 'Pool Chemicals', 'Repairs & Maintenance', 'Utilities', 'Utilities', 'Insurance Refund'];

async function load(kind: 'csv' | 'xlsx' | 'pdf', name = 'maple-hollow-nov-2026') {
  const buf = readFileSync(join(F, `${name}.${kind}`));
  if (kind === 'csv') return importFinancials(buf.toString('utf8'));
  return importFinancials(toRefCsv(kind === 'xlsx' ? await xlsxRows(buf) : await pdfRows(buf)));
}

describe.each(['csv', 'xlsx', 'pdf'] as const)('%s statement', (kind) => {
  test('detail lines only, each with its source reference and the row as written', async () => {
    const x = await load(kind);
    expect(x.lines.filter((l) => l.statement === 'pl').map((l) => l.account)).toEqual(P_AND_L);
    const dues = x.lines[0];
    expect([dues.actual_cents, dues.budget_cents, dues.prior_cents]).toEqual([$(900000), $(890000), $(860000)]);
    expect(dues.source_ref).toMatch(kind === 'csv' ? /^Row 5$/ : kind === 'xlsx' ? /^P&L row 5$/ : /^Page 1 line \d+$/);
    for (const l of x.lines) { expect(l.source_ref).toBeTruthy(); expect(l.source_text).toContain(l.account); }
  }, 30_000);

  test('the title row with a comma is not mistaken for the column headers', async () => {
    const x = await load(kind);
    expect(x.report.skipped.some((s) => /Budget vs\. Actuals/.test(s.text) && /Title|heading/.test(s.reason))).toBe(true);
    expect(x.lines.find((l) => l.account === 'Tennis Lessons')!.budget_cents).toBe($(110000));
  }, 30_000);

  test('the wrong Total Expense is reported, off by $4,500; the right totals tie', async () => {
    const x = await load(kind);
    const bad = x.report.ties.filter((t) => !t.ok);
    expect(bad).toHaveLength(1);
    expect(bad[0]).toMatchObject({ label: 'Total Expense', column: 'actual', stated: $(700000), computed: $(695500) });
    expect(x.report.ties.filter((t) => t.label === 'Total Income').every((t) => t.ok)).toBe(true);
  }, 30_000);

  test('negatives keep their sign and are flagged; the duplicate is flagged, not merged; swim maps to aquatics', async () => {
    const x = await load(kind);
    const by = (a: string) => x.lines.filter((l) => l.account === a);
    expect(by('Dues Refunds')[0].actual_cents).toBe(-$(3200));
    expect(by('Insurance Refund')[0].actual_cents).toBe(-$(2000));
    expect(by('Dues Refunds')[0].flags.join()).toMatch(/Negative amount/);
    expect(by('Utilities')).toHaveLength(2);
    expect(by('Utilities')[1].flags.join()).toMatch(/more than once/);
    expect(by('Swim Team & Lessons')[0].category).toBe('aquatics_rev');
    expect(by('Tennis Lessons')[0].category).toBe('racquets_rev');
    expect(x.report.signNote).toBeNull();
  }, 30_000);
});

test('the Excel balance sheet ties, accumulated depreciation is not flagged', async () => {
  const x = await load('xlsx');
  const bs = x.lines.filter((l) => l.statement === 'bs');
  expect(bs.map((l) => l.source_ref)).toContain('Balance Sheet row 4');
  expect(x.report.ties.filter((t) => /Assets|Liabilities/.test(t.label)).every((t) => t.ok)).toBe(true);
  expect(bs.find((l) => l.account === 'Accumulated Depreciation')!.flags).toEqual([]);
}, 30_000);

test('the revised CSV: swim revenue changed, the duplicate removed, every total now ties', async () => {
  const before = await load('csv');
  const after = await load('csv', 'maple-hollow-nov-2026-revised');
  expect(after.report.untied).toBe(0);
  const d = revisionDiff(before.lines, after.lines);
  expect(d.changed).toEqual([
    { account: 'Swim Team & Lessons', before: $(80000), after: $(85000) },
    { account: 'Utilities', before: $(41500), after: $(40000) },
  ]);
  expect(d.added).toEqual([]);
  expect(d.removed).toEqual([]);
});

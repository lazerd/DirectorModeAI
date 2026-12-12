import { describe, expect, test } from 'vitest';
import { importFinancials, money, pdfRows, toRefCsv, xlsxRows } from './finImport';

const $ = (d: number) => Math.round(d * 100);

describe('money', () => {
  test('negatives in every common form', () => {
    expect(money('(1,200)')).toBe(-$(1200));
    expect(money('-1,200.50')).toBe(-$(1200.5));
    expect(money('$-75')).toBe(-$(75));
    expect(money('1,200-')).toBe(-$(1200));
    expect(money('−300')).toBe(-$(300));
    expect(money('$4,500.00')).toBe($(4500));
    expect(money('—')).toBeNull();
    expect(money('')).toBeNull();
    expect(money('n/a')).toBeNull();
  });
});

/** A QuickBooks-style "Budget vs. Actuals" export: title rows, nested sections, subtotals, a credit, net income. */
const QB = `Alder Cove Swim & Tennis Club
Budget vs. Actuals: January - November 2026
,Actual,Budget,Prior Year
Income
Dues Income
Membership Dues,"1,206,000.00","1,200,000.00","1,150,000.00"
Dues Refunds,(4500),,
Total Dues Income,"1,201,500.00","1,200,000.00","1,150,000.00"
Tennis Lessons,"96,000.00","90,000.00","88,000.00"
Total Income,"1,297,500.00","1,290,000.00","1,238,000.00"
Expense
Payroll Expenses
Wages,"678,000.00","648,000.00","630,000.00"
Payroll Taxes,"61,000.00","58,000.00","56,000.00"
Total Payroll Expenses,"739,000.00","706,000.00","686,000.00"
Utilities,"52,000.00","50,000.00","49,000.00"
Utilities,"1,000.00",,
Total Expense,"792,000.00","756,000.00","735,000.00"
Net Income,"505,500.00","534,000.00","503,000.00"
`;

describe('CSV import', () => {
  const r = importFinancials(QB);

  test('imports only the detail lines, with their source rows', () => {
    expect(r.lines.map((l) => l.account)).toEqual(['Membership Dues', 'Dues Refunds', 'Tennis Lessons', 'Wages', 'Payroll Taxes', 'Utilities', 'Utilities']);
    expect(r.lines[0].source_ref).toBe('Row 6');
    expect(r.lines[0].source_text).toContain('Membership Dues');
    expect(r.lines[0].actual_cents).toBe($(1206000));
    expect(r.lines[0].budget_cents).toBe($(1200000));
    expect(r.lines[0].prior_cents).toBe($(1150000));
  });

  test('parentheses negatives keep their sign and are flagged', () => {
    const refund = r.lines.find((l) => l.account === 'Dues Refunds')!;
    expect(refund.actual_cents).toBe(-$(4500));
    expect(refund.budget_cents).toBeNull();
    expect(refund.flags.join(' ')).toMatch(/Negative amount/);
  });

  test('every subtotal and total ties back to its lines', () => {
    const actualTies = r.report.ties.filter((t) => t.column === 'actual');
    expect(actualTies.map((t) => t.label)).toEqual(['Total Dues Income', 'Total Income', 'Total Payroll Expenses', 'Total Expense']);
    expect(r.report.ties.every((t) => t.ok)).toBe(true);
    expect(r.report.untied).toBe(0);
    const ti = actualTies.find((t) => t.label === 'Total Income')!;
    expect(ti.computed).toBe($(1297500));
    expect(ti.lines).toBe(3);
  });

  test('net income and headings are skipped, with a reason and a reference', () => {
    const net = r.report.skipped.find((x) => x.text.startsWith('Net Income'))!;
    expect(net.reason).toMatch(/Calculated/);
    expect(net.ref).toBe('Row 19');
    expect(r.report.skipped.some((x) => x.reason === 'Section heading' && x.text === 'Payroll Expenses')).toBe(true);
  });

  test('an account that appears twice is flagged, not merged', () => {
    const u = r.lines.filter((l) => l.account === 'Utilities');
    expect(u).toHaveLength(2);
    expect(u[1].flags.join(' ')).toMatch(/more than once/);
  });

  test('a total that does not match its lines is reported', () => {
    const bad = importFinancials(QB.replace('Total Payroll Expenses,"739,000.00"', 'Total Payroll Expenses,"740,000.00"'));
    const t = bad.report.ties.find((x) => x.label === 'Total Payroll Expenses' && x.column === 'actual')!;
    expect(t.ok).toBe(false);
    expect(t.stated).toBe($(740000));
    expect(t.computed).toBe($(739000));
    expect(bad.report.untied).toBe(1);
  });

  test('statements that print expenses as negatives are flipped once, and the report says so', () => {
    const neg = `Account,Actual
Revenue
Dues,500000
Expenses
Wages,-300000
Utilities,-20000
Insurance,-15000
Total Expenses,-335000
`;
    const x = importFinancials(neg);
    expect(x.lines.find((l) => l.account === 'Wages')!.actual_cents).toBe($(300000));
    expect(x.report.signNote).toMatch(/flipped/);
    expect(x.report.ties[0].ok).toBe(true); // tied to the file as written
    expect(x.lines.find((l) => l.account === 'Dues')!.actual_cents).toBe($(500000));
  });

  test('balance sheet section, Net Assets is an account, not a calculated line', () => {
    const bs = `Account,Balance
ASSETS
Operating Checking,182000
Reserve Savings,310000
Total Assets,492000
LIABILITIES AND EQUITY
Accounts Payable,64000
Net Assets,428000
Total Liabilities and Equity,492000
`;
    const x = importFinancials(bs);
    expect(x.lines.map((l) => [l.account, l.statement])).toEqual([['Operating Checking', 'bs'], ['Reserve Savings', 'bs'], ['Accounts Payable', 'bs'], ['Net Assets', 'bs']]);
    expect(x.report.untied).toBe(0);
  });
});

describe('Excel import', () => {
  test('reads every sheet with sheet and row references, formulas by their saved result', async () => {
    const ExcelJS = (await import('exceljs')).default;
    const wb = new ExcelJS.Workbook();
    const pl = wb.addWorksheet('P&L');
    pl.addRow(['Income statement, November 2026']);
    pl.addRow([]);
    pl.addRow(['Account', 'Actual', 'Budget']);
    pl.addRow(['Membership Dues', 1206000, 1200000]);
    pl.addRow(['Court Fees Refund', -250.5, null]);
    pl.addRow(['Wages', 678000, 648000]);
    pl.addRow(['Total', { formula: 'SUM(B4:B6)', result: 1883749.5 }, { formula: 'SUM(C4:C6)', result: 1848000 }]);
    const bsh = wb.addWorksheet('Balance Sheet');
    bsh.addRow(['Account', 'Balance']);
    bsh.addRow(['Reserve Savings', 310000]);
    const buf = Buffer.from(await wb.xlsx.writeBuffer());

    const rows = await xlsxRows(buf);
    expect(rows[0]).toEqual({ ref: 'P&L row 1', cells: ['Income statement, November 2026'] });
    const x = importFinancials(toRefCsv(rows), 'auto');
    expect(x.lines.map((l) => [l.account, l.actual_cents, l.source_ref])).toEqual([
      ['Membership Dues', $(1206000), 'P&L row 4'],
      ['Court Fees Refund', -$(250.5), 'P&L row 5'],
      ['Wages', $(678000), 'P&L row 6'],
      ['Reserve Savings', $(310000), 'Balance Sheet row 2'],
    ]);
    const tie = x.report.ties.find((t) => t.column === 'actual')!;
    expect(tie).toMatchObject({ ref: 'P&L row 7', stated: $(1883749.5), computed: $(1883749.5), ok: true });
  }, 30_000);
});

describe('PDF import', () => {
  test('reads a text-layer statement, numbers under their column headers', async () => {
    const { PDFDocument, StandardFonts } = await import('pdf-lib');
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const page = doc.addPage([612, 792]);
    const right = (s: string, x: number, y: number) => page.drawText(s, { x: x - font.widthOfTextAtSize(s, 10), y, size: 10, font });
    const left = (s: string, y: number) => page.drawText(s, { x: 50, y, size: 10, font });
    left('Alder Cove Swim & Tennis Club', 740);
    right('Actual', 350, 710); right('Budget', 450, 710); right('Prior Year', 550, 710);
    let y = 690;
    for (const [a, b, c, d] of [['Membership Dues', '1,206,000', '1,200,000', '1,150,000'], ['Dues Refunds', '(4,500)', '', ''], ['Wages', '678,000', '648,000', '630,000'], ['Total', '1,879,500', '1,848,000', '1,780,000']]) {
      left(a, y); if (b) right(b, 350, y); if (c) right(c, 450, y); if (d) right(d, 550, y);
      y -= 16;
    }
    const bytes = await doc.save();
    const rows = await pdfRows(bytes);
    const x = importFinancials(toRefCsv(rows));
    expect(x.lines.map((l) => [l.account, l.actual_cents, l.budget_cents, l.prior_cents])).toEqual([
      ['Membership Dues', $(1206000), $(1200000), $(1150000)],
      ['Dues Refunds', -$(4500), null, null],
      ['Wages', $(678000), $(648000), $(630000)],
    ]);
    expect(x.lines[0].source_ref).toMatch(/^Page 1 line \d+$/);
    expect(x.report.ties.filter((t) => t.ok)).toHaveLength(3);
  }, 30_000);
});

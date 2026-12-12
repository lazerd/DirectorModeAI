// Writes the synthetic financial statements used to test the Boardroom importer end to end
// (src/lib/boardroom/__fixtures__). A fictional club; every figure is made up. Each format carries the
// same traps: a total that doesn't tie (Total Expense says 700,000, the lines add to 695,500), a
// parentheses negative, a minus-sign negative, an account listed twice, and swim revenue whose name
// contains "Lessons". The revised CSV is the same month corrected: swim revenue up, the duplicate gone.
// Run: node scripts/boardroom-fin-fixtures.mjs
import { mkdirSync, writeFileSync } from 'fs';
import ExcelJS from 'exceljs';
import { PDFDocument, StandardFonts } from 'pdf-lib';

const DIR = 'src/lib/boardroom/__fixtures__';
mkdirSync(DIR, { recursive: true });

const TITLE = 'Maple Hollow Swim & Racquet Club (fictional test club)';
const SUB = 'Budget vs. Actuals, January - November 2026';
const HEAD = ['Account', 'Actual', 'Budget', 'Prior Year'];
const rowsFor = (revised) => [
  ['Income'],
  ['Membership Dues', 900000, 890000, 860000],
  ['Dues Refunds', -3200, null, null],
  ['Tennis Lessons', 120000, 110000, 105000],
  ['Swim Team & Lessons', revised ? 85000 : 80000, 82000, 78000],
  ['Guest Fees', 20000, 21000, 19000],
  ['Total Income', revised ? 1121800 : 1116800, 1103000, 1062000],
  ['Expense'],
  ['Wages', 520000, 500000, 480000],
  ['Payroll Taxes', 46000, 44000, 42000],
  ['Pool Chemicals', 30000, 28000, 27000],
  ['Repairs & Maintenance', 60000, 50000, 48000],
  ['Utilities', 40000, 38000, 37000],
  ...(revised ? [] : [['Utilities', 1500, null, null]]),
  ['Insurance Refund', -2000, null, null],
  ['Total Expense', revised ? 694000 : 700000, 660000, 634000],
  ['Net Income', revised ? 427800 : 416800, 443000, 428000],
];
const fmt = (v, style) => (v == null ? '' : v < 0 ? (style === 'paren' ? `(${Math.abs(v).toLocaleString('en-US')})` : `-${Math.abs(v).toLocaleString('en-US')}`) : v.toLocaleString('en-US'));
const csvCell = (s) => (/[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);

// CSV: refunds in parentheses, the insurance refund with a minus sign.
for (const revised of [false, true]) {
  const lines = [TITLE, SUB, HEAD.join(','), ...rowsFor(revised).map((r) => [r[0], ...r.slice(1).map((v, i) => fmt(v, r[0] === 'Dues Refunds' ? 'paren' : 'minus'))].map((x) => csvCell(String(x))).join(','))];
  writeFileSync(`${DIR}/maple-hollow-nov-2026${revised ? '-revised' : ''}.csv`, lines.join('\r\n') + '\r\n');
}

// Excel: the P&L with a formula subtotal for income, the wrong typed Total Expense, and a balance sheet.
{
  const wb = new ExcelJS.Workbook();
  const pl = wb.addWorksheet('P&L');
  pl.addRow([TITLE]); pl.addRow([SUB]); pl.addRow(HEAD);
  for (const r of rowsFor(false)) {
    if (r[0] === 'Total Income') pl.addRow([r[0], { formula: `SUM(B5:B9)`, result: r[1] }, r[2], r[3]]);
    else pl.addRow(r);
  }
  const bs = wb.addWorksheet('Balance Sheet');
  bs.addRow([TITLE]); bs.addRow(['Account', 'Balance']);
  for (const r of [['Assets'], ['Operating Checking', 95000], ['Reserve Savings', 210000], ['Accumulated Depreciation', -400000], ['Buildings & Courts', 1500000], ['Total Assets', 1405000], ['Liabilities'], ['Accounts Payable', 25000], ['Mortgage Loan', 300000], ['Total Liabilities', 325000], ['Equity'], ['Net Assets', 1080000], ['Total Liabilities and Equity', 1405000]]) bs.addRow(r);
  writeFileSync(`${DIR}/maple-hollow-nov-2026.xlsx`, Buffer.from(await wb.xlsx.writeBuffer()));
}

// PDF with a text layer: numbers right-aligned under their column headers, blank budget cells left blank.
{
  const doc = await PDFDocument.create();
  doc.setTitle('Maple Hollow test statement'); doc.setCreationDate(new Date('2026-12-01T00:00:00Z')); doc.setModificationDate(new Date('2026-12-01T00:00:00Z'));
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage([612, 792]);
  const right = (s, x, y) => page.drawText(s, { x: x - font.widthOfTextAtSize(s, 10), y, size: 10, font });
  const left = (s, y, indent = 0) => page.drawText(s, { x: 50 + indent, y, size: 10, font });
  left(TITLE, 750); left(SUB, 735);
  right('Actual', 360, 705); right('Budget', 460, 705); right('Prior Year', 560, 705);
  let y = 685;
  for (const r of rowsFor(false)) {
    left(r[0], y, r.length === 1 || /^(Total|Net)/.test(r[0]) ? 0 : 12);
    r.slice(1).forEach((v, i) => { if (v != null) right(fmt(v, 'paren'), 360 + i * 100, y); });
    y -= 16;
  }
  writeFileSync(`${DIR}/maple-hollow-nov-2026.pdf`, await doc.save({ useObjectStreams: false }));
}
console.log('fixtures written to', DIR);

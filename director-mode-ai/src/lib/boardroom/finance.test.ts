import { describe, expect, test } from 'vitest';
import { briefInsights, computeMetrics, operatingInsight, totalsByCategory, type Line } from './finance';
import { demoFinancialPackage } from './demo/finLines';
import { mappingConflict } from './usfrc';

const $ = (d: number) => Math.round(d * 100);
const pkg = demoFinancialPackage();
const lines = pkg.lines as Line[];

describe('demo board package', () => {
  test('every line is mapped, keeps its source reference, and every subtotal ties', () => {
    expect(lines).toHaveLength(34);
    expect(lines.filter((l) => !l.category)).toEqual([]);
    for (const l of pkg.lines) {
      expect(l.source_ref).toMatch(/^Nov 2026 board package, (Income statement p\.[12]|Balance sheet p\.3), line \d+$/);
      expect(l.source_text).toContain(l.account);
    }
    const swim = pkg.lines.find((l) => l.account === 'Swim Team & Lessons')!;
    expect(swim.source_ref).toBe('Nov 2026 board package, Income statement p.1, line 5');
    expect(swim.source_text).toBe('Swim Team & Lessons · 145,000 · 140,000 · 138,000');
    expect(pkg.report.ties.length).toBeGreaterThan(5);
    expect(pkg.report.untied).toBe(0);
    expect(pkg.report.flagged).toEqual([]);
  });

  test('no department mapping contradicts its account name', () => {
    expect(pkg.lines.filter((l) => mappingConflict(l.account, l.category))).toEqual([]);
  });

  test('departments: racquets $164,000, aquatics +$67,000 (direct, before payroll and overhead)', () => {
    const { metrics } = computeMetrics(lines, { periodDays: 334, memberUnits: 360 });
    const v = (id: string) => metrics.find((m) => m.id === id)!.value;
    expect(v('racquets_net')).toBe($(164000));
    expect(v('aquatics_net')).toBe($(67000));
    expect(v('fnb_net')).toBe($(18000));
  });

  test('the headline compares with the budget first, then last year, and names the drivers', () => {
    const t = totalsByCategory(lines);
    const i = operatingInsight(t)!;
    expect(i.finding).toBe('Operating surplus is $208,000, $69,000 below budget and $53,000 below last year. Revenue beat budget by $40,000, but expenses ran $109,000 over, mostly payroll, repairs and utilities.');
    expect(i.action).toBe('Ask management how much of the expense overrun is temporary, and what the projected year-end surplus is.');
    expect(i.severity).toBe('act');
    expect(i.basis).toContain('Operating margin 9.8% (budget 13.3%, last year 13.2%), reported separately.');
    expect(i.finding).not.toMatch(/ahead/i);
  });

  test('the headline leads the brief, and the margin is shown with its budget and prior', () => {
    const r = computeMetrics(lines, { periodDays: 334, memberUnits: 360 });
    const ins = briefInsights(r.metrics, { balanced: r.balanced, unmapped: 0, totals: r.totals });
    expect(ins[0].id).toBe('op_result');
    expect(ins.some((x) => x.id === 'op_good')).toBe(false);
    const m = r.metrics.find((x) => x.id === 'operating_margin')!;
    expect(m.value).toBeCloseTo(0.0983, 3);
    expect(m.budget).toBeCloseTo(0.1335, 3);
    expect(m.prior).toBeCloseTo(0.1317, 3);
    expect(r.metrics.find((x) => x.id === 'operating_result')!.prior).toBe($(261000));
  });
});

describe('operating headline comparison order', () => {
  const L = (category: string, a: number, b: number | null, p: number | null): Line => ({ account: category, statement: 'pl', category, actual_cents: $(a * 1000), budget_cents: b == null ? null : $(b * 1000), prior_cents: p == null ? null : $(p * 1000) }); // thousands
  test('ahead of budget is good, and says so against the budget', () => {
    const i = operatingInsight(totalsByCategory([L('dues', 1000, 950, 900), L('payroll', 700, 720, 650)]))!;
    expect(i.finding).toBe('Operating surplus is $300,000, $70,000 above budget and $50,000 above last year. Revenue beat budget by $50,000 and expenses were $20,000 under budget.');
    expect(i.severity).toBe('good');
  });
  test('no budget: compares with last year', () => {
    const i = operatingInsight(totalsByCategory([L('dues', 1000, null, 900), L('payroll', 800, null, 650)]))!;
    expect(i.finding).toBe('Operating surplus is $200,000, $50,000 below last year.');
    expect(i.severity).toBe('watch');
  });
  test('board target after budget and prior; generic margin only when nothing else', () => {
    const t = totalsByCategory([L('dues', 1000, null, null), L('payroll', 900, null, null)]);
    expect(operatingInsight(t, { operating_result_cents: $(150000) })!.finding).toBe('Operating surplus is $100,000, $50,000 below the board’s target.');
    const g = operatingInsight(t)!;
    expect(g.finding).toBe('Operating surplus is $100,000.');
    expect(g.basis).toMatch(/generic starting point/);
    expect(g.severity).toBe('good');
  });
  test('revenue shortfall names its drivers', () => {
    const i = operatingInsight(totalsByCategory([L('dues', 900, 1000, null), L('racquets_rev', 100, 100, null), L('payroll', 700, 700, null)]))!;
    expect(i.finding).toBe('Operating surplus is $300,000, $100,000 below budget. Revenue came in $100,000 under budget, mostly dues, but expenses were on budget.');
  });
});

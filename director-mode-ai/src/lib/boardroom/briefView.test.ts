import { describe, expect, test } from 'vitest';
import { actionLabel, insightView, sentences, signedUsd, SEVERITY } from './briefView';

const $ = (d: number) => Math.round(d * 100);

describe('Treasurer’s Brief presentation', () => {
  test('sentences do not split on decimals or money', () => {
    expect(sentences('Payroll grew 6.2% while revenue grew 1.5%. Capital is $1.2M.')).toEqual(['Payroll grew 6.2% while revenue grew 1.5%.', 'Capital is $1.2M.']);
  });

  test('the operating result leads with the budget comparison; the rest is the body', () => {
    const v = insightView(
      { id: 'op_result', value: $(208000), finding: 'Operating surplus is $208,000, $69,000 below budget and $53,000 below last year. Revenue beat budget by $40,000, but expenses ran $109,000 over, mostly payroll.' },
      { operating_result: { value: $(208000), budget: $(277000), prior: $(261000) } },
    );
    expect(v.headline).toBe('Operating surplus is $69,000 below budget');
    expect(v.body).toBe('Revenue beat budget by $40,000, but expenses ran $109,000 over, mostly payroll.');
  });

  test('without a budget the operating headline compares with last year', () => {
    const v = insightView({ id: 'op_result', value: $(100), finding: 'Operating surplus is $100, $50 above last year.' }, { operating_result: { value: $(100), budget: null, prior: $(50) } });
    expect(v.headline).toBe('Operating surplus is $50 above last year');
    expect(v.body).toBe('Operating surplus is $100, $50 above last year.');
  });

  test('one sentence with a semicolon splits there; a plain sentence is headline only', () => {
    expect(insightView({ id: 'reserve_short', value: 2031, finding: "At the current contribution, reserves drop below the board's floor in 2031; the worst year is 2034, $20,000 below the floor." }))
      .toEqual({ headline: "At the current contribution, reserves drop below the board's floor in 2031", body: 'The worst year is 2034, $20,000 below the floor.' });
    expect(insightView({ id: 'payroll_budget', value: 1, finding: 'Payroll is $42,000 over budget.' })).toEqual({ headline: 'Payroll is $42,000 over budget', body: '' });
  });

  test('labels', () => {
    expect(actionLabel('Ask the GM whether the overage is seasonal.')).toBe('Question for management');
    expect(actionLabel('Decide whether the surplus goes to reserves.')).toBe('Next step for the board');
    expect(SEVERITY.act).toEqual({ label: 'Needs attention', tone: 'red' });
    expect(signedUsd($(-69000))).toBe('−$69,000');
    expect(signedUsd($(12000))).toBe('+$12,000');
    expect(signedUsd(null)).toBe('—');
  });
});

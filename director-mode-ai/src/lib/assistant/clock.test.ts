import { describe, it, expect } from 'vitest';
import { nowLine } from './clock';

/**
 * The staff's "today" is the CLUB's today. At 7:50pm Pacific the UTC date is already tomorrow;
 * the staff once told the director "November 30, that's today" on the 29th because a UTC
 * timestamp rode along in the prompt.
 */
describe('nowLine', () => {
  it('uses the club date in the evening, when UTC has rolled over', () => {
    const t = nowLine('America/Los_Angeles', new Date('2026-11-30T03:50:00Z'));
    expect(t).toContain('TODAY is Sunday, November 29, 2026 (2026-11-29)');
    expect(t).toContain('Tomorrow is Monday, November 30, 2026 (2026-11-30)');
    expect(t).toContain('Yesterday was Saturday, November 28, 2026 (2026-11-28)');
    expect(t).toContain('7:50 PM');
    expect(t).not.toContain('T03:50');
    expect(t).not.toContain('2026-12-01');
  });

  it('follows the club time zone, not the server', () => {
    const at = new Date('2026-07-04T03:30:00Z');
    expect(nowLine('America/New_York', at)).toContain('TODAY is Friday, July 3, 2026 (2026-07-03)');
    expect(nowLine('Europe/London', at)).toContain('TODAY is Saturday, July 4, 2026 (2026-07-04)');
  });

  it('steps one calendar day across a clock change and a year end', () => {
    // US clocks go back on Sunday Nov 1, 2026.
    const fall = nowLine('America/Los_Angeles', new Date('2026-11-01T07:30:00Z'));
    expect(fall).toContain('TODAY is Sunday, November 1, 2026 (2026-11-01)');
    expect(fall).toContain('Tomorrow is Monday, November 2, 2026 (2026-11-02)');
    expect(fall).toContain('Yesterday was Saturday, October 31, 2026 (2026-10-31)');
    const nye = nowLine('America/Los_Angeles', new Date('2027-01-01T05:00:00Z'));
    expect(nye).toContain('TODAY is Thursday, December 31, 2026 (2026-12-31)');
    expect(nye).toContain('Tomorrow is Friday, January 1, 2027 (2027-01-01)');
  });
});

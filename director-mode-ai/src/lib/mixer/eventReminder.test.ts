import { describe, expect, it } from 'vitest';
import { gameDayUrl, reminderHtml, whenLine } from './eventReminder';

const ev = { name: 'Holiday <Social>', event_date: '2026-12-11', start_time: '10:00:00', event_code: 'TBN2PS' };

describe('event reminder email', () => {
  it('says the day and time the director typed', () => {
    expect(whenLine(ev)).toBe('Friday, December 11 at 10:00 AM');
    expect(whenLine({ event_date: '2026-12-11', start_time: '18:30:00' })).toBe('Friday, December 11 at 6:30 PM');
    expect(whenLine({ event_date: '2026-12-11', start_time: null })).toBe('Friday, December 11');
  });
  it('links the game-day page and escapes what was typed', () => {
    const url = gameDayUrl('https://clubmode.ai', 'TBN2PS');
    const html = reminderHtml({ event: ev, url, note: 'Bring a gift <b>\n\nSecond para', firstName: 'Megan', clubName: 'SH' });
    expect(url).toBe('https://clubmode.ai/event/TBN2PS');
    expect(html).toContain('href="https://clubmode.ai/event/TBN2PS"');
    expect(html).toContain('Hi Megan,');
    expect(html).toContain('Holiday &lt;Social&gt;');
    expect(html).toContain('Bring a gift &lt;b&gt;');
    expect(html).toContain('>Second para</p>');
  });
});

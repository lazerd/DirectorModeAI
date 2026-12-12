import { describe, expect, test } from 'vitest';
import { isQuoteIntro, shapeAnswer, unavailableSource } from './verbatim';

const plan = { source_id: 'S9', quote: 'The Treasurer recommends paying the contractor from the capital reserve in March 2027 and holding the floor with monthly contributions.', label: 'Treasurer’s funding plan, Courts 1–8', kind: 'decision' };
const stmt = { source_id: 'S4', quote: 'Repairs and maintenance: $30,000 over plan.', label: 'Approved financial statement, October 2026', kind: 'finance' };

describe('a requested quotation already shown first', () => {
  test('the dangling "… says:" introduction is dropped, and why moves up to be the answer', () => {
    const s = shapeAnswer('Quote the Treasurer’s funding plan for the courts.', {
      headline: 'The Treasurer’s funding plan for Courts 1–8 resurfacing says:', why: 'It keeps the reserve above the floor on the March schedule.', status: 'supported', citations: [plan],
    });
    expect(s.lead).toEqual([plan]);
    expect(s.headline).toBe('It keeps the reserve above the floor on the March schedule.');
    expect(s.why).toBe('');
  });
  test('with nothing else to say, there is no Answer line at all', () => {
    const s = shapeAnswer('Quote the funding plan word for word', { headline: 'The funding plan says:', why: '', status: 'supported', citations: [plan] });
    expect(s.headline).toBe('');
  });
  test('a real headline is kept', () => {
    const s = shapeAnswer('Quote the funding plan', { headline: 'Yes. The plan pays from the reserve in March 2027.', why: 'x', status: 'supported', citations: [plan] });
    expect(s.headline).toBe('Yes. The plan pays from the reserve in March 2027.');
    expect(s.why).toBe('x');
  });
  test('no quotation requested: nothing is moved, nothing leads', () => {
    const s = shapeAnswer('Can we afford the court project?', { headline: 'The plan says:', why: 'y', status: 'supported', citations: [plan] });
    expect(s.lead).toEqual([]);
    expect(s.headline).toBe('The plan says:');
  });
  test('isQuoteIntro', () => {
    expect(isQuoteIntro('Section 6.11 of the bylaws says:')).toBe(true);
    expect(isQuoteIntro('The bylaws read as follows')).toBe(true);
    expect(isQuoteIntro('No. Member approval is required.')).toBe(false);
    expect(isQuoteIntro('')).toBe(false);
  });
});

describe('a source Ask can’t read', () => {
  const q = 'According to the November 18, 2026 draft minutes, how far over plan were repairs? Quote only the draft.';
  test('the restriction leads; no quote from another record is featured; the approved statement is offered', () => {
    const s = shapeAnswer(q, { headline: 'Repairs were $30,000 over plan.', why: 'The draft minutes aren’t available, but the approved statement shows the variance.', status: 'partial', citations: [stmt] });
    expect(s.headline).toBe('Draft minutes are unavailable to Ask.');
    expect(s.lead).toEqual([]);
    expect(s.rest).toEqual([]);
    expect(`${s.headline} ${s.why}`).not.toMatch(/30,000/);
    expect(s.next).toMatch(/approved financial statement/);
    expect(s.status).toBe('not_found');
  });
  test('detection: content requests only, not status questions', () => {
    expect(unavailableSource(q)?.what).toBe('draft minutes');
    expect(unavailableSource('What do the draft minutes say about pickleball?')?.offer).toMatch(/approved minutes/);
    expect(unavailableSource('Quote the unapproved financial statement for October')?.what).toBe('unapproved financials');
    expect(unavailableSource('When will the draft minutes be approved?')).toBeNull();
    expect(unavailableSource('What did the approved minutes of May 14 say?')).toBeNull();
    expect(unavailableSource('Can we raise dues 6%?')).toBeNull();
  });
});

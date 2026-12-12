import { describe, expect, test } from 'vitest';
import { currentInsights, dedupeAgainst, packetText, type PacketMotion } from './askContext';
import { aiViewer, attachmentForAi } from './boundary';

const courts: PacketMotion = {
  title: 'Resurface Courts 1–8', status: 'open', method: 'roll_call', amount_cents: 12120000,
  meeting: { title: 'Regular Board Meeting', starts_at: '2026-12-16T02:00:00Z' },
  agendaTitle: 'Court resurfacing, Courts 1–8',
  papers: [
    { kind: 'bid', title: 'Bid: Briarwood Court Surfaces', amount_cents: 12120000, body: 'Acrylic resurfacing, Courts 1–8, 5-year warranty.' },
    { kind: 'bid', title: 'Bid: ProCourt West', amount_cents: 12850000, body: null },
    { kind: 'bid', title: 'Bid: Valley Sport Surfaces', amount_cents: 13490000, body: null },
  ],
  readiness: {
    status: 'not_confirmed', summary: '2 things not confirmed yet. Next: Jordan Lee (GM).',
    items: [
      { key: 'bid_comparison', label: 'Three bids', state: 'met', detail: '3 bid papers attached.', owner: null },
      { key: 'gm_recommendation', label: 'GM’s written recommendation', state: 'not_confirmed', detail: 'Not confirmed: none is attached.', owner: 'Jordan Lee (GM)', ownerName: 'Jordan Lee', due: '2026-12-12' },
      { key: 'funding_plan', label: 'Treasurer’s funding plan', state: 'not_confirmed', detail: 'Paying $121,200 from reserves leaves $148,800, $1,200 below the $150,000 floor.', owner: 'Morgan Ellis (treasurer)', ownerName: 'Morgan Ellis', due: '2026-12-12' },
    ],
  },
};

describe('board packet text for Ask', () => {
  test('lists every bid with its amount, the meeting date, and what is still owed by whom', () => {
    const t = packetText(courts, { finance: true });
    expect(t).toMatch(/Vendor bid: Briarwood Court Surfaces, \$121,200/);
    expect(t).toMatch(/Vendor bid: ProCourt West, \$128,500/);
    expect(t).toMatch(/Vendor bid: Valley Sport Surfaces, \$134,900/);
    expect(t).toMatch(/December 15, 2026/);
    expect(t).toMatch(/Missing: GM’s written recommendation — Jordan Lee, due Dec 12\. Owner: Jordan Lee \(GM\)/);
    expect(t).toMatch(/Done: Three bids/);
    expect(t).not.toMatch(/recommendation attached/i); // never reads as if it were already there
    expect(t).toMatch(/\$1,200 below the \$150,000 floor/);
    expect(t).toMatch(/Still to bring before the board can decide: GM’s written recommendation \(Jordan Lee, due 2026-12-12\); treasurer’s funding plan \(Morgan Ellis, due 2026-12-12\), for the \$1,200 shortfall below the reserve floor\./);
  });
  test('without financial access, reserve figures are replaced, but the owner and status stay', () => {
    const t = packetText(courts, { finance: false });
    expect(t).not.toMatch(/\$148,800|\$150,000|\$1,200/);
    expect(t).toMatch(/Missing: Treasurer’s funding plan — Morgan Ellis, due Dec 12/);
    expect(t).toMatch(/\$121,200/); // a bid amount is packet content, not a financial statement
  });
});

describe('packet papers across the AI boundary', () => {
  const v = aiViewer({ org: { id: 'o1', is_demo: false, settings: {} }, can: { finance: true, restricted: true } }, 'native');
  const vc = aiViewer({ org: { id: 'o1', is_demo: false, settings: { ai_connector: 'governance' } }, can: { finance: false, restricted: false } }, 'connector');
  const closed = aiViewer({ org: { id: 'o1', is_demo: false, settings: { ai_connector: 'boardroom_only' } }, can: { finance: true, restricted: true } }, 'connector');
  const ok = { org_id: 'o1', kind: 'bid', title: 'Bid: Briarwood', restricted: false, meeting: { kind: 'regular' }, agenda: { restricted: false }, motion: { restricted: false, status: 'open' } };
  test('open-session papers reach in-app Ask and an allowed connector', () => {
    expect(attachmentForAi(ok, v)).toBe(true);
    expect(attachmentForAi(ok, vc)).toBe(true);
  });
  test('restricted papers, executive meetings, restricted agenda items and motions never do, even for a president', () => {
    expect(attachmentForAi({ ...ok, restricted: true }, v)).toBe(false);
    expect(attachmentForAi({ ...ok, meeting: { kind: 'executive' } }, v)).toBe(false);
    expect(attachmentForAi({ ...ok, agenda: { restricted: true } }, v)).toBe(false);
    expect(attachmentForAi({ ...ok, motion: { restricted: true } }, v)).toBe(false);
  });
  test('another club’s papers, or a club that turned connectors off: nothing', () => {
    expect(attachmentForAi({ ...ok, org_id: 'o2' }, v)).toBe(false);
    expect(attachmentForAi(ok, closed)).toBe(false);
  });
});

describe('financial findings follow the current mapping', () => {
  const stored = [
    { id: 'a', finding: 'Aquatics lost $78,000 before payroll.', metric_id: 'aquatics_net', value: -7800000 },
    { id: 'b', finding: 'Payroll is 52% of revenue.', metric_id: 'payroll_ratio', value: 0.52 },
    { id: 'c', finding: 'Reserve falls below the floor in 2034.', metric_id: 'reserve_floor', value: 2034 },
  ];
  test('a finding whose figure changed after remapping is dropped; unchanged ones stay', () => {
    const live = [{ id: 'aquatics_net', value: 6700000, state: 'verified' }, { id: 'payroll_ratio', value: 0.5200001, state: 'verified' }];
    const r = currentInsights(stored, live);
    expect(r.dropped.map((x) => x.id)).toEqual(['a']);
    expect(r.keep.map((x) => x.id)).toEqual(['b', 'c']); // c has no live metric to compare: kept
  });
  test('a metric that is no longer computable drops its finding', () => {
    expect(currentInsights(stored, [{ id: 'aquatics_net', value: null, state: 'missing' }]).dropped.map((x) => x.id)).toEqual(['a']);
  });
});

describe('a conflict is explained once', () => {
  const conflict = 'Section 12.1 requires two-thirds of the directors in office (6 of 9), while Section 12.3 allows a majority of the directors in office (5 of 9).';
  test('a "why" sentence restating the same thresholds is dropped; other sentences stay', () => {
    const why = 'The bylaws give two different board thresholds: 6 of 9 under one section and 5 of 9 under another. Either way, notice must go to every director a week ahead.';
    expect(dedupeAgainst(why, [conflict])).toBe('Either way, notice must go to every director a week ahead.');
  });
  test('near-identical sentences are dropped; unrelated text is untouched', () => {
    expect(dedupeAgainst(conflict, [conflict])).toBe('');
    expect(dedupeAgainst('Send the amendment to every director first.', [conflict])).toBe('Send the amendment to every director first.');
    expect(dedupeAgainst('Anything.', [])).toBe('Anything.');
  });
});

/* ---------------- whole papers for Ask, and replies that never show labels ---------------- */
import { paperTextForAi, parseAskReply, readableFallback, PAPER_FULL_TEXT_MAX } from './askContext';
import { DEMO_PAPERS } from './demo/visible';

describe('board packet papers reach Ask whole when short', () => {
  const plan = DEMO_PAPERS['readiness:funding_plan'];
  const rec = DEMO_PAPERS['readiness:gm_recommendation'];
  test('the sample funding plan’s early-payment sentence is in the packet text', () => {
    const t = packetText({ ...courts, papers: [...courts.papers, { kind: plan.kind, title: plan.title, body: plan.body }, { kind: rec.kind, title: rec.title, body: rec.body }] }, { finance: true, question: 'What does the treasurer propose if payment is early?' });
    expect(t).toContain('If the contractor must be paid sooner, transfer $1,200 from the 2026 operating surplus to the reserve first, so the balance never drops below the floor.');
    expect(t).toContain('Morgan Ellis, Treasurer.');
    expect(t).toContain('Chris Walker, General Manager.');
  });
  test('a long paper gives the passages that match the question', () => {
    const filler = Array.from({ length: 80 }, (_, i) => `Paragraph ${i} covers routine maintenance scheduling and vendor contact details for the clubhouse.`).join('\n');
    const body = `Funding plan for the pool heater.\n${filler}\nIf the vendor must be paid early, draw $9,000 from the operating surplus first.\n${filler}`;
    expect(body.length).toBeGreaterThan(PAPER_FULL_TEXT_MAX);
    const t = paperTextForAi(body, 'What happens if the vendor must be paid early?');
    expect(t).toContain('If the vendor must be paid early, draw $9,000 from the operating surplus first.');
    expect(t).toContain('Funding plan for the pool heater.');
    expect(t.length).toBeLessThan(4000);
    expect(t).toMatch(/Excerpt/);
  });
});

describe('parseAskReply: no internal labels, nothing cut off', () => {
  test('valid JSON', () => {
    expect(parseAskReply('{"headline":"Yes.","why":"Because.","citations":[]}')).toMatchObject({ headline: 'Yes.', why: 'Because.' });
  });
  test('JSON with an unescaped quoted phrase inside a field (the reviewer’s follow-up)', () => {
    const raw = '{"headline": "Yes. The funding plan says "If the contractor must be paid sooner, transfer $1,200 from the 2026 operating surplus to the reserve first."", "why": "It covers early payment so the reserve never drops below the floor.", "next_step": "", "detail": "", "conflict": "", "rule_resolved": true, "status": "supported", "citations": [{"source_id": "S40", "quote": "If the contractor must be paid sooner, transfer $1,200 from the 2026 operating surplus to the reserve first"}]}';
    const r = parseAskReply(raw)!;
    expect(r.headline).toMatch(/^Yes\. The funding plan says/);
    expect(r.headline).toMatch(/reserve first\./);
    expect(r.why).toBe('It covers early payment so the reserve never drops below the floor.');
    expect(r.status).toBe('supported');
    expect(r.rule_resolved).toBe(true);
    expect(r.citations?.[0]).toMatchObject({ source_id: 'S40' });
  });
  test('labeled prose is split into fields, labels removed', () => {
    const raw = 'Headline: No. I can’t find a sentence beginning “If the contractor” in the funding plan text I was given.\nWhy: The plan as provided covers a March 2027 payment. It does not address early payment.\nNext step: Ask the treasurer to confirm.';
    const r = parseAskReply(raw)!;
    expect(r.headline).toBe('No. I can’t find a sentence beginning “If the contractor” in the funding plan text I was given.');
    expect(r.why).toBe('The plan as provided covers a March 2027 payment. It does not address early payment.');
    expect(r.next_step).toBe('Ask the treasurer to confirm.');
    for (const v of [r.headline, r.why, r.next_step]) expect(v).not.toMatch(/\b(Headline|Why|Next step):/);
  });
  test('labels on one line, bold markdown', () => {
    const r = parseAskReply('**Headline:** Yes, both papers are attached. **Why:** The packet lists the GM recommendation and the funding plan.')!;
    expect(r.headline).toBe('Yes, both papers are attached.');
    expect(r.why).toBe('The packet lists the GM recommendation and the funding plan.');
  });
  test('plain prose: first sentence leads, nothing dropped', () => {
    const r = parseAskReply('Yes, it was adopted. The board approved it on October 14, 2026, by a vote of 7–1. Individual voting choices are unavailable to Ask.')!;
    expect(r.headline).toBe('Yes, it was adopted.');
    expect(r.why).toBe('The board approved it on October 14, 2026, by a vote of 7–1. Individual voting choices are unavailable to Ask.');
  });
  test('a JSON field that itself starts with a label loses the label', () => {
    expect(parseAskReply('{"headline":"Headline: No.","why":"Why: Because."}')).toMatchObject({ headline: 'No.', why: 'Because.' });
  });
  test('readableFallback keeps whole sentences only and strips labels', () => {
    const long = `Headline: ${'This sentence is fairly long and keeps going with detail. '.repeat(12)}Why: more.`;
    const out = readableFallback(long);
    expect(out).not.toMatch(/Headline:|Why:/);
    expect(out.endsWith('.')).toBe(true);
    expect(out.length).toBeLessThanOrEqual(400);
  });
});

import { wantsVerbatim } from './verbatim';
describe('explicit requests for the exact words', () => {
  test('recognised', () => {
    for (const q of ['Quote section 6.11', 'What is the exact wording of the reserve floor policy?', 'Give me §6.2 word for word', 'verbatim text of the quorum rule please', 'What exactly does the bylaw say about proxies? Quote it.', 'Read me section 6.4']) expect(wantsVerbatim(q)).toBe(true);
  });
  test('ordinary questions are not', () => {
    for (const q of ['Can the board raise dues 6% on its own?', 'What does it take to amend the bylaws?', 'Who is the treasurer?', 'How many bids are in the packet?']) expect(wantsVerbatim(q)).toBe(false);
  });
});

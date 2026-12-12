import { describe, expect, it } from 'vitest';
import { addWork, authorizedStepOnly, bidsRequired, dateInTitle, matchMotions, openWork, relatedDecisions, workSummary, workTags } from './packet';
import { motionReadiness } from './preflight';
import { groupInForce, replacedChain, sourceSentence, topicOf, type Dec } from './inForce';

const D = (x: Partial<Dec> & { id: string; title: string }): Dec => ({ resolution: x.title, decided_on: '2025-01-01', status: 'adopted', tags: [], superseded_by: null, restricted: false, ...x });

const bids = D({ id: 'bids', title: 'Get three bids for resurfacing Courts 1–8', resolution: 'The General Manager obtains three bids for acrylic resurfacing of Courts 1–8 and brings a recommendation to the board before the contract is awarded.', decided_on: '2026-05-14', tags: ['courts', 'resurfacing', 'capital', 'facilities', 'bids'] });
const floor = D({ id: 'floor', title: 'Capital reserve floor of $150,000', resolution: 'The club maintains a minimum capital reserve balance of $150,000 at all times.', decided_on: '2023-09-19', tags: ['reserves', 'capital', 'finance', 'policy'] });
const gm = D({ id: 'gm', title: 'GM spending authority up to $7,500', resolution: 'The General Manager may approve unbudgeted purchases and contracts up to $7,500 each.', decided_on: '2025-08-12', tags: ['authority', 'gm', 'spending', 'policy'] });
const c11 = D({ id: 'c11', title: 'Pickleball lines on Court 11 (shared use)', resolution: 'Add pickleball lines to Court 11 for shared use.', tags: ['pickleball', 'courts', 'facilities'] });
const c8 = D({ id: 'c8', title: 'Convert Court 8 to permanent pickleball', resolution: 'Convert Court 8 to permanent pickleball use.', status: 'defeated', tags: ['pickleball', 'courts'] });
const jr30 = D({ id: 'jr30', title: 'Nonmember cap (30%)', decided_on: '2023-09-19', status: 'superseded', superseded_by: 'jr25', tags: ['juniors', 'nonmembers'] });
const jr25 = D({ id: 'jr25', title: 'Nonmember cap reduced to 25%', decided_on: '2025-02-11', tags: ['juniors', 'nonmembers'] });
const exec = D({ id: 'x', title: 'Member conduct matter', restricted: true, tags: ['discipline'] });
const courts = { title: 'Resurface Courts 1–8', body: 'Authorize the General Manager to contract for acrylic resurfacing of Courts 1–8 at a cost not to exceed $121,200, funded from the capital reserve.', category: 'spend', amount_cents: 12_120_000 };

describe('board packet', () => {
  it('finds the May bids vote, the GM limit and the reserve floor for the resurfacing motion, and nothing restricted', () => {
    const r = relatedDecisions(courts, [bids, floor, gm, c11, c8, exec]);
    const ids = r.map((x) => x.d.id);
    expect(ids[0]).toBe('bids');
    expect(r[0].why).toMatch(/Earlier step/);
    expect(ids).toContain('gm');
    expect(ids).toContain('floor');
    expect(ids).not.toContain('c11');
    expect(ids).not.toContain('x');
  });
  it('reads a bids-only authorization and how many bids it asked for', () => {
    expect(authorizedStepOnly(bids.resolution)).toBe(true);
    expect(authorizedStepOnly(gm.resolution)).toBe(false);
    expect(bidsRequired([bids.resolution])).toBe(3);
    expect(bidsRequired(['Approve the budget.'])).toBeNull();
  });
  it('matches agenda items to motions: meeting first, then a draft on file; never restricted', () => {
    const items = [
      { id: 'a1', title: 'Court resurfacing, Courts 1–8', kind: 'decision', restricted: false },
      { id: 'a2', title: '2027 dues proposal', kind: 'discussion', restricted: false },
      { id: 'a3', title: 'Member conduct matter', kind: 'decision', restricted: true },
    ];
    const motions = [
      { id: 'm1', title: 'Resurface Courts 1–8', body: courts.body, meeting_id: 'mt', status: 'open', restricted: false },
      { id: 'm2', title: 'Increase 2027 dues by 6%', body: 'Increase annual dues by 6% effective January 1, 2027.', meeting_id: null, status: 'draft', restricted: false },
      { id: 'm3', title: 'Member conduct matter', body: 'Suspend a member.', meeting_id: 'mt', status: 'open', restricted: true },
    ];
    const m = matchMotions(items, motions, 'mt');
    expect(m.get('a1')?.id).toBe('m1');
    expect(m.get('a2')?.id).toBe('m2');
    expect(m.has('a3')).toBe(false);
  });
  // The packet uses the motion page's readiness (motionReadiness via readinessFor); there is no second copy.
  const people = { gm: 'Chris Walker', treasurer: 'Morgan Ellis', secretary: 'Casey Brooks' };
  const reserve = { reserve_cents: 31_000_000, committed_cents: 4_000_000, floor_cents: 15_000_000 };
  const decs = [{ ...bids, tally: { yes: 7, no: 2 } }, { ...floor, title: 'Capital reserve floor of $150,000', resolution: 'The club maintains a minimum capital reserve balance of $150,000 at all times; no capital project is approved that would take reserves below that floor without a funding plan.' }] as any[];
  it('readiness: missing bids, recommendation and funding plan are outstanding with owners; authority is separate', () => {
    const r = motionReadiness({ motion: { ...courts, status: 'open' }, decisions: decs, evidence: [], reserve, people, rules: { unresolved: [], status: 'eligible' } });
    expect(r.items.find((x) => x.key === 'rules')!.state).toBe('met');
    const open = r.items.filter((x) => x.state === 'missing' || x.state === 'not_confirmed');
    expect(open.map((x) => x.key).sort()).toEqual(['bid_comparison', 'funding_plan', 'gm_recommendation']);
    expect(r.items.find((x) => x.key === 'bid_comparison')!.label).toBe('Three bids');
    expect(r.items.find((x) => x.key === 'bid_comparison')!.ownerRole).toBe('gm');
    expect(r.items.find((x) => x.key === 'funding_plan')!.owner).toBe('Morgan Ellis (treasurer)');
  });
  it('readiness: three bid papers satisfy "three bids"; the GM and treasurer items stay open', () => {
    const ev = [1, 2, 3].map((i) => ({ title: `Bid ${i}`, kind: 'bid' }));
    const r = motionReadiness({ motion: { ...courts, status: 'open' }, decisions: decs, evidence: ev, reserve, people });
    expect(r.items.find((x) => x.key === 'bid_comparison')!.state).toBe('met');
    expect(r.items.filter((x) => x.state === 'not_confirmed').map((x) => x.key).sort()).toEqual(['funding_plan', 'gm_recommendation']);
  });
  it('readiness: unknown reserve effect is not confirmed, not assumed fine', () => {
    const r = motionReadiness({ motion: { ...courts, status: 'open' }, decisions: decs, evidence: [], reserve: null, people });
    expect(r.items.find((x) => x.key === 'funding')!.state).toBe('not_confirmed');
  });
  it('reads the date out of a minutes approval item', () => {
    expect(dateInTitle('Approve minutes of November 18, 2026')).toBe('2026-11-18');
    expect(dateInTitle('GM report')).toBeNull();
  });
});

describe('what’s in force now', () => {
  it('groups by topic, follows the 30% → 25% chain, keeps defeated proposals as context, hides restricted', () => {
    const g = groupInForce([bids, floor, gm, c11, c8, jr30, jr25, exec]);
    const by = Object.fromEntries(g.map((x) => [x.key, x]));
    expect(by.juniors.items.map((x) => x.d.id)).toEqual(['jr25']);
    expect(by.juniors.items[0].replaced.map((x) => x.id)).toEqual(['jr30']);
    expect(by.courts.items.map((x) => x.d.id).sort()).toEqual(['bids', 'c11']);
    expect(by.courts.declined.map((x) => x.id)).toEqual(['c8']);
    expect(by.authority.items[0].d.id).toBe('gm');
    expect(by.reserves.items[0].d.id).toBe('floor');
    expect(g.some((x) => x.items.some((i) => i.d.id === 'x'))).toBe(false);
  });
  it('follows a longer chain', () => {
    const a = D({ id: 'a', title: 'A', superseded_by: 'b', status: 'superseded', decided_on: '2020-01-01' });
    const b = D({ id: 'b', title: 'B', superseded_by: 'c', status: 'superseded', decided_on: '2021-01-01' });
    const c = D({ id: 'c', title: 'C', decided_on: '2022-01-01' });
    expect(replacedChain(c, [a, b, c]).map((x) => x.id)).toEqual(['b', 'a']);
  });
  it('finds the sentence in the minutes that records the motion', () => {
    const body = 'Present: all nine directors.\nJunior program enrollment. Following member feedback about waitlists, Riley Chen moved to reduce the nonmember cap in junior programs from 30% to 25% of each roster, effective with summer 2025 registration. Sam Ortiz seconded. The motion carried, 8 in favor, 1 opposed.';
    expect(sourceSentence(body, 'Reduce the nonmember cap in junior programs from 30% to 25% of each roster, effective with summer 2025 registration.')).toMatch(/^Following member feedback.*registration\.$/);
    expect(sourceSentence(null, 'x')).toBeNull();
  });
  it('topic falls back to words when there are no tags', () => {
    expect(topicOf(D({ id: 'g', title: 'Guest fee', resolution: 'Set the guest fee at $15.' }))).toBe('guests');
    expect(topicOf(D({ id: 'o', title: 'Holiday closures', resolution: 'Closed on Christmas.' }))).toBe('other');
  });
});

describe('packet counts open work by kind, so the summary and the items agree', () => {
  const courts = [
    { key: 'bid_comparison', state: 'met' }, { key: 'gm_recommendation', state: 'not_confirmed' }, { key: 'funding_plan', state: 'not_confirmed' }, { key: 'prior_x', state: 'info' },
  ];
  const dues = [{ key: 'deadline', state: 'missing', kind: 'warning' as const }, { key: 'wording', state: 'missing' }, { key: 'rules', state: 'met' }];
  it('before the court papers: 2 documents on courts; dues is a draft with a deadline conflict', () => {
    expect(workTags(openWork(courts))).toEqual(['2 documents missing']);
    expect(workTags(openWork(dues))).toEqual(['Draft incomplete', 'Deadline conflict']);
    expect(workSummary(addWork(openWork(courts), openWork(dues)))).toEqual(['2 outstanding documents', '1 draft incomplete', '1 deadline conflict']);
  });
  it('after both court papers: "1 draft incomplete · 1 deadline conflict", never "1 outstanding document"', () => {
    const done = courts.map((i) => ({ ...i, state: i.state === 'info' ? 'info' : 'met' }));
    expect(workTags(openWork(done))).toEqual([]);
    expect(workSummary(addWork(openWork(done), openWork(dues)))).toEqual(['1 draft incomplete', '1 deadline conflict']);
  });
  it('one paper and a deadline', () => {
    expect(workSummary(addWork(openWork([{ key: 'funding_plan', state: 'not_confirmed' }]), openWork([{ key: 'deadline', state: 'missing', kind: 'warning' }])))).toEqual(['1 outstanding document', '1 deadline conflict']);
    expect(workTags(openWork([{ key: 'rules', state: 'not_confirmed' }]))).toEqual(['Rules not verified']);
  });
});

import { describe, expect, it } from 'vitest';
import { chronologyProblems, type ChronoData } from './demo/chronology';
import { overlayAssignments, visibleToVisitor, kindForAssignment, DEMO_PAPERS } from './demo/visible';
import { rosterCheck, termRulesFrom } from './terms';
import { demoRoleRows, TERM_RULES, pt } from './demo/seed';
import { motionReadiness } from './preflight';

const empty: ChronoData = { meetings: [], attendance: [], motions: [], motion_versions: [], votes: [], minutes: [], decisions: [], action_items: [], roles: [] };

describe('chronology invariant', () => {
  it('flags consents signed before the motion opened (the round-3 holiday closure bug)', () => {
    const d: ChronoData = {
      ...empty, now: '2026-12-12T00:00:00Z',
      motions: [{ id: 'm', title: 'Holiday closure', method: 'written_consent', status: 'open', created_at: '2026-12-11T01:00:00Z', opens_at: '2026-12-11T01:03:00Z', closes_at: '2026-12-20T07:00:00Z' }],
      votes: [{ motion_id: 'm', person_id: 'p', cast_at: '2026-12-10T19:03:00Z', confirmed_at: '2026-12-10T19:03:00Z' }],
    };
    expect(chronologyProblems(d).join(' ')).toMatch(/before the motion opened/);
  });
  it('accepts an in-order decided meeting motion, and flags each kind of disorder', () => {
    const good: ChronoData = {
      ...empty, now: '2026-12-12T00:00:00Z',
      meetings: [{ id: 'mt', starts_at: '2026-10-15T02:00:00Z' }],
      attendance: [{ meeting_id: 'mt', person_id: 'p', marked_at: '2026-10-15T02:01:00Z' }],
      motions: [{ id: 'm', title: 'Pool dates', method: 'roll_call', meeting_id: 'mt', status: 'carried', created_at: '2026-10-06T17:15:00Z', opens_at: '2026-10-06T17:20:00Z', decided_at: '2026-10-15T02:47:00Z', result: { minutes_id: 'mn' } }],
      motion_versions: [{ motion_id: 'm', version: 1, created_at: '2026-10-06T17:15:00Z' }],
      votes: [{ motion_id: 'm', person_id: 'p', cast_at: '2026-10-15T02:46:00Z', confirmed_at: '2026-10-15T02:46:00Z', advance_at: '2026-10-07T16:00:00Z' }],
      minutes: [{ id: 'mn', meeting_id: 'mt', meeting_date: '2026-10-14', status: 'approved', approved_at: '2026-11-19T03:06:00Z', title: 'Oct minutes' }],
      decisions: [{ id: 'dc', title: 'Pool dates', decided_on: '2026-10-14', motion_id: 'm', minutes_id: 'mn' }],
      action_items: [{ id: 'a', title: 'x', created_at: '2025-02-12T17:00:00Z', completed_at: '2025-03-20T22:00:00Z' }],
      roles: [{ person_id: 'p', role: 'director', term_start: '2024-10-15', term_end: '2027-10-11' }],
    };
    expect(chronologyProblems(good)).toEqual([]);
    const bad: ChronoData = {
      ...good,
      attendance: [{ meeting_id: 'mt', person_id: 'p', marked_at: '2026-10-15T01:00:00Z' }],
      votes: [{ motion_id: 'm', person_id: 'p', confirmed_at: '2026-10-15T01:30:00Z', advance_at: '2026-10-15T02:30:00Z' }],
      minutes: [{ id: 'mn', meeting_id: 'mt', meeting_date: '2026-10-14', status: 'approved', approved_at: '2026-10-14T12:00:00Z', title: 'Oct minutes' }],
      decisions: [{ id: 'dc', title: 'Pool dates', decided_on: '2026-10-13', motion_id: 'm' }],
      action_items: [{ id: 'a', title: 'x', created_at: '2025-03-21T00:00:00Z', completed_at: '2025-03-20T22:00:00Z' }],
    };
    const p = chronologyProblems(bad).join('\n');
    for (const re of [/marked before the meeting started/, /confirmed before the meeting started/, /advance indication .* after the meeting started/, /approved before/, /decided on 2026-10-14/, /completed before it was created/]) expect(p).toMatch(re);
  });
  it('flags actors who held no role that day (the round-4 Casey/Drew term gap)', () => {
    const d: ChronoData = {
      ...empty, now: '2026-12-12T00:00:00Z',
      meetings: [{ id: 'mt', starts_at: '2026-10-15T02:00:00Z', title: 'Regular Board Meeting' }],
      motions: [{ id: 'm', title: 'Pool dates', method: 'roll_call', meeting_id: 'mt', status: 'carried', created_at: '2026-10-06T17:15:00Z', opens_at: '2026-10-06T17:20:00Z', decided_at: '2026-10-15T02:47:00Z', created_by: 'casey', moved_by: 'drew', seconded_by: 'jordan' }],
      votes: [{ motion_id: 'm', person_id: 'drew', advance_at: '2026-10-07T16:00:00Z', confirmed_at: '2026-10-15T02:46:00Z', confirmed_by: 'casey', recorded_by: 'casey' }],
      action_items: [{ id: 'a', title: 'Report purchases', created_at: '2025-08-13T16:00:00Z', owner_id: 'gm' }],
      roles: [
        { person_id: 'casey', role: 'director', voting: true, term_start: '2026-10-13', term_end: '2029-10-08' },
        { person_id: 'drew', role: 'director', voting: true, term_start: '2026-10-13', term_end: '2029-10-08' },
        { person_id: 'jordan', role: 'director', voting: true, term_start: '2025-10-14', term_end: '2028-10-09' },
        { person_id: 'gm', role: 'gm', voting: false, term_start: '2019-04-01', term_end: null },
      ],
      people: [{ id: 'casey', name: 'Casey Brooks' }, { id: 'drew', name: 'Drew Patel' }, { id: 'jordan', name: 'Jordan Lee' }, { id: 'gm', name: 'Chris Walker' }],
    };
    const p = chronologyProblems(d);
    expect(p).toContain('Casey Brooks created “Pool dates” on 2026-10-06 without any role on the board or staff that day.');
    expect(p).toContain('Drew Patel moved “Pool dates” on 2026-10-06 without a director seat that day.');
    expect(p).toContain('Drew Patel gave an advance indication on “Pool dates” on 2026-10-07 without a director seat that day.');
    expect(p.filter((x) => /Jordan Lee|Chris Walker/.test(x))).toEqual([]);
    expect(p.filter((x) => /voted on|confirmed a vote/.test(x))).toEqual([]); // Oct 14: both in office
    // With their earlier terms on file, nothing is flagged.
    const fixed = chronologyProblems({ ...d, roles: [...d.roles, { person_id: 'casey', role: 'director', voting: true, term_start: '2023-10-17', term_end: '2026-10-12' }, { person_id: 'drew', role: 'director', voting: true, term_start: '2023-10-17', term_end: '2026-10-12' }] });
    expect(fixed).toEqual([]);
    // A non-voting role can create or record, but not vote.
    const gmVotes = chronologyProblems({ ...d, roles: [...d.roles, { person_id: 'drew', role: 'director', voting: true, term_start: '2023-10-17', term_end: '2026-10-12' }, { person_id: 'casey', role: 'secretary', voting: false, term_start: '2025-10-15', term_end: '2026-10-12' }], votes: [{ motion_id: 'm', person_id: 'gm', confirmed_at: '2026-10-15T02:46:00Z' }] });
    expect(gmVotes).toEqual(['Chris Walker voted on “Pool dates” on 2026-10-14 without a director seat that day.']);
  });
  it('pt() turns Pacific wall-clock times into UTC across daylight saving', () => {
    expect(pt('2026-10-14', '19:00')).toBe('2026-10-15T02:00:00.000Z');
    expect(pt('2026-11-18', '19:06')).toBe('2026-11-19T03:06:00.000Z');
  });
});

describe('sample roster vs the bylaws’ term rules', () => {
  const rules = termRulesFrom(TERM_RULES);
  const asRoster = (rows: ReturnType<typeof demoRoleRows>) => rows.map((r) => ({ person_id: r.key, name: r.name, role: r.role, voting: r.voting, term_start: r.term_start, term_end: r.term_end }));
  it('seeds nine staggered directors (3 per class) and one-year officers who are directors', () => {
    const today = '2026-12-11';
    const rows = demoRoleRows().filter((r) => r.term_start <= today && (!r.term_end || r.term_end >= today)); // the current roster
    const seats = rows.filter((r) => r.role === 'director');
    expect(seats).toHaveLength(9);
    const byYear = seats.reduce<Record<string, number>>((a, r) => ({ ...a, [r.term_end!.slice(0, 4)]: (a[r.term_end!.slice(0, 4)] ?? 0) + 1 }), {});
    expect(byYear).toEqual({ 2027: 3, 2028: 3, 2029: 3 });
    expect(rows.filter((r) => ['president', 'vice_president', 'secretary', 'treasurer'].includes(r.role)).every((r) => !r.voting)).toBe(true);
    const c = rosterCheck(asRoster(rows), rules);
    expect(c.problems).toEqual([]);
    expect(c.ok.length).toBe(2);
  });
  it('earlier terms: the class of 2029 held seats before re-election (two consecutive terms), with the 2025–26 officers', () => {
    const all = demoRoleRows();
    for (const n of ['Casey Brooks', 'Drew Patel', 'Avery Stone']) {
      const terms = all.filter((r) => r.name === n && r.role === 'director').map((r) => [r.term_start, r.term_end]);
      expect(terms).toEqual([['2023-10-17', '2026-10-12'], ['2026-10-13', '2029-10-08']]);
    }
    expect(all.filter((r) => r.term_start === '2025-10-15').map((r) => r.role).sort()).toEqual(['president', 'secretary', 'treasurer', 'vice_president']);
  });
  it('flags the old roster: identical terms for all nine, officers on three-year terms', () => {
    const old = ['Pat', 'Jordan', 'Casey', 'Morgan', 'Taylor', 'Riley', 'Sam', 'Drew', 'Avery'].map((n, i) => ({ person_id: n, name: n, role: ['president', 'vice_president', 'secretary', 'treasurer'][i] ?? 'director', voting: true, term_start: '2024-10-15', term_end: '2027-10-14' }));
    const c = rosterCheck(old, rules);
    expect(c.problems.join(' ')).toMatch(/All 9 directors’ terms end in 2027/);
    expect(c.problems.filter((p) => /longer than the one-year officer term/.test(p))).toHaveLength(4);
  });
  it('flags an officer who is not a director, and checks nothing without rules', () => {
    const c = rosterCheck([{ person_id: 'x', name: 'X', role: 'treasurer', voting: false, term_start: '2026-10-14', term_end: '2027-10-11' }], rules);
    expect(c.problems.join(' ')).toMatch(/holds no director seat/);
    expect(rosterCheck([], null)).toEqual({ problems: [], ok: [] });
  });
});

describe('visitor-scoped sample papers', () => {
  const rows = [{ id: 'shared', demo_visitor: null }, { id: 'a', demo_visitor: 'A' }, { id: 'b', demo_visitor: 'B' }];
  it('each visitor sees the shared rows and only their own', () => {
    expect(visibleToVisitor(rows, 'A').map((r) => r.id)).toEqual(['shared', 'a']);
    expect(visibleToVisitor(rows, 'B').map((r) => r.id)).toEqual(['shared', 'b']);
    expect(visibleToVisitor(rows, null).map((r) => r.id)).toEqual(['shared']);
  });
  it('a visitor’s sample paper closes their matching assignment only', () => {
    const tasks = [{ motion_id: 'm', source_key: 'readiness:gm_recommendation', status: 'open' }, { motion_id: 'm', source_key: 'readiness:funding_plan', status: 'open' }];
    const out = overlayAssignments(tasks, [{ motion_id: 'm', kind: 'recommendation', title: DEMO_PAPERS['readiness:gm_recommendation'].title }]);
    expect(out.map((t) => t.status)).toEqual(['completed', 'open']);
    expect(kindForAssignment('readiness:funding_plan')).toBe('funding_plan');
  });
  it('the sample papers satisfy the readiness items they are for', () => {
    const base = {
      motion: { title: 'Resurface Courts 1–8', body: 'Contract for resurfacing at a cost not to exceed $121,200, funded from the capital reserve.', category: 'spend', amount_cents: 12120000 },
      decisions: [
        { id: 'd1', title: 'Get three bids for resurfacing Courts 1–8', resolution: 'The General Manager obtains three bids for acrylic resurfacing of Courts 1–8 and brings a recommendation to the board before the contract is awarded.', decided_on: '2026-05-14', status: 'adopted', tally: { yes: 7, no: 2 }, source_excerpt: 'No contract was approved; the contract will come back to the board for a separate vote.', tags: ['courts', 'resurfacing', 'bids'], amount_cents: null },
        { id: 'd2', title: 'Capital reserve floor of $150,000', resolution: 'The club maintains a minimum capital reserve balance of $150,000 at all times; no capital project is approved that would take reserves below that floor without a funding plan.', decided_on: '2023-09-19', status: 'adopted', tally: null, source_excerpt: null, tags: ['reserves'], amount_cents: 15000000 },
      ],
      rules: null, reserve: { reserve_cents: 31000000, committed_cents: 4000000, floor_cents: 15000000 }, people: { gm: 'Chris Walker', treasurer: 'Morgan Ellis', secretary: 'Casey Brooks' },
    } as any;
    const bids = ['Briarwood Court Surfaces', 'ProCourt West', 'Valley Sport Surfaces'].map((title) => ({ title, kind: 'bid' }));
    const papers = Object.values(DEMO_PAPERS).map((p) => ({ title: p.title, kind: p.kind }));
    const before = motionReadiness({ ...base, evidence: bids });
    const after = motionReadiness({ ...base, evidence: [...bids, ...papers] });
    const state = (r: any, k: string) => r.items.find((i: any) => i.key === k)?.state;
    expect(state(before, 'gm_recommendation')).not.toBe('met');
    expect(state(after, 'gm_recommendation')).toBe('met');
    expect(state(after, 'funding_plan')).toBe('met');
    expect(state(after, 'bid_comparison')).toBe('met');
  });
});

import { minutesNames } from './demo/chronology';
import { FORMER_DIRECTORS } from './demo/seed';
describe('people named in minutes', () => {
  const body = 'Present: Pat Rivera, Quinn Alvarez and Robin Hale. Absent: Leslie Grant. Also present: Chris Walker (GM). A quorum was present.\nQuinn Alvarez moved to convert Court 8. Pat Rivera seconded.';
  it('reads the present, absent and also-present lists and the movers', () => {
    const n = minutesNames(body);
    expect(n.filter((x) => x.what === 'is listed present').map((x) => x.name)).toEqual(['Pat Rivera', 'Quinn Alvarez', 'Robin Hale']);
    expect(n.find((x) => x.what === 'is listed absent')?.name).toBe('Leslie Grant');
    expect(n.find((x) => x.name === 'Chris Walker')).toEqual({ name: 'Chris Walker', seat: false, what: 'is listed as also present' });
    expect(n.filter((x) => x.what === 'moved' || x.what === 'seconded').map((x) => x.name)).toEqual(['Quinn Alvarez', 'Pat Rivera']);
    expect(minutesNames('Present: all nine directors. A quorum was present.')).toEqual([]);
  });
  it('flags a director named before their term and a name missing from the roster', () => {
    const people = ['Pat Rivera', 'Quinn Alvarez', 'Robin Hale', 'Leslie Grant', 'Chris Walker'].map((name) => ({ id: name, name }));
    const roles = [
      { person_id: 'Pat Rivera', role: 'director', voting: true, term_start: '2024-10-15', term_end: '2027-10-11' },
      { person_id: 'Quinn Alvarez', role: 'director', voting: true, term_start: '2019-10-15', term_end: '2022-10-10' },
      { person_id: 'Robin Hale', role: 'director', voting: true, term_start: '2020-10-13', term_end: '2023-10-16' },
      { person_id: 'Leslie Grant', role: 'director', voting: true, term_start: '2020-10-13', term_end: '2023-10-16' },
      { person_id: 'Chris Walker', role: 'gm', voting: false, term_start: '2019-04-01', term_end: null },
    ];
    const minutes = [{ id: 'x', meeting_date: '2022-06-14', status: 'approved', title: 'June 14, 2022 minutes', body }];
    const p = chronologyProblems({ ...empty, minutes, roles, people });
    expect(p).toHaveLength(2); // Pat listed present and seconding before a 2024 term
    expect(p.every((x) => x.startsWith('Pat Rivera'))).toBe(true);
    const missing = chronologyProblems({ ...empty, minutes, roles, people: people.filter((x) => x.name !== 'Robin Hale') });
    expect(missing.join(' ')).toMatch(/Robin Hale is named in .* but isn’t on the roster/);
  });
  it('the sample roster respects §6.4: no one serves more than two consecutive full terms', () => {
    const seats = demoRoleRows().filter((r) => r.role === 'director');
    const byPerson = new Map<string, { start: string; end: string | null }[]>();
    for (const r of seats) byPerson.set(r.name, [...(byPerson.get(r.name) ?? []), { start: r.term_start, end: r.term_end }]);
    for (const [, terms] of Array.from(byPerson)) {
      terms.sort((a, b) => a.start.localeCompare(b.start));
      let run = 1, longest = 1;
      for (let i = 1; i < terms.length; i++) {
        const gapDays = (Date.parse(terms[i].start) - Date.parse(terms[i - 1].end!)) / 86400000;
        run = gapDays <= 1 ? run + 1 : 1;
        longest = Math.max(longest, run);
      }
      expect(longest).toBeLessThanOrEqual(2);
    }
    // Former directors' terms ended before the current directors' first terms began.
    for (const f of FORMER_DIRECTORS) expect(f.end < '2023-10-17').toBe(true);
    expect(seats.filter((r) => r.term_start <= '2022-06-14' && r.term_end! >= '2022-06-14')).toHaveLength(9);
    expect(seats.filter((r) => r.term_start <= '2023-09-19' && r.term_end! >= '2023-09-19')).toHaveLength(9);
  });
});

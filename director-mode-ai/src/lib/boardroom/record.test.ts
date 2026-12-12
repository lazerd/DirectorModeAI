import { describe, expect, test } from 'vitest';
import { explainBoardThreshold, explainMemberVote, memberNeededText, memberParticipationFloor, memberRequiredYes, memberThresholdLabel, memberVoteFromParams, type MemberVote } from './rules';
import { authoritySummary, motionReadiness, planReadinessAssignments, runPreflight, votesText, type ReadinessDecision } from './preflight';
import { showsResult, stageNotice, voteStage } from './voting';
import { classifyVotes, motionRecords, redactSampleAudit, buildManifest, type RawVote } from './exportRecord';
import { DEMO_RULES } from './demo/oakValleyRules';
import { OAK_VALLEY_BYLAWS } from './demo/oakValleyBylaws';

/**
 * The second outside review's governance fixes: a draft has no result, one readiness everywhere,
 * thresholds with explicit denominators, readiness → assignments, and an export a successor can
 * rebuild the record from.
 */

const DUES = { title: 'Increase 2027 dues by 6%', body: 'Increase annual dues by 6% effective January 1, 2027, to fund payroll increases and the capital reserve.', category: 'dues_change', amount_cents: null, params: { dues_pct: 6 }, status: 'draft', method: 'roll_call', meeting_id: null };
const NOW = Date.parse('2026-12-11T20:00:00Z');
const FUTURE = { starts_at: '2026-12-16T03:00:00Z', status: 'scheduled' };
const PAST = { starts_at: '2026-12-11T03:00:00Z', status: 'scheduled' };

describe('a draft has no vote, attendance or result', () => {
  test('the dues draft (no meeting, no votes) is "Draft · No vote taken", with no result shown', () => {
    const st = voteStage(DUES, null, NOW);
    expect(st).toBe('draft');
    expect(showsResult(st)).toBe(false);
    expect(stageNotice(st)!.title).toBe('Draft · No vote taken');
    expect(stageNotice(st)!.body).toMatch(/hasn’t been put to a vote/);
  });
  test('a draft linked to a future meeting is still a draft', () => {
    expect(voteStage({ ...DUES, meeting_id: 'mt' }, FUTURE, NOW)).toBe('draft');
  });
  test('an open meeting motion before its meeting shows no result; once the meeting starts it does', () => {
    const m = { status: 'open', method: 'roll_call', meeting_id: 'mt' };
    expect(voteStage(m, FUTURE, NOW)).toBe('awaiting_meeting');
    expect(showsResult('awaiting_meeting')).toBe(false);
    expect(voteStage(m, PAST, NOW)).toBe('in_meeting');
    expect(showsResult('in_meeting')).toBe(true);
  });
  test('a draft whose meeting has started can have the room’s vote recorded', () => {
    expect(voteStage({ ...DUES, meeting_id: 'mt' }, PAST, NOW)).toBe('in_meeting');
  });
  test('an open motion with no meeting and no written consent has nothing to show', () => {
    expect(voteStage({ status: 'open', method: 'roll_call', meeting_id: null }, null, NOW)).toBe('unscheduled');
    expect(showsResult('unscheduled')).toBe(false);
  });
  test('written consent shows consents as they come in; decided and withdrawn are final', () => {
    expect(voteStage({ status: 'open', method: 'written_consent' }, null, NOW)).toBe('consent_open');
    expect(voteStage({ status: 'carried', method: 'roll_call', meeting_id: 'mt' }, PAST, NOW)).toBe('decided');
    expect(voteStage({ status: 'withdrawn', method: 'roll_call' }, null, NOW)).toBe('withdrawn');
  });
});

describe('one readiness: the motion page and the packet agree on the dues draft', () => {
  const pf = runPreflight({ category: 'dues_change', dues_pct: 6, method: 'roll_call', inOffice: 9 }, DEMO_RULES);
  const r = motionReadiness({ motion: DUES, decisions: [], evidence: null, reserve: null, people: { secretary: 'Casey Brooks' }, rules: { unresolved: pf.unresolved, status: pf.status } });
  test('draft wording is an open item owned by the secretary, so it never says everything is in place', () => {
    const w = r.items.find((i) => i.key === 'wording')!;
    expect(w.state).toBe('missing');
    expect(w.owner).toBe('Casey Brooks (secretary)');
    expect(r.status).toBe('not_ready');
    expect(r.summary).not.toMatch(/Everything the record asks for/);
    expect(r.summary).toMatch(/^Missing: Final motion wording — Casey Brooks\./);
  });
  test('the rules themselves are verified, and say so', () => {
    expect(pf.status).toBe('eligible');
    expect(r.items.find((i) => i.key === 'rules')!.state).toBe('met');
  });
  test('once the wording is final, nothing is open', () => {
    const open = motionReadiness({ motion: { ...DUES, status: 'open' }, decisions: [], evidence: null, reserve: null, rules: { unresolved: pf.unresolved, status: pf.status } });
    expect(open.status).toBe('ready');
  });
});

describe('thresholds name their denominator, from the rule', () => {
  const pf = runPreflight({ category: 'dues_change', dues_pct: 6, method: 'roll_call', inOffice: 9 }, DEMO_RULES);
  test('the sample bylaws say "a majority of the votes cast by the Regular Members", and the rule is structured the same way', () => {
    expect(OAK_VALLEY_BYLAWS).toMatch(/Any larger increase requires the approval of a majority of the votes cast by the Regular Members/);
    const cap = DEMO_RULES.find((r) => r.key === 'dues_increase_cap')!;
    expect(cap.params.member_vote!.threshold.kind).toBe('majority_votes_cast');
    for (const k of ['assessment', 'borrowing', 'real_property']) expect(DEMO_RULES.find((r) => r.key === k)!.params.member_vote!.threshold.kind).toBe('majority_votes_cast');
  });
  test('6% dues: the board recommends, then the Regular Members decide by a majority of votes cast', () => {
    expect(pf.route).toBe('multiple_steps');
    expect(pf.votes!.map((v) => v.body)).toEqual(['board', 'members']);
    const [board, members] = pf.votes!;
    expect(board.purpose).toMatch(/recommend the 6% increase and put it to the members/);
    expect(board.purpose).toMatch(/not approval/);
    expect(board.rule).toBe('a majority of the directors present');
    expect(members.rule).toBe('a majority of the votes cast by the Regular Members');
    expect(members.ref).toMatch(/Section 3\.3/);
  });
  test('the member step spells out eligibility, quorum, denominator, abstentions and votes needed', () => {
    const ex = pf.votes![1].explain;
    expect(ex.eligible).toMatch(/Regular Members in good standing, one vote per Regular Membership \(up to 360\)/);
    expect(ex.quorum).toMatch(/25% of the voting power \(90 of 360/);
    expect(ex.counts).toMatch(/votes cast .* not against all memberships/);
    expect(ex.abstentions).toMatch(/not votes cast/);
    expect(ex.needed).toMatch(/At least 90 of 360 memberships must take part .* for a quorum\. If exactly 90 vote, 46 yes votes are needed; if 200 vote, 101\./);
    expect(ex.needed).toMatch(/181/);
  });
  test('no screen text collapses it to "majority of the members"', () => {
    const all = [...pf.steps, votesText(pf), JSON.stringify(authoritySummary(pf, 9))].join(' ');
    expect(all).not.toMatch(/majority of the members/i);
    expect(all).toMatch(/majority of the votes cast by the Regular Members/);
  });
  test('arithmetic: votes cast vs all memberships differ by 130 at 100 votes', () => {
    expect(memberRequiredYes({ kind: 'majority_votes_cast' }, 100)).toBe(51);
    expect(memberRequiredYes({ kind: 'majority_all_members' }, 100, 360)).toBe(181);
    expect(memberRequiredYes({ kind: 'fraction_votes_cast', num: 2, den: 3 }, 100)).toBe(67);
    expect(memberRequiredYes({ kind: 'majority_all_members' }, 100, null)).toBeNull();
  });
  test('a 4% increase is the board’s alone: one board vote, no member step', () => {
    const p = runPreflight({ category: 'dues_change', dues_pct: 4, method: 'roll_call', inOffice: 9 }, DEMO_RULES);
    expect(p.votes!.map((v) => v.body)).toEqual(['board']);
  });
  test('assessments: board puts it to the members; members decide by votes cast', () => {
    const p = runPreflight({ category: 'assessment', method: 'roll_call', inOffice: 9 }, DEMO_RULES);
    expect(p.votes![1].rule).toBe('a majority of the votes cast by the Regular Members');
  });
  test('member bylaw amendments keep their 40% turnout floor', () => {
    const p = runPreflight({ category: 'bylaw_amendment', method: 'roll_call', inOffice: 9 }, DEMO_RULES);
    expect(p.steps.join(' ')).toMatch(/majority of the votes cast by the Regular Members, with votes cast equal to at least 40% of the memberships/);
    const mv = DEMO_RULES.find((r) => r.key === 'bylaw_amendment_members')!.params.member_vote!;
    expect(explainMemberVote(mv).quorum).toMatch(/40% of the memberships \(144 of 360\)/);
    // The example respects the participation floor: never "if 100 vote" when 144 must.
    const needed = explainMemberVote(mv).needed;
    expect(needed).toMatch(/^At least 144 of 360 memberships must vote \(yes or no\), or the vote fails however it goes\. If exactly 144 vote, 73 yes votes are needed; if 200 vote, 101\./);
    expect(needed).not.toMatch(/If 100 /);
    // And on the Weekday Members amendment the member vote step carries the same example.
    const wk = runPreflight({ category: 'bylaw_amendment', method: 'roll_call', inOffice: 9, state: 'CA', entity_form: 'ca_mutual_benefit', subject: 'Amend Section 2.1 to add Weekday Members. Each household in this category will have one vote and may elect directors.' }, DEMO_RULES);
    const memberStep = wk.votes!.find((v) => v.body === 'members')!;
    expect(memberStep.explain.needed).toMatch(/At least 144 of 360 memberships must vote/);
    expect(memberStep.explain.needed).toMatch(/If exactly 144 vote, 73 yes votes are needed; if 200 vote, 101\./);
    expect(votesText(wk)).not.toMatch(/If 100 Regular Members vote/);
  });
  test('threshold examples come from each rule: quorum floor, turnout floor, the larger of the two', () => {
    const base: MemberVote = { voters: 'members', voters_short: 'members', max_memberships: 360, threshold: { kind: 'majority_votes_cast' } };
    expect(memberParticipationFloor({ ...base, quorum_pct: 25 })).toEqual({ count: 90, of: 360, kind: 'quorum' });
    expect(memberParticipationFloor({ ...base, quorum_pct: 25, min_turnout_pct: 40 })).toEqual({ count: 144, of: 360, kind: 'turnout' });
    expect(memberParticipationFloor({ ...base, quorum_pct: 50, min_turnout_pct: 40 })).toEqual({ count: 180, of: 360, kind: 'quorum' });
    expect(memberNeededText({ ...base, quorum_pct: 50 })).toMatch(/At least 180 of 360 .* If exactly 180 vote, 91 yes votes are needed; if 200 vote, 101\./);
    expect(memberNeededText({ ...base, quorum_pct: 10, threshold: { kind: 'fraction_votes_cast', num: 2, den: 3 } })).toMatch(/If exactly 36 vote, 24 yes votes are needed; if 200 vote, 134\./);
    expect(memberNeededText({ ...base, max_memberships: 800, min_turnout_pct: 40 })).toMatch(/At least 320 of 800 .* If exactly 320 vote, 161 yes votes are needed; if 500 vote, 251\./);
    // No numbers on file: says the quorum must be met first, never implies a turnout is enough.
    expect(memberNeededText({ voters: 'members', voters_short: 'members', threshold: { kind: 'majority_votes_cast' } })).toMatch(/^Once the quorum is met/);
  });

  test('board thresholds: present vs entire board vs votes cast vs unanimous', () => {
    const q = { kind: 'fraction_in_office', num: 51, den: 100, min: 2 } as const;
    const present = explainBoardThreshold({ kind: 'majority_present' }, q, 9);
    expect(present.quorum).toBe('5 of 9 directors present.');
    expect(present.counts).toMatch(/directors present/);
    expect(present.abstentions).toMatch(/same as a no/);
    expect(present.needed).toBe('5 yes if all 9 attend; 3 if only the quorum of 5 is present.');
    const entire = explainBoardThreshold({ kind: 'fraction_in_office', num: 2, den: 3 }, q, 9);
    expect(entire.counts).toMatch(/entire board/);
    expect(entire.needed).toBe('6 yes, however many attend.');
    expect(explainBoardThreshold({ kind: 'majority_cast' }, q, 9).abstentions).toMatch(/count neither way/);
    expect(explainBoardThreshold({ kind: 'unanimous_in_office' }, null, 9).needed).toBe('All 9 must consent in writing.');
  });
  test('a club with only the quoted words still gets the right denominator', () => {
    const mv = memberVoteFromParams({ member_threshold: 'a majority of the votes cast by the Regular Members' })!;
    expect(mv.threshold.kind).toBe('majority_votes_cast');
    expect(memberThresholdLabel(mv)).toBe('a majority of the votes cast by the Regular Members');
    expect(memberVoteFromParams({ member_threshold: 'a majority of the voting power' })!.threshold.kind).toBe('majority_all_members');
  });
  test('a structured member vote with all-member counting says so', () => {
    const mv: MemberVote = { voters: 'members entitled to vote', voters_short: 'members', max_memberships: 360, threshold: { kind: 'majority_all_members' } };
    expect(explainMemberVote(mv).needed).toBe('181 yes if there are 360 memberships, however many vote.');
  });
});

describe('readiness → assignments', () => {
  const courts = { title: 'Resurface Courts 1–8', body: 'Authorize the General Manager to contract for acrylic resurfacing of Courts 1–8 at a cost not to exceed $121,200, funded from the capital reserve.', category: 'spend', amount_cents: 12_120_000, status: 'open' };
  const decisions: ReadinessDecision[] = [
    { id: 'bids', title: 'Get three bids for resurfacing Courts 1–8', resolution: 'The General Manager obtains three bids for acrylic resurfacing of Courts 1–8 and brings a recommendation to the board before the contract is awarded.', decided_on: '2026-05-14', status: 'adopted', tally: { yes: 7, no: 2 } },
    { id: 'floor', title: 'Capital reserve floor of $150,000', resolution: 'The club maintains a minimum capital reserve balance of $150,000 at all times; no capital project is approved that would take reserves below that floor without a funding plan.', decided_on: '2023-09-19', status: 'adopted' },
  ];
  const reserve = { reserve_cents: 31_000_000, committed_cents: 4_000_000, floor_cents: 15_000_000 };
  const bids = [1, 2, 3].map((i) => ({ title: `Bid ${i}`, kind: 'bid' }));
  const ready = (evidence: { title: string; kind: string }[]) => motionReadiness({ motion: courts, decisions, evidence, reserve, people: { gm: 'Chris Walker', treasurer: 'Morgan Ellis' } });

  test('the GM’s recommendation and the treasurer’s funding plan each become one assignment', () => {
    const plan = planReadinessAssignments(courts.title, ready(bids).items, []);
    expect(plan.create.map((c) => [c.source_key, c.ownerRole])).toEqual([['readiness:gm_recommendation', 'gm'], ['readiness:funding_plan', 'treasurer']]);
    expect(plan.create[0].title).toBe('Attach a written recommendation: Resurface Courts 1–8');
    expect(plan.create[1].title).toBe('Attach a funding plan for the shortfall: Resurface Courts 1–8');
    expect(plan.create[1].notes).toMatch(/\$1,200 below the \$150,000 floor/);
  });
  test('idempotent: existing open assignments are not created again', () => {
    const existing = [{ id: 'a1', source_key: 'readiness:gm_recommendation', status: 'open' }, { id: 'a2', source_key: 'readiness:funding_plan', status: 'open' }];
    expect(planReadinessAssignments(courts.title, ready(bids).items, existing)).toEqual({ create: [], close: [], reopen: [] });
  });
  test('attaching the recommendation closes its assignment; removing it reopens it', () => {
    const existing = [{ id: 'a1', source_key: 'readiness:gm_recommendation', status: 'open' }, { id: 'a2', source_key: 'readiness:funding_plan', status: 'open' }];
    const withRec = planReadinessAssignments(courts.title, ready([...bids, { title: 'GM recommendation', kind: 'recommendation' }]).items, existing);
    expect(withRec).toEqual({ create: [], close: ['a1'], reopen: [] });
    const after = [{ ...existing[0], status: 'completed' }, existing[1]];
    expect(planReadinessAssignments(courts.title, ready(bids).items, after)).toEqual({ create: [], close: [], reopen: ['a1'] });
  });
  test('missing bids become a GM assignment too; ordinary assignments are untouched', () => {
    const plan = planReadinessAssignments(courts.title, ready([]).items, [{ id: 'x', source_key: null, status: 'open' }]);
    expect(plan.create.map((c) => c.source_key)).toContain('readiness:bid_comparison');
    expect(plan.close).toEqual([]);
  });
});

describe('export: indications are not votes, consents carry their text, a successor can rebuild the record', () => {
  const people = [{ id: 'p1', name: 'Pat Rivera' }, { id: 'p2', name: 'Jordan Lee' }, { id: 'p3', name: 'Casey Brooks' }];
  test('an unconfirmed advance indication exports with choice empty and is labeled as an indication', () => {
    const [v] = classifyVotes([{ motion_id: 'm', motion_version: 1, person_id: 'p1', choice: null, advance_choice: 'yes', confirmed_at: null }], [{ id: 'm', method: 'roll_call', meeting_id: 'mt' }]);
    expect(v.choice).toBeNull();
    expect(v.binding_vote).toBeNull();
    expect(v.advance_indication).toBe('yes');
    expect(v.record_kind).toBe('advance_indication');
  });
  test('an old row that copied the indication into choice is still cleared', () => {
    const [v] = classifyVotes([{ motion_id: 'm', motion_version: 1, person_id: 'p1', choice: 'yes', advance_choice: 'yes', confirmed_at: null }], [{ id: 'm', method: 'roll_call', meeting_id: 'mt' }]);
    expect(v.choice).toBeNull();
    expect(v.record_kind).toBe('advance_indication');
  });
  test('a completed meeting motion: final text (after an amendment) and the confirmed roll call rebuild from the export alone', () => {
    const motions = [{ id: 'm', title: 'Resurface Courts 1–8', status: 'carried', method: 'roll_call', meeting_id: 'mt', version: 2, body: 'v2 text', decided_at: '2026-12-16T04:10:00Z', result: { outcome: 'carried', tally: { yes: 2, no: 1, abstain: 0, recuse: 0 }, requiredYes: 2, present: 3, inOffice: 3, version: 2, closedBy: 'Casey Brooks, from the vote taken at the meeting' } }];
    const versions = [{ motion_id: 'm', version: 1, title: 'Resurface Courts 1–8', body: 'v1 text' }, { motion_id: 'm', version: 2, title: 'Resurface Courts 1–8', body: 'Authorize … not to exceed $121,200 (final).' }];
    const raw: RawVote[] = [
      { motion_id: 'm', motion_version: 1, person_id: 'p1', choice: null, advance_choice: 'yes' }, // history, earlier version
      { motion_id: 'm', motion_version: 2, person_id: 'p1', choice: 'yes', advance_choice: 'yes', confirmed_at: '2026-12-16T04:05:00Z', confirmed_by: 'p3', recorded_by: 'p3' },
      { motion_id: 'm', motion_version: 2, person_id: 'p2', choice: 'no', confirmed_at: '2026-12-16T04:05:00Z', confirmed_by: 'p3', recorded_by: 'p3' },
      { motion_id: 'm', motion_version: 2, person_id: 'p3', choice: 'yes', confirmed_at: '2026-12-16T04:05:00Z', confirmed_by: 'p3', recorded_by: 'p3' },
    ];
    // Round-trip through JSON, as a successor would receive it.
    const file = JSON.parse(JSON.stringify({ motions, motion_versions: versions, votes: classifyVotes(raw, motions), people }));
    const [rec] = motionRecords(file);
    expect(rec.final_version).toBe(2);
    expect(rec.final_text).toBe('Authorize … not to exceed $121,200 (final).');
    expect(rec.result!.outcome).toBe('carried');
    expect(rec.confirmations.map((c) => [c.person, c.vote, c.confirmed_by])).toEqual([['Pat Rivera', 'yes', 'Casey Brooks'], ['Jordan Lee', 'no', 'Casey Brooks'], ['Casey Brooks', 'yes', 'Casey Brooks']]);
    expect(rec.outstanding_unconfirmed_indications).toBe(0); // the v1 indication is history on another version
    expect(rec.historical_indications_superseded_by_confirmed_votes).toBe(1); // Pat's v2 indication, replaced by her confirmed yes
    expect(rec).not.toHaveProperty('advance_indications_not_counted');
  });
  test('indication counts: outstanding (never confirmed) vs superseded by a confirmed vote', () => {
    const motions = [{ id: 'p', title: 'Adopt the 2027 pool season dates', status: 'carried', method: 'roll_call', meeting_id: 'mt', version: 1, body: 'x', result: { outcome: 'carried', version: 1 } }];
    const raw: RawVote[] = [
      { motion_id: 'p', motion_version: 1, person_id: 'p1', choice: 'yes', advance_choice: 'yes', confirmed_at: 't', recorded_by: 'p3' },
      { motion_id: 'p', motion_version: 1, person_id: 'p2', choice: 'no', advance_choice: 'no', confirmed_at: 't', recorded_by: 'p3' },
      { motion_id: 'p', motion_version: 1, person_id: 'p3', choice: 'yes', confirmed_at: 't', recorded_by: 'p3' },
      { motion_id: 'p', motion_version: 1, person_id: 'p4', choice: null, advance_choice: 'yes' }, // indicated, then absent
    ];
    const [rec] = motionRecords({ motions, motion_versions: [], votes: classifyVotes(raw, motions), people });
    expect(rec.confirmations).toHaveLength(3);
    expect(rec.historical_indications_superseded_by_confirmed_votes).toBe(2);
    expect(rec.outstanding_unconfirmed_indications).toBe(1);
  });
  test('a completed written consent: each consent carries the exact text signed, matching the final text', () => {
    const body = 'Approve the 2027 holiday closure schedule as circulated by the General Manager: closed New Year’s Day, Thanksgiving Day and Christmas Day.';
    const motions = [{ id: 'h', title: 'Approve 2027 holiday closure schedule', status: 'carried', method: 'written_consent', meeting_id: null, version: 1, body, decided_at: '2026-12-12T00:00:00Z', result: { outcome: 'carried', tally: { yes: 3, no: 0, abstain: 0, recuse: 0 }, requiredYes: 3, inOffice: 3, version: 1, minutes_id: 'min1' } }];
    const raw: RawVote[] = people.map((p, i) => ({ motion_id: 'h', motion_version: 1, person_id: p.id, choice: 'yes', cast_at: `2026-12-11T1${i}:00:00Z`, confirmed_at: `2026-12-11T1${i}:00:00Z`, signed_text: body }));
    const file = JSON.parse(JSON.stringify({ motions, motion_versions: [{ motion_id: 'h', version: 1, title: motions[0].title, body }], votes: classifyVotes(raw, motions), people }));
    const [rec] = motionRecords(file);
    expect(rec.confirmations).toHaveLength(3);
    expect(rec.confirmations.every((c) => c.signed_text === body && c.signed_text_matches_final)).toBe(true);
    expect(file.votes.every((v: any) => v.record_kind === 'written_consent')).toBe(true);
    expect(rec.minutes_id).toBe('min1');
  });
  test('open and draft motions are not presented as decided', () => {
    const recs = motionRecords({ motions: [{ id: 'd', title: 'Dues', status: 'draft', method: 'roll_call', version: 1, body: 'x' }], motion_versions: [], votes: [], people });
    expect(recs).toEqual([]);
  });
  test('sample audit trail: kept, with visitor identities removed', () => {
    const rows = redactSampleAudit([
      { action: 'records_exported', person_id: 'visitor', detail: { by: 'someone@gmail.com' } },
      { action: 'demo_seeded', person_id: 'p1', detail: { by: 'pat.rivera@example.com' } },
    ], new Set(['p1']));
    expect(rows[0]).toMatchObject({ person_id: null, actor: 'demo visitor (removed)', detail: { by: '[visitor email removed]' } });
    expect(rows[1]).toMatchObject({ person_id: 'p1', detail: { by: 'pat.rivera@example.com' } });
  });
  test('manifest lists every collection with counts, schema version and the sample flag', () => {
    const m = buildManifest({ votes: [1, 2], audit: [1], club: {}, guide: {} }, { votes: 'Votes.' }, { generatedAt: '2026-12-11T00:00:00Z', sample: true, club: 'Oak Valley' });
    expect(m.collections).toEqual([{ name: 'votes', rows: 2, about: 'Votes.' }, { name: 'audit', rows: 1, about: null }]);
    expect(m.sample).toBe(true);
    expect(m.schema_version).toMatch(/^\d{4}-\d{2}-\d{2}/);
  });
});

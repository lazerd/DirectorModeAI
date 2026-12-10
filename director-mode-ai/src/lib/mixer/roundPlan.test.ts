import { describe, expect, it } from 'vitest';
import { planRounds, seedFor } from './roundPlan';

const players = Array.from({ length: 18 }, (_, i) => ({ player_id: `p${i + 1}`, name: `P${i + 1}`, strength_order: i }));
const base = { players, numCourts: 5, format: 'maximize-courts', history: [], firstRound: 1 };

describe('round planner', () => {
  it('the same seeds give the same rounds (what you see is what you make)', () => {
    const o = { ...base, styles: ['even-teams', 'grouped', 'near'] as any, seeds: [1, 2, 3].map((r) => seedFor('ev', r)) };
    expect(JSON.stringify(planRounds(o))).toBe(JSON.stringify(planRounds(o)));
  });
  it('a different seed can change a random round', () => {
    const a = planRounds({ ...base, styles: ['random'], seeds: [seedFor('ev', 1, 0)] })[0].pairings;
    const b = planRounds({ ...base, styles: ['random'], seeds: [seedFor('ev', 1, 1)] })[0].pairings;
    expect(JSON.stringify(a)).not.toBe(JSON.stringify(b));
  });
  it('a later By results round waits for the scores before it', () => {
    const r = planRounds({ ...base, styles: ['balanced', 'results', 'grouped'], seeds: [1, 2, 3] });
    expect(r[0].pairings).not.toBeNull();
    expect(r[1]).toMatchObject({ pairings: null, waitsFor: 1 });
    expect(r[2]).toMatchObject({ pairings: null, waitsFor: 1 });
  });
  it('singles turns carry across planned rounds', () => {
    const r = planRounds({ ...base, styles: ['grouped', 'grouped', 'grouped', 'balanced'], seeds: [1, 2, 3, 4] });
    const s = r.flatMap((x) => x.pairings!.filter((m) => m.player2_id && !m.player3_id).flatMap((m) => [m.player1_id, m.player2_id]));
    expect(new Set(s).size).toBe(s.length);
  });
});

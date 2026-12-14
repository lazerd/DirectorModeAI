import { describe, it, expect } from 'vitest';
import { generateLineup, type Player } from './lineup';
import { applyLineRules, lineRuleViolations } from './lineRules';

const p = (id: string, rating: number, sortOrder: number): Player =>
  ({ id, name: id, rating, gender: 'F', matchesPlayed: 0, needsEligibility: false, sortOrder }) as Player;

// 1 singles + 2 doubles; doubles line 2 (court 3) must be 2.5s.
const rules = [{ court: 3, max_rating: 2.5 }];
const ids = (r: ReturnType<typeof generateLineup>, court: number) => {
  const c = r.courts.find((x) => x.courtNumber === court)!;
  return [c.player1Id, c.player2Id].filter(Boolean);
};

describe('line rules', () => {
  it('puts only 2.5s on doubles line 2, strongest 2.5s first', () => {
    const available = [p('A30', 3, 1), p('B30', 3, 2), p('C30', 3, 3), p('D30', 3, 4), p('E25', 2.5, 5), p('F25', 2.5, 6), p('G25', 2.5, 7)];
    const base = generateLineup({ available, singlesCourts: 1, doublesCourts: 2, leagueType: 'usta_adult' });
    const r = applyLineRules(base, available, rules, 1);
    expect(ids(r, 3).sort()).toEqual(['E25', 'F25']);
    const all = r.courts.flatMap((c) => [c.player1Id, c.player2Id]).filter(Boolean);
    expect(new Set(all).size).toBe(5);
  });

  it('brings a 2.5 off the bench when the picked side has too few', () => {
    const available = [p('A30', 3, 1), p('B30', 3, 2), p('C30', 3, 3), p('D30', 3, 4), p('E30', 3, 5), p('F25', 2.5, 6), p('G25', 2.5, 7)];
    const base = generateLineup({ available, singlesCourts: 1, doublesCourts: 2, leagueType: 'usta_adult' });
    const r = applyLineRules(base, available, rules, 1);
    expect(ids(r, 3).sort()).toEqual(['F25', 'G25']);
  });

  it('warns when there are not enough 2.5s', () => {
    const available = [p('A30', 3, 1), p('B30', 3, 2), p('C30', 3, 3), p('D30', 3, 4), p('E25', 2.5, 5)];
    const base = generateLineup({ available, singlesCourts: 1, doublesCourts: 2, leagueType: 'usta_adult' });
    const r = applyLineRules(base, available, rules, 1);
    expect(r.warnings.join(' ')).toMatch(/Not enough available players/);
  });

  it('blocks saving a 3.0 on doubles line 2', () => {
    const bad = lineRuleViolations(
      [{ courtNumber: 3, player1Id: 'x', player2Id: 'y' }],
      new Map([['x', 3], ['y', 2.5]]),
      new Map([['x', 'Kate'], ['y', 'Vi']]),
      rules,
      1,
    );
    expect(bad).toHaveLength(1);
    expect(bad[0]).toMatch(/Kate \(3\.0\) can't play here\. Line 2 doubles must be 2\.5-rated players/);
  });
});

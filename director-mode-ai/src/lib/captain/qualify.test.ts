import { describe, it, expect } from 'vitest';
import { generateLineup, type Player } from './lineup';

const p = (id: string, rating: number, short = 0): Player =>
  ({
    id,
    name: id,
    rating,
    gender: 'F',
    matchesPlayed: 0,
    needsEligibility: short > 0,
    eligibilityShort: short,
  }) as Player;

const seated = (r: ReturnType<typeof generateLineup>) =>
  new Set(r.courts.flatMap((c) => [c.player1Id, c.player2Id]).filter(Boolean));

// 8 available for 3 doubles courts (6 spots). W1 and W2 are the weakest.
const roster = (shortW: number) => [
  p('S1', 3.5), p('S2', 3.5), p('S3', 3.5), p('S4', 3.0), p('S5', 3.0), p('S6', 3.0),
  p('W1', 2.5, shortW), p('W2', 2.5, shortW),
];
const base = { singlesCourts: 0, doublesCourts: 3, leagueType: 'usta_adult' as const };

describe('qualify_then_win', () => {
  it('seats players who are running out of matches to qualify', () => {
    const r = generateLineup({ ...base, available: roster(2), captainingStyle: 'qualify_then_win', matchesLeft: 3 });
    expect(seated(r).has('W1')).toBe(true);
    expect(seated(r).has('W2')).toBe(true);
  });

  it('plays the strongest side while there is still time to qualify later', () => {
    const r = generateLineup({ ...base, available: roster(1), captainingStyle: 'qualify_then_win', matchesLeft: 8 });
    expect(seated(r).has('W1')).toBe(false);
    expect(seated(r).has('W2')).toBe(false);
  });

  it('does not bench a stronger player for someone who can no longer qualify', () => {
    const r = generateLineup({ ...base, available: roster(5), captainingStyle: 'qualify_then_win', matchesLeft: 3 });
    expect(seated(r).has('W1')).toBe(false);
    expect(r.warnings.join(' ')).toMatch(/can no longer reach playoff eligibility/);
  });

  it('play_to_win ignores the deadline', () => {
    const r = generateLineup({ ...base, available: roster(2), captainingStyle: 'play_to_win', matchesLeft: 3 });
    expect(seated(r).has('W1') && seated(r).has('W2')).toBe(false);
  });
});

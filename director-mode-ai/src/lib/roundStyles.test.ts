import { describe, expect, it } from 'vitest';
import { RoundGenerator, type RoundStyle } from './advancedMatchGeneration';

const ladies = (n: number) => Array.from({ length: n }, (_, i) => ({ player_id: `p${i + 1}`, name: `P${i + 1}`, strength_order: i }));
const rank = (id: string | null) => Number(id!.slice(1));
const singlesOf = (rounds: any[][]) => rounds.flat().filter(m => m.player2_id && !m.player3_id).flatMap(m => [m.player1_id, m.player2_id]);

function run(styles: RoundStyle[], rounds: number, n = 18, courts = 5, format = 'maximize-courts') {
  const g = new RoundGenerator(ladies(n), courts, format);
  g.setSeed(7);
  g.setStylePlan(styles);
  return g.generateMultipleRounds(rounds);
}

describe('round styles: house rules', () => {
  const all: RoundStyle[] = ['balanced', 'grouped', 'random', 'near', 'even-teams', 'results'];
  for (const style of all) {
    it(`${style}: 18 on 5 courts = 4 doubles + 1 singles, nobody sits, nobody plays singles twice in 9 rounds`, () => {
      const r = run([style], 9);
      for (const round of r) {
        expect(round.filter(m => m.player4_id).length).toBe(4);
        expect(round.filter(m => m.player2_id && !m.player3_id).length).toBe(1);
        expect(round.filter(m => !m.player2_id).length).toBe(0);
      }
      const s = singlesOf(r);
      expect(new Set(s).size).toBe(s.length); // 18 singles turns, 18 different people
      expect(s.length).toBe(18);
    });
  }

  it('a mixed plan keeps the singles rotation across styles', () => {
    const r = run(['even-teams', 'grouped', 'grouped', 'balanced', 'near', 'random'], 6);
    const s = singlesOf(r);
    expect(new Set(s).size).toBe(s.length);
  });

  it('no repeat partners in the first rounds of a mixed plan', () => {
    const r = run(['even-teams', 'grouped', 'near', 'random'], 4);
    const seen = new Set<string>();
    for (const m of r.flat()) for (const [a, b] of [[m.player1_id, m.player3_id], [m.player2_id, m.player4_id]]) {
      if (!a || !b) continue;
      const k = [a, b].sort().join('+');
      expect(seen.has(k)).toBe(false);
      seen.add(k);
    }
  });
});

describe('round styles: shapes (16 on 4 courts, doubles)', () => {
  const courtsOf = (style: RoundStyle) => run([style], 1, 16, 4, 'doubles')[0].map(m => [m.player1_id, m.player2_id, m.player3_id, m.player4_id].map(rank).sort((a, b) => a - b));
  it('grouped: #1-4, #5-8, #9-12, #13-16', () => {
    expect(courtsOf('grouped')).toEqual([[1, 2, 3, 4], [5, 6, 7, 8], [9, 10, 11, 12], [13, 14, 15, 16]]);
  });
  it('balanced: two from the top with two from the bottom', () => {
    expect(courtsOf('balanced')[0]).toEqual([1, 2, 15, 16]);
  });
  it('even-teams: #1+#16 vs #2+#15', () => {
    const m = run(['even-teams'], 1, 16, 4, 'doubles')[0][0];
    expect([rank(m.player1_id), rank(m.player3_id)]).toEqual([1, 16]);
    expect([rank(m.player2_id), rank(m.player4_id)]).toEqual([2, 15]);
  });
  it('near: nobody shares a court with someone more than ~7 spots away', () => {
    for (const c of courtsOf('near')) expect(c[3] - c[0]).toBeLessThanOrEqual(7);
  });
});

describe('no style = the old behaviour', () => {
  it('still works without a plan', () => {
    const g = new RoundGenerator(ladies(16), 4, 'doubles');
    expect(g.generateMultipleRounds(2)[0].length).toBe(4);
  });
});

import { describe, expect, it } from 'vitest';
import { generateRound, newMixer, type GuestFormat, type GuestMixer, type GuestPlayer, type GuestRound } from '@/lib/mixer/guestMixer';

/**
 * Regression tests for the defects the fairness simulation (src/lib/play/fairnessSim.test.ts) found:
 * King of the Court parking the odd one out, singles sit-outs, back-to-back sit-outs, latecomers
 * benched to "catch up", lopsided teams when levels are known, and Team Battle freezing on 8 courts.
 * 12 of these fail on the engine as it was; the rest pin down behaviour the fixes had to keep.
 */
const roster = (n: number, extra: (i: number) => Partial<GuestPlayer> = () => ({})): GuestPlayer[] =>
  Array.from({ length: n }, (_, i) => ({ id: `p${i + 1}`, name: `P${i + 1}`, ...extra(i) }));
const mixer = (format: GuestFormat, courts: number, players: GuestPlayer[], patch: Partial<GuestMixer> = {}): GuestMixer =>
  ({ ...newMixer(), format, courts, players, rounds: [], ...patch });
const onCourt = (r: GuestRound) => r.matches.flatMap((x) => [...x.teamA, ...x.teamB]);
/** Side A wins every court 6-3 (King of the Court needs a result to move people). */
const score = (r: GuestRound) => { r.matches.forEach((x) => { x.scoreA = 6; x.scoreB = 3; }); return r; };
function play(m: GuestMixer, rounds: number, seed = 1): GuestMixer {
  for (let i = 0; i < rounds; i++) m = { ...m, rounds: [...m.rounds, score(generateRound(m, { seed: seed + i }))] };
  return m;
}
const sitCounts = (m: GuestMixer) => m.players.filter((p) => !p.out).map((p) => m.rounds.filter((r) => r.sittingOut.includes(p.id)).length);
const sitsTwiceRunning = (m: GuestMixer) => m.rounds.some((r, i) => i > 0 && r.sittingOut.some((id) => m.rounds[i - 1].sittingOut.includes(id)));

describe('King of the Court sit-outs', () => {
  it('one person waiting gets on next round (they used to sit all night)', () => {
    const m = play(mixer('king-of-court', 2, roster(9)), 6);
    expect(m.rounds[0].sittingOut).toHaveLength(1);
    expect(onCourt(m.rounds[1])).toContain(m.rounds[0].sittingOut[0]);
    expect(sitsTwiceRunning(m)).toBe(false);
    expect(Math.max(...sitCounts(m))).toBeLessThanOrEqual(1); // 6 sit-outs, 9 people
    for (const r of m.rounds) expect([...onCourt(r), ...r.sittingOut].sort()).toEqual(m.players.map((p) => p.id).sort());
  });

  it('the one who makes room for an odd arrival is a bottom-court loser, never a winner', () => {
    const m = play(mixer('king-of-court', 2, roster(9)), 1);
    const r2 = generateRound(m);
    const bottomLosers = m.rounds[0].matches[1].teamB;
    expect(r2.sittingOut).toHaveLength(1);
    expect(bottomLosers).toContain(r2.sittingOut[0]);
  });

  it('four waiting all come on, the four losers sit, winners stay (it used to rotate two at a time)', () => {
    const m = play(mixer('king-of-court', 2, roster(12)), 1);
    const r1 = m.rounds[0];
    const r2 = generateRound(m);
    expect(r2.sittingOut.sort()).toEqual([...r1.matches[0].teamB, ...r1.matches[1].teamB].sort());
    expect(onCourt(r2).sort()).toEqual([...r1.matches[0].teamA, ...r1.matches[1].teamA, ...r1.sittingOut].sort());
    expect([...r2.matches[0].teamA, ...r2.matches[0].teamB].sort()).toEqual([...r1.matches[0].teamA, ...r1.matches[1].teamA].sort()); // winners hold the top court
  });

  it('more waiting than losers: the longest wait comes on first', () => {
    let m = play(mixer('king-of-court', 1, roster(10)), 1); // 4 play, 6 wait, 2 losers make room each round
    const waited: string[] = [];
    for (let i = 0; i < 3; i++) {
      const r = score(generateRound(m));
      const prev = m.rounds[m.rounds.length - 1];
      const cameOn = onCourt(r).filter((id) => prev.sittingOut.includes(id));
      expect(cameOn).toHaveLength(2);
      for (const id of cameOn) expect(waited).not.toContain(id); // nobody gets a second turn before the queue has had a first
      waited.push(...cameOn);
      m = { ...m, rounds: [...m.rounds, r] };
    }
    expect(new Set(waited).size).toBe(6);
  });

  it('avoids a repeat partner when the other way of splitting the pairs is free', () => {
    const m = play(mixer('king-of-court', 2, roster(8)), 5);
    const seen = new Set<string>();
    let repeats = 0;
    for (const r of m.rounds) for (const x of r.matches) for (const t of [x.teamA, x.teamB]) {
      const k = [...t].sort().join('|');
      if (seen.has(k)) repeats++;
      seen.add(k);
    }
    expect(repeats).toBe(0);
  });
});

describe('sit-outs rotate evenly', () => {
  it.each(['random', 'smart'] as const)('singles (%s): 7 players on 2 courts for 7 rounds, everyone sits exactly 3 times', (pairing) => {
    const m = play(mixer('singles', 2, roster(7), { pairing }), 7, 11);
    expect(sitCounts(m)).toEqual([3, 3, 3, 3, 3, 3, 3]);
  });

  it('singles: 9 players on 3 courts, nobody sits two rounds running', () => {
    const m = play(mixer('singles', 3, roster(9), { pairing: 'smart' }), 8, 5);
    expect(sitsTwiceRunning(m)).toBe(false);
    expect(Math.max(...sitCounts(m)) - Math.min(...sitCounts(m))).toBeLessThanOrEqual(1);
  });

  it.each([
    ['doubles', 'random'], ['doubles', 'smart'], ['maximize-courts', 'random'], ['maximize-courts', 'smart'],
  ] as const)('%s (%s): 10 players on 2 courts for 10 rounds, nobody sits twice running and everyone sits twice', (format, pairing) => {
    // maximize-courts on 2 courts with 10 players is 2 doubles + 2 sitting, same as doubles
    const m = play(mixer(format, 2, roster(10), { pairing }), 10, 21);
    expect(sitsTwiceRunning(m)).toBe(false);
    expect(sitCounts(m)).toEqual(Array(10).fill(2));
  });

  it('team battle: the bigger team shares its sit-outs without anyone sitting twice running', () => {
    const players = roster(11, (i) => ({ team: i < 7 ? 'A' : 'B' })); // 7 v 4 on 2 courts: 3 of team A sit each round
    const m = play(mixer('team-battle', 2, players), 7, 3);
    const a = m.players.filter((p) => p.team === 'A').map((p) => m.rounds.filter((r) => r.sittingOut.includes(p.id)).length);
    expect(a).toEqual(Array(7).fill(3));
    expect(sitsTwiceRunning(m)).toBe(false);
  });
});

describe('late arrivals', () => {
  it.each(['doubles', 'maximize-courts', 'singles'] as const)('%s: a latecomer is not benched round after round to "catch up" on sit-outs', (format) => {
    // 1 court. Doubles: 6 players, 2 sit a round. Singles: 3 players, 1 sits a round. Six rounds = 2 sit-outs each.
    const n = format === 'singles' ? 3 : 6;
    let m = play(mixer(format, 1, roster(n), { pairing: 'smart' }), 6, 31);
    expect(sitCounts(m)).toEqual(Array(n).fill(2));
    m = { ...m, players: [...m.players, { id: 'late', name: 'Late' }] }; // server.ts addToMixer
    m = play(m, 2, 41);
    const [r7, r8] = m.rounds.slice(-2);
    // Before: 0 byes on record, so they sat rounds 7 AND 8 (and 9...) while everyone else played.
    expect(r7.sittingOut.includes('late') && r8.sittingOut.includes('late')).toBe(false);
  });

  it('someone who left and came back is not benched either', () => {
    let m = play(mixer('doubles', 1, roster(6), { pairing: 'smart' }), 2, 51);
    m = { ...m, players: m.players.map((p) => (p.id === 'p1' ? { ...p, out: true } : p)) };
    m = play(m, 5, 61); // 5 players, 1 sits a round
    m = { ...m, players: m.players.map((p) => (p.id === 'p1' ? { ...p, out: false } : p)) };
    m = play(m, 2, 71);
    const [a, b] = m.rounds.slice(-2);
    expect(a.sittingOut.includes('p1') && b.sittingOut.includes('p1')).toBe(false);
  });
});

describe('even teams by level', () => {
  it('four players with levels are split into the even teams, not 4.5+4.5 v 3.0+3.0', () => {
    // 'random' pairing has no balance rule of its own: one time in three it used to pair the two strong players.
    const lv = [4.5, 3.0, 4.5, 3.0];
    for (let seed = 0; seed < 40; seed++) {
      const m = mixer('doubles', 1, roster(4, (i) => ({ level: lv[i] })), { pairing: 'random' });
      const r = generateRound(m, { seed });
      const sum = (t: string[]) => t.reduce((s, id) => s + m.players.find((p) => p.id === id)!.level!, 0);
      expect(sum(r.matches[0].teamA)).toBe(sum(r.matches[0].teamB));
    }
  });

  it('a repeat partner is still worse than an uneven court', () => {
    let m = mixer('doubles', 1, roster(4, (i) => ({ level: [4.5, 3.0, 4.5, 3.0][i] })), { pairing: 'smart' });
    m = play(m, 3, 7);
    const pairs = m.rounds.flatMap((r) => r.matches.flatMap((x) => [x.teamA, x.teamB].map((t) => [...t].sort().join('|'))));
    expect(new Set(pairs).size).toBe(6); // all three splits used once each
  });

  it('players without levels are paired as before (no crash, everyone placed)', () => {
    const m = mixer('doubles', 2, roster(8, (i) => (i < 3 ? { level: 4 } : {})), { pairing: 'smart' });
    const r = generateRound(m, { seed: 2 });
    expect(onCourt(r).sort()).toEqual(m.players.map((p) => p.id).sort());
  });
});

describe('team battle on a big night', () => {
  it('16 v 16 on 8 courts makes a round in well under a second or two (it took ~20 s)', () => {
    const players = roster(32, (i) => ({ team: i % 2 ? 'A' : 'B', level: 2.5 + (i % 6) * 0.5 }));
    let m = mixer('team-battle', 8, players);
    const t0 = Date.now();
    m = play(m, 3, 9);
    expect(Date.now() - t0).toBeLessThan(6000); // three rounds; one used to take 20 s+
    const team = new Map(players.map((p) => [p.id, p.team]));
    for (const r of m.rounds) {
      expect(r.matches).toHaveLength(8);
      expect(r.sittingOut).toEqual([]);
      expect(new Set(onCourt(r)).size).toBe(32);
      for (const x of r.matches) {
        expect(x.teamA).toHaveLength(2);
        expect(new Set(x.teamA.map((id) => team.get(id))).size).toBe(1);
        expect(new Set(x.teamB.map((id) => team.get(id))).size).toBe(1);
        expect(team.get(x.teamA[0])).not.toBe(team.get(x.teamB[0]));
      }
    }
    // Still rotates partners on a big roster.
    const firstPairs = new Set(m.rounds[0].matches.flatMap((x) => [x.teamA, x.teamB].map((t) => [...t].sort().join('|'))));
    const second = m.rounds[1].matches.flatMap((x) => [x.teamA, x.teamB].map((t) => [...t].sort().join('|')));
    expect(second.filter((k) => firstPairs.has(k)).length).toBeLessThanOrEqual(2);
  }, 60_000);
});

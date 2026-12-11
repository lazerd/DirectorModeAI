import { describe, expect, it } from 'vitest';
import { generateRound, newMixer, type GuestFormat, type GuestMixer, type GuestPlayer } from '@/lib/mixer/guestMixer';

// The bottom quarter by level is never benched first: sitting out Round 1 for being the weakest stings.
const roster = (n: number): GuestPlayer[] => Array.from({ length: n }, (_, i) => ({ id: `p${i + 1}`, name: `P${i + 1}`, level: 5 - i * 0.1 }));
const mixer = (format: GuestFormat, n: number, courts: number): GuestMixer => ({ ...newMixer(), format, courts, players: roster(n), rounds: [] });

describe('Round 1 sit-outs spare the lowest-ranked players', () => {
  for (const format of ['doubles', 'singles', 'maximize-courts'] as GuestFormat[]) {
    it(`${format}: 17 players, none of the bottom 5 sit in Round 1 (50 seeds)`, () => {
      const bottom = roster(17).slice(-5).map((p) => p.id);
      for (let seed = 1; seed <= 50; seed++) {
        const r = generateRound(mixer(format, 17, format === 'singles' ? 8 : 4), { seed });
        expect(r.sittingOut.length).toBeGreaterThan(0);
        for (const id of r.sittingOut) expect(bottom).not.toContain(id);
      }
    });
  }
});

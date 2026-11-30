import { describe, expect, it } from 'vitest';
import { newMixer, type GuestMixer } from '@/lib/mixer/guestMixer';
import { scoreBlock } from './scoreGuard';

/** 11/21 audit: "any joined player can overwrite any court's score, even after the event ended". */
const mixer = (): GuestMixer => ({
  ...newMixer(), courts: 2, format: 'doubles',
  players: [...'abcdefghi'].map((id) => ({ id, name: id.toUpperCase() })).concat([{ id: 'gone', name: 'Gone', out: true } as never]),
  rounds: [
    { number: 1, sittingOut: ['i'], matches: [
      { court: 1, teamA: ['a', 'b'], teamB: ['c', 'd'], scoreA: 6, scoreB: 2 },
      { court: 2, teamA: ['e', 'f'], teamB: ['g', 'h'], scoreA: 6, scoreB: 4 }] },
    { number: 2, sittingOut: ['a'], matches: [
      { court: 1, teamA: ['i', 'b'], teamB: ['c', 'e'], scoreA: 6, scoreB: 3 },
      { court: 2, teamA: ['d', 'f'], teamB: ['g', 'h'], scoreA: null, scoreB: null }] },
  ],
});
const player = (playerId: string | null, live = true) => ({ isHost: false, playerId, live });

describe('scoreBlock', () => {
  it('lets a player score their own court, and change it', () => {
    expect(scoreBlock(mixer(), player('d'), 2, 2)).toBeNull();
    expect(scoreBlock(mixer(), player('b'), 2, 1)).toBeNull();
  });
  it('lets anyone playing tonight enter a court’s missing score (a sit-out with a phone)', () => {
    expect(scoreBlock(mixer(), player('a'), 2, 2)).toBeNull();
    expect(scoreBlock(mixer(), player('b'), 2, 2)).toBeNull();
  });
  it('stops a player overwriting another court’s score', () => {
    expect(scoreBlock(mixer(), player('d'), 2, 1)).toMatch(/already has a score/);
    expect(scoreBlock(mixer(), player('a'), 2, 1)).toMatch(/already has a score/);
  });
  it('stops someone who left, was removed, or never played tonight', () => {
    expect(scoreBlock(mixer(), player('gone'), 2, 2)).toMatch(/playing tonight/);
    expect(scoreBlock(mixer(), player('stranger'), 2, 2)).toMatch(/playing tonight/);
    expect(scoreBlock(mixer(), player(null), 2, 2)).toMatch(/playing tonight/);
  });
  it('locks past rounds and finished nights for players, not for the host', () => {
    expect(scoreBlock(mixer(), player('a'), 1, 1)).toMatch(/locked/);
    expect(scoreBlock(mixer(), player('d', false), 2, 2)).toMatch(/locked/);
    expect(scoreBlock(mixer(), { isHost: true, playerId: null, live: false }, 1, 1)).toBeNull();
    expect(scoreBlock(mixer(), { isHost: true, playerId: null, live: true }, 2, 1)).toBeNull();
  });
  it('rejects a court that isn’t in the round, host included', () => {
    expect(scoreBlock(mixer(), { isHost: true, playerId: null, live: true }, 2, 5)).toMatch(/isn’t in this round/);
    expect(scoreBlock(mixer(), player('a'), 9, 1)).toMatch(/isn’t in this round/);
  });
});

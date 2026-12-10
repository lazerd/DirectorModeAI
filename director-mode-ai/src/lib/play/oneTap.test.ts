import { describe, expect, it } from 'vitest';
import { memberPlayerKey, readInToken, signInToken } from './oneTap';

const S = 'test-secret', NOW = Date.parse('2026-12-09T18:00:00Z'), START = NOW + 3 * 864e5;
describe('R4 one-tap token', () => {
  const t = signInToken(S, 'mem-1', 'evt-1', START);
  it('round-trips', () => { expect(readInToken(S, t, NOW)).toEqual({ memberId: 'mem-1', eventId: 'evt-1', exp: Math.floor(START / 1000) * 1000 }); });
  it('rejects tampering', () => {
    const [body, sig] = t.split('.');
    const other = Buffer.from('mem-2.evt-1.' + Math.floor(START / 1000)).toString('base64url');
    expect(readInToken(S, `${other}.${sig}`, NOW)).toBeNull();
    expect(readInToken(S, `${body}.${sig.slice(0, -2)}AA`, NOW)).toBeNull();
    expect(readInToken('wrong-secret', t, NOW)).toBeNull();
    expect(readInToken(S, t + '.x', NOW)).toBeNull();
    expect(readInToken(S, 'garbage', NOW)).toBeNull();
  });
  it('expires at game start', () => {
    expect(readInToken(S, t, START - 1000)).not.toBeNull();
    expect(readInToken(S, t, START)).toBeNull();
  });
  it('gives the same player key every tap', () => {
    expect(memberPlayerKey(S, 'mem-1', 'evt-1')).toBe(memberPlayerKey(S, 'mem-1', 'evt-1'));
    expect(memberPlayerKey(S, 'mem-1', 'evt-1')).not.toBe(memberPlayerKey(S, 'mem-1', 'evt-2'));
  });
});

import { describe, expect, test } from 'vitest';
import { cleanCode, codeEmailText, codeNeed, deviceToken, deviceTokenValid, hashCode, requireAllSetting, sameHash, sendRefusal } from './signinCodePolicy';

/** Two-step email verification (sign-in codes) (boardroom_024): who needs it, the device cookie, and the sending limits. */

const r = (...roles: string[]) => roles.map((role) => ({ role }));

describe('who needs a sign-in code', () => {
  test('president, GM and administrators on a real club always', () => {
    for (const role of ['president', 'gm', 'admin']) expect(codeNeed({ isDemo: false, roles: r(role), requireAll: false, optIn: false })).toEqual({ required: true, why: 'role' });
  });
  test('a director: only if the club requires it for everyone, or they turned it on', () => {
    expect(codeNeed({ isDemo: false, roles: r('director'), requireAll: false, optIn: false }).required).toBe(false);
    expect(codeNeed({ isDemo: false, roles: r('director'), requireAll: true, optIn: false })).toEqual({ required: true, why: 'club' });
    expect(codeNeed({ isDemo: false, roles: r('director', 'treasurer'), requireAll: false, optIn: true })).toEqual({ required: true, why: 'self' });
  });
  test('never on the sample club, whatever the role', () => {
    expect(codeNeed({ isDemo: true, roles: r('admin', 'guest'), requireAll: true, optIn: true }).required).toBe(false);
  });
  test('the club setting is read strictly', () => {
    expect(requireAllSetting({ require_signin_code: true })).toBe(true);
    expect(requireAllSetting({ require_signin_code: 'yes' })).toBe(false);
    expect(requireAllSetting(null)).toBe(false);
  });
});

describe('codes', () => {
  test('only a hash is stored; it is tied to the person', () => {
    const h = hashCode('k', 'user-1', '123456');
    expect(h).not.toContain('123456');
    expect(sameHash(h, hashCode('k', 'user-1', '123456'))).toBe(true);
    expect(sameHash(h, hashCode('k', 'user-2', '123456'))).toBe(false);
    expect(sameHash(h, hashCode('k', 'user-1', '123457'))).toBe(false);
  });
  test('entry: six digits, spaces and dashes ignored', () => {
    expect(cleanCode(' 123 456 ')).toBe('123456');
    expect(cleanCode('123-456')).toBe('123456');
    expect(cleanCode('12345')).toBeNull();
    expect(cleanCode('12345a')).toBeNull();
  });
  test('the email says exactly this', () => {
    expect(codeEmailText('123456')).toBe('Your Boardroom sign-in code is 123456. It expires in 10 minutes. If you didn\'t try to sign in, you can ignore this email.');
  });
  test('sending: one per 30 seconds, five per hour', () => {
    const now = 10_000_000;
    expect(sendRefusal([], now)).toBeNull();
    expect(sendRefusal([now - 10_000], now)).toMatch(/half a minute/);
    expect(sendRefusal([now - 40_000], now)).toBeNull();
    expect(sendRefusal([1, 2, 3, 4, 5].map((i) => now - i * 60_000), now)).toMatch(/Too many codes/);
    expect(sendRefusal([1, 2, 3, 4].map((i) => now - i * 60_000), now)).toBeNull();
  });
});

describe('remembered device (30 days)', () => {
  const now = Date.now();
  const t = deviceToken('k', 'user-1', 0, now + 30 * 86400_000);
  test('valid for the same person, epoch and before expiry', () => {
    expect(deviceTokenValid('k', t, 'user-1', 0, now)).toBe(true);
  });
  test('refused: another person, after "sign out of all devices", expired, tampered, wrong key', () => {
    expect(deviceTokenValid('k', t, 'user-2', 0, now)).toBe(false);
    expect(deviceTokenValid('k', t, 'user-1', 1, now)).toBe(false);
    expect(deviceTokenValid('k', t, 'user-1', 0, now + 31 * 86400_000)).toBe(false);
    expect(deviceTokenValid('k', t.replace('user-1', 'user-2'), 'user-2', 0, now)).toBe(false);
    expect(deviceTokenValid('other', t, 'user-1', 0, now)).toBe(false);
    expect(deviceTokenValid('k', undefined, 'user-1', 0, now)).toBe(false);
  });
});

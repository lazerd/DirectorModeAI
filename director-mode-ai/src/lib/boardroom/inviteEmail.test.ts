import { describe, expect, test } from 'vitest';
import { inviteEmail } from './inviteEmail';

/** The invitation describes sign-in as it really works (12/15/26): a password, then a sign-in code for those who need one. */
const base = { name: 'Dee Director', email: 'dee@example.com', from: 'Pat President', club: 'Oak Valley', roleText: 'Director', roles: [{ role: 'director' }], isDemo: false, settings: {}, site: 'https://clubmode.ai' };

describe('invitation email', () => {
  test('explains the password sign-in: Sign up the first time, Forgot password otherwise', () => {
    const { text, html } = inviteEmail(base);
    for (const body of [text, html]) {
      expect(body).toMatch(/choose (<b>)?Sign up(<\/b>)? and create a password with this address/);
      expect(body).toMatch(/Forgot password\?/);
      expect(body).not.toMatch(/no password/i);
      expect(body).not.toMatch(/two-factor|multi-factor|MFA/);
    }
  });
  test('a director on an ordinary club: no sign-in code mentioned', () => {
    expect(inviteEmail(base).text).not.toMatch(/6-digit/);
  });
  test('president, GM and administrators: told about the emailed code', () => {
    for (const role of ['president', 'gm', 'admin']) {
      const { text } = inviteEmail({ ...base, roles: [{ role }] });
      expect(text).toContain('Because of your role, after you sign in with your password we also email you a 6-digit code before Boardroom opens.');
    }
  });
  test('a club that requires it for everyone: everyone is told', () => {
    expect(inviteEmail({ ...base, settings: { require_signin_code: true } }).text).toContain('Oak Valley asks everyone to use a sign-in code');
  });
  test('names are escaped in the HTML', () => {
    expect(inviteEmail({ ...base, club: 'A <b>' }).html).toContain('A &lt;b&gt;');
  });
});

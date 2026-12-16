import { codeNeed, requireAllSetting } from './signinCodePolicy';

/**
 * The invitation email a board member gets when they're added (sendInvite in onboarding.ts), kept pure so the
 * wording is tested. It describes sign-in as it really works: a password on the ClubMode sign-in page ("Sign up" the
 * first time), then, for people who need one, an emailed 6-digit sign-in code (signinCodePolicy.codeNeed).
 */
const esc = (s: string) => s.replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]!));

export function inviteEmail(a: { name: string; email: string; from: string; club: string; roleText: string; roles: { role: string }[]; isDemo: boolean; settings: Record<string, any> | null; site: string }): { subject: string; html: string; text: string } {
  const first = a.name.split(' ')[0];
  const { from, club, roleText, site: SITE } = a;
  const signIn = `${SITE}/login?next=${encodeURIComponent('/boardroom/app/welcome')}`;
  // How sign-in really works (12/15/26): a password on the ClubMode sign-in page, then, for officers who need it, an
  // emailed sign-in code (signinCodePolicy.codeNeed). The invite says only what applies to this person.
  const need = codeNeed({ isDemo: a.isDemo, roles: a.roles, requireAll: requireAllSetting(a.settings), optIn: false });
  const codeLine = need.why === 'club'
    ? `${club} asks everyone to use a sign-in code: after you sign in with your password, we email you a 6-digit code before Boardroom opens. Each device is remembered for 30 days.`
    : need.why === 'role'
      ? `Because of your role, after you sign in with your password we also email you a 6-digit code before Boardroom opens. Each device is remembered for 30 days.`
      : '';
  const subject = `${from} added you to ${club}’s Boardroom`;
  const html = `
<div style="font-family:Georgia,serif;max-width:560px;color:#1d1b18">
  <p style="font-size:16px">Hi ${esc(first)},</p>
  <p style="font-size:16px">${esc(from)} added you to <b>${esc(club)}</b>’s board on ClubMode Boardroom, as <b>${esc(roleText)}</b>.</p>
  <p style="font-size:16px">It’s where the board keeps the bylaws, minutes, decisions, financials and votes in one place.</p>
  <p style="margin:28px 0"><a href="${signIn}" style="background:#0B1B2B;color:#fff;padding:14px 24px;border-radius:8px;text-decoration:none;font-family:Arial,sans-serif;font-weight:bold">Open ${esc(club)}’s Boardroom</a></p>
  <p style="font-size:15px">Use this email address, <b>${esc(a.email)}</b>. First time? On the sign-in page, choose <b>Sign up</b> and create a password with this address. Already have a ClubMode account with it? Just sign in with your password. Forgot it? Choose <b>Forgot password?</b> to set a new one.</p>${codeLine ? `\n  <p style="font-size:15px">${esc(codeLine)}</p>` : ''}
  <p style="font-size:15px"><b>Use Claude or ChatGPT?</b> After you sign in, the Connect page shows how to link it, if you’d like to ask it about the bylaws or the next agenda. It’s optional: everything also works inside Boardroom. It can read, never vote.</p>
  <p style="font-size:13px;color:#7A766C">If you weren’t expecting this, you can ignore it. Nothing happens unless you sign in.</p>
</div>`;
  const text = `Hi ${first},\n\n${from} added you to ${club}'s board on ClubMode Boardroom, as ${roleText}.\n\nOpen it: ${signIn}\n\nUse this email address, ${a.email}. First time? On the sign-in page, choose Sign up and create a password with this address. Already have a ClubMode account with it? Just sign in with your password. Forgot it? Choose Forgot password? to set a new one.\n\n${codeLine ? `${codeLine.replace(/’/g, "'")}\n\n` : ''}Use Claude or ChatGPT? After you sign in, the Connect page shows how to link it. It's optional, and it can read, never vote.\n\nIf you weren't expecting this, ignore it.`;
  return { subject, html, text };
}

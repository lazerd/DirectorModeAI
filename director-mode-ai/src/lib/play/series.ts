import 'server-only';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { sendBilledEmail, sendBilledEmails } from '@/lib/email';
import { RIRL_URL } from '@/lib/appUrl';
import { SPORT_LABEL, whenLine } from './core';
import { signUnsub, type OptOut } from './groups';
import { regularsToInvite, type RsvpLite } from './seriesPlan';

/**
 * Email for the "court fills itself" loop. ClubMode pays (platformPaid), like crown alerts.
 *  - youreIn: a waitlisted player who left an email moved up. Transactional: they asked to hear.
 *  - inviteRegulars: a weekly game posted next week's; last week's players who asked for the host's
 *    game emails get the link first. Every one carries a one-click "stop all game emails".
 */
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

function shell(title: string, body: string, cta?: { href: string; label: string }) {
  return `<div style="font-family:-apple-system,Segoe UI,sans-serif;max-width:520px;margin:0 auto;color:#103c32">
  <div style="font-size:12px;letter-spacing:2px;text-transform:uppercase;color:#6a7b71">Racquets IRL</div>
  <h1 style="font-size:26px;line-height:1.15;margin:8px 0 12px">${esc(title)}</h1>
  <div style="font-size:16px;line-height:1.5">${body}</div>
  ${cta ? `<p style="margin:22px 0"><a href="${cta.href}" style="background:#d4ff49;color:#103c32;text-decoration:none;font-weight:700;padding:13px 20px;border-radius:12px;display:inline-block">${esc(cta.label)}</a></p>` : ''}
</div>`;
}

type Ev = { code: string; title: string; sport: string; location: string | null; host_name: string | null; starts_at?: string | null; when_text?: string | null };
const when = (ev: Ev) => whenLine(ev as never, 'America/Los_Angeles') ?? '';
/** An opt-out from every Racquets IRL game email (owner and group empty: see unsubscribe()). */
// same secret as groupsServer.unsubSecret (not imported: groupsServer imports server.ts, which imports this file)
const unsubSecret = () => process.env.UNSUBSCRIBE_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY || 'dev-unsubscribe-secret-do-not-use-in-prod';
const stopAll = (email: string) => `${RIRL_URL}/play/unsubscribe?t=${signUnsub({ email, ownerId: '', groupId: null }, unsubSecret())}`;

export async function youreIn(ev: Ev, p: { name: string; email: string }) {
  const w = when(ev);
  await sendBilledEmail(null, {
    platformPaid: true, operational: true, fromName: 'Racquets IRL', to: p.email,
    subject: `You're in: ${ev.title}${w ? ` · ${w}` : ''}`.slice(0, 120),
    html: shell(`A spot opened. You're in, ${p.name}.`,
      `<p><b>${esc(ev.title)}</b>${w ? `<br>${esc(w)}` : ''}${ev.location ? `<br>${esc(ev.location)}` : ''}</p><p>You were next on the waitlist. Can't make it after all? Open the game and tap Leave so the next person gets it.</p>
      <p style="color:#6a7b71;font-size:13px;margin-top:28px">You left this email to hear if a spot opened.</p>`,
      { href: `${RIRL_URL}/p/${ev.code}`, label: 'See the game' }),
  } as Parameters<typeof sendBilledEmail>[1]);
}

/** Returns how many were emailed. */
export async function inviteRegulars(next: Ev, lastWeek: RsvpLite[]): Promise<number> {
  const emails = [...new Set(lastWeek.map((r) => (r.email ?? '').trim().toLowerCase()).filter(Boolean))];
  if (!emails.length) return 0;
  const { data } = await getSupabaseAdmin().from('play_email_optouts').select('email, owner_user_id, group_id').in('email', emails.slice(0, 500)).is('owner_user_id', null).is('group_id', null);
  const to = regularsToInvite(lastWeek, (data ?? []) as OptOut[]).slice(0, 200);
  if (!to.length) return 0;
  const host = next.host_name || 'Your host';
  const w = when(next);
  const sport = SPORT_LABEL[next.sport as keyof typeof SPORT_LABEL] ?? 'Tennis';
  const res = await sendBilledEmails(null, to.map((r) => ({
    platformPaid: true, fromName: 'Racquets IRL', to: r.email,
    subject: `${next.title} is on again${w ? ` · ${w}` : ''}`.slice(0, 120),
    html: shell(`${next.title} is on again.`,
      `<p><b>${esc(sport)}${w ? ` · ${esc(w)}` : ''}</b>${next.location ? `<br>${esc(next.location)}` : ''}</p><p>You played last week, so you get first call before ${esc(host)} opens it up. Tap to keep your spot. No app, no account.</p>
      <p style="color:#6a7b71;font-size:13px;margin-top:28px">You asked to hear when ${esc(host)} posts a game. <a href="${stopAll(r.email)}" style="color:#6a7b71">Stop all game emails</a></p>`,
      { href: `${RIRL_URL}/p/${next.code}`, label: "I'm in" }),
  }) as Parameters<typeof sendBilledEmail>[1]));
  return res.filter((x) => x?.sent).length;
}

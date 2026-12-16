import 'server-only';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { sendBilledEmail } from '@/lib/email';
import { platformOwnerEmails } from '@/lib/platformOwner';
import { ROLE_LABEL, type Session } from './access';
import { isDemoPrincipal, DEMO_PRINCIPAL_MESSAGE } from './demo/principal';
import { SAMPLE_INVITES_NA } from './setupProgress';
import { documentFacts } from './documentFacts';
import { documentChecklist } from './documentChecklist';
import { aiPolicy, AI_MODES } from './aiPolicy';

/**
 * Boardroom onboarding (12/10/26, Darrin: "the onboarding flow" + "how are board members going to
 * connect their ChatGPT and Claude"):
 *   1. startClub: a signed-in visitor creates their club's board and becomes its first admin.
 *   2. sendInvite: every person a manager adds gets one email (sign in + connect your AI).
 *   3. markConnected: the MCP route stamps br_people.mcp_connected_at on each authenticated call,
 *      so a director sees "Connected" and the secretary sees who still isn't.
 *   4. setupSteps: the checklist the home page and /boardroom/app/setup show until it's done.
 */

export const SITE = process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/$/, '') || 'https://clubmode.ai';
const MANAGER_ROLES = ['president', 'secretary'];
export const START_ROLES: [string, string][] = [
  ['president', 'President'], ['secretary', 'Secretary'], ['treasurer', 'Treasurer'], ['vice_president', 'Vice President'],
  ['director', 'Director'], ['gm', 'General Manager'],
];
const VOTING = ['president', 'vice_president', 'secretary', 'treasurer', 'director'];

const esc = (s: string) => s.replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]!));
const slugify = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48) || 'club';

export type StartInput = { club: string; name: string; role: string; entity_form?: string; state?: string; tax_status?: string };

/** Create a club's Boardroom with the signed-in person as its first admin. Returns the new org id. */
export async function startClub(user: { id: string; email: string }, b: StartInput): Promise<string> {
  const club = String(b.club ?? '').trim().slice(0, 120);
  const name = String(b.name ?? '').trim().slice(0, 120);
  const role = START_ROLES.some(([k]) => k === b.role) ? b.role : 'director';
  if (club.length < 2) throw new Error('Enter your club’s name.');
  if (name.length < 2) throw new Error('Enter your name.');
  // A demo-only login (shared by strangers) must never own a real club.
  if (await isDemoPrincipal(user)) throw new Error(DEMO_PRINCIPAL_MESSAGE);
  const db = getSupabaseAdmin();

  // A person can start a few boards (some sit on two clubs), not dozens.
  const { count } = await db.from('br_orgs').select('id', { count: 'exact', head: true }).eq('settings->>created_by', user.email);
  if ((count ?? 0) >= 3) throw new Error('You’ve already started three Boardrooms. Email us if you need another.');

  let slug = slugify(club);
  for (let i = 2; ; i++) {
    const { data } = await db.from('br_orgs').select('id').eq('slug', slug).maybeSingle();
    if (!data) break;
    slug = `${slugify(club).slice(0, 44)}-${i}`;
  }
  const entity = ['ca_mutual_benefit', 'ca_public_benefit', 'for_profit', 'hoa_davis_stirling', 'other'].includes(String(b.entity_form)) ? String(b.entity_form) : 'ca_mutual_benefit';
  const tax = ['501c7', '501c4', '501c3', '501c6', 'taxable', 'other'].includes(String(b.tax_status)) ? String(b.tax_status) : '501c7';
  const state = String(b.state ?? '').trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(state)) throw new Error('Enter your club’s state, like TX.');
  const { data: org, error } = await db.from('br_orgs').insert({
    name: club, slug, is_demo: false, entity_form: entity, state, tax_status: tax,
    settings: { created_by: user.email, started_at: new Date().toISOString(), trial: true },
  }).select('id').single();
  if (error || !org) throw new Error('Could not create the board. Please try again.');

  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' });
  const { data: p } = await db.from('br_people').insert({ org_id: org.id, email: user.email, name, joined_at: new Date().toISOString() }).select('id').single();
  const roles = [{ org_id: org.id, person_id: p!.id, role, voting: VOTING.includes(role), term_start: today }];
  // Whoever starts it can set it up, even a treasurer or director: they also get the (non-voting) admin seat.
  if (!MANAGER_ROLES.includes(role)) roles.push({ org_id: org.id, person_id: p!.id, role: 'admin', voting: false, term_start: today });
  await db.from('br_roles').insert(roles);
  await db.from('br_audit').insert({ org_id: org.id, person_id: p!.id, action: 'board_started', target: org.id, detail: { by: user.email, role } });

  await sendBilledEmail(null, {
    to: platformOwnerEmails()[0], platformPaid: true, operational: true, fromName: 'ClubMode Boardroom',
    subject: `New Boardroom started: ${club}`,
    html: `<p><b>${esc(name)}</b> (${esc(ROLE_LABEL[role] ?? role)}) · ${esc(user.email)}<br/>started <b>${esc(club)}</b> (${esc(state)}, ${esc(tax)}).</p>`,
    text: `${name} (${ROLE_LABEL[role] ?? role}) ${user.email} started ${club} (${state}, ${tax}).`,
  }).catch(() => {});
  return org.id;
}

/** Email one person their invitation. Real boards only; demo personas and the sender are skipped. */
export async function sendInvite(s: Session, personId: string): Promise<{ sent: boolean; error?: string }> {
  if (s.org.is_demo) return { sent: false, error: 'Invitations are off on the demo board.' };
  const db = getSupabaseAdmin();
  const { data: p } = await db.from('br_people').select('id, name, email, invite_count, is_demo_persona, br_roles(role, committee, term_start, term_end)').eq('id', personId).eq('org_id', s.org.id).maybeSingle();
  if (!p || p.is_demo_persona) return { sent: false, error: 'Person not found.' };
  if ((p.invite_count ?? 0) >= 5) return { sent: false, error: 'Already invited five times. Ask them to check spam, or confirm the email address.' };
  // A board adds a few dozen people at most; cap a day's invites so this can't be used to mail strangers.
  const since = new Date(Date.now() - 86400_000).toISOString();
  const { count } = await db.from('br_audit').select('id', { count: 'exact', head: true }).eq('org_id', s.org.id).eq('action', 'invite_sent').gte('created_at', since);
  if ((count ?? 0) >= 60) return { sent: false, error: 'That’s a lot of invitations for one day. Try again tomorrow, or email us.' };

  const roles = ((p as any).br_roles ?? []).filter((r: any) => !r.term_end || r.term_end >= new Date().toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' }));
  const roleText = roles.map((r: any) => (ROLE_LABEL[r.role] ?? r.role) + (r.committee ? `, ${r.committee}` : '')).join(' and ') || 'board member';
  const first = p.name.split(' ')[0];
  const from = s.realPerson?.name ?? s.person.name;
  const club = s.org.name;
  const signIn = `${SITE}/login?next=${encodeURIComponent('/boardroom/app/welcome')}`;
  const subject = `${from} added you to ${club}’s Boardroom`;
  const html = `
<div style="font-family:Georgia,serif;max-width:560px;color:#1d1b18">
  <p style="font-size:16px">Hi ${esc(first)},</p>
  <p style="font-size:16px">${esc(from)} added you to <b>${esc(club)}</b>’s board on ClubMode Boardroom, as <b>${esc(roleText)}</b>.</p>
  <p style="font-size:16px">It’s where the board keeps the bylaws, minutes, decisions, financials and votes in one place.</p>
  <p style="margin:28px 0"><a href="${signIn}" style="background:#0B1B2B;color:#fff;padding:14px 24px;border-radius:8px;text-decoration:none;font-family:Arial,sans-serif;font-weight:bold">Open ${esc(club)}’s Boardroom</a></p>
  <p style="font-size:15px">Sign in with this email address, <b>${esc(p.email)}</b>. We send you a 6-digit code. There’s no password to remember.</p>
  <p style="font-size:15px"><b>Use Claude or ChatGPT?</b> After you sign in, the Connect page shows how to link it, if you’d like to ask it about the bylaws or the next agenda. It’s optional: everything also works inside Boardroom. It can read, never vote.</p>
  <p style="font-size:13px;color:#7A766C">If you weren’t expecting this, you can ignore it. Nothing happens unless you sign in.</p>
</div>`;
  const text = `Hi ${first},\n\n${from} added you to ${club}'s board on ClubMode Boardroom, as ${roleText}.\n\nOpen it: ${signIn}\n\nSign in with ${p.email}. We send you a 6-digit code; there's no password.\n\nUse Claude or ChatGPT? After you sign in, the Connect page shows how to link it. It's optional, and it can read, never vote.\n\nIf you weren't expecting this, ignore it.`;
  const r = await sendBilledEmail(null, { to: p.email, platformPaid: true, operational: true, fromName: `${club} Boardroom`, replyTo: s.realPerson?.email ?? s.email, subject, html, text });
  if (!r.sent) return { sent: false, error: r.error ?? 'The email didn’t go out.' };
  await db.from('br_people').update({ invited_at: new Date().toISOString(), invite_count: (p.invite_count ?? 0) + 1 }).eq('id', p.id);
  await db.from('br_audit').insert({ org_id: s.org.id, person_id: s.person.id || null, action: 'invite_sent', target: p.id, detail: { by: s.email, to: p.email } });
  return { sent: true };
}

/** Which assistant is calling, from the connector's user agent. */
export function clientFromUA(ua: string | null): string {
  const u = (ua ?? '').toLowerCase();
  if (u.includes('openai') || u.includes('chatgpt')) return 'ChatGPT';
  if (u.includes('claude') || u.includes('anthropic')) return 'Claude';
  return 'AI assistant';
}

/** Stamp every board seat this email holds as connected. At most once a minute per person. */
export async function markConnected(email: string, ua: string | null) {
  const db = getSupabaseAdmin();
  const cutoff = new Date(Date.now() - 60_000).toISOString();
  const now = new Date().toISOString();
  await db.from('br_people').update({ mcp_connected_at: now, mcp_client: clientFromUA(ua) })
    .ilike('email', email.trim().toLowerCase()).eq('is_demo_persona', false)
    .or(`mcp_connected_at.is.null,mcp_connected_at.lt.${cutoff}`);
  // When they first connected (Security & Access lists it). Cleared when an officer revokes the connection.
  await db.from('br_people').update({ mcp_first_connected_at: now })
    .ilike('email', email.trim().toLowerCase()).eq('is_demo_persona', false).is('mcp_first_connected_at', null);
}

/** First visit to the website: remembered so the People page can show who has signed in. */
export async function markJoined(personId: string) {
  await getSupabaseAdmin().from('br_people').update({ joined_at: new Date().toISOString() }).eq('id', personId).is('joined_at', null);
}

export type Step = { key: string; title: string; detail: string; done: boolean; href: string; cta: string; who: 'manager' | 'everyone'; optional?: boolean; notApplicable?: boolean };

/** The setup checklist for a real (non-demo) board. */
/** Whether to use AI at all: the club's choice, shown on the checklist so nobody assumes AI is already reading their records. */
function aiStep(s: Session): Step {
  const p = aiPolicy(s.org);
  const chosen = AI_MODES.find((m) => m.key === p.mode)?.title ?? p.mode;
  const detail = p.mode === 'records_only'
    ? 'Boardroom’s AI is off: nothing is sent to an AI until the president, secretary or GM turns it on under Security & Access. You can leave it off. Records, meetings and voting all work without it.'
    : `AI is on for this club (${chosen}). The president, secretary or GM can change it or turn it off under Security & Access.`;
  return { key: 'ai', who: 'manager', title: 'Decide whether to use AI', detail, done: p.explicit, href: '/boardroom/app/security#ai', cta: p.mode === 'records_only' ? 'Choose' : 'Review', optional: true };
}

export async function setupSteps(s: Session): Promise<Step[]> {
  const db = getSupabaseAdmin();
  const O = s.org.id;
  const [{ facts }, { data: people }, { count: meetings }, { data: me }] = await Promise.all([
    documentFacts(O),
    db.from('br_people').select('id, email, invited_at, joined_at, br_roles(role, term_end)').eq('org_id', O).eq('is_demo_persona', false),
    db.from('br_meetings').select('id', { count: 'exact', head: true }).eq('org_id', O),
    s.realPerson ? db.from('br_people').select('mcp_connected_at').eq('id', s.realPerson.id).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  const others = (people ?? []).filter((p: any) => p.email.toLowerCase() !== s.email && (p.br_roles ?? []).some((r: any) => r.role !== 'guest'));
  const uninvited = others.filter((p: any) => !p.invited_at && !p.joined_at);
  // The document upload page's own count, so this step and that page always agree: done when every required box is.
  const dc = documentChecklist(facts);
  return [
    { key: 'documents', who: 'manager', title: 'Upload your club’s documents', detail: `${dc.done} of ${dc.total} uploaded. The bylaws, last month’s income statement and balance sheet are required; the others help directors find answers.`, done: dc.requiredDone, href: '/boardroom/app/setup/documents', cta: 'Upload documents' },
    { key: 'board', who: 'manager', title: 'Add your board', detail: 'Each director, officer and the GM, with the email they’ll sign in with. They get an invitation by email.', done: others.length > 0, href: '/boardroom/app/people', cta: 'Add people' },
    // The sample's people are fictional: inviting them is impossible, so the step is marked not applicable and left out of the count.
    s.org.is_demo
      ? { key: 'invites', who: 'manager', title: 'Invite your board', detail: SAMPLE_INVITES_NA, done: false, notApplicable: true, href: '/boardroom/app/people', cta: 'See people' }
      : { key: 'invites', who: 'manager', title: 'Everyone invited', detail: others.length ? `${others.length - uninvited.length} of ${others.length} invited or signed in.` : 'Add people first.', done: others.length > 0 && uninvited.length === 0, href: '/boardroom/app/people', cta: 'Send invitations' },
    // New clubs start with no AI at all (aiPolicy.ts). Optional: a club can stay on Records only for good.
    aiStep(s),
    { key: 'connect', who: 'everyone', title: 'Connect your Claude or ChatGPT', detail: 'Optional. Ask your own assistant about the bylaws, decisions and the agenda. Everything also works inside Boardroom.', done: !!(me as any)?.mcp_connected_at, href: '/boardroom/app/connect', cta: 'Connect', optional: true },
    { key: 'meeting', who: 'manager', title: 'Schedule your next board meeting', detail: 'Agenda, attendance, motions and minutes all hang off the meeting.', done: (meetings ?? 0) > 0, href: '/boardroom/app/meetings', cta: 'Add meeting' },
  ];
}

/**
 * The Security & Access actions: remove someone's access now, revoke an AI connector sign-in, and save the club's
 * AI permissions. The database client is passed in (the service-role client in production, an in-memory fake in
 * the unit tests), so the exact writes are tested. No server-only import here for the same reason.
 *
 * Every change writes a br_audit row. On the sample club nothing is written: the same plan is returned as a preview.
 */
import { activeRole } from './boundary';
import { aiPolicy, cleanPolicyInput, describePolicy } from './aiPolicy';
import { planRemoval, removalBlocked, type RemovalPlan } from './security';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Db = { from: (table: string) => any; rpc?: (fn: string, args: Record<string, unknown>) => any };
export type Actor = { personId: string | null; email: string };

const MANAGER_ROLES = ['president', 'secretary', 'admin'];

/** Unexpired, unused connector tokens (access and refresh) for this email. Shared ClubMode sign-in (play_organizers). */
export async function liveGrantCount(db: Db, email: string, nowIso: string): Promise<number> {
  const { data: org } = await db.from('play_organizers').select('id').eq('email', email.trim().toLowerCase()).maybeSingle();
  if (!org) return 0;
  const { data } = await db.from('mcp_oauth_grants').select('hash').eq('organizer_id', org.id).in('kind', ['access', 'refresh']).is('used_at', null).gt('expires_at', nowIso);
  return (data ?? []).length;
}

/** Emails (lowercase) among these that hold a live connector token. */
export async function liveGrantEmails(db: Db, emails: string[], nowIso: string): Promise<Set<string>> {
  const list = Array.from(new Set(emails.map((e) => e.trim().toLowerCase()).filter(Boolean)));
  if (!list.length) return new Set();
  const { data: orgs } = await db.from('play_organizers').select('id, email').in('email', list);
  const ids = (orgs ?? []).map((o: any) => o.id);
  if (!ids.length) return new Set();
  const { data: grants } = await db.from('mcp_oauth_grants').select('organizer_id').in('organizer_id', ids).in('kind', ['access', 'refresh']).is('used_at', null).gt('expires_at', nowIso);
  const live = new Set((grants ?? []).map((g: any) => g.organizer_id));
  return new Set((orgs ?? []).filter((o: any) => live.has(o.id)).map((o: any) => String(o.email).toLowerCase()));
}

/** Mark every live connector token for this email used, so the next call is refused. Returns how many. */
async function revokeGrants(db: Db, email: string, nowIso: string): Promise<number> {
  const { data: org } = await db.from('play_organizers').select('id').eq('email', email.trim().toLowerCase()).maybeSingle();
  if (!org) return 0;
  const { data } = await db.from('mcp_oauth_grants').update({ used_at: nowIso }).eq('organizer_id', org.id).in('kind', ['access', 'refresh']).is('used_at', null).gt('expires_at', nowIso).select('hash');
  return (data ?? []).length;
}

async function audit(db: Db, orgId: string, actor: Actor, action: string, target: string | null, detail: Record<string, unknown>) {
  await db.from('br_audit').insert({ org_id: orgId, person_id: actor.personId || null, action, target, detail: { ...detail, by: actor.email } });
}

/* ---------------- end every sign-in of a removed person ---------------- */

/**
 * Forget every remembered device (the sign-in-code cookie) for this email: raises its devices epoch, so each existing
 * device cookie stops matching (signinCodePolicy.deviceTokenValid).
 */
export async function forgetDevices(db: Db, email: string, nowIso: string): Promise<void> {
  const e = email.trim().toLowerCase();
  const { data: row } = await db.from('br_user_security').select('email, devices_epoch').eq('email', e).maybeSingle();
  if (row) await db.from('br_user_security').update({ devices_epoch: (row.devices_epoch ?? 0) + 1, updated_at: nowIso }).eq('email', e);
  else await db.from('br_user_security').insert({ email: e, devices_epoch: 1, code_opt_in: false, updated_at: nowIso });
}

export type EndedSignins = { tokens: number; sessions: number };

/**
 * Someone is removed (Remove access now, a role ended on the board's page, or the club deleted): end every way they
 * are signed in, at once. Their remembered devices are forgotten, their website sign-ins end (br_end_sessions,
 * boardroom_025) and their ChatGPT/Claude connector tokens are revoked. Boardroom access already ends because every
 * request re-checks their roles; this also closes the sign-ins themselves.
 */
export async function endSignins(db: Db, email: string, nowIso: string): Promise<EndedSignins> {
  await forgetDevices(db, email, nowIso);
  let sessions = 0;
  if (db.rpc) {
    const { data } = await db.rpc('br_end_sessions', { p_email: email.trim().toLowerCase() });
    sessions = Number(data ?? 0) || 0;
  }
  const tokens = await revokeGrants(db, email, nowIso);
  return { tokens, sessions };
}

/* ---------------- revoke a connector ---------------- */

export type RevokeResult = { preview: boolean; person: string; tokens: number };

/**
 * Sign this person's AI assistant out of Boardroom: every live connector token for their email is marked used
 * (the next call gets 401 and must sign in again with an emailed code), and the connection stamps are cleared.
 * If they still hold a role and the club allows personal assistants, they can connect again.
 */
export async function revokeConnector(db: Db, a: { orgId: string; isDemo: boolean; actor: Actor; personId: string; nowIso: string }): Promise<RevokeResult> {
  const { data: p } = await db.from('br_people').select('id, name, email').eq('id', a.personId).eq('org_id', a.orgId).maybeSingle();
  if (!p) throw new Error('Person not found on this board.');
  if (a.isDemo) return { preview: true, person: p.name, tokens: await liveGrantCount(db, p.email, a.nowIso) };
  const tokens = await revokeGrants(db, p.email, a.nowIso);
  await db.from('br_people').update({ mcp_connected_at: null, mcp_first_connected_at: null, mcp_revoked_at: a.nowIso }).eq('id', p.id);
  await audit(db, a.orgId, a.actor, 'connector_revoked', p.id, { person: p.name, tokens_revoked: tokens });
  return { preview: false, person: p.name, tokens };
}

/* ---------------- remove access now ---------------- */

export type RemoveResult = {
  ok: boolean; preview: boolean; blocked: boolean; person: string; plan: RemovalPlan;
  tokens: number; calendar: boolean;
};

/**
 * End all of a person's current (and future) roles on this board today, revoke their connector sign-in and calendar
 * link, and stop their Boardroom session for this club on its next request (access_removed_on, read by access.ts).
 * preview: true returns what would happen without writing (the confirm dialog shows it first).
 */
export async function removeAccessNow(db: Db, a: { orgId: string; isDemo: boolean; actor: Actor; personId: string; today: string; nowIso: string; preview?: boolean; roleLabel?: (k: string) => string }): Promise<RemoveResult> {
  const { data: p } = await db.from('br_people').select('id, org_id, name, email, cal_token').eq('id', a.personId).eq('org_id', a.orgId).maybeSingle();
  if (!p) throw new Error('Person not found on this board.');
  const { data: roles } = await db.from('br_roles').select('id, person_id, role, voting, committee, term_start, term_end').eq('person_id', p.id).eq('org_id', a.orgId);
  // Their seats on other boards (same email): warned about, never changed.
  const { data: twins } = await db.from('br_people').select('id, org_id').eq('email', p.email);
  const otherOrgIds = (twins ?? []).filter((t: any) => t.org_id !== a.orgId).map((t: any) => t.org_id);
  const { data: otherOrgs } = otherOrgIds.length ? await db.from('br_orgs').select('id, name').in('id', otherOrgIds) : { data: [] };
  // Would this leave the board with nobody who can manage it?
  const { data: managerRoles } = await db.from('br_roles').select('person_id, role, term_start, term_end').eq('org_id', a.orgId).in('role', MANAGER_ROLES);
  const isManager = (managerRoles ?? []).some((r: any) => r.person_id === p.id && activeRole(r, a.today));
  const othersManage = (managerRoles ?? []).some((r: any) => r.person_id !== p.id && activeRole(r, a.today));
  const isSelf = (!!a.actor.personId && a.actor.personId === p.id) || a.actor.email.toLowerCase() === String(p.email).toLowerCase();
  const plan = planRemoval({ roles: (roles ?? []) as any, today: a.today, otherBoards: (otherOrgs ?? []).map((o: any) => o.name), isSelf, lastManager: isManager && !othersManage, roleLabel: a.roleLabel });
  const blocked = removalBlocked({ isSelf, lastManager: isManager && !othersManage });
  const tokensNow = await liveGrantCount(db, p.email, a.nowIso);
  if (blocked || a.preview || a.isDemo) return { ok: !blocked, preview: true, blocked, person: p.name, plan, tokens: tokensNow, calendar: !!p.cal_token };

  for (const r of plan.end) await db.from('br_roles').update({ term_end: a.today }).eq('id', r.id).eq('org_id', a.orgId);
  await db.from('br_people').update({
    access_removed_on: a.today, access_removed_at: a.nowIso, access_removed_by: a.actor.email,
    cal_token: null, mcp_connected_at: null, mcp_first_connected_at: null, mcp_revoked_at: a.nowIso,
  }).eq('id', p.id);
  const { tokens, sessions } = await endSignins(db, p.email, a.nowIso);
  await audit(db, a.orgId, a.actor, 'access_removed', p.id, {
    person: p.name, term_end: a.today, roles_ended: plan.end.map((r) => ({ role: r.role, term_end_before: r.term_end_before })),
    connector_tokens_revoked: tokens, website_sessions_ended: sessions, devices_forgotten: true, calendar_link_revoked: !!p.cal_token, other_boards_unchanged: plan.warnings.some((w) => w.includes('also sit on')),
  });
  return { ok: true, preview: false, blocked: false, person: p.name, plan, tokens, calendar: !!p.cal_token };
}

/* ---------------- the club's AI permissions ---------------- */

export async function saveAiPolicy(db: Db, a: { org: { id: string; is_demo: boolean; settings: Record<string, any> | null }; actor: Actor; input: { mode?: unknown; personal?: unknown }; nowIso: string }) {
  const next = cleanPolicyInput(a.input);
  const before = aiPolicy(a.org);
  if (a.org.is_demo) return { preview: true, policy: { ...next, explicit: true } };
  const { data: o } = await db.from('br_orgs').select('settings').eq('id', a.org.id).maybeSingle();
  const settings = { ...((o?.settings as any) ?? {}), ai_permissions: { ...next, updated_at: a.nowIso, updated_by: a.actor.email } };
  await db.from('br_orgs').update({ settings }).eq('id', a.org.id);
  await audit(db, a.org.id, a.actor, 'ai_permissions_set', a.org.id, { from: { mode: before.mode, personal: before.personal, summary: describePolicy(before) }, to: { ...next, summary: describePolicy({ ...next, explicit: true }) } });
  return { preview: false, policy: aiPolicy({ is_demo: false, settings }) };
}

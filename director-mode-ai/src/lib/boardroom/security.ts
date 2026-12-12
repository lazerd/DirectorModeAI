/**
 * Security & Access rules (12/12/26). Pure functions only, shared by access.ts, the MCP connector, the
 * Security & Access screen, the remove-access action and the unit tests.
 */

export type RoleRow = { id?: string; role: string; voting?: boolean; committee?: string | null; term_start: string; term_end: string | null };

/* ---------------- "Remove access now" ---------------- */

/**
 * A person whose access was removed today keeps term_end = today on their roles (the record of their service
 * is true: they served through today), but no role ending on or before the removal date may open Boardroom,
 * the connector or a vote count. A role added later (term_end empty or after the removal) counts as normal,
 * so re-adding someone works without clearing anything.
 */
export function roleSurvivesRemoval(r: { term_end: string | null }, removedOn: string | null | undefined): boolean {
  if (!removedOn) return true;
  return !(r.term_end && r.term_end <= removedOn);
}

export type RemovalPlan = {
  /** Roles whose term_end becomes today. Current and future roles both end, so nothing reopens later. */
  end: { id: string; role: string; term_end_before: string | null }[];
  /** Roles already over: left alone. */
  untouched: number;
  warnings: string[];
};

/**
 * What "Remove access now" will change for one person on one board. `others` are this person's seats on OTHER
 * boards (same email), which this action never touches: we only warn about them.
 */
export function planRemoval(input: { roles: (RoleRow & { id: string })[]; today: string; otherBoards?: string[]; isSelf?: boolean; lastManager?: boolean; roleLabel?: (k: string) => string }): RemovalPlan {
  const label = input.roleLabel ?? ((k: string) => k);
  const live = input.roles.filter((r) => !r.term_end || r.term_end >= input.today);
  const end = live.map((r) => ({ id: r.id, role: r.role, term_end_before: r.term_end }));
  const warnings: string[] = [];
  if (end.length > 1) warnings.push(`This ends all ${end.length} of their roles on this board: ${end.map((r) => label(r.role)).join(', ')}.`);
  if (input.otherBoards?.length) warnings.push(`They also sit on ${input.otherBoards.join(', ')} in Boardroom. Those seats are not changed, and their AI connector sign-in is shared across ClubMode, so revoking it signs them out there too.`);
  if (!end.length) warnings.push('They hold no current role on this board. Their connector sign-in and calendar link are still revoked.');
  if (input.isSelf) warnings.push('You can’t remove your own access. Ask another officer.');
  if (input.lastManager) warnings.push('They are the only person who can manage this board (president, secretary or administrator). Add another before removing them, or the club loses control of its settings.');
  return { end, untouched: input.roles.length - live.length, warnings };
}

/** Removal must be refused (not just warned about) in these cases. */
export const removalBlocked = (p: { isSelf?: boolean; lastManager?: boolean }) => !!(p.isSelf || p.lastManager);

/* ---------------- operator access ---------------- */

export type OperatorKind = 'platform_owner' | 'admin_without_seat';

/**
 * Is this session ClubMode's own access to a club (as opposed to the club's own people)? Only on real clubs.
 *   platform_owner:      an address in PLATFORM_OWNER_EMAILS, whatever seat it also holds.
 *   admin_without_seat:  an Administrator role that isn't a seat the club gave this person (no br_people row of theirs).
 * A club's own Administrator (a role the club recorded for one of its people) is the club's, not ours.
 */
export function operatorKind(s: { isOwnerEmail: boolean; isDemo: boolean; hasSeat: boolean; roles: { role: string }[] }): OperatorKind | null {
  if (s.isDemo) return null;
  if (s.isOwnerEmail) return 'platform_owner';
  if (!s.hasSeat && s.roles.some((r) => r.role === 'admin')) return 'admin_without_seat';
  return null;
}

export const OPERATOR_KIND_LABEL: Record<OperatorKind, string> = {
  platform_owner: 'ClubMode operator',
  admin_without_seat: 'Administrator without a club seat',
};

/** A reason is required before an operator opens a real club's pages. Kept short; never record contents. */
export function cleanReason(raw: unknown): string | null {
  const t = String(raw ?? '').replace(/\s+/g, ' ').trim().slice(0, 300);
  return t.length >= 8 ? t : null;
}

/** The request path only, without query string (ids in queries are fine, but keep the log readable). */
export const logPath = (p: string | null | undefined) => (p ?? '').split('?')[0].slice(0, 200) || null;

/* ---------------- the Security & Access screen ---------------- */

const addDays = (iso: string, n: number) => { const d = new Date(`${iso}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

export type PersonRow = {
  id: string; name: string; email: string; is_demo_persona?: boolean;
  access_removed_on?: string | null; mcp_connected_at?: string | null; mcp_first_connected_at?: string | null; mcp_client?: string | null; cal_token?: string | null;
  roles: RoleRow[];
};

const live = (r: RoleRow, today: string, removedOn?: string | null) => r.term_start <= today && (!r.term_end || r.term_end >= today) && roleSurvivesRemoval(r, removedOn);

/**
 * The facts on the Security & Access screen. `liveGrantEmails` = emails with an unexpired, unrevoked connector
 * token (mcp_oauth_grants via play_organizers).
 */
export function accessReview(people: PersonRow[], today: string, liveGrantEmails: Set<string>) {
  const current = people.filter((p) => p.roles.some((r) => r.role !== 'guest' && live(r, today, p.access_removed_on)));
  const activeDirectors = current.filter((p) => p.roles.some((r) => r.voting && live(r, today, p.access_removed_on))).length;
  const formerAll = people.filter((p) => p.roles.length > 0 && !current.includes(p) && p.roles.some((r) => r.role !== 'guest'));
  // Leftovers: a former person whose connector sign-in or calendar link still exists. Boardroom checks terms on
  // every request, so these open nothing, but the officer can clean them up.
  const leftovers = formerAll
    .map((p) => ({ id: p.id, name: p.name, connector: liveGrantEmails.has(p.email.toLowerCase()), calendar: !!p.cal_token }))
    .filter((x) => x.connector || x.calendar);
  const horizon = addDays(today, 90);
  const expiring = current.flatMap((p) => p.roles.filter((r) => live(r, today, p.access_removed_on) && r.term_end && r.term_end <= horizon).map((r) => ({ id: p.id, name: p.name, role: r.role, term_end: r.term_end as string })))
    .sort((a, b) => a.term_end.localeCompare(b.term_end));
  const connections = people.filter((p) => !!p.mcp_connected_at || liveGrantEmails.has(p.email.toLowerCase()))
    .map((p) => ({ id: p.id, name: p.name, provider: p.mcp_client ?? 'AI assistant', first: p.mcp_first_connected_at ?? null, last: p.mcp_connected_at ?? null, signedIn: liveGrantEmails.has(p.email.toLowerCase()), current: current.includes(p) }));
  return { activeDirectors, current: current.length, former: formerAll.length, leftovers, expiring, connections };
}

/* ---------------- who may change what (review 9) ---------------- */

/**
 * The Security & Access actions, checked on the server for every club, the sample club included: a regular
 * director sees the screen read-only, and the API refuses the change even if the controls are forced open.
 *   ai_policy_set     president, secretary, GM or administrator
 *   connector_revoke  president, secretary or administrator, or the person themself
 *   access_remove     president, secretary or administrator (the preview too)
 * Returns null when allowed, otherwise the message to show. `demo` only adds how to try it on the sample club.
 */
export type SecurityOp = 'ai_policy_set' | 'connector_revoke' | 'access_remove';
export const SECURITY_READ_ONLY_NOTE = 'Only the president, secretary or GM can change these settings.';
const SAMPLE_TRY = ' On the sample club, choose the president, secretary or GM under “Act as” to try it.';

export function securityOpRefusal(op: SecurityOp, who: { manage: boolean; gm: boolean; self?: boolean; demo?: boolean }): string | null {
  const tip = who.demo ? SAMPLE_TRY : '';
  if (op === 'ai_policy_set') return who.manage || who.gm ? null : `Only the president, secretary, GM or an administrator can change the club’s AI permissions.${tip}`;
  if (op === 'connector_revoke') return who.manage || who.self ? null : `Only the president, secretary or an administrator can revoke someone else’s connection.${tip}`;
  if (op === 'access_remove') return who.manage ? null : `Only the president, secretary or an administrator can remove someone’s access.${tip}`;
  return 'Unknown action.';
}

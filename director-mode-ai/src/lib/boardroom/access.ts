import 'server-only';
import { cookies } from 'next/headers';
import { createClient } from '@/lib/supabase/server';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { isPlatformOwnerEmail } from '@/lib/platformOwner';

/**
 * Who is this, which board are they on, and what may they see?
 *
 * Board membership is by email: a director signs in to ClubMode with the address the
 * secretary added, and their roles come from br_roles with term dates. Access ends the
 * day a term ends (acceptance case 22), with no one having to remember to revoke it.
 *
 * Demo boards (is_demo) let the platform owner "act as" a demo persona to show the voting
 * flow. That switch only exists on demo boards; a real board never allows it.
 */

export const ORG_COOKIE = 'br_org';
export const AS_COOKIE = 'br_as';

export const ROLE_LABEL: Record<string, string> = {
  president: 'President', vice_president: 'Vice President', secretary: 'Secretary', treasurer: 'Treasurer',
  director: 'Director', gm: 'General Manager', committee_member: 'Committee member', admin: 'Administrator', guest: 'Guest (demo viewer)',
};

export type Org = { id: string; name: string; slug: string; is_demo: boolean; entity_form: string; state: string; tax_status: string; ein: string | null; legal_name: string | null; settings: Record<string, any> };
export type Person = { id: string; name: string; email: string; is_demo_persona: boolean };
export type Role = { role: string; voting: boolean; committee: string | null; term_start: string; term_end: string | null };

export type Session = {
  userId: string;
  email: string;
  org: Org;
  person: Person;          // who is acting (a persona on demo boards when "acting as")
  realPerson: Person | null;
  roles: Role[];
  actingAs: boolean;
  orgs: { id: string; name: string; slug: string }[];
  can: {
    vote: boolean; manage: boolean; finance: boolean; restricted: boolean; secretary: boolean; treasurer: boolean; gm: boolean; owner: boolean;
  };
};

export const todayISO = () => new Date().toISOString().slice(0, 10);
export const activeRole = (r: { term_start: string; term_end: string | null }, day = todayISO()) => r.term_start <= day && (!r.term_end || r.term_end >= day);

export function capabilities(roles: Role[], owner: boolean) {
  const has = (...k: string[]) => roles.some((r) => k.includes(r.role));
  const vote = roles.some((r) => r.voting);
  return {
    vote,
    manage: owner || has('president', 'secretary', 'admin'),
    finance: owner || has('president', 'vice_president', 'treasurer', 'director', 'gm', 'secretary', 'admin'),
    restricted: owner || vote,                 // executive session: voting directors only
    secretary: owner || has('secretary', 'president', 'admin'),
    treasurer: owner || has('treasurer', 'admin'),
    gm: owner || has('gm', 'admin'),
    owner,
  };
}

async function rolesFor(personId: string): Promise<Role[]> {
  const { data } = await getSupabaseAdmin().from('br_roles').select('role, voting, committee, term_start, term_end').eq('person_id', personId);
  return ((data ?? []) as Role[]).filter((r) => activeRole(r));
}

export async function currentUser(): Promise<{ id: string; email: string } | null> {
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user?.email) return null;
  return { id: data.user.id, email: data.user.email.toLowerCase() };
}

/** The board session, or null when signed out / not on any board. */
export async function getSession(): Promise<Session | null> {
  const user = await currentUser();
  if (!user) return null;
  const db = getSupabaseAdmin();
  const owner = isPlatformOwnerEmail(user.email);

  const { data: people } = await db.from('br_people').select('id, org_id, name, email, is_demo_persona').ilike('email', user.email);
  const memberships: { person: Person; orgId: string; roles: Role[] }[] = [];
  for (const p of people ?? []) {
    const roles = await rolesFor(p.id);
    if (roles.length) memberships.push({ person: p, orgId: p.org_id, roles });
  }
  let orgIds = memberships.map((m) => m.orgId);
  if (owner) {
    const { data: demos } = await db.from('br_orgs').select('id').eq('is_demo', true);
    orgIds = Array.from(new Set([...orgIds, ...(demos ?? []).map((d) => d.id)]));
  }
  if (!orgIds.length) return null;
  const { data: orgRows } = await db.from('br_orgs').select('*').in('id', orgIds).order('name');
  const orgs = (orgRows ?? []) as Org[];
  if (!orgs.length) return null;

  const jar = await cookies();
  const wanted = jar.get(ORG_COOKIE)?.value;
  const org = orgs.find((o) => o.id === wanted) ?? orgs[0];
  const mine = memberships.find((m) => m.orgId === org.id);

  let person: Person = mine?.person ?? { id: '', name: user.email, email: user.email, is_demo_persona: false };
  let roles: Role[] = mine?.roles ?? (owner ? [{ role: 'admin', voting: false, committee: null, term_start: '2000-01-01', term_end: null }] : []);
  const realPerson = mine?.person ?? null;
  let actingAs = false;

  // Demo boards only: act as a persona to demonstrate voting.
  const asId = jar.get(AS_COOKIE)?.value;
  if (org.is_demo && asId && (owner || roles.some((r) => r.role === 'admin' || r.role === 'guest'))) {
    const { data: p } = await db.from('br_people').select('id, name, email, is_demo_persona').eq('id', asId).eq('org_id', org.id).maybeSingle();
    if (p?.is_demo_persona) {
      const r = await rolesFor(p.id);
      if (r.length) { person = p; roles = r; actingAs = true; }
    }
  }
  // A guest on a demo board sees everything read-only, but never real executive-session material.
  const can = capabilities(roles, owner && !actingAs);
  return { userId: user.id, email: user.email, org, person, realPerson, roles, actingAs, orgs: orgs.map(({ id, name, slug }) => ({ id, name, slug })), can };
}

export async function audit(s: Session, action: string, target?: string, detail?: Record<string, unknown>) {
  await getSupabaseAdmin().from('br_audit').insert({
    org_id: s.org.id, person_id: s.person.id || null, action, target: target ?? null,
    detail: { ...(detail ?? {}), by: s.email, acting_as: s.actingAs ? s.person.name : undefined },
  });
}

/** Voting directors currently in office (the denominator for "entire board"). */
export async function votingDirectors(orgId: string, day = todayISO()) {
  const db = getSupabaseAdmin();
  const { data } = await db.from('br_roles').select('person_id, term_start, term_end, voting, br_people!inner(id, name, email, is_demo_persona)').eq('org_id', orgId).eq('voting', true);
  const map = new Map<string, Person>();
  for (const r of (data ?? []) as any[]) if (activeRole(r, day)) map.set(r.person_id, r.br_people);
  return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * A read-only session for the AI connector (MCP): the person is whoever signed in by email
 * through OAuth. No cookies, no "act as". `orgHint` picks a club by id or slug when the person
 * sits on more than one board.
 */
export async function sessionForEmail(emailRaw: string, orgHint?: string | null): Promise<Session | null> {
  const email = emailRaw.trim().toLowerCase();
  const db = getSupabaseAdmin();
  const owner = isPlatformOwnerEmail(email);
  const { data: people } = await db.from('br_people').select('id, org_id, name, email, is_demo_persona').ilike('email', email);
  const memberships: { person: Person; orgId: string; roles: Role[] }[] = [];
  for (const p of people ?? []) {
    const roles = await rolesFor(p.id);
    if (roles.length) memberships.push({ person: p, orgId: p.org_id, roles });
  }
  let orgIds = memberships.map((m) => m.orgId);
  if (owner) {
    const { data: demos } = await db.from('br_orgs').select('id').eq('is_demo', true);
    orgIds = Array.from(new Set([...orgIds, ...(demos ?? []).map((d) => d.id)]));
  }
  if (!orgIds.length) return null;
  const { data: orgRows } = await db.from('br_orgs').select('*').in('id', orgIds).order('name');
  const orgs = (orgRows ?? []) as Org[];
  const hint = (orgHint ?? '').trim().toLowerCase();
  const org = (hint && orgs.find((o) => o.id === hint || o.slug === hint || o.name.toLowerCase().includes(hint))) || orgs[0];
  if (!org) return null;
  const mine = memberships.find((m) => m.orgId === org.id);
  const person: Person = mine?.person ?? { id: '', name: email, email, is_demo_persona: false };
  const roles: Role[] = mine?.roles ?? [{ role: 'admin', voting: false, committee: null, term_start: '2000-01-01', term_end: null }];
  const can = capabilities(roles, owner && !mine);
  return { userId: '', email, org, person, realPerson: mine?.person ?? null, roles, actingAs: false, orgs: orgs.map(({ id, name, slug }) => ({ id, name, slug })), can };
}

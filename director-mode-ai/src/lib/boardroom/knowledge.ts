import 'server-only';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { todayISO } from './access';
import { matchingPassages } from './reference';

/**
 * Read side of the club's memory: governing text effective on a date, decisions with their
 * later history, and approved minutes. Every function here already applies the confidentiality
 * rules (no drafts, no executive-session material unless `restricted` is allowed), so the
 * portal, the Ask assistant and the MCP connector can't disagree about what's visible.
 *
 * Everything below except effectiveVersions feeds an AI (Ask and the connector), so each one also leaves out
 * records marked "Keep out of AI" (ai_excluded, migration boardroom_023), in the query itself.
 */

export type SectionHit = { id: string; ref: string; heading: string; body: string; document: string; kind: string; version_label: string; version_id: string; effective_from: string | null; adopted_date: string | null };
export type DecisionHit = { id: string; title: string; resolution: string; rationale: string | null; decided_on: string; status: string; tally: any; amount_cents: number | null; tags: string[]; superseded_by: string | null; source_excerpt: string | null; minutes_id: string | null; motion_id: string | null };
export type MinutesHit = { id: string; title: string; meeting_date: string; body: string };

import { terms, score, bestExcerpt as excerpt, rankDecisions } from './boundary';
export { terms };
export const bestExcerpt = excerpt;
const orQuery = (q: string) => terms(q).map((w) => w.replace(/-/g, ' ').split(' ')[0]).filter(Boolean).join(' | ');

/** Verified governing-document versions in force on `asOf`. */
export async function effectiveVersions(orgId: string, asOf = todayISO()) {
  const { data } = await getSupabaseAdmin().from('br_doc_versions')
    .select('id, document_id, version_label, effective_from, effective_to, adopted_date, status, br_documents!inner(title, kind, precedence, ai_excluded)')
    .eq('org_id', orgId).eq('status', 'verified');
  return ((data ?? []) as any[]).filter((v) => (!v.effective_from || v.effective_from <= asOf) && (!v.effective_to || v.effective_to >= asOf));
}

export async function allSections(orgId: string, asOf = todayISO()): Promise<SectionHit[]> {
  // A governing document marked "Keep out of AI" contributes no sections to any AI.
  const versions = (await effectiveVersions(orgId, asOf)).filter((v) => !v.br_documents?.ai_excluded);
  if (!versions.length) return [];
  const byId = new Map(versions.map((v) => [v.id, v]));
  const { data } = await getSupabaseAdmin().from('br_sections').select('id, ref, heading, body, ord, version_id').in('version_id', versions.map((v) => v.id)).order('ord');
  return ((data ?? []) as any[]).map((s) => {
    const v = byId.get(s.version_id);
    return { id: s.id, ref: s.ref, heading: s.heading, body: s.body, document: v.br_documents.title, kind: v.br_documents.kind, version_label: v.version_label, version_id: v.id, effective_from: v.effective_from, adopted_date: v.adopted_date };
  });
}

export async function searchSections(orgId: string, q: string, asOf = todayISO(), limit = 6): Promise<SectionHit[]> {
  const all = await allSections(orgId, asOf);
  const ts = terms(q);
  if (!ts.length) return all.slice(0, limit);
  return all.map((s) => ({ s, sc: score(`${s.ref} ${s.ref} ${s.body}`, ts) })).filter((x) => x.sc > 0).sort((a, b) => b.sc - a.sc).slice(0, limit).map((x) => x.s);
}

export async function getSection(orgId: string, sectionId: string): Promise<SectionHit | null> {
  const { data } = await getSupabaseAdmin().from('br_sections').select('id, version_id').eq('org_id', orgId).eq('id', sectionId).maybeSingle();
  if (!data) return null;
  const { data: v } = await getSupabaseAdmin().from('br_doc_versions').select('effective_from').eq('id', data.version_id).maybeSingle();
  const all = await allSections(orgId, v?.effective_from ?? todayISO());
  return all.find((s) => s.id === sectionId) ?? null;
}

const DECISION_COLS = 'id, title, resolution, rationale, decided_on, status, tally, amount_cents, tags, superseded_by, source_excerpt, minutes_id, motion_id, restricted, review_status, ai_excluded';

export async function searchDecisions(orgId: string, q: string, opts: { restricted: boolean; from?: string; to?: string; limit?: number }): Promise<DecisionHit[]> {
  let qb = getSupabaseAdmin().from('br_decisions').select(DECISION_COLS).eq('org_id', orgId).eq('review_status', 'approved').eq('ai_excluded', false).order('decided_on', { ascending: false }).limit(200);
  if (!opts.restricted) qb = qb.eq('restricted', false);
  if (opts.from) qb = qb.gte('decided_on', opts.from);
  if (opts.to) qb = qb.lte('decided_on', opts.to);
  const { data } = await qb;
  const rows = (data ?? []) as any[];
  return rankDecisions(rows.filter((d) => (opts.restricted || !d.restricted) && !d.ai_excluded), q, opts.limit ?? 10) as DecisionHit[];
}

export async function getDecision(orgId: string, id: string, restricted: boolean) {
  const db = getSupabaseAdmin();
  const { data: d } = await db.from('br_decisions').select(DECISION_COLS).eq('org_id', orgId).eq('id', id).eq('review_status', 'approved').maybeSingle();
  if (!d || (d.restricted && !restricted) || d.ai_excluded) return null;
  // Related decisions obey the same rule: a restricted one never appears, not even its title.
  const { data: later } = await db.from('br_decisions').select('id, title, decided_on, status, restricted, ai_excluded').eq('org_id', orgId).eq('id', d.superseded_by ?? '00000000-0000-0000-0000-000000000000');
  const { data: earlier } = await db.from('br_decisions').select('id, title, decided_on, status, restricted, ai_excluded').eq('org_id', orgId).eq('superseded_by', id);
  const keep = (xs: any[] | null) => (xs ?? []).filter((x) => (restricted || !x.restricted) && !x.ai_excluded).map(({ restricted: _r, ai_excluded: _a, ...x }) => x);
  return { decision: d as DecisionHit, later: keep(later), earlier: keep(earlier) };
}

export async function searchMinutes(orgId: string, q: string, opts: { from?: string; to?: string; limit?: number } = {}): Promise<MinutesHit[]> {
  let qb = getSupabaseAdmin().from('br_minutes').select('id, title, meeting_date, body').eq('org_id', orgId).eq('status', 'approved').eq('ai_excluded', false).order('meeting_date', { ascending: false }).limit(200);
  if (opts.from) qb = qb.gte('meeting_date', opts.from);
  if (opts.to) qb = qb.lte('meeting_date', opts.to);
  const oq = orQuery(q);
  if (oq) qb = qb.textSearch('tsv', oq, { config: 'english' });
  const { data } = await qb;
  const ts = terms(q);
  return ((data ?? []) as MinutesHit[]).map((m) => ({ m, sc: score(m.body, ts) })).sort((a, b) => b.sc - a.sc).slice(0, opts.limit ?? 6).map((x) => x.m);
}

/**
 * Everyone on the club's roster, by name: aiSafeText (boundary.ts) uses it to take named voting
 * choices out of every text an AI receives. Includes former directors and staff: a past vote is
 * still a vote.
 */
export async function rosterNames(orgId: string): Promise<string[]> {
  const { data } = await getSupabaseAdmin().from('br_people').select('name').eq('org_id', orgId);
  return ((data ?? []) as { name: string | null }[]).map((p) => p.name ?? '').filter((n) => n.trim().length > 2);
}

/**
 * Passages of the club's current reference documents (the reserve study) that match the question. Not governing
 * text: callers include these only for people allowed to see financials (ask.ts, inside the finance gate).
 */
export async function searchReference(orgId: string, q: string, limit = 4): Promise<{ id: string; kind: string; title: string; ref: string; body: string }[]> {
  const { data } = await getSupabaseAdmin().from('br_reference_docs').select('id, kind, title, source_text').eq('org_id', orgId).is('replaced_at', null).eq('ai_excluded', false).order('created_at', { ascending: false }).limit(5);
  return ((data ?? []) as any[]).flatMap((d) => matchingPassages(d.source_text, q, limit).map((p) => ({ id: d.id, kind: d.kind, title: d.title, ref: p.ref, body: p.body }))).slice(0, limit);
}

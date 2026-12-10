import 'server-only';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { todayISO } from './access';

/**
 * Read side of the club's memory: governing text effective on a date, decisions with their
 * later history, and approved minutes. Every function here already applies the confidentiality
 * rules (no drafts, no executive-session material unless `restricted` is allowed), so the
 * portal, the Ask assistant and the MCP connector can't disagree about what's visible.
 */

export type SectionHit = { id: string; ref: string; heading: string; body: string; document: string; kind: string; version_label: string; version_id: string; effective_from: string | null; adopted_date: string | null };
export type DecisionHit = { id: string; title: string; resolution: string; rationale: string | null; decided_on: string; status: string; tally: any; amount_cents: number | null; tags: string[]; superseded_by: string | null; source_excerpt: string | null; minutes_id: string | null; motion_id: string | null };
export type MinutesHit = { id: string; title: string; meeting_date: string; body: string };

const STOP = new Set('the a an and or of to in on for is are was were be by with can we our do does did has have had what when who how why which this that it its from at as any all may shall should would could will about there their than then not no yes if into under over more less'.split(' '));

export function terms(q: string): string[] {
  return Array.from(new Set(q.toLowerCase().replace(/[^a-z0-9\s-]/g, ' ').split(/\s+/).filter((w) => w.length > 2 && !STOP.has(w)))).slice(0, 12);
}
const orQuery = (q: string) => terms(q).map((w) => w.replace(/-/g, ' ').split(' ')[0]).filter(Boolean).join(' | ');

function score(text: string, ts: string[]): number {
  const t = text.toLowerCase();
  return ts.reduce((s, w) => s + (t.includes(w) ? 1 + (t.split(w).length - 2) * 0.1 : 0), 0);
}

/** Verified governing-document versions in force on `asOf`. */
export async function effectiveVersions(orgId: string, asOf = todayISO()) {
  const { data } = await getSupabaseAdmin().from('br_doc_versions')
    .select('id, document_id, version_label, effective_from, effective_to, adopted_date, status, br_documents!inner(title, kind, precedence)')
    .eq('org_id', orgId).eq('status', 'verified');
  return ((data ?? []) as any[]).filter((v) => (!v.effective_from || v.effective_from <= asOf) && (!v.effective_to || v.effective_to >= asOf));
}

export async function allSections(orgId: string, asOf = todayISO()): Promise<SectionHit[]> {
  const versions = await effectiveVersions(orgId, asOf);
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

const DECISION_COLS = 'id, title, resolution, rationale, decided_on, status, tally, amount_cents, tags, superseded_by, source_excerpt, minutes_id, motion_id, restricted, review_status';

export async function searchDecisions(orgId: string, q: string, opts: { restricted: boolean; from?: string; to?: string; limit?: number }): Promise<DecisionHit[]> {
  let qb = getSupabaseAdmin().from('br_decisions').select(DECISION_COLS).eq('org_id', orgId).eq('review_status', 'approved').order('decided_on', { ascending: false }).limit(200);
  if (!opts.restricted) qb = qb.eq('restricted', false);
  if (opts.from) qb = qb.gte('decided_on', opts.from);
  if (opts.to) qb = qb.lte('decided_on', opts.to);
  const { data } = await qb;
  const rows = (data ?? []) as any[];
  const ts = terms(q);
  if (!ts.length) return rows.slice(0, opts.limit ?? 10);
  return rows.map((d) => ({ d, sc: score(`${d.title} ${d.title} ${d.resolution} ${d.rationale ?? ''} ${(d.tags ?? []).join(' ')}`, ts) }))
    .filter((x) => x.sc > 0).sort((a, b) => b.sc - a.sc).slice(0, opts.limit ?? 10).map((x) => x.d);
}

export async function getDecision(orgId: string, id: string, restricted: boolean) {
  const db = getSupabaseAdmin();
  const { data: d } = await db.from('br_decisions').select(DECISION_COLS).eq('org_id', orgId).eq('id', id).eq('review_status', 'approved').maybeSingle();
  if (!d || (d.restricted && !restricted)) return null;
  const { data: later } = await db.from('br_decisions').select('id, title, decided_on, status').eq('org_id', orgId).eq('id', d.superseded_by ?? '00000000-0000-0000-0000-000000000000');
  const { data: earlier } = await db.from('br_decisions').select('id, title, decided_on, status').eq('org_id', orgId).eq('superseded_by', id);
  return { decision: d as DecisionHit, later: later ?? [], earlier: earlier ?? [] };
}

export async function searchMinutes(orgId: string, q: string, opts: { from?: string; to?: string; limit?: number } = {}): Promise<MinutesHit[]> {
  let qb = getSupabaseAdmin().from('br_minutes').select('id, title, meeting_date, body').eq('org_id', orgId).eq('status', 'approved').order('meeting_date', { ascending: false }).limit(200);
  if (opts.from) qb = qb.gte('meeting_date', opts.from);
  if (opts.to) qb = qb.lte('meeting_date', opts.to);
  const oq = orQuery(q);
  if (oq) qb = qb.textSearch('tsv', oq, { config: 'english' });
  const { data } = await qb;
  const ts = terms(q);
  return ((data ?? []) as MinutesHit[]).map((m) => ({ m, sc: score(m.body, ts) })).sort((a, b) => b.sc - a.sc).slice(0, opts.limit ?? 6).map((x) => x.m);
}

/** The passage of a long text that best matches the query (for minutes excerpts). */
export function bestExcerpt(body: string, q: string, max = 800): string {
  // The opening paragraph (who was present or absent, whether there was a quorum) always comes
  // along; then the paragraphs that best match the question, kept in their original order.
  const paras = body.split(/\n+/).filter((p) => p.trim());
  if (!paras.length) return '';
  const ts = terms(q);
  const ranked = paras.slice(1).map((p, i) => ({ i: i + 1, s: score(p, ts) })).filter((x) => x.s > 0).sort((a, b) => b.s - a.s);
  const keep = new Set([0]);
  let len = paras[0].length;
  for (const r of ranked) { if (len + paras[r.i].length > max) break; keep.add(r.i); len += paras[r.i].length + 1; }
  const out = [...keep].sort((a, b) => a - b).map((i) => paras[i]).join('\n');
  return out.length > max ? out.slice(0, max - 1) + '…' : out;
}

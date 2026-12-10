import 'server-only';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { claude, parseJson } from './ai';
import { allSections, searchDecisions, searchMinutes, searchSections, bestExcerpt } from './knowledge';
import { verifyQuotes } from './quotes';
import type { Session } from './access';
import { lawNotes } from './law';

/**
 * Ask the Club: one question, answered from the club's own bylaws, decisions, minutes and
 * (for people allowed to see them) approved financials. Every quotation is checked against
 * its source before the answer is shown; a quote that isn't verbatim is dropped and flagged.
 */

export type Citation = { source_id: string; quote: string; label?: string; kind?: string; href?: string };
export type AskAnswer = {
  answer: string;
  status: 'supported' | 'partial' | 'not_found' | 'review_required';
  citations: Citation[];
  warnings: string[];
  costMicro: number;
};

type Source = { id: string; kind: 'bylaws' | 'decision' | 'minutes' | 'finance'; label: string; text: string; href: string };

const SYSTEM = `You are the governance assistant for a private club's board of directors, inside ClubMode Boardroom.
You answer ONLY from the SOURCES provided: the club's governing documents, its recorded decisions, approved minutes and approved financial summaries. You are not the club's lawyer or accountant.

Rules:
- Every factual claim about what the bylaws say, what was decided, or a number must be backed by a citation: an exact, word-for-word quote copied from one SOURCE (keep each quote short: one sentence or clause). Never paraphrase inside a quote.
- Read related provisions before concluding (exceptions often sit in another section). If two provisions conflict, say so and say which is stricter.
- Past decisions show past practice; they do not override the bylaws. Note a decision's status (rescinded, superseded) when it matters.
- If the sources don't establish the answer, say plainly what you could not establish. Never guess, never say a vote did not happen just because you have no record of it.
- If the question needs legal, tax or accounting judgment, give what the documents say and recommend the secretary, counsel or the club's CPA confirm it.
- Plain English, short. Lead with the direct answer in one or two sentences, then the reasons.

Reply with JSON only:
{"answer": "plain-text answer, may use short lines starting with - ", "status": "supported|partial|not_found|review_required", "citations": [{"source_id": "S1", "quote": "exact words"}]}`;

export async function gatherSources(s: Session, question: string, opts: { maxSections?: number } = {}): Promise<Source[]> {
  const orgId = s.org.id;
  const sources: Source[] = [];
  // Small enough to give the whole governing text, so exceptions in other sections aren't missed.
  const all = await allSections(orgId);
  const totalChars = all.reduce((a, x) => a + x.body.length, 0);
  const secs = totalChars < 90_000 ? all : await searchSections(orgId, question, undefined, opts.maxSections ?? 14);
  for (const x of secs) sources.push({ id: `S${sources.length + 1}`, kind: 'bylaws', label: `${x.document} — ${x.ref}`, text: x.body, href: `/boardroom/app/governance?s=${x.id}` });

  const decs = await searchDecisions(orgId, question, { restricted: s.can.restricted, limit: 12 });
  for (const d of decs) {
    const text = `Decision (${d.decided_on}, status: ${d.status}): ${d.title}. Resolution: ${d.resolution}${d.rationale ? ` Rationale: ${d.rationale}` : ''}${d.tally ? ` Tally: ${JSON.stringify(d.tally)}` : ''}${d.amount_cents ? ` Amount: $${(d.amount_cents / 100).toLocaleString('en-US')}` : ''}`;
    sources.push({ id: `S${sources.length + 1}`, kind: 'decision', label: `Decision ${d.decided_on}: ${d.title}`, text, href: `/boardroom/app/decisions#${d.id}` });
  }
  const mins = await searchMinutes(orgId, question, { limit: 4 });
  for (const m of mins) sources.push({ id: `S${sources.length + 1}`, kind: 'minutes', label: `Minutes ${m.meeting_date}`, text: bestExcerpt(m.body, question, 1500), href: `/boardroom/app/meetings#minutes-${m.id}` });

  if (s.can.finance) {
    const db = getSupabaseAdmin();
    const { data: brief } = await db.from('br_briefs').select('id, insights, metrics, gm_note, br_fin_periods!inner(label)').eq('org_id', orgId).eq('status', 'approved').order('created_at', { ascending: false }).limit(1).maybeSingle();
    if (brief) {
      const ins = (brief.insights as any[]).map((i) => `- ${i.finding} Recommended: ${i.action}`).join('\n');
      const mets = Object.values((brief.metrics as any) ?? {}).filter((m: any) => m.state === 'verified').map((m: any) => `${m.label}: ${m.unit === 'ratio' ? (m.value * 100).toFixed(1) + '%' : m.unit === 'USD' ? '$' + Math.round(m.value / 100).toLocaleString('en-US') : Math.round(m.value)}`).join('; ');
      sources.push({ id: `S${sources.length + 1}`, kind: 'finance', label: `Treasurer's Brief (${(brief as any).br_fin_periods.label})`, text: `Approved Treasurer's Brief.\n${ins}\nMetrics: ${mets}${brief.gm_note ? `\nManagement note: ${brief.gm_note}` : ''}`, href: '/boardroom/app/financials' });
    }
    const { data: rs } = await db.from('br_reserve_settings').select('*').eq('org_id', orgId).maybeSingle();
    if (rs) sources.push({ id: `S${sources.length + 1}`, kind: 'finance', label: 'Capital reserve settings', text: `Reserve cash: $${(rs.reserve_cents / 100).toLocaleString('en-US')}. Already committed: $${(rs.committed_cents / 100).toLocaleString('en-US')}. Board reserve floor: $${(rs.floor_cents / 100).toLocaleString('en-US')}. Annual capital contribution: $${(rs.annual_contribution_cents / 100).toLocaleString('en-US')}. Membership units: ${rs.member_units}.`, href: '/boardroom/app/capital' });
  }
  return sources;
}

export async function askTheClub(s: Session, question: string, channel: 'portal' | 'mcp' = 'portal'): Promise<AskAnswer> {
  const sources = await gatherSources(s, question);
  if (!sources.length) {
    return { answer: 'There are no governing documents or decisions loaded for this board yet, so there’s nothing to answer from. The secretary can add the bylaws under Governance.', status: 'not_found', citations: [], warnings: [], costMicro: 0 };
  }
  const block = sources.map((x) => `[${x.id}] ${x.label}\n${x.text}`).join('\n\n---\n\n');
  const law = lawNotes(s.org);
  const user = `Club: ${s.org.name} (${s.org.legal_name ?? ''}, ${s.org.entity_form}, ${s.org.state}, ${s.org.tax_status}). Today: ${new Date().toISOString().slice(0, 10)}.
Background on the governing law (general guidance, not a source you can quote): ${law}

SOURCES:
${block}

QUESTION: ${question}`;
  const { text, costMicro } = await claude({ system: SYSTEM, user, maxTokens: 1400 });
  const parsed = parseJson<{ answer: string; status: AskAnswer['status']; citations: { source_id: string; quote: string }[] }>(text);
  const warnings: string[] = [];
  let answer = parsed?.answer?.trim() || text.trim();
  let status: AskAnswer['status'] = parsed?.status ?? 'partial';
  const claims = (parsed?.citations ?? []).filter((c) => c && c.source_id && c.quote);
  const { ok, rejected } = verifyQuotes(claims, sources.map((x) => ({ id: x.id, text: x.text })));
  if (rejected.length) {
    warnings.push(`${rejected.length} quotation${rejected.length === 1 ? '' : 's'} couldn’t be matched word-for-word to the source and ${rejected.length === 1 ? 'was' : 'were'} removed. Check the cited sections before relying on this answer.`);
    if (status === 'supported') status = 'partial';
  }
  if (status === 'supported' && !ok.length) { status = 'partial'; warnings.push('No verified quotation supports this answer.'); }
  const byId = new Map(sources.map((x) => [x.id, x]));
  const citations: Citation[] = ok.map((c) => ({ ...c, label: byId.get(c.source_id)?.label, kind: byId.get(c.source_id)?.kind, href: byId.get(c.source_id)?.href }));
  answer = answer.replace(/\[S\d+\]/g, '').replace(/\*\*/g, '');

  await getSupabaseAdmin().from('br_ask_log').insert({ org_id: s.org.id, person_id: s.person.id || null, channel, question, answer: { answer, status, citations, warnings }, cost_micro: costMicro });
  return { answer, status, citations, warnings, costMicro };
}

import 'server-only';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { claude, parseJson } from './ai';
import { allSections, searchDecisions, searchMinutes, searchSections, bestExcerpt } from './knowledge';
import { verifyQuotes } from './quotes';
import type { Session } from './access';
import { lawNotes } from './law';
import { CAT } from './usfrc';
import { capitalSnapshot } from './brief';
import { isOverdue, remainingLife, requiredContribution } from './reserve';
import { votingDirectors, todayISO } from './access';
import { tallyFor } from './motions';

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

type Source = { id: string; kind: 'bylaws' | 'decision' | 'minutes' | 'finance' | 'business'; label: string; text: string; href: string };

const $ = (cents: number | null | undefined) => (cents == null ? 'n/a' : `${cents < 0 ? '-' : ''}$${Math.round(Math.abs(cents) / 100).toLocaleString('en-US')}`);

export const SYSTEM = `You are the governance assistant for a private club's board of directors, inside ClubMode Boardroom.
You answer ONLY from the SOURCES provided: the club's governing documents, its recorded decisions, approved minutes, current board business (agenda, open votes, assignments) and approved financial statements, brief and capital plan. You are not the club's lawyer or accountant.

Rules:
- Every factual claim about what the bylaws say, what was decided, or a number must be backed by a citation: an exact, word-for-word quote copied from one SOURCE (keep each quote short: one sentence or clause). Never paraphrase inside a quote.
- Read related provisions before concluding (exceptions often sit in another section). If two provisions conflict, say so and say which is stricter.
- Past decisions show past practice; they do not override the bylaws. Note a decision's status (rescinded, superseded) when it matters.
- If the sources don't establish the answer, say plainly what you could not establish. Never guess, never say a vote did not happen just because you have no record of it.
- If the question needs legal, tax or accounting judgment, give what the documents say and recommend the secretary, counsel or the club's CPA confirm it.
- For money questions, use the figures in the financial SOURCES and show simple arithmetic when you combine them. Never invent a number or a line item that isn't there; if a figure isn't in the sources, say so.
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
  for (const m of mins) sources.push({ id: `S${sources.length + 1}`, kind: 'minutes', label: `Minutes: ${(m as any).title ?? m.meeting_date}`, text: bestExcerpt(m.body, question, 1500), href: `/boardroom/app/meetings#minutes-${m.id}` });

  const db = getSupabaseAdmin();
  sources.push(...(await businessSources(s, sources.length)));

  if (s.can.finance) {
    const { data: brief } = await db.from('br_briefs').select('id, period_id, insights, metrics, gm_note, br_fin_periods!inner(label, period_start, period_end)').eq('org_id', orgId).eq('status', 'approved').order('created_at', { ascending: false }).limit(1).maybeSingle();
    if (brief) {
      const per = (brief as any).br_fin_periods;
      const ins = (brief.insights as any[]).map((i) => `- ${i.finding} Recommended: ${i.action}`).join('\n');
      const mets = Object.values((brief.metrics as any) ?? {}).filter((m: any) => m.state === 'verified').map((m: any) => `${m.label}: ${m.unit === 'ratio' ? (m.value * 100).toFixed(1) + '%' : m.unit === 'USD' || m.unit === 'USD_per_unit' ? $(m.value) : Math.round(m.value)}`).join('; ');
      sources.push({ id: `S${sources.length + 1}`, kind: 'finance', label: `Treasurer's Brief (${per.label})`, text: `Approved Treasurer's Brief.\n${ins}\nMetrics: ${mets}${brief.gm_note ? `\nManagement note: ${brief.gm_note}` : ''}`, href: '/boardroom/app/financials' });

      // The statements themselves, so line-item questions ("what did we spend on repairs?") have an answer.
      const { data: lines } = await db.from('br_fin_lines').select('account, statement, category, actual_cents, budget_cents, prior_cents').eq('period_id', brief.period_id).order('account');
      const L = (lines ?? []) as any[];
      const kindOf = (l: any) => CAT[l.category ?? '']?.kind ?? (l.statement === 'bs' ? 'bs' : 'other');
      const row = (l: any) => `${l.account}: actual ${$(l.actual_cents)}${l.budget_cents != null ? `; budget ${$(l.budget_cents)}; variance ${$(l.actual_cents - l.budget_cents)}` : ''}${l.prior_cents != null ? `; prior year ${$(l.prior_cents)}` : ''}`;
      const sum = (ks: string[], f: 'actual_cents' | 'budget_cents' | 'prior_cents') => L.filter((l) => ks.includes(kindOf(l))).reduce((a, l) => a + (l[f] ?? 0), 0);
      const group = (title: string, ks: string[]) => { const xs = L.filter((l) => ks.includes(kindOf(l))); return xs.length ? `${title}:\n${xs.map((l) => `- ${row(l)}`).join('\n')}\nTotal ${title.toLowerCase()}: actual ${$(sum(ks, 'actual_cents'))}; budget ${$(sum(ks, 'budget_cents'))}; prior year ${$(sum(ks, 'prior_cents'))}` : ''; };
      const opRes = (f: 'actual_cents' | 'budget_cents' | 'prior_cents') => sum(['op_rev'], f) - sum(['op_exp'], f);
      const pl = [group('Operating revenue', ['op_rev']), group('Operating expenses', ['op_exp']),
        `Operating result (operating revenue minus operating expenses): actual ${$(opRes('actual_cents'))}; budget ${$(opRes('budget_cents'))}; prior year ${$(opRes('prior_cents'))}`,
        group('Capital revenue', ['cap_rev']), group('Investment income', ['inv_rev']), group('Non-operating expenses', ['non_op_exp']), group('Capital spending', ['capex'])].filter(Boolean).join('\n\n');
      sources.push({ id: `S${sources.length + 1}`, kind: 'finance', label: `Income statement, ${per.label}`, text: `Income statement for ${per.label} (${per.period_start} to ${per.period_end}), approved.\n${pl}`, href: '/boardroom/app/financials' });
      const bs = L.filter((l) => l.statement === 'bs');
      if (bs.length) sources.push({ id: `S${sources.length + 1}`, kind: 'finance', label: `Balance sheet, ${per.period_end}`, text: `Balance sheet at ${per.period_end}:\n${bs.map((l) => `- ${l.account}: ${$(l.actual_cents)}`).join('\n')}`, href: '/boardroom/app/financials' });
    }

    const cap = await capitalSnapshot(orgId);
    if (cap.settings) {
      const st = cap.settings;
      const comps = [...cap.components].sort((a, b) => remainingLife(a, cap.year) - remainingLife(b, cap.year)).map((c: any) => `- ${c.name} (${c.category}): installed ${c.install_year}, useful life ${c.useful_life} years, ${isOverdue(c, cap.year) ? 'PAST its useful life' : `${remainingLife(c, cap.year)} years left`}, condition ${c.condition}, replacement cost ${$(c.cost_cents)}`).join('\n');
      const spend = cap.rows.filter((r) => r.spend > 0).slice(0, 8).map((r) => `${r.year}: ${$(r.spend)} (${r.items.join(', ')}), year-end reserve ${$(r.end)}`).join('\n');
      const need = requiredContribution(cap.components as any, st, cap.year);
      sources.push({ id: `S${sources.length + 1}`, kind: 'finance', label: 'Capital plan and reserves', text: `Capital reserve: reserve cash ${$(st.reserve_cents)}; already committed ${$(st.committed_cents)}; available after commitments ${$(st.reserve_cents - st.committed_cents)}; board reserve floor ${$(st.floor_cents)}; annual capital contribution ${$(st.annual_contribution_cents)}; membership units ${st.member_units}; construction inflation ${st.inflation_pct}%; interest ${st.interest_pct}%.
Percent funded: ${cap.percentFunded != null ? Math.round(cap.percentFunded * 100) + '%' : 'n/a'}. Deferred maintenance (components past their useful life): ${$(cap.deferred)}. First year the reserve falls below the floor: ${cap.firstShort ?? 'not within 30 years'}. Annual contribution needed to stay above the floor for 30 years: ${$(need)}.
Components:
${comps}
Projected replacements (inflated):
${spend}`, href: '/boardroom/app/capital' });
    }
  }
  return sources;
}

/** Current business: the next meeting's agenda, open motions (counts only), assignments and straw polls. */
async function businessSources(s: Session, start: number): Promise<Source[]> {
  const db = getSupabaseAdmin();
  const O = s.org.id;
  const out: Source[] = [];
  const id = () => `S${start + out.length + 1}`;
  const [{ data: mt }, { data: motions }, { data: acts }, { data: polls }] = await Promise.all([
    db.from('br_meetings').select('id, title, kind, starts_at, location, br_agenda_items(title, kind, presenter, ord, restricted)').eq('org_id', O).gte('starts_at', new Date(Date.now() - 6 * 3600_000).toISOString()).order('starts_at').limit(1).maybeSingle(),
    db.from('br_motions').select('id, title, body, method, version, status, amount_cents, closes_at, restricted, meeting_id').eq('org_id', O).in('status', ['open', 'draft']),
    db.from('br_action_items').select('title, due_date, status, notes, br_people(name)').eq('org_id', O).neq('status', 'completed').order('due_date'),
    db.from('br_polls').select('id, question, status').eq('org_id', O).eq('status', 'open'),
  ]);
  const today = todayISO();
  if (mt && (mt.kind !== 'executive' || s.can.restricted)) {
    const items = (mt.br_agenda_items as any[]).filter((a) => !a.restricted || s.can.restricted).sort((a, b) => a.ord - b.ord);
    const when = new Date(mt.starts_at).toLocaleString('en-US', { dateStyle: 'full', timeStyle: 'short', timeZone: 'America/Los_Angeles' });
    out.push({ id: id(), kind: 'business', label: `Next meeting: ${mt.title}`, text: `${mt.title}, ${when}, ${mt.location ?? ''}. Agenda:\n${items.map((a, i) => `${i + 1}. ${a.title} (${a.kind}${a.presenter ? `, ${a.presenter}` : ''})`).join('\n')}`, href: `/boardroom/app/meetings#m-${mt.id}` });
  }
  const voters = await votingDirectors(O);
  const ms = (motions ?? []).filter((m) => !m.restricted || s.can.restricted);
  if (ms.length) {
    const lines = await Promise.all(ms.map(async (m) => {
      if (m.status === 'draft') return `- DRAFT (not yet open for voting): ${m.title}. Text: ${m.body}${m.amount_cents ? ` Amount: ${$(m.amount_cents)}.` : ''}`;
      const t = await tallyFor(m.id, m.version, m.method);
      return `- OPEN for voting (${m.method.replace(/_/g, ' ')}${m.meeting_id ? ', decided at its meeting' : ''}): ${m.title}. Text: ${m.body}${m.amount_cents ? ` Amount: ${$(m.amount_cents)}.` : ''} ${t.voted.size} of ${voters.length} directors have responded so far. Voting closes ${m.closes_at ? new Date(m.closes_at).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Los_Angeles' }) : 'when the chair closes it'}.`;
    }));
    out.push({ id: id(), kind: 'business', label: 'Motions in progress', text: `Motions not yet decided (individual votes are confidential and not listed):\n${lines.join('\n')}`, href: '/boardroom/app/motions' });
  }
  if (acts?.length) out.push({ id: id(), kind: 'business', label: 'Open assignments', text: `Open assignments as of ${today}:\n${(acts as any[]).map((a) => `- ${a.title}: owner ${a.br_people?.name ?? 'unassigned'}, due ${a.due_date ?? 'no date'}, status ${a.status}${a.due_date && a.due_date < today ? ' (OVERDUE)' : ''}${a.notes ? `. Notes: ${a.notes}` : ''}`).join('\n')}`, href: '/boardroom/app/actions' });
  if (polls?.length) out.push({ id: id(), kind: 'business', label: 'Open temperature checks', text: `Open non-binding temperature checks (anonymous): ${polls.map((p) => p.question).join(' | ')}`, href: '/boardroom/app' });
  return out;
}

export async function askTheClub(s: Session, question: string, channel: 'portal' | 'mcp' = 'portal'): Promise<AskAnswer> {
  const sources = await gatherSources(s, question);
  if (!sources.length) {
    return { answer: 'There are no governing documents or decisions loaded for this board yet, so there’s nothing to answer from. The secretary can add the bylaws under Governance.', status: 'not_found', citations: [], warnings: [], costMicro: 0 };
  }
  // The governing documents come first and never change between questions, so they're sent as a
  // cached prefix: repeat questions pay a fraction of the input cost.
  const fmt = (xs: Source[]) => xs.map((x) => `[${x.id}] ${x.label}\n${x.text}`).join('\n\n---\n\n');
  const docs = sources.filter((x) => x.kind === 'bylaws');
  const rest = sources.filter((x) => x.kind !== 'bylaws');
  const law = lawNotes(s.org);
  const prefix = `Club: ${s.org.name} (${s.org.legal_name ?? ''}, ${s.org.entity_form}, ${s.org.state}, ${s.org.tax_status}).
Background on the governing law (general guidance, not a source you can quote): ${law}

SOURCES (governing documents):
${fmt(docs)}`;
  const user = `MORE SOURCES (decisions, minutes, current business, financials):
${fmt(rest) || '(none)'}

Today: ${todayISO()}.
QUESTION: ${question}`;
  const { text, costMicro } = await claude({ system: SYSTEM, cachedPrefix: prefix, user, maxTokens: 1400 });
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

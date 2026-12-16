import 'server-only';
import { historicalNote } from './provenance';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { claude } from './ai';
import { builtInAiBlockedMessage } from './aiPolicy';
import { allSections, rosterNames, searchMinutes, searchReference, searchSections } from './knowledge';
import { REFERENCE_KINDS } from './reference';
import { verifyQuotes } from './quotes';
import { VERBATIM_PROMPT_RULE, requestedQuote, unavailableSource } from './verbatim';
import type { Session } from './access';
import { lawNotes } from './law';
import { CAT } from './usfrc';
import { capitalSnapshot } from './brief';
import { isOverdue, remainingLife, planText } from './reserve';
import { optionVerdicts, reserveTimingText } from './reserveTiming';
import { votingDirectors, todayISO } from './access';
import { orgRules, preflightFor, readinessFor, tallyFor } from './motions';
import { borrowingScenarios } from './borrowing';
import { authorityText } from './preflight';
import { visibleToVisitor } from './demo/visible';
import { motionStateText } from './voting';
import { assignmentsForVisitor } from './demo/visitor';
import { statutesFor, statutesCovered, statutoryFlags, type Statute } from './statutes';
import { currentInsights, dedupeAgainst, packetText, parseAskReply, readableFallback, type PacketMotion } from './askContext';
import { computeMetrics, type Line } from './finance';
import { ROLE_LABEL } from './access';
import {
  aiSafeText, VOTES_PROMPT_RULE, dropVotesNote, votesNoteMaterial, aiViewer, asksAboutRestricted, attachmentForAi, bestExcerpt, channelOpen, fmtDay, plainSectionLabel, plainTally, retrieveForAi, scrubInternal,
  RESTRICTED_NOTICE, RESTRICTED_REPLY, type AiChannel, type AiViewer, type DecisionRow, type Retrieved,
} from './boundary';

/**
 * Ask the Club: one question, answered from the club's own bylaws, decisions, minutes and
 * (for people allowed to see them) approved financials. Every quotation is checked against
 * its source before the answer is shown; a quote that isn't verbatim is dropped and flagged.
 *
 * The AI boundary (boundary.ts) is applied before anything is retrieved: executive-session
 * records, draft minutes, unapproved financials and individual votes never reach the model,
 * even for a president who can read them on the website.
 */

export type Citation = { source_id: string; quote: string; label?: string; kind?: string; href?: string };
export type AskAnswer = {
  /** The whole answer as plain text (kept for history and older screens). */
  answer: string;
  headline?: string;
  why?: string;
  next_step?: string;
  /** Only when the person asked for more, or for a particular length. */
  detail?: string;
  /** When two provisions disagree: both, in plain words. */
  conflict?: string;
  /** false when the exact words are verified but which rule applies isn't settled. */
  rule_resolved?: boolean;
  status: 'supported' | 'partial' | 'not_found' | 'review_required' | 'restricted';
  citations: Citation[];
  warnings: string[];
  costMicro: number;
};

export type Source = { id: string; kind: 'bylaws' | 'statute' | 'decision' | 'minutes' | 'finance' | 'business' | 'packet' | 'reference'; label: string; text: string; href: string };

const $ = (cents: number | null | undefined) => (cents == null ? 'n/a' : `${cents < 0 ? '-' : ''}$${Math.round(Math.abs(cents) / 100).toLocaleString('en-US')}`);

export const SYSTEM = `You are the governance assistant for a private club's board of directors, inside ClubMode Boardroom.
You answer ONLY from the SOURCES provided: the club's governing documents, maintained summaries of the state statutes that apply to the club (STATE LAW), its recorded decisions, approved minutes, current board business (agenda, open votes, assignments), the board packet (papers attached, what is still missing and who owes it) and approved financial statements, brief and capital plan. You are not the club's lawyer or accountant.

Rules:
- STATE LAW outranks the bylaws and past decisions. When the question is whether the board (or anyone) may do something, check the STATE LAW sources FIRST, before the bylaws' vote thresholds: if a statute takes the action outside the board's power, lead with that (for example "No. California Corporations Code §7150(a)(4) ..."), then mention the bylaws only as far as they still matter. Cite a statute by name, "California Corporations Code §7150", never as the club's bylaws. A quote from a STATE LAW source must be copied from its summary text.
- If the question turns on whether state law allows something and no STATE LAW source covers it, say plainly that the club's own documents can't establish whether state law permits it, and recommend counsel.
- Board packet sources list the papers actually in the packet (bids with amounts, recommendations, funding plans) and what is still missing, with owners. Use them to say exactly what is in the packet and what someone still has to bring. When the person asking is an owner named there, speak to them directly ("your written recommendation"). A packet's "Who decides" line is Boardroom's authority check for that motion (state law tested before the bylaws' thresholds): follow it and never contradict it. A "Deadline problem" line means the decision can't be completed in time as drafted: say so, with the fallback it names.
- A "Borrowing check" source is Boardroom's test of the bylaws' borrowing exception (for example an operating line of credit for ordinary expenses under a cap), the same test the motion screen shows: follow it and never contradict it. When it says a fact is still unknown, say what the answer turns on instead of assuming the fact.
- Name every vote threshold with its full denominator, exactly as the source states it: "a majority of the votes cast by the Regular Members", "two-thirds of the directors in office", "a majority of the directors present". Never shorten to "a majority of the members", "a majority of the board" or "two-thirds of the board".
- Say each fact once. When provisions conflict, explain the conflict (both provisions and their thresholds) ONLY in "conflict"; "why" may say the documents disagree but must not restate the competing thresholds; "detail" must not repeat "why" or "conflict".
- Every factual claim about what the bylaws say, what was decided, or a number must be backed by a citation: an exact, word-for-word quote copied from one SOURCE (keep each quote short: one sentence or clause). Never paraphrase inside a quote.
- ${VERBATIM_PROMPT_RULE}
- Read related provisions before concluding (exceptions often sit in another section). If two provisions conflict, say both in plain words in "conflict", set "rule_resolved" to false and recommend the secretary or counsel confirm which applies. Quoting the words exactly is not the same as knowing which rule governs.
- Past decisions show past practice; they do not override the bylaws. Note a decision's status (rescinded, superseded) when it matters.
- If the sources don't establish the answer, say plainly what you could not establish. Never guess, never say a vote did not happen just because you have no record of it.
- Executive-session and other confidential board records are deliberately not in your sources. If the question is about one, say it is restricted to the board's own records and can't be discussed here. Never guess at it.
- ${VOTES_PROMPT_RULE} A bracketed note in a source saying individual voting choices are not available marks where they were taken out: never guess who voted which way.
- If the question needs legal, tax or accounting judgment, give what the documents say and recommend the secretary, counsel or the club's CPA confirm it.
- For money questions, use the figures in the financial SOURCES and show simple arithmetic when you combine them. Never invent a number or a line item that isn't there; if a figure isn't in the sources, say so.
- A reserve study source is the outside report the club uploaded (from its reserve specialist or engineer). It is not the board's capital plan and the board has not necessarily adopted it: say "the reserve study says", and keep its figures apart from the capital plan's.
- Reserve timing: the capital plan has a year-end table AND a month-by-month forecast for the next 24 months (when each project is paid, the contribution assumption, the lowest point in each month). For a question about a particular month, a payment date or a floor that applies "at all times", use the month-by-month forecast. Keep "if paid today" and "paid on its scheduled date" apart: give both figures and say which date the motion actually uses.
- Where a motion stands: use its "State:" line's words and never call a motion "open for voting" when the State line says directors can indicate preferences (advance indications are not votes). A motion that isn't decided has approved nothing: when asked whether something was approved, awarded or decided, say plainly that it hasn't, then where it stands (for example: "No contract has been awarded. Directors can indicate their preferences now. The board will vote on December 15.").
- Never write source ids (S1, S12, S59(b)), JSON or internal labels in your text. Refer to a source by its plain name ("the bylaws on quorum", "the May 14, 2025 minutes"). Write vote counts as "7 in favor, 2 opposed".

Format (directors read this in a meeting; short wins):
- "headline": one line. Start with Yes, No or It depends when the question allows, then the key fact. Under 25 words.
- "why": one or two plain sentences.
- "next_step": one short sentence: who should do what next. Empty if there's nothing to do.
- "detail": an empty string in almost every answer. Fill it ONLY if the person asked for more detail, an explanation, a list, or a particular length. Side points belong in "why" or nowhere. Then put it here, sized to what they asked for. If they asked for something shorter (one sentence, yes or no), keep headline and why to that size and leave detail empty.
- No markdown, no bold, no bullets in headline or why.

Reply with JSON only:
{"headline": "...", "why": "...", "next_step": "...", "detail": "", "conflict": "", "rule_resolved": true, "status": "supported|partial|not_found|review_required", "citations": [{"source_id": "S1", "quote": "exact words"}]}`;

// A decision with no motion, minutes or source excerpt attached says so in its label and text, so the answer can't present it as documented.
const decisionLabel = (d: DecisionRow) => `Decision of ${fmtDay(d.decided_on)}: ${d.title}${historicalNote(d) ? ` (${historicalNote(d)})` : ''}`;
const decisionText = (d: DecisionRow) => {
  const vote = plainTally(d.tally);
  return `Decision (${fmtDay(d.decided_on)}, status: ${d.status}${historicalNote(d) ? `; ${historicalNote(d)}: no motion, minutes or source excerpt is on file for it` : ''}): ${d.title}. Resolution: ${d.resolution}${d.rationale ? ` Rationale: ${d.rationale}` : ''}${vote ? ` Vote: ${vote}.` : ''}${d.amount_cents ? ` Amount: $${(d.amount_cents / 100).toLocaleString('en-US')}` : ''}`;
};

/**
 * Everything an AI may see for this question, for this person, on this channel. Restricted rows are
 * excluded in the queries themselves; retrieveForAi then applies the same rules again in one place.
 */
export async function gatherSources(s: Session, question: string, opts: { channel?: AiChannel; maxSections?: number; wholeDocs?: boolean } = {}): Promise<{ sources: Source[]; got: Retrieved }> {
  const v = aiViewer(s, opts.channel ?? 'native');
  const blocked: Retrieved = { blocked: true, notice: false, decisions: [], minutes: [], agenda: [], motions: [], finance: false };
  if (!channelOpen(v) || asksAboutRestricted(question)) return { sources: [], got: blocked };
  const orgId = s.org.id;
  const db = getSupabaseAdmin();

  const [{ data: decRows }, { data: restrictedRows }, mins, { data: mt }, { data: motionRows }, people] = await Promise.all([
    db.from('br_decisions').select('id, org_id, title, resolution, rationale, decided_on, status, review_status, restricted, ai_excluded, tally, amount_cents, tags, superseded_by, motion_id, minutes_id, source_excerpt')
      .eq('org_id', orgId).eq('review_status', 'approved').eq('restricted', false).eq('ai_excluded', false).order('decided_on', { ascending: false }).limit(300),
    // Only for someone who may read restricted records themselves: lets the answer say "some records are restricted"
    // without the AI ever seeing them. Titles never leave this function.
    s.can.restricted
      ? db.from('br_decisions').select('id, org_id, title, resolution, decided_on, status, restricted, tags').eq('org_id', orgId).eq('review_status', 'approved').eq('restricted', true).limit(200)
      : Promise.resolve({ data: [] as any[] }),
    searchMinutes(orgId, question, { limit: 8 }),
    db.from('br_meetings').select('id, org_id, title, kind, starts_at, location, br_agenda_items(title, kind, presenter, ord, restricted, ai_excluded)').eq('org_id', orgId).neq('kind', 'executive').gte('starts_at', new Date(Date.now() - 6 * 3600_000).toISOString()).order('starts_at').limit(1).maybeSingle(),
    db.from('br_motions').select('id, org_id, title, body, method, version, status, amount_cents, closes_at, restricted, ai_excluded, meeting_id, category, params').eq('org_id', orgId).eq('restricted', false).eq('ai_excluded', false).in('status', ['open', 'draft']),
    rosterNames(orgId).catch(() => [] as string[]),
  ]);
  const got = retrieveForAi({
    decisions: [...((decRows ?? []) as DecisionRow[]), ...((restrictedRows ?? []) as DecisionRow[])],
    minutes: mins.map((m) => ({ ...m, org_id: orgId, status: 'approved' })),
    meeting: mt ? { ...mt, agenda: (mt as any).br_agenda_items ?? [] } : null,
    motions: (motionRows ?? []) as any[],
    people,
  }, v, question);

  const sources: Source[] = [];
  const next = () => `S${sources.length + 1}`;
  // Small enough to give the whole governing text, so exceptions in other sections aren't missed.
  const all = await allSections(orgId);
  const totalChars = all.reduce((a, x) => a + x.body.length, 0);
  const secs = opts.wholeDocs !== false && totalChars < 90_000 ? all : await searchSections(orgId, question, undefined, opts.maxSections ?? 14);
  for (const x of secs) sources.push({ id: next(), kind: 'bylaws', label: plainSectionLabel(x.document, x.ref), text: x.body, href: `/boardroom/app/governance?s=${x.id}` });

  for (const d of got.decisions) sources.push({ id: next(), kind: 'decision', label: decisionLabel(d), text: decisionText(d), href: `/boardroom/app/decisions#${d.id}` });
  for (const m of got.minutes) sources.push({ id: next(), kind: 'minutes', label: `Approved minutes: ${m.title ?? fmtDay(m.meeting_date)}`, text: bestExcerpt(m.body, question, 1500), href: `/boardroom/app/meetings#minutes-${m.id}` });

  // State law that applies to this club and this question (summaries; see statutes.ts).
  for (const st of statutesFor(question, s.org)) sources.push(statuteSource(st, next()));

  // Borrowing: the same exception test the motion screen runs (borrowing.ts), on each scenario in the question.
  const borrowRule = (await orgRules(orgId).catch(() => [])).find((r) => r.key === 'borrowing');
  const scenarios = borrowingScenarios(question, borrowRule);
  if (scenarios.length) {
    sources.push({ id: next(), kind: 'business', label: 'Borrowing check', href: '/boardroom/app/governance',
      text: `Boardroom's borrowing check, the same test the motion screen uses, from the bylaws' borrowing rule${borrowRule?.section_ref ? ` (${plainSectionLabel('Bylaws', borrowRule.section_ref)})` : ''}.\n${scenarios.map((x) => `Scenario: "${x.scenario}". ${x.check.message}`).join('\n')}` });
  }

  sources.push(...(await businessSources(s, got, mt as any, sources.length)));
  sources.push(...(await packetSources(s, v, got, sources.length, question)));

  if (got.finance) {
    const { data: brief } = await db.from('br_briefs').select('id, period_id, insights, metrics, gm_note, br_fin_periods!inner(label, period_start, period_end, status)').eq('org_id', orgId).eq('status', 'approved').order('created_at', { ascending: false }).limit(1).maybeSingle();
    if (brief) {
      const per = (brief as any).br_fin_periods;
      // Read the lines and their CURRENT mapping at question time: the brief's stored figures were
      // computed when it was built, and a later remapping (an account moved between departments)
      // would make them wrong. Every department figure below is recomputed from today's mapping.
      const { data: lines } = await db.from('br_fin_lines').select('account, statement, category, mapping_approved, actual_cents, budget_cents, prior_cents').eq('period_id', brief.period_id).order('account');
      const all = ((lines ?? []) as any[]).map((l) => ({ ...l, actual_cents: Number(l.actual_cents), budget_cents: l.budget_cents == null ? null : Number(l.budget_cents), prior_cents: l.prior_cents == null ? null : Number(l.prior_cents) }));
      const pending = all.filter((l) => l.category && l.mapping_approved === false);
      const L = all.map((l) => (l.mapping_approved === false ? { ...l, category: null } : l));
      const days = Math.max(1, Math.round((new Date(per.period_end).getTime() - new Date(per.period_start).getTime()) / 86_400_000) + 1);
      const live = computeMetrics(L as Line[], { periodDays: days, memberUnits: null }).metrics;
      const liveById = new Map(live.map((m) => [m.id, m]));
      const { keep, dropped } = currentInsights((brief.insights as any[]) ?? [], live);
      const fmtMetric = (m: any) => `${m.label}: ${m.unit === 'ratio' ? (m.value * 100).toFixed(1) + '%' : m.unit === 'USD' || m.unit === 'USD_per_unit' ? $(m.value) : Math.round(m.value)}`;
      // Live figures for everything computeMetrics knows; stored ones only for capital metrics it doesn't compute.
      const stored = Object.values((brief.metrics as any) ?? {}).filter((m: any) => m.state === 'verified' && !liveById.has(m.id));
      const mets = [...live.filter((m) => m.state === 'verified'), ...stored].map(fmtMetric).join('; ');
      const ins = keep.map((i) => `- ${i.finding}${i.action ? ` Recommended: ${i.action}` : ''}`).join('\n');
      const depts = ['racquets_net', 'aquatics_net', 'fnb_net'].map((k) => liveById.get(k)).filter((m) => m && m.state === 'verified').map((m) => `${m!.label.replace(/ \(revenue − direct expense\)/, '')}: ${$(m!.value)}`).join('; ');
      const notes = [
        dropped.length ? `${dropped.length} finding${dropped.length === 1 ? '' : 's'} in the brief no longer match the current account mapping and ${dropped.length === 1 ? 'is' : 'are'} left out; the figures below are recomputed from the current mapping.` : '',
        pending.length ? `Mapping not yet approved by the treasurer (left out of the totals and department results): ${pending.map((l) => l.account).join(', ')}.` : '',
      ].filter(Boolean).join('\n');
      sources.push({ id: `S${sources.length + 1}`, kind: 'finance', label: `Treasurer's Brief (${per.label})`, text: `Approved Treasurer's Brief, figures recomputed from the current approved account mapping.\n${ins}${depts ? `\nDepartment results (direct revenue minus direct department expense; payroll and shared overhead are not allocated): ${depts}` : ''}\nMetrics: ${mets}${brief.gm_note ? `\nManagement note: ${brief.gm_note}` : ''}${notes ? `\n${notes}` : ''}`, href: '/boardroom/app/financials' });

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
      const comps = [...cap.components].sort((a, b) => remainingLife(a, cap.year) - remainingLife(b, cap.year)).map((c: any) => `- ${c.name} (${c.category}): installed ${c.install_year}, useful life ${c.useful_life} years, ${isOverdue(c, cap.year) ? (c.remaining_life_override != null ? 'due now per inspection' : 'past its rated useful life by the calendar (not an inspection)') : `${remainingLife(c, cap.year)} years left`}, condition ${c.condition}, replacement cost ${$(c.cost_cents)}`).join('\n');
      const spend = cap.rows.filter((r) => r.spend > 0).slice(0, 8).map((r) => `${r.year}: ${$(r.spend)} (${r.items.join(', ')}), year-end reserve ${$(r.end)}`).join('\n');
      sources.push({ id: `S${sources.length + 1}`, kind: 'finance', label: 'Capital plan and reserves', text: `Capital reserve: reserve cash ${$(st.reserve_cents)}; already committed ${$(st.committed_cents)}; available after commitments ${$(st.reserve_cents - st.committed_cents)}; board reserve floor ${$(st.floor_cents)}; annual capital contribution ${$(st.annual_contribution_cents)}; membership units ${st.member_units}; construction inflation ${st.inflation_pct}%; interest ${st.interest_pct}%.
Percent funded: ${cap.percentFunded != null ? Math.round(cap.percentFunded * 100) + '%' : 'n/a'}. Components past their rated useful life (elapsed life, not inspections): ${$(cap.deferred)}. First year the reserve falls below the floor: ${cap.firstShort ?? 'not within 30 years'}.
Reserve plan (same projection as the Capital & Reserves page; every option below was verified by rerunning it):
${cap.plan ? planText(cap.plan, optionVerdicts(cap.plan, st, cap.components as any)) : ''}
Components:
${comps}
Projected replacements (inflated):
${spend}`, href: '/boardroom/app/capital' });
      // The month-by-month forecast (question 4 on the same page), and each spending motion paid today vs on its date.
      const timing = reserveTimingText(cap, got.motions as any[]);
      if (timing) sources.push({ id: `S${sources.length + 1}`, kind: 'finance', label: 'Reserve forecast, month by month (next 24 months)', text: timing, href: '/boardroom/app/capital' });
    }
    // The uploaded reserve study: only the passages that match the question, for people allowed to see financials.
    for (const p of await searchReference(orgId, question, 4).catch(() => [])) {
      const what = REFERENCE_KINDS[p.kind as keyof typeof REFERENCE_KINDS] ?? 'Reference document';
      sources.push({ id: `S${sources.length + 1}`, kind: 'reference', label: `${what} (${p.title}), ${p.ref.toLowerCase()}`, text: `${what} (uploaded report, not the board's capital plan): ${p.body}`, href: '/boardroom/app/setup/documents#box-reserve' });
    }
  }
  // The AI-safe view: no named voting choices in anything but the governing documents and statute
  // summaries (minutes and decisions were already made safe in retrieveForAi; this catches packet papers,
  // readiness excerpts, motion text and assignment notes). Quotes are verified against this text.
  for (const x of sources) if (x.kind !== 'bylaws' && x.kind !== 'statute') { x.text = aiSafeText(x.text, people); x.label = aiSafeText(x.label, people); }
  return { sources, got };
}

/** A state-law rule as a source: cited by statute, never as the club's bylaws. */
function statuteSource(st: Statute, id: string): Source {
  return { id, kind: 'statute', label: `${st.citation} (summary)`, text: `STATE LAW (maintained summary; applies to this club's state and entity form). ${st.title}.\n${st.summary}`, href: st.url };
}

/**
 * The board packet as an AI may see it: for each undecided, non-restricted motion, the papers attached
 * (kind, title, amount, short summary), where it sits on the agenda, and the readiness check with
 * owners (the same readiness the motion page shows). Restricted papers, papers for an executive
 * session, restricted agenda items and restricted motions never appear (boundary.ts attachmentForAi).
 */
async function packetSources(s: Session, v: AiViewer, got: Retrieved, start: number, question = ''): Promise<Source[]> {
  const ms = (got.motions as any[]).filter((m) => m.id);
  if (!ms.length) return [];
  const db = getSupabaseAdmin();
  const O = s.org.id;
  const ids = ms.map((m) => m.id);
  const meetingIds = Array.from(new Set(ms.map((m) => m.meeting_id).filter(Boolean)));
  const [{ data: papers, error }, { data: meetings }] = await Promise.all([
    db.from('br_attachments').select('id, org_id, kind, title, amount_cents, body, restricted, ai_excluded, meeting_id, motion_id, created_at, demo_visitor, meeting:br_meetings(kind), agenda:br_agenda_items(title, restricted, ai_excluded), motion:br_motions(restricted, status, ai_excluded)')
      .eq('org_id', O).eq('restricted', false).eq('ai_excluded', false).in('motion_id', ids).order('created_at'),
    meetingIds.length ? db.from('br_meetings').select('id, title, kind, starts_at').eq('org_id', O).in('id', meetingIds) : Promise.resolve({ data: [] as any[] }),
  ]);
  if (error) return []; // table missing on an older database: nothing confirmed, nothing said
  // Sample board: a visitor's own sample papers are seen by that visitor only.
  const allowed = visibleToVisitor((papers ?? []) as any[], s.demoVisitor).filter((a) => attachmentForAi(a, v));
  const out: Source[] = [];
  for (const m of ms) {
    const mine = allowed.filter((a) => a.motion_id === m.id);
    const mt = ((meetings ?? []) as any[]).find((x) => x.id === m.meeting_id && x.kind !== 'executive') ?? null;
    let readiness: PacketMotion['readiness'] = null;
    // Who decides comes from the same preflight the motion page and packet use, so Ask can't disagree with them.
    const pf = m.method ? await preflightFor(O, { id: m.id, category: m.category, amount_cents: m.amount_cents == null ? null : Number(m.amount_cents), params: m.params, method: m.method, title: m.title, body: m.body }).catch(() => null) : null;
    const authority = pf ? authorityText(pf) : null;
    try { readiness = await readinessFor(O, { id: m.id, title: m.title, body: m.body, category: m.category, amount_cents: m.amount_cents == null ? null : Number(m.amount_cents), params: m.params, status: m.status, method: m.method, meeting_id: m.meeting_id, restricted: m.restricted }, { preflight: pf, forAi: true }); } catch { readiness = null; }
    const open = readiness?.items.some((i) => i.state !== 'info') ?? false;
    if (!mine.length && !open) continue;
    const agendaTitle = mine.find((a) => a.agenda?.title)?.agenda.title ?? null;
    const state = motionStateText(m, mt ?? (m.meeting_id ? ((meetings ?? []) as any[]).find((x) => x.id === m.meeting_id) ?? null : null));
    const text = packetText({ title: m.title, status: m.status, method: m.method, amount_cents: m.amount_cents, meeting: mt, agendaTitle, papers: mine, readiness, authority, state }, { finance: got.finance, question });
    out.push({ id: `S${start + out.length + 1}`, kind: 'packet', label: `Board packet: ${m.title}`, text, href: mt ? `/boardroom/app/meetings/${mt.id}/packet` : `/boardroom/app/motions/${m.id}` });
  }
  return out;
}

/** Current business: the next meeting's agenda, open motions (counts only), assignments and straw polls. */
async function businessSources(s: Session, got: Retrieved, mt: { id: string; title: string; starts_at: string; location: string | null } | null, start: number): Promise<Source[]> {
  const db = getSupabaseAdmin();
  const O = s.org.id;
  const out: Source[] = [];
  const id = () => `S${start + out.length + 1}`;
  const [{ data: acts }, { data: polls }] = await Promise.all([
    db.from('br_action_items').select('title, due_date, status, notes, motion_id, source_key, br_people(name)').eq('org_id', O).neq('status', 'completed').order('due_date'),
    db.from('br_polls').select('id, question, status').eq('org_id', O).eq('status', 'open'),
  ]);
  const today = todayISO();
  if (mt && got.agenda) {
    // Restricted agenda items are left out entirely (not even "there's an executive-session item").
    const items = [...got.agenda].sort((a, b) => a.ord - b.ord);
    const when = new Date(mt.starts_at).toLocaleString('en-US', { dateStyle: 'full', timeStyle: 'short', timeZone: 'America/Los_Angeles' });
    out.push({ id: id(), kind: 'business', label: `Next meeting: ${mt.title}`, text: `${mt.title}, ${when}, ${mt.location ?? ''}. Agenda (open session):\n${items.map((a, i) => `${i + 1}. ${a.title} (${a.kind}${a.presenter ? `, ${a.presenter}` : ''})`).join('\n')}`, href: `/boardroom/app/meetings#m-${mt.id}` });
  }
  const voters = await votingDirectors(O);
  const ms = got.motions as any[];
  if (ms.length) {
    // Review 9: each motion's state in the same words as the packet and the motion page (voting.ts motionStateText).
    // A meeting motion before its meeting is NOT "open for voting": only advance indications are, and they aren't votes.
    const mIds = Array.from(new Set(ms.map((m) => m.meeting_id).filter(Boolean)));
    const { data: mtRows } = mIds.length ? await db.from('br_meetings').select('id, starts_at, status').eq('org_id', O).in('id', mIds) : { data: [] as any[] };
    const meetingOf = (m: any) => ((mtRows ?? []) as any[]).find((x) => x.id === m.meeting_id) ?? null;
    const lines = await Promise.all(ms.map(async (m) => {
      const state = motionStateText(m, meetingOf(m));
      const head = `- ${m.title}. State: ${state} Text: ${m.body}${m.amount_cents ? ` Amount: ${$(m.amount_cents)}.` : ''}`;
      if (m.status === 'draft') return head;
      const t = await tallyFor(m.id, m.version, m.method);
      const meetingMotion = m.method !== 'written_consent' && !!m.meeting_id;
      const responded = meetingMotion
        ? (m.method === 'secret_ballot' ? '' : ` ${t.advance.voted.size} of ${voters.length} directors have given an advance indication so far (not votes; nothing is decided before the meeting).`)
        : ` ${t.voted.size} of ${voters.length} directors have responded so far. Responses close ${m.closes_at ? new Date(m.closes_at).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Los_Angeles' }) : 'when the chair closes them'}.`;
      return `${head}${responded}`;
    }));
    out.push({ id: id(), kind: 'business', label: 'Motions in progress', text: `Motions not yet decided (individual votes are confidential and not listed):\n${lines.join('\n')}`, href: '/boardroom/app/motions' });
  }
  const openActs = (await assignmentsForVisitor(O, s.org.is_demo, s.demoVisitor, (acts ?? []) as any[])).filter((a) => a.status !== 'completed');
  if (openActs.length) out.push({ id: id(), kind: 'business', label: 'Open assignments', text: `Open assignments as of ${today}:\n${(openActs as any[]).map((a) => `- ${a.title}: owner ${a.br_people?.name ?? 'unassigned'}, due ${a.due_date ?? 'no date'}, status ${a.status}${a.due_date && a.due_date < today ? ' (overdue)' : ''}${a.notes ? `. Notes: ${a.notes}` : ''}`).join('\n')}`, href: '/boardroom/app/actions' });
  if (polls?.length) out.push({ id: id(), kind: 'business', label: 'Open temperature checks', text: `Open non-binding temperature checks (anonymous): ${polls.map((p) => p.question).join(' | ')}`, href: '/boardroom/app' });
  return out;
}

/** The fixed reply for anything restricted. No AI call, no title, date or subject. */
function restrictedAnswer(): AskAnswer {
  const { headline, why, next_step } = RESTRICTED_REPLY;
  return { answer: `${headline}\n\n${why}\n\nNext step: ${next_step}`, headline, why, next_step, rule_resolved: true, status: 'restricted', citations: [], warnings: [], costMicro: 0 };
}

export async function askTheClub(s: Session, question: string, channel: 'portal' | 'mcp' = 'portal'): Promise<AskAnswer> {
  // "Records only" clubs send nothing to an AI provider (aiPolicy.ts). Checked before any retrieval.
  const aiOff = builtInAiBlockedMessage(s.org);
  if (aiOff) throw new Error(aiOff);
  const { sources, got } = await gatherSources(s, question, { channel: channel === 'mcp' ? 'connector' : 'native' });
  const log = (a: AskAnswer) => getSupabaseAdmin().from('br_ask_log').insert({ org_id: s.org.id, person_id: s.person.id || null, demo_visitor: s.demoVisitor ?? null, channel, question, answer: { answer: a.answer, headline: a.headline, why: a.why, next_step: a.next_step, detail: a.detail, conflict: a.conflict, rule_resolved: a.rule_resolved, status: a.status, citations: a.citations, warnings: a.warnings }, cost_micro: a.costMicro });
  if (got.blocked) { const a = restrictedAnswer(); await log(a); return a; }
  if (!sources.length) {
    return { answer: 'There are no governing documents or decisions loaded for this board yet, so there’s nothing to answer from. The secretary can add the bylaws under Governance.', headline: 'There’s nothing to answer from yet.', why: 'No governing documents or decisions are loaded for this board.', next_step: 'The secretary can add the bylaws under Governance.', status: 'not_found', citations: [], warnings: [], costMicro: 0 };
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
  const asker = `${s.person.name || 'A board member'}${s.roles.length ? ` (${s.roles.map((r) => ROLE_LABEL[r.role] ?? r.role).join(', ')})` : ''}`;
  const lawCovered = statutesCovered(s.org);
  const user = `MORE SOURCES (state law, decisions, minutes, current business, board packet, financials, reserve study):
${fmt(rest) || '(none)'}
${lawCovered ? '' : `\nNo STATE LAW summaries are maintained for this club's state and entity form (${s.org.state}, ${s.org.entity_form}). If the answer depends on what state law allows, say the club's documents can't establish it and recommend counsel.\n`}
Today: ${todayISO()}.
Asked by: ${asker}.
QUESTION: ${question}`;
  const { text, costMicro } = await claude({ system: SYSTEM, cachedPrefix: prefix, user, maxTokens: 1400 });
  type Parsed = { headline?: string; why?: string; next_step?: string; detail?: string; conflict?: string; rule_resolved?: boolean; answer?: string; status?: AskAnswer['status']; citations?: { source_id: string; quote: string }[] };
  // Tolerant: JSON, JSON with stray quotes, or labeled prose ("Headline: … Why: …"). Never shown raw.
  const parsed = parseAskReply(text) as Parsed | null;
  const warnings: string[] = [];
  const clean = (x?: string) => scrubInternal(x ?? '');
  let headline = clean(parsed?.headline) || clean(parsed?.answer).split('\n')[0] || readableFallback(clean(text));
  const conflict = clean(parsed?.conflict);
  // A conflict is explained once, in "conflict": drop sentences elsewhere that restate it.
  const why0 = clean(parsed?.why);
  const why = (conflict ? dedupeAgainst(why0, [conflict]) : why0) || (conflict ? 'Two provisions of the governing documents disagree on this point (both below).' : '');
  const next_step = clean(parsed?.next_step).replace(/^next step:\s*/i, '');
  const detail = dedupeAgainst(clean(parsed?.detail), [headline, why, conflict]);
  const rule_resolved = parsed?.rule_resolved !== false && !conflict;
  let status: AskAnswer['status'] = parsed?.status && parsed.status !== 'restricted' ? parsed.status : 'partial';
  const claims = (parsed?.citations ?? []).filter((c) => c && c.source_id && c.quote);
  const { ok, rejected } = verifyQuotes(claims, sources.map((x) => ({ id: x.id, text: x.text })));
  if (rejected.length) {
    warnings.push(`${rejected.length} quotation${rejected.length === 1 ? '' : 's'} couldn’t be matched word-for-word to the source and ${rejected.length === 1 ? 'was' : 'were'} removed. Check the cited sections before relying on this answer.`);
    if (status === 'supported') status = 'partial';
  }
  if (status === 'supported' && !ok.length) { status = 'partial'; warnings.push('No verified quotation supports this answer.'); }
  if (!rule_resolved && status === 'supported') status = 'review_required';
  if (got.notice) warnings.push(RESTRICTED_NOTICE);
  // Backstop for the statutory layer: a rule that takes the action away from the board alone is
  // stated even if the model leaned on the bylaws' thresholds instead.
  const said = `${headline} ${why} ${detail} ${conflict}`;
  // The same subject test motion preflight runs (statutoryFlags), so Ask and the motion page give the same
  // answer, in the same words, about who decides. A new class is a bylaw (or articles) change by nature.
  if (statutesFor(question, s.org).some((st) => st.key === 'ca_7150_new_class')) {
    for (const f of statutoryFlags({ category: 'bylaw_amendment', body: question }, s.org)) {
      if (f.decider !== 'members' || /7150/.test(said)) continue;
      warnings.push(`${f.headline ?? 'Member approval required'}. ${f.reason ?? f.message}`);
      if (status === 'supported') status = 'review_required';
    }
  }
  if (!lawCovered && /\b(legal|lawful|allowed|permitted|authority|statute|state law)\b/i.test(question)) {
    warnings.push('ClubMode doesn’t maintain state-law rules for this club’s entity type yet, so this answer comes from the club’s own records. They can’t establish what state law allows; confirm with counsel.');
  }
  const byId = new Map(sources.map((x) => [x.id, x]));
  const cited: Citation[] = ok.map((c) => ({ source_id: c.source_id, quote: c.quote, label: byId.get(c.source_id)?.label, kind: byId.get(c.source_id)?.kind, href: byId.get(c.source_id)?.href }));
  // The quotation the person asked for goes first in the stored answer too (history, copy, connector).
  const asked = requestedQuote(question, cited);
  const citations: Citation[] = asked ? [asked, ...cited.filter((c) => c !== asked)] : cited;
  headline = headline || 'I couldn’t put together an answer.';
  // Asked for the contents of a source Ask can't read (draft minutes): the restriction leads, and any
  // other record is offered separately instead of being quoted in its place.
  const un = unavailableSource(question);
  // "Individual voting choices are unavailable to Ask" only when that restriction changes the answer:
  // the question asks who voted which way (or why), or a quoted passage had individual votes removed.
  const nv = (x: string) => (votesNoteMaterial(question, ok.map((c) => c.quote)) ? x : dropVotesNote(x));
  const shaped = un ? { headline: un.headline, why: un.why, next_step: un.offer, detail: '', status: 'not_found' as const } : { headline: nv(headline) || headline, why: nv(why), next_step, detail: nv(detail), status };
  const answer = [shaped.headline, shaped.why, shaped.detail, !un && conflict ? `Provisions conflict: ${conflict}` : '', shaped.next_step ? `Next step: ${shaped.next_step}` : ''].filter(Boolean).join('\n\n');
  const out: AskAnswer = { answer, ...shaped, conflict: un ? '' : conflict, rule_resolved: un ? true : rule_resolved, citations: un ? [] : citations, warnings, costMicro };
  await log(out);
  return out;
}

/**
 * For a personal AI connector: the records relevant to a question, for the person's own assistant to
 * reason over. No call to Boardroom's AI, so nothing is billed to the club or to ClubMode.
 */
export async function recordsForConnector(s: Session, question: string): Promise<{ blocked: boolean; notice: boolean; records: { kind: string; title: string; text: string; url_path: string }[] }> {
  const { sources, got } = await gatherSources(s, question, { channel: 'connector', wholeDocs: false, maxSections: 8 });
  if (got.blocked) return { blocked: true, notice: false, records: [] };
  const KIND: Record<string, string> = { bylaws: 'governing document', statute: 'state law (maintained summary)', decision: 'decision', minutes: 'approved minutes', finance: 'approved financial summary', business: 'current board business', packet: 'board packet', reference: 'reserve study (uploaded report)' };
  return {
    blocked: false, notice: got.notice,
    records: sources.map((x) => ({ kind: KIND[x.kind] ?? x.kind, title: x.label, text: x.text.length > (x.kind === 'packet' ? 16000 : 3000) ? `${x.text.slice(0, x.kind === 'packet' ? 16000 : 3000)}…` : x.text, url_path: x.href })),
  };
}

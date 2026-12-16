import 'server-only';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { APP_URL } from '@/lib/appUrl';
import { sessionForEmail, todayISO, votingDirectors, ROLE_LABEL, type Session } from './access';
import { motionStateText } from './voting';
import { allSections, getDecision, getSection, rosterNames, searchDecisions, searchMinutes, searchSections, bestExcerpt } from './knowledge';
import { recordsForConnector } from './ask';
import { aiSafeDecision, aiSafeText, aiViewer, decisionForAi, financeForAi, plainTally, redactForAi, RESTRICTED_REPLY, RESTRICTED_NOTICE, VOTES_PROMPT_RULE } from './boundary';
import { orgRules, preflightFor, tallyFor } from './motions';
import { authorityText, CATEGORIES, votesText } from './preflight';
import { capitalSnapshot } from './brief';
import { decisionProvenance } from './provenance';
import { gateTransition } from './gate';
import { DUE_LABEL, dueStatus, fundingScenario, guessQuoteComponent, isOverdue, knownPaymentMonths, planText, projectTiming, projectTimingText, remainingLife, reservePlan, timingSummary, timingSummaryText } from './reserve';
import { optionVerdicts } from './reserveTiming';
import { DATA_NOTES, filingUrl, peerStats, type BenchRow } from './benchmarks';
import { aiPolicy, connectorGate, describePolicy, filterConnectorRecords } from './aiPolicy';
import { recordOperatorAccess } from './operatorLog';

/**
 * ClubMode Boardroom MCP server: read-only access to a club's governance record for the AI
 * assistant each director already uses (Claude, ChatGPT). It never votes, edits or emails.
 *
 * Never exposed here: executive-session material, draft minutes, unapproved financials, and how
 * any individual voted (boundary.ts). The club chooses how much its directors' personal AI may read
 * (Security & Access: AI permissions, aiPolicy.ts): off, or on with per-category switches, enforced in sess() on every call.
 * Every call rebuilds the person's board seat from today's terms, so a director whose term has ended
 * gets nothing even with a token issued while they served. Every result carries { as_of, coverage, warnings, data } so the assistant
 * knows how complete the answer is.
 */

const INSTRUCTIONS = `ClubMode Boardroom gives you this director's club governance record: governing documents (bylaws, policies), the decision log, approved minutes, open votes, assignments, strategic-plan objectives, and (for finance roles) the treasurer-approved Treasurer's Brief, capital plan and peer benchmarks.
Rules for using it:
- Quote governing documents and minutes word for word, and name the section. Never paraphrase a quote or invent a section number.
- The bylaws outrank past decisions. A past decision shows practice, not authority.
- If coverage is "partial", "no_authorized_match" or "review_required", say so plainly and suggest the board secretary (governance) or treasurer (finance) confirm.
- ask_the_club returns the club's relevant records, not a finished answer: you write the answer. Keep it short: a one-line direct answer (Yes, No or It depends, plus the key fact), one or two sentences of why, then a "Next step" line. Give more only if the person asks. Name sources in plain words (for example "Bylaws, Board of Directors, Quorum"), never internal ids or JSON.
- If two provisions conflict, say both once and suggest the secretary or counsel confirm which applies. Quoting the exact words is not the same as knowing which rule governs.
- Records of kind "state law (maintained summary)" summarize statutes that apply to this club (for example California Corporations Code §7150). They outrank the bylaws: check them before the bylaws' vote thresholds, and cite them by statute, never as the bylaws. If none is returned and the question turns on what state law allows, say the club's records can't establish it and recommend counsel.
- Records of kind "board packet" list the papers actually attached for an upcoming decision (bids and amounts) and what is still missing, with owners.
- Records of kind "reserve study (uploaded report)" are passages of the outside reserve study the club uploaded. It is not the board's capital plan and may not have been adopted: say "the reserve study says" and keep its figures apart from the capital plan's.
- State vote thresholds with their full denominator as written ("a majority of the votes cast by the Regular Members"), never "a majority of the members".
- Executive-session records, draft minutes, unapproved financials and individual votes are never available here. If asked about them, say they are restricted to the board's own records and can't be discussed through this connector.
- ${VOTES_PROMPT_RULE.replaceAll('unavailable to Ask', 'unavailable through this connector')}
- This connector is read-only. To vote, propose a motion or change anything, the director uses the Boardroom website (link in each result).
- You are not the club's lawyer or CPA. Flag anything with legal, tax or fiduciary consequences for counsel or the CPA.`;

type Coverage = 'supported' | 'partial' | 'no_authorized_match' | 'review_required';
const env = (data: unknown, coverage: Coverage = 'supported', warnings: string[] = []) => ({ as_of: new Date().toISOString(), coverage, warnings, data });
const ok = (text: string, payload: ReturnType<typeof env>) => ({ content: [{ type: 'text' as const, text: `${text}\n\n${JSON.stringify(payload)}` }], structuredContent: payload as any });
const fail = (msg: string) => ({ content: [{ type: 'text' as const, text: msg }], isError: true });
const RO = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
const club = z.string().max(80).optional().describe('Only if the director sits on more than one board: club name or id');
const link = (p: string) => `${APP_URL}${p}`;

export function buildBoardroomServer(email: string): McpServer {
  const server = new McpServer({ name: 'clubmode-boardroom', version: '1.0.0' }, { instructions: INSTRUCTIONS });
  const sess = async (hint: string | undefined, tool: string) => {
    const s = await sessionForEmail(email, hint);
    if (!s) throw new Error(`${email} isn’t on a club board in ClubMode Boardroom right now (or their term has ended). Ask the board secretary if this is a mistake.`);
    // ClubMode's own access to a real club through the connector is logged (no reason prompt is possible here).
    if (s.operator) await recordOperatorAccess({ orgId: s.org.id, email: s.email, kind: s.operator.kind, path: '/api/boardroom/mcp', action: `connector:${tool}` });
    // The club decides whether personal AI may read its records at all, and which kinds (aiPolicy.ts). Server-side, every call.
    const refused = connectorGate(s.org, tool);
    if (refused) throw new Error(`${refused} ${link('/boardroom/app')}`);
    return s;
  };
  const guard = (f: () => Promise<any>) => f().catch((e: any) => fail(e?.message ?? 'Something went wrong.'));
  const financeOnly = (s: Session) => {
    if (!s.can.finance) throw new Error('Financial information is limited to directors, officers and the GM.');
    if (!financeForAi(aiViewer(s, 'connector'))) throw new Error(`${s.org.name} shares governance records with personal AI, but not financial information. Financials are on the website: ${link('/boardroom/app/financials')}`);
  };

  server.registerTool('get_context', {
    title: 'Who am I on the board', annotations: { title: 'Board context', ...RO },
    description: 'The club, this person\'s roles and terms, the boards they can see, the next meeting, and counts of open votes and assignments. Call this first.',
    inputSchema: { club },
  }, async (a) => guard(async () => {
    const s = await sess(a.club, 'get_context');
    const db = getSupabaseAdmin();
    const [{ data: next }, { count: openVotes }, { count: mine }] = await Promise.all([
      db.from('br_meetings').select('title, starts_at, location').eq('org_id', s.org.id).gte('starts_at', new Date().toISOString()).order('starts_at').limit(1).maybeSingle(),
      db.from('br_motions').select('id', { count: 'exact', head: true }).eq('org_id', s.org.id).eq('status', 'open').eq('restricted', false).eq('ai_excluded', false),
      db.from('br_action_items').select('id', { count: 'exact', head: true }).eq('org_id', s.org.id).eq('owner_id', s.person.id || '00000000-0000-0000-0000-000000000000').neq('status', 'completed'),
    ]);
    const data = {
      club: { name: s.org.name, legal_name: s.org.legal_name, entity: s.org.entity_form, state: s.org.state, tax_status: s.org.tax_status, demo: s.org.is_demo },
      you: { name: s.person.name, roles: s.roles.map((r) => ({ role: ROLE_LABEL[r.role] ?? r.role, voting: r.voting, committee: r.committee, term_end: r.term_end })) },
      other_boards: s.orgs.filter((o) => o.id !== s.org.id).map((o) => o.name),
      next_meeting: next, open_votes: openVotes ?? 0, your_open_assignments: mine ?? 0,
      finance_access: financeForAi(aiViewer(s, 'connector')), connector_access: describePolicy(aiPolicy(s.org)), today: todayISO(), website: link('/boardroom/app'),
    };
    const w = s.org.is_demo ? ['Sample club: a fictional club with sample bylaws and fictional people and records.'] : [];
    return ok(`${s.person.name} · ${data.you.roles.map((r) => r.role).join(', ')} · ${s.org.name}`, env(data, 'supported', w));
  }));

  server.registerTool('ask_the_club', {
    title: 'Ask the Club', annotations: { title: 'Ask the Club', ...RO },
    description: 'Find the club records that answer a governance question: the governing-document sections, past decisions, approved minutes, current board business and (if the club allows it) approved financial summaries. Returns the records with links; you write the answer from them, quoting word for word. Use for "can the board…", "what does it take to…", "have we ever…".',
    inputSchema: { question: z.string().min(3).max(1000), club },
  }, async (a) => guard(async () => {
    const s = await sess(a.club, 'ask_the_club');
    // Retrieval only: no call to Boardroom's own AI, so a director's personal assistant never runs up
    // a bill on the club's or ClubMode's key.
    const r0 = await recordsForConnector(s, a.question);
    // Only the kinds of record this club lets personal assistants read (aiPolicy.ts), filtered here, server-side.
    const { records, withheld } = filterConnectorRecords(s.org, r0.records);
    const r = { ...r0, records };
    await getSupabaseAdmin().from('br_ask_log').insert({ org_id: s.org.id, person_id: s.person.id || null, channel: 'mcp', question: a.question, answer: { retrieved: r.records.length, withheld_by_club_setting: withheld, blocked: r.blocked }, cost_micro: 0 });
    if (r.blocked) return ok(`${RESTRICTED_REPLY.headline} ${RESTRICTED_REPLY.why}`, env(null, 'no_authorized_match', [RESTRICTED_REPLY.next_step]));
    const data = { question: a.question, records: r.records.map((x) => ({ kind: x.kind, title: x.title, text: x.text, url: /^https?:/.test(x.url_path) ? x.url_path : link(x.url_path) })) };
    const warnings = [...(r.notice ? [RESTRICTED_NOTICE] : []), ...(withheld ? [`${withheld} record(s) were left out because ${s.org.name} doesn’t share that kind of record with personal AI assistants. Say the answer may be incomplete and point to the Boardroom website.`] : [])];
    return ok(`${r.records.length} record(s) found. Answer from these only, quote word for word, and keep it short.`, env(data, r.records.length ? (withheld ? 'partial' : 'supported') : 'no_authorized_match', warnings));
  }));

  server.registerTool('search_rules', {
    title: 'Search the bylaws', annotations: { title: 'Search governing documents', ...RO },
    description: 'Search the governing documents in force today (or on a past date) and the club\'s structured decision rules (quorum, thresholds, dues caps…). Returns exact section text.',
    inputSchema: { query: z.string().min(2).max(200), as_of: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe('YYYY-MM-DD: which version of the documents to search'), club },
  }, async (a) => guard(async () => {
    const s = await sess(a.club, 'search_rules');
    const [hits, rules] = await Promise.all([searchSections(s.org.id, a.query, a.as_of ?? todayISO(), 6), orgRules(s.org.id)]);
    const q = a.query.toLowerCase();
    const rel = rules.filter((r) => `${r.key} ${r.label} ${r.quote}`.toLowerCase().split(/\W+/).some((w) => w.length > 3 && q.includes(w)));
    const data = {
      sections: hits.map((h) => ({ id: h.id, document: h.document, version: h.version_label, section: h.ref, text: h.body.length > 3000 ? h.body.slice(0, 3000) + '…' : h.body, url: link(`/boardroom/app/governance?s=${h.id}`) })),
      rules: rel.map((r) => ({ key: r.key, rule: r.label, route: r.route, section: r.section_ref, quote: r.quote, verified: r.status === 'verified', conflicts_with: r.params?.conflicts_with ?? null })),
    };
    const cov: Coverage = hits.length ? 'supported' : 'no_authorized_match';
    const w = rel.some((r) => r.params?.conflicts_with) ? ['Two provisions conflict on this point. The secretary or counsel should confirm which governs.'] : [];
    return ok(`${hits.length} section(s), ${rel.length} rule(s).`, env(data, w.length ? 'review_required' : cov, w));
  }));

  server.registerTool('get_section', {
    title: 'Read a section', annotations: { title: 'Read a bylaw section', ...RO },
    description: 'The full text of one section, by id from search_rules. Use list_sections to browse headings.',
    inputSchema: { id: z.string().uuid(), club },
  }, async (a) => guard(async () => {
    const s = await sess(a.club, 'get_section');
    const x = await getSection(s.org.id, a.id);
    if (!x) return ok('Not found.', env(null, 'no_authorized_match'));
    return ok(`${x.document} — ${x.ref}`, env({ document: x.document, version: x.version_label, effective_from: x.effective_from, section: x.ref, text: x.body }));
  }));

  server.registerTool('list_sections', {
    title: 'Table of contents', annotations: { title: 'Bylaws table of contents', ...RO },
    description: 'Every section heading of the governing documents in force, with ids for get_section.',
    inputSchema: { club },
  }, async (a) => guard(async () => {
    const s = await sess(a.club, 'list_sections');
    const all = await allSections(s.org.id);
    return ok(`${all.length} sections.`, env(all.map((x) => ({ id: x.id, document: x.document, section: x.ref }))));
  }));

  server.registerTool('check_authority', {
    title: 'Who can approve this', annotations: { title: 'Check approval authority', ...RO },
    description: 'Preflight a proposed action: does it need a board vote, a unanimous written consent, a member vote, or is it within management\'s delegated authority? Returns quorum, vote threshold, steps, the bylaw quotes behind it, and anything unresolved.',
    inputSchema: {
      category: z.enum(CATEGORIES.map(([k]) => k) as [string, ...string[]]).describe(CATEGORIES.map(([k, l]) => `${k} = ${l}`).join('; ')),
      amount_dollars: z.number().nonnegative().optional(),
      dues_increase_pct: z.number().optional().describe('For dues_change: the annual percentage increase'),
      method: z.enum(['roll_call', 'counted', 'written_consent', 'secret_ballot']).optional().describe('Default roll_call at a meeting'),
      motion_text: z.string().max(5000).optional().describe('The motion\'s title and wording. Give it: the subject is checked against state law before any vote threshold (for example, a bylaw amendment that creates a new membership class needs the members).'),
      club,
    },
  }, async (a) => guard(async () => {
    const s = await sess(a.club, 'check_authority');
    const pf = await preflightFor(s.org.id, { category: a.category, amount_cents: a.amount_dollars != null ? Math.round(a.amount_dollars * 100) : null, params: { dues_pct: a.dues_increase_pct ?? null }, method: a.method ?? 'roll_call', body: a.motion_text ?? null });
    // The same gate the website applies before any vote: unresolved facts mean the answer isn't settled, whatever it says.
    const g = gateTransition('connector', pf, { restricted: false });
    const cov: Coverage = g.blockers.length ? 'review_required' : pf.status === 'eligible' ? 'supported' : pf.status === 'additional_requirements' ? 'partial' : 'review_required';
    // The same words the motion page and packet use: who votes, quorum, denominator, abstentions, votes needed.
    const head = `Who decides: ${authorityText(pf)}${pf.votes?.length ? `\n${votesText(pf)}` : pf.threshold ? ` ${pf.threshold}` : ''}`;
    // Round 8: "Likely decision maker" (facts await a person's confirmation) is preliminary, not unsettled; "Needs review" is unsettled.
    const lead = !g.blockers.length ? '' : pf.authority?.state === 'likely' ? `PRELIMINARY (${pf.authority.label}). A person must confirm these facts on the motion before relying on it: ${g.blockers.join(' ')}\n` : `NOT SETTLED. Resolve before relying on this: ${g.blockers.join(' ')}\n`;
    return ok(`${lead}${head}`, env({ ...pf, authority_state: pf.authority?.label ?? null, ready_to_rely_on: g.ok, unresolved_facts: g.blockers }, cov, [...g.blockers, ...(pf.unresolved ?? []).filter((x) => !g.blockers.includes(x))]));
  }));

  server.registerTool('search_decisions', {
    title: 'Search past decisions', annotations: { title: 'Search the decision log', ...RO },
    description: 'Search the board\'s decision log (approved entries only), newest first, with status (adopted, defeated, superseded, rescinded…) and the vote count. Executive-session decisions are never included.',
    inputSchema: { query: z.string().max(200).optional(), from: z.string().optional().describe('YYYY-MM-DD'), to: z.string().optional().describe('YYYY-MM-DD'), club },
  }, async (a) => guard(async () => {
    const s = await sess(a.club, 'search_decisions');
    const v = aiViewer(s, 'connector');
    const names = await rosterNames(s.org.id);
    const ds = (await searchDecisions(s.org.id, a.query ?? '', { restricted: false, from: a.from, to: a.to, limit: 20 })).filter((d) => decisionForAi({ ...d, org_id: s.org.id }, v)).map((d) => aiSafeDecision(d, names));
    return ok(`${ds.length} decision(s).`, env(ds.map((d) => ({ id: d.id, date: d.decided_on, title: d.title, resolution: d.resolution, why: d.rationale, status: d.status, provenance: decisionProvenance(d).label, vote: plainTally(d.tally) || null, amount_dollars: d.amount_cents != null ? d.amount_cents / 100 : null, superseded_by: d.superseded_by, url: link(`/boardroom/app/decisions#${d.id}`) })), ds.length ? 'supported' : 'no_authorized_match'));
  }));

  server.registerTool('get_decision', {
    title: 'Read a decision', annotations: { title: 'Read a decision and its history', ...RO },
    description: 'One decision with what it replaced and what replaced it, and the sentence of the minutes it came from.',
    inputSchema: { id: z.string().uuid(), club },
  }, async (a) => guard(async () => {
    const s = await sess(a.club, 'get_decision');
    const d = await getDecision(s.org.id, a.id, false);
    // A restricted decision answers exactly like one that doesn't exist: no title, no date.
    if (!d || !decisionForAi({ ...d.decision, org_id: s.org.id }, aiViewer(s, 'connector'))) return ok('Not found.', env(null, 'no_authorized_match'));
    const { restricted: _r, review_status: _rs, tally, ...decision } = d.decision as any;
    // AI-safe: the minutes excerpt, resolution and rationale lose any named voting choice (boundary.ts aiSafeText).
    const names = await rosterNames(s.org.id);
    const safe = aiSafeDecision(decision, names);
    const titles = (xs: any[]) => xs.map((x) => ({ ...x, title: aiSafeText(x.title, names) }));
    const pv = decisionProvenance(decision);
    return ok(safe.title, env({ decision: { ...safe, vote: plainTally(tally) || null, provenance: pv.label }, later: titles(d.later), earlier: titles(d.earlier) }, 'supported', pv.historical ? [`${pv.label}: no motion, minutes or source excerpt is on file for this decision. Say so if you cite it.`] : []));
  }));

  server.registerTool('search_minutes', {
    title: 'Search minutes', annotations: { title: 'Search approved minutes', ...RO },
    description: 'Search board-approved minutes. Draft minutes are never included.',
    inputSchema: { query: z.string().min(2).max(200), from: z.string().optional(), to: z.string().optional(), club },
  }, async (a) => guard(async () => {
    const s = await sess(a.club, 'search_minutes');
    const [ms, names] = await Promise.all([searchMinutes(s.org.id, a.query, { from: a.from, to: a.to, limit: 6 }), rosterNames(s.org.id)]);
    return ok(`${ms.length} set(s) of minutes.`, env(ms.map((m) => ({ date: m.meeting_date, title: m.title, excerpt: bestExcerpt(aiSafeText(redactForAi(m.body), names), a.query, 1500), url: link(`/boardroom/app/meetings#minutes-${m.id}`) })), ms.length ? 'supported' : 'no_authorized_match'));
  }));

  server.registerTool('get_meeting', {
    title: 'Next meeting & agenda', annotations: { title: 'Next meeting and agenda', ...RO },
    description: 'The next board meeting: time, place, agenda (open session) and the motions on it.',
    inputSchema: { club },
  }, async (a) => guard(async () => {
    const s = await sess(a.club, 'get_meeting');
    const { data: m } = await getSupabaseAdmin().from('br_meetings').select('id, title, kind, starts_at, location, br_agenda_items(title, kind, presenter, body, ord, restricted, ai_excluded), br_motions(title, status, restricted, ai_excluded)').eq('org_id', s.org.id).neq('kind', 'executive').gte('starts_at', new Date(Date.now() - 6 * 3600_000).toISOString()).order('starts_at').limit(1).maybeSingle();
    if (!m) return ok('No meeting scheduled.', env(null, 'no_authorized_match'));
    const names = await rosterNames(s.org.id);
    const data = { title: m.title, starts_at: m.starts_at, location: m.location, agenda: (m.br_agenda_items as any[]).filter((x) => !x.restricted && !x.ai_excluded).sort((x, y) => x.ord - y.ord).map(({ restricted, ai_excluded, ord, ...x }) => ({ ...x, body: x.body ? aiSafeText(x.body, names) : x.body })), motions: (m.br_motions as any[]).filter((x) => !x.restricted && !x.ai_excluded).map(({ restricted, ai_excluded, ...x }) => x), url: link(`/boardroom/app/meetings#m-${m.id}`) };
    const hidden = (m.br_agenda_items as any[]).some((x) => x.restricted);
    return ok(`${m.title}, ${new Date(m.starts_at).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Los_Angeles' })}`, env(data, 'supported', hidden ? ['There is also an executive-session item, which isn’t shared here.'] : []));
  }));

  server.registerTool('list_open_votes', {
    title: 'Open votes', annotations: { title: 'Open votes', ...RO },
    description: 'Motions not yet decided: where each stands (state), the text, how many directors have responded, and the deadline. For a motion decided at a board meeting, responses before the meeting are non-binding advance indications, not votes: the vote is taken at the meeting. Written consents are real votes. Individual votes are never shown. Voting happens on the website.',
    inputSchema: { club },
  }, async (a) => guard(async () => {
    const s = await sess(a.club, 'list_open_votes');
    const { data } = await getSupabaseAdmin().from('br_motions').select('id, title, body, method, version, amount_cents, closes_at, category, meeting_id, params, restricted, status').eq('org_id', s.org.id).eq('status', 'open').eq('restricted', false).eq('ai_excluded', false).order('closes_at');
    const [voters, names] = await Promise.all([votingDirectors(s.org.id), rosterNames(s.org.id)]);
    const mIds = Array.from(new Set((data ?? []).map((m) => m.meeting_id).filter(Boolean)));
    const { data: mts } = mIds.length ? await getSupabaseAdmin().from('br_meetings').select('id, starts_at, status').eq('org_id', s.org.id).in('id', mIds) : { data: [] as any[] };
    const out = await Promise.all((data ?? []).map(async (m) => {
      const t = await tallyFor(m.id, m.version, m.method);
      // Before a meeting motion is recorded, responses are advance indications, never votes.
      const advance = m.method !== 'written_consent' && !!m.meeting_id;
      const mine = t.voted.has(s.person.id);
      // Recomputed now, server-side: anything unresolved is reported, never presented as settled.
      const g = gateTransition('connector', await preflightFor(s.org.id, m), m);
      return { title: m.title, state: motionStateText(m, ((mts ?? []) as any[]).find((x) => x.id === m.meeting_id) ?? null), unresolved_before_decision: g.blockers, motion: aiSafeText(m.body, names), method: m.method, amount_dollars: m.amount_cents != null ? m.amount_cents / 100 : null, closes_at: m.closes_at, directors: voters.length,
        ...(advance ? { decided_at: 'the board meeting (not yet voted)', advance_indications_not_votes: t.voted.size, you_gave_an_advance_indication: mine } : { voted: t.voted.size, you_have_voted: mine }),
        vote_here: link(`/boardroom/app/motions/${m.id}`) };
    }));
    return ok(`${out.length} open vote(s).`, env(out));
  }));

  server.registerTool('list_my_actions', {
    title: 'My assignments', annotations: { title: 'My assignments', ...RO },
    description: 'Open assignments for this director (or the whole board with everyone=true), with due dates and overdue flags.',
    inputSchema: { everyone: z.boolean().optional(), club },
  }, async (a) => guard(async () => {
    const s = await sess(a.club, 'list_my_actions');
    let q = getSupabaseAdmin().from('br_action_items').select('title, due_date, status, notes, br_people(name)').eq('org_id', s.org.id).neq('status', 'completed').order('due_date');
    if (!a.everyone) q = q.eq('owner_id', s.person.id || '00000000-0000-0000-0000-000000000000');
    const [{ data }, names] = await Promise.all([q, rosterNames(s.org.id)]);
    const today = todayISO();
    return ok(`${data?.length ?? 0} open.`, env((data ?? []).map((x: any) => ({ title: x.title, owner: x.br_people?.name ?? null, due: x.due_date, overdue: !!x.due_date && x.due_date < today, status: x.status, notes: x.notes ? aiSafeText(x.notes, names) : x.notes }))));
  }));

  server.registerTool('list_objectives', {
    title: 'Strategic plan objectives', annotations: { title: 'Strategic plan objectives', ...RO },
    description: 'The board\'s strategic-plan objectives: each with its area, owner, committee, status (on_track, at_risk, off_track, done), percent complete, target date, how success is measured and the latest update. Use for "where are we on the plan?", "what\'s behind?", "who owns X?".',
    inputSchema: { status: z.enum(['on_track', 'at_risk', 'off_track', 'done']).optional(), club },
  }, async (a) => guard(async () => {
    const s = await sess(a.club, 'list_objectives');
    let q = getSupabaseAdmin().from('br_objectives').select('title, area, measure, committee, status, pct, target_date, update_note, blocker, updated_at, br_people(name), br_meetings(title, starts_at)').eq('org_id', s.org.id).order('target_date', { nullsFirst: false });
    if (a.status) q = q.eq('status', a.status);
    const { data } = await q;
    const today = todayISO();
    const rows = (data ?? []).map((x: any) => ({ objective: x.title, area: x.area, done_when: x.measure, owner: x.br_people?.name ?? null, committee: x.committee, status: x.status, percent_complete: x.pct, target_date: x.target_date, current_blocker: x.status !== 'done' ? x.blocker ?? null : null, decided_at_meeting: x.br_meetings ? `${x.br_meetings.title}, ${new Date(x.br_meetings.starts_at).toLocaleDateString('en-US', { dateStyle: 'medium', timeZone: 'America/Los_Angeles' })}` : null, past_target: x.status !== 'done' && !!x.target_date && x.target_date < today, latest_update: x.update_note, updated: String(x.updated_at).slice(0, 10) }));
    return ok(`${rows.length} objective(s). Details: ${link('/boardroom/app/objectives')}`, env(rows, rows.length ? 'supported' : 'no_authorized_match', rows.length ? [] : ['This board hasn\'t entered any strategic-plan objectives in Boardroom yet.']));
  }));

  server.registerTool('get_brief', {
    title: 'Treasurer’s Brief', annotations: { title: 'Treasurer’s Brief', ...RO },
    description: 'The latest treasurer-approved Treasurer\'s Brief: the top findings with the question each raises for the board, the key ratios (operating result vs budget, days of cash, payroll ratio, reinvestment, percent funded, deferred maintenance…) and the GM\'s note. Finance roles only.',
    inputSchema: { club },
  }, async (a) => guard(async () => {
    const s = await sess(a.club, 'get_brief'); financeOnly(s);
    const { data: b } = await getSupabaseAdmin().from('br_briefs').select('insights, metrics, gm_note, approved_at, br_fin_periods(label, period_start, period_end)').eq('org_id', s.org.id).eq('status', 'approved').order('created_at', { ascending: false }).limit(1).maybeSingle();
    if (!b) return ok('No approved brief yet.', env(null, 'no_authorized_match'));
    const metrics = Object.values(b.metrics as Record<string, any>).map((m) => ({ id: m.id, label: m.label, value: m.unit === 'USD' || m.unit === 'USD_per_unit' ? (m.value != null ? m.value / 100 : null) : m.value, unit: m.unit === 'USD' ? 'dollars' : m.unit === 'USD_per_unit' ? 'dollars per membership' : m.unit, state: m.state, formula: m.formula, budget: m.budget != null && m.unit === 'USD' ? m.budget / 100 : m.budget ?? undefined }));
    const missing = metrics.filter((m) => m.state !== 'verified').length;
    return ok(`Treasurer’s Brief · ${(b as any).br_fin_periods?.label}`, env({ period: (b as any).br_fin_periods, approved_at: b.approved_at, findings: b.insights, gm_note: b.gm_note, metrics, url: link('/boardroom/app/financials') }, missing ? 'partial' : 'supported', missing ? [`${missing} metric(s) couldn’t be computed from the mapped accounts.`] : []));
  }));

  server.registerTool('get_capital_plan', {
    title: 'Capital plan & reserves', annotations: { title: 'Capital plan and reserves', ...RO },
    description: 'Reserve balance, percent funded, components past their rated life, the year reserves fall below the board\'s floor, the worst year and gap, a year-by-year reconciliation (beginning cash, contributions, interest, spending by project, closing cash), and funding options (contribution, assessment, deferral) each verified by rerunning the same projection. Finance roles only.',
    inputSchema: { club },
  }, async (a) => guard(async () => {
    const s = await sess(a.club, 'get_capital_plan'); financeOnly(s);
    const c = await capitalSnapshot(s.org.id);
    if (!c.settings) return ok('No reserve plan set up.', env(null, 'no_authorized_match'));
    const d = (x: number) => Math.round(x) / 100;
    const due = c.components.filter((x) => remainingLife(x, c.year) <= 5).map((x: any) => ({ component: x.name, area: x.category, past_rated_life: isOverdue(x, c.year), status: DUE_LABEL[dueStatus(x, c.year)], years_left: remainingLife(x, c.year), replacement_cost: d(x.cost_cents), condition: x.condition }));
    const p = c.plan!;
    const verdicts = optionVerdicts(p, c.settings, c.components as any);
    const recon = (rows: typeof c.rows) => rows.map((r) => ({ year: r.year, beginning_cash: d(r.start), assessment: d(r.oneTime), contributions: d(r.contribution), interest: d(r.interest), spending: d(r.spend), projects: r.spends.map((x) => ({ name: x.name, amount: d(x.cents), basis: x.basis })), closing_cash: d(r.end), vs_floor: d(r.end - p.floor) }));
    const data = {
      reserve_cash: d(c.settings.reserve_cents), committed: d(c.settings.committed_cents), annual_contribution: d(c.settings.annual_contribution_cents), floor: d(c.settings.floor_cents),
      percent_funded: c.percentFunded, past_rated_life_cost: d(c.deferred), first_year_below_floor: c.firstShort,
      plan_year: p.planYear, worst_year: p.baseline.check.worstYear, minimum_balance: d(p.baseline.check.minBalance ?? 0), gap_to_floor: d(p.baseline.check.gap), first_year_gap: d(p.firstYearGap),
      next_5_years: { worst_year: p.baseline.fiveYear.worstYear, minimum_balance: d(p.baseline.fiveYear.minBalance ?? 0), spending: d(p.baseline.fiveYear.spend) },
      due_within_5_years: due, reconciliation: recon(c.rows),
      funding_options: p.options.map((o) => ({ option: o.title, summary: o.summary, one_time: d(o.oneTime), one_time_per_membership: o.oneTimePerUnit != null ? d(o.oneTimePerUnit) : null, contribution_first_year: d(o.firstYearContribution), contribution_later_years: d(o.laterContribution), deferred: o.deferred, verified_every_year_at_or_above_floor: o.check.passes, lowest_balance: d(o.check.minBalance ?? 0), lowest_year: o.check.worstYear, result: verdicts[o.id] ?? null })),
      summary: planText(p, verdicts),
      monthly_forecast: (() => {
        // The month-by-month view (next 24 months): payment month of each project, contributions as annual ÷ 12, lowest points, months below the floor.
        const t = timingSummary(c.rows, c.settings!, p.startCash, { paymentMonths: knownPaymentMonths(c.components as any) });
        return { from: t.window.from, to: t.window.to, contribution_per_month: d(t.contribution.monthly), contribution_assumption: 'Annual contribution ÷ 12, arriving evenly; actual billing dates not on file.', payments: t.payments.map((x) => ({ project: x.name, amount: d(x.cents), month: x.label, month_known: x.known })), lowest_during_month: t.lowestLow && { month: t.lowestLow.label, balance: d(t.lowestLow.cents), vs_floor: d(t.lowestLow.cents - p.floor) }, lowest_month_end: t.lowestEnd && { month: t.lowestEnd.label, balance: d(t.lowestEnd.cents) }, months_below_floor: t.belowMonths, summary: timingSummaryText(t) };
      })(),
      assumptions: { inflation_pct: c.settings.inflation_pct, interest_pct: c.settings.interest_pct, membership_units: c.settings.member_units, timing: p.assumptions },
      url: link('/boardroom/app/capital'),
    };
    return ok(`Percent funded ${c.percentFunded != null ? Math.round(c.percentFunded * 100) + '%' : 'n/a'}; deferred maintenance $${d(c.deferred).toLocaleString()}.`, env(data));
  }));

  server.registerTool('model_project', {
    title: 'Can we afford a project', annotations: { title: 'Model a capital project', ...RO },
    description: 'Three separate answers for a quoted project: (1) can we pay for it from today\'s cash (cash after commitments and the project, gap to the floor, per-membership charge); (2) with it, can the club afford all scheduled work over the next 5 and 30 years; (3) which contribution, assessment or deferral options keep every year above the floor, each verified by rerunning the projection. If the quote is for a component already in the plan (e.g. court resurfacing) it replaces that estimate and is counted once. Hypothetical, not an approval. Finance roles only.',
    inputSchema: { quote_dollars: z.number().positive(), months: z.number().int().min(1).max(60).optional(), component: z.string().optional().describe('Name of the planned component this quote replaces, if any'), pay_month: z.string().regex(/^\d{4}-\d{2}$/).optional().describe('When the contractor is paid, YYYY-MM. The whole payment is charged in that month and year. Omit if not known.'), club },
  }, async (a) => guard(async () => {
    const s = await sess(a.club, 'model_project'); financeOnly(s);
    const c = await capitalSnapshot(s.org.id);
    if (!c.settings) return ok('No reserve plan set up.', env(null, 'no_authorized_match'));
    const f = fundingScenario({ reserve_cents: c.settings.reserve_cents, committed_cents: c.settings.committed_cents, quote_cents: Math.round(a.quote_dollars * 100), floor_cents: c.settings.floor_cents, units: c.settings.member_units, months: a.months ?? 12 });
    const d = (x: number | null) => (x == null ? null : x / 100);
    const qc = Math.round(a.quote_dollars * 100);
    const componentId = guessQuoteComponent(c.components as any, qc, a.component ?? null);
    // Omitted: the component's own cost note decides the month (as on the page), January if none.
    const pay = a.pay_month ? { year: Number(a.pay_month.slice(0, 4)), month: Number(a.pay_month.slice(5, 7)) } : undefined;
    const plan = reservePlan(c.components as any, c.settings, c.planYear, { quote: { cents: qc, componentId, pay } });
    const timing = projectTiming(c.components as any, c.settings, c.planYear, { name: plan.quoteComponent ?? 'Quoted project', cents: qc, componentId, pay }, knownPaymentMonths(c.components as any));
    const data = { today: { cash_after_commitments: d(f.cashAfterCommitments), cash_after_project: d(f.cashAfterProject), gap_to_floor: d(f.gap), one_time_per_membership: d(f.oneTimePerUnit), monthly_per_membership: d(f.monthlyPerUnit), months: a.months ?? 12 }, replaces_component: plan.quoteComponent, pay_today_vs_on_schedule: projectTimingText(timing), monthly_forecast: timingSummaryText(timing), with_all_scheduled_work: planText(plan, optionVerdicts(plan, c.settings, c.components as any)), notes: [...f.notes, ...plan.assumptions] };
    const today = f.gap > 0 ? `Paid from today's cash alone, it leaves reserves $${(f.gap / 100).toLocaleString()} short of the floor.` : 'Paid from today\'s cash alone, reserves stay at or above the floor.';
    const later = plan.baseline.check.passes ? '' : ` With all scheduled work, the worst year is ${plan.baseline.check.worstYear}, $${(plan.baseline.check.gap / 100).toLocaleString()} below the floor.`;
    return ok(today + later, env(data, f.state === 'ok' ? 'supported' : 'review_required', f.gap > 0 ? ['A member assessment usually needs member approval: check with check_authority (category "assessment").'] : []));
  }));

  server.registerTool('get_benchmarks', {
    title: 'Peer benchmarks', annotations: { title: 'Peer benchmarks', ...RO },
    description: 'How the club compares with peer 501(c)(7) clubs on public Form 990 figures (size, surplus, payroll, debt, leverage, non-program revenue): peer 25th/50th/75th percentile and the club\'s value. Peer groups under 15 clubs are suppressed. Finance roles only.',
    inputSchema: { peer_type: z.enum(['swim_tennis', 'tennis', 'golf_country', 'yacht', 'athletic', 'all']).optional(), club },
  }, async (a) => guard(async () => {
    const s = await sess(a.club, 'get_benchmarks'); financeOnly(s);
    const db = getSupabaseAdmin();
    const rows: BenchRow[] = [];
    for (let from = 0; ; from += 1000) { const { data } = await db.from('br_benchmarks').select('*').order('ein').order('tax_year').range(from, from + 999); rows.push(...((data ?? []) as any)); if (!data || data.length < 1000) break; }
    const mine = rows.filter((r) => r.ein === (s.org.ein ?? '').replace(/\D/g, '')).sort((x, y) => y.tax_year - x.tax_year)[0] ?? null;
    if (!mine) return ok('No Form 990 on file for this club.', env(null, 'no_authorized_match'));
    const type = a.peer_type ?? mine.club_type ?? 'swim_tennis';
    const r = peerStats(rows, mine, { type: type === 'all' ? null : type, revenueBand: mine.revenue ? [mine.revenue / 3, mine.revenue * 3] : null });
    if (r.suppressed) return ok('Peer group too small to show.', env({ peers: r.n }, 'review_required', ['Fewer than 15 peer clubs match; try peer_type "all".']));
    return ok(`${r.unique} unique peer clubs; club's tax year ${mine.tax_year}.`, env({ club: mine.name, tax_year: mine.tax_year, club_filing: filingUrl(mine.ein), peer_type: type, unique_peers: r.unique, peer_tax_years: r.years, peers_drawn_from: r.universe, excluded: r.excluded, ratios: r.stats.map((x) => ({ id: x.id, label: x.label, club: x.club, p25: x.p25, median: x.median, p75: x.p75, percentile_at_or_below_club: x.percentile, peers_with_figure: x.n, definition: x.definition, reading_it: x.context })), peer_filings: r.peers.map((p) => ({ name: p.name, tax_year: p.tax_year, url: p.url })), source: DATA_NOTES.source, amended_returns: DATA_NOTES.amended, url: link('/boardroom/app/benchmarks') }, 'supported', ['Form 990 expenses include depreciation, so surplus runs lower than an operating margin.', 'Payroll counts employees only; clubs paying coaches as contractors show lower payroll.', 'A percentile is a position, not a grade.']));
  }));

  return server;
}

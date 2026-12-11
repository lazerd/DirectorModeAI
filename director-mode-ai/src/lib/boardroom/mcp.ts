import 'server-only';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { APP_URL } from '@/lib/appUrl';
import { sessionForEmail, todayISO, votingDirectors, ROLE_LABEL, type Session } from './access';
import { allSections, getDecision, getSection, searchDecisions, searchMinutes, searchSections, bestExcerpt } from './knowledge';
import { askTheClub } from './ask';
import { orgRules, preflightFor, tallyFor } from './motions';
import { CATEGORIES } from './preflight';
import { capitalSnapshot } from './brief';
import { fundingScenario, isOverdue, remainingLife } from './reserve';
import { peerStats, type BenchRow } from './benchmarks';

/**
 * ClubMode Boardroom MCP server: read-only access to a club's governance record for the AI
 * assistant each director already uses (Claude, ChatGPT). It never votes, edits or emails.
 *
 * Never exposed here: executive-session material, draft minutes, unapproved financials, and how
 * any individual voted. Every result carries { as_of, coverage, warnings, data } so the assistant
 * knows how complete the answer is.
 */

const INSTRUCTIONS = `ClubMode Boardroom gives you this director's club governance record: governing documents (bylaws, policies), the decision log, approved minutes, open votes, assignments, strategic-plan objectives, and (for finance roles) the treasurer-approved Treasurer's Brief, capital plan and peer benchmarks.
Rules for using it:
- Quote governing documents and minutes word for word, and name the section. Never paraphrase a quote or invent a section number.
- The bylaws outrank past decisions. A past decision shows practice, not authority.
- If coverage is "partial", "no_authorized_match" or "review_required", say so plainly and suggest the board secretary (governance) or treasurer (finance) confirm.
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
  const sess = async (hint?: string) => {
    const s = await sessionForEmail(email, hint);
    if (!s) throw new Error(`${email} isn’t on any club board in ClubMode Boardroom. Ask the board secretary to add this email.`);
    return s;
  };
  const guard = (f: () => Promise<any>) => f().catch((e: any) => fail(e?.message ?? 'Something went wrong.'));
  const financeOnly = (s: Session) => { if (!s.can.finance) throw new Error('Financial information is limited to directors, officers and the GM.'); };

  server.registerTool('get_context', {
    title: 'Who am I on the board', annotations: { title: 'Board context', ...RO },
    description: 'The club, this person\'s roles and terms, the boards they can see, the next meeting, and counts of open votes and assignments. Call this first.',
    inputSchema: { club },
  }, async (a) => guard(async () => {
    const s = await sess(a.club);
    const db = getSupabaseAdmin();
    const [{ data: next }, { count: openVotes }, { count: mine }] = await Promise.all([
      db.from('br_meetings').select('title, starts_at, location').eq('org_id', s.org.id).gte('starts_at', new Date().toISOString()).order('starts_at').limit(1).maybeSingle(),
      db.from('br_motions').select('id', { count: 'exact', head: true }).eq('org_id', s.org.id).eq('status', 'open').eq('restricted', false),
      db.from('br_action_items').select('id', { count: 'exact', head: true }).eq('org_id', s.org.id).eq('owner_id', s.person.id || '00000000-0000-0000-0000-000000000000').neq('status', 'completed'),
    ]);
    const data = {
      club: { name: s.org.name, legal_name: s.org.legal_name, entity: s.org.entity_form, state: s.org.state, tax_status: s.org.tax_status, demo: s.org.is_demo },
      you: { name: s.person.name, roles: s.roles.map((r) => ({ role: ROLE_LABEL[r.role] ?? r.role, voting: r.voting, committee: r.committee, term_end: r.term_end })) },
      other_boards: s.orgs.filter((o) => o.id !== s.org.id).map((o) => o.name),
      next_meeting: next, open_votes: openVotes ?? 0, your_open_assignments: mine ?? 0,
      finance_access: s.can.finance, today: todayISO(), website: link('/boardroom/app'),
    };
    const w = s.org.is_demo ? ['Demo board: fictional people and records, real bylaws.'] : [];
    return ok(`${s.person.name} · ${data.you.roles.map((r) => r.role).join(', ')} · ${s.org.name}`, env(data, 'supported', w));
  }));

  server.registerTool('ask_the_club', {
    title: 'Ask the Club', annotations: { title: 'Ask the Club', ...RO },
    description: 'Ask a governance question and get Boardroom\'s answer, built only from the club\'s own documents, decisions, approved minutes and approved financials, with every quotation checked word for word against the source. Use for "can the board…", "what does it take to…", "have we ever…".',
    inputSchema: { question: z.string().min(3).max(1000), club },
  }, async (a) => guard(async () => {
    const s = await sess(a.club);
    const r = await askTheClub(s, a.question, 'mcp');
    const cov: Coverage = r.status === 'supported' ? 'supported' : r.status === 'partial' ? 'partial' : r.status === 'not_found' ? 'no_authorized_match' : 'review_required';
    return ok(r.answer, env({ answer: r.answer, citations: r.citations.map((c) => ({ quote: c.quote, source: c.label, url: c.href ? link(c.href) : undefined })) }, cov, r.warnings));
  }));

  server.registerTool('search_rules', {
    title: 'Search the bylaws', annotations: { title: 'Search governing documents', ...RO },
    description: 'Search the governing documents in force today (or on a past date) and the club\'s structured decision rules (quorum, thresholds, dues caps…). Returns exact section text.',
    inputSchema: { query: z.string().min(2).max(200), as_of: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe('YYYY-MM-DD: which version of the documents to search'), club },
  }, async (a) => guard(async () => {
    const s = await sess(a.club);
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
    const s = await sess(a.club);
    const x = await getSection(s.org.id, a.id);
    if (!x) return ok('Not found.', env(null, 'no_authorized_match'));
    return ok(`${x.document} — ${x.ref}`, env({ document: x.document, version: x.version_label, effective_from: x.effective_from, section: x.ref, text: x.body }));
  }));

  server.registerTool('list_sections', {
    title: 'Table of contents', annotations: { title: 'Bylaws table of contents', ...RO },
    description: 'Every section heading of the governing documents in force, with ids for get_section.',
    inputSchema: { club },
  }, async (a) => guard(async () => {
    const s = await sess(a.club);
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
      club,
    },
  }, async (a) => guard(async () => {
    const s = await sess(a.club);
    const pf = await preflightFor(s.org.id, { category: a.category, amount_cents: a.amount_dollars != null ? Math.round(a.amount_dollars * 100) : null, params: { dues_pct: a.dues_increase_pct ?? null }, method: a.method ?? 'roll_call' });
    const cov: Coverage = pf.status === 'eligible' ? 'supported' : pf.status === 'additional_requirements' ? 'partial' : 'review_required';
    return ok(`Route: ${pf.route}. ${pf.threshold ?? ''}`, env(pf, cov, pf.unresolved ?? []));
  }));

  server.registerTool('search_decisions', {
    title: 'Search past decisions', annotations: { title: 'Search the decision log', ...RO },
    description: 'Search the board\'s decision log (approved entries only), newest first, with status (adopted, defeated, superseded, rescinded…) and the vote count. Executive-session decisions are never included.',
    inputSchema: { query: z.string().max(200).optional(), from: z.string().optional().describe('YYYY-MM-DD'), to: z.string().optional().describe('YYYY-MM-DD'), club },
  }, async (a) => guard(async () => {
    const s = await sess(a.club);
    const ds = await searchDecisions(s.org.id, a.query ?? '', { restricted: false, from: a.from, to: a.to, limit: 20 });
    return ok(`${ds.length} decision(s).`, env(ds.map((d) => ({ id: d.id, date: d.decided_on, title: d.title, resolution: d.resolution, why: d.rationale, status: d.status, vote: d.tally ? { yes: d.tally.yes, no: d.tally.no, abstain: d.tally.abstain } : null, amount_dollars: d.amount_cents != null ? d.amount_cents / 100 : null, superseded_by: d.superseded_by, url: link(`/boardroom/app/decisions#${d.id}`) })), ds.length ? 'supported' : 'no_authorized_match'));
  }));

  server.registerTool('get_decision', {
    title: 'Read a decision', annotations: { title: 'Read a decision and its history', ...RO },
    description: 'One decision with what it replaced and what replaced it, and the sentence of the minutes it came from.',
    inputSchema: { id: z.string().uuid(), club },
  }, async (a) => guard(async () => {
    const s = await sess(a.club);
    const d = await getDecision(s.org.id, a.id, false);
    if (!d) return ok('Not found.', env(null, 'no_authorized_match'));
    return ok(d.decision.title, env(d));
  }));

  server.registerTool('search_minutes', {
    title: 'Search minutes', annotations: { title: 'Search approved minutes', ...RO },
    description: 'Search board-approved minutes. Draft minutes are never included.',
    inputSchema: { query: z.string().min(2).max(200), from: z.string().optional(), to: z.string().optional(), club },
  }, async (a) => guard(async () => {
    const s = await sess(a.club);
    const ms = await searchMinutes(s.org.id, a.query, { from: a.from, to: a.to, limit: 6 });
    return ok(`${ms.length} set(s) of minutes.`, env(ms.map((m) => ({ date: m.meeting_date, title: m.title, excerpt: bestExcerpt(m.body, a.query, 1500), url: link(`/boardroom/app/meetings#minutes-${m.id}`) })), ms.length ? 'supported' : 'no_authorized_match'));
  }));

  server.registerTool('get_meeting', {
    title: 'Next meeting & agenda', annotations: { title: 'Next meeting and agenda', ...RO },
    description: 'The next board meeting: time, place, agenda (open session) and the motions on it.',
    inputSchema: { club },
  }, async (a) => guard(async () => {
    const s = await sess(a.club);
    const { data: m } = await getSupabaseAdmin().from('br_meetings').select('id, title, kind, starts_at, location, br_agenda_items(title, kind, presenter, body, ord, restricted), br_motions(title, status, restricted)').eq('org_id', s.org.id).neq('kind', 'executive').gte('starts_at', new Date(Date.now() - 6 * 3600_000).toISOString()).order('starts_at').limit(1).maybeSingle();
    if (!m) return ok('No meeting scheduled.', env(null, 'no_authorized_match'));
    const data = { title: m.title, starts_at: m.starts_at, location: m.location, agenda: (m.br_agenda_items as any[]).filter((x) => !x.restricted).sort((x, y) => x.ord - y.ord).map(({ restricted, ord, ...x }) => x), motions: (m.br_motions as any[]).filter((x) => !x.restricted).map(({ restricted, ...x }) => x), url: link(`/boardroom/app/meetings#m-${m.id}`) };
    const hidden = (m.br_agenda_items as any[]).some((x) => x.restricted);
    return ok(`${m.title}, ${new Date(m.starts_at).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Los_Angeles' })}`, env(data, 'supported', hidden ? ['There is also an executive-session item, which isn’t shared here.'] : []));
  }));

  server.registerTool('list_open_votes', {
    title: 'Open votes', annotations: { title: 'Open votes', ...RO },
    description: 'Motions open for voting: the text, how many directors have responded, whether this director has voted, and the deadline. Individual votes are never shown. Voting happens on the website.',
    inputSchema: { club },
  }, async (a) => guard(async () => {
    const s = await sess(a.club);
    const { data } = await getSupabaseAdmin().from('br_motions').select('id, title, body, method, version, amount_cents, closes_at, category').eq('org_id', s.org.id).eq('status', 'open').eq('restricted', false).order('closes_at');
    const voters = await votingDirectors(s.org.id);
    const out = await Promise.all((data ?? []).map(async (m) => {
      const t = await tallyFor(m.id, m.version, m.method);
      return { title: m.title, motion: m.body, method: m.method, amount_dollars: m.amount_cents != null ? m.amount_cents / 100 : null, closes_at: m.closes_at, responded: t.voted.size, directors: voters.length, you_have_voted: t.voted.has(s.person.id), vote_here: link(`/boardroom/app/motions/${m.id}`) };
    }));
    return ok(`${out.length} open vote(s).`, env(out));
  }));

  server.registerTool('list_my_actions', {
    title: 'My assignments', annotations: { title: 'My assignments', ...RO },
    description: 'Open assignments for this director (or the whole board with everyone=true), with due dates and overdue flags.',
    inputSchema: { everyone: z.boolean().optional(), club },
  }, async (a) => guard(async () => {
    const s = await sess(a.club);
    let q = getSupabaseAdmin().from('br_action_items').select('title, due_date, status, notes, br_people(name)').eq('org_id', s.org.id).neq('status', 'completed').order('due_date');
    if (!a.everyone) q = q.eq('owner_id', s.person.id || '00000000-0000-0000-0000-000000000000');
    const { data } = await q;
    const today = todayISO();
    return ok(`${data?.length ?? 0} open.`, env((data ?? []).map((x: any) => ({ title: x.title, owner: x.br_people?.name ?? null, due: x.due_date, overdue: !!x.due_date && x.due_date < today, status: x.status, notes: x.notes }))));
  }));

  server.registerTool('list_objectives', {
    title: 'Strategic plan objectives', annotations: { title: 'Strategic plan objectives', ...RO },
    description: 'The board\'s strategic-plan objectives: each with its area, owner, committee, status (on_track, at_risk, off_track, done), percent complete, target date, how success is measured and the latest update. Use for "where are we on the plan?", "what\'s behind?", "who owns X?".',
    inputSchema: { status: z.enum(['on_track', 'at_risk', 'off_track', 'done']).optional(), club },
  }, async (a) => guard(async () => {
    const s = await sess(a.club);
    let q = getSupabaseAdmin().from('br_objectives').select('title, area, measure, committee, status, pct, target_date, update_note, updated_at, br_people(name)').eq('org_id', s.org.id).order('target_date', { nullsFirst: false });
    if (a.status) q = q.eq('status', a.status);
    const { data } = await q;
    const today = todayISO();
    const rows = (data ?? []).map((x: any) => ({ objective: x.title, area: x.area, done_when: x.measure, owner: x.br_people?.name ?? null, committee: x.committee, status: x.status, percent_complete: x.pct, target_date: x.target_date, past_target: x.status !== 'done' && !!x.target_date && x.target_date < today, latest_update: x.update_note, updated: String(x.updated_at).slice(0, 10) }));
    return ok(`${rows.length} objective(s). Details: ${link('/boardroom/app/objectives')}`, env(rows, rows.length ? 'supported' : 'no_authorized_match', rows.length ? [] : ['This board hasn\'t entered any strategic-plan objectives in Boardroom yet.']));
  }));

  server.registerTool('get_brief', {
    title: 'Treasurer’s Brief', annotations: { title: 'Treasurer’s Brief', ...RO },
    description: 'The latest treasurer-approved Treasurer\'s Brief: the top findings with the question each raises for the board, the key ratios (operating result vs budget, days of cash, payroll ratio, reinvestment, percent funded, deferred maintenance…) and the GM\'s note. Finance roles only.',
    inputSchema: { club },
  }, async (a) => guard(async () => {
    const s = await sess(a.club); financeOnly(s);
    const { data: b } = await getSupabaseAdmin().from('br_briefs').select('insights, metrics, gm_note, approved_at, br_fin_periods(label, period_start, period_end)').eq('org_id', s.org.id).eq('status', 'approved').order('created_at', { ascending: false }).limit(1).maybeSingle();
    if (!b) return ok('No approved brief yet.', env(null, 'no_authorized_match'));
    const metrics = Object.values(b.metrics as Record<string, any>).map((m) => ({ id: m.id, label: m.label, value: m.unit === 'USD' || m.unit === 'USD_per_unit' ? (m.value != null ? m.value / 100 : null) : m.value, unit: m.unit === 'USD' ? 'dollars' : m.unit === 'USD_per_unit' ? 'dollars per membership' : m.unit, state: m.state, formula: m.formula, budget: m.budget != null && m.unit === 'USD' ? m.budget / 100 : m.budget ?? undefined }));
    const missing = metrics.filter((m) => m.state !== 'verified').length;
    return ok(`Treasurer’s Brief · ${(b as any).br_fin_periods?.label}`, env({ period: (b as any).br_fin_periods, approved_at: b.approved_at, findings: b.insights, gm_note: b.gm_note, metrics, url: link('/boardroom/app/financials') }, missing ? 'partial' : 'supported', missing ? [`${missing} metric(s) couldn’t be computed from the mapped accounts.`] : []));
  }));

  server.registerTool('get_capital_plan', {
    title: 'Capital plan & reserves', annotations: { title: 'Capital plan and reserves', ...RO },
    description: 'Reserve balance, percent funded, deferred maintenance, the year reserves fall below the board\'s floor, components due in the next 5 years, and the 30-year projection summary. Finance roles only.',
    inputSchema: { club },
  }, async (a) => guard(async () => {
    const s = await sess(a.club); financeOnly(s);
    const c = await capitalSnapshot(s.org.id);
    if (!c.settings) return ok('No reserve plan set up.', env(null, 'no_authorized_match'));
    const d = (x: number) => Math.round(x) / 100;
    const due = c.components.filter((x) => remainingLife(x, c.year) <= 5).map((x: any) => ({ component: x.name, area: x.category, overdue: isOverdue(x, c.year), years_left: remainingLife(x, c.year), replacement_cost: d(x.cost_cents), condition: x.condition }));
    const data = {
      reserve_cash: d(c.settings.reserve_cents), committed: d(c.settings.committed_cents), annual_contribution: d(c.settings.annual_contribution_cents), floor: d(c.settings.floor_cents),
      percent_funded: c.percentFunded, deferred_maintenance: d(c.deferred), first_year_below_floor: c.firstShort,
      due_within_5_years: due, projection: c.rows.slice(0, 30).map((r) => ({ year: r.year, end_balance: d(r.end), spend: d(r.spend) })),
      assumptions: { inflation_pct: c.settings.inflation_pct, interest_pct: c.settings.interest_pct, membership_units: c.settings.member_units },
      url: link('/boardroom/app/capital'),
    };
    return ok(`Percent funded ${c.percentFunded != null ? Math.round(c.percentFunded * 100) + '%' : 'n/a'}; deferred maintenance $${d(c.deferred).toLocaleString()}.`, env(data));
  }));

  server.registerTool('model_project', {
    title: 'Can we afford a project', annotations: { title: 'Model a capital project', ...RO },
    description: 'What a project does to reserves: cash after commitments and the project, the gap to the reserve floor, and the per-membership one-time or monthly charge that would close it. Hypothetical, not an approval. Finance roles only.',
    inputSchema: { quote_dollars: z.number().positive(), months: z.number().int().min(1).max(60).optional(), club },
  }, async (a) => guard(async () => {
    const s = await sess(a.club); financeOnly(s);
    const c = await capitalSnapshot(s.org.id);
    if (!c.settings) return ok('No reserve plan set up.', env(null, 'no_authorized_match'));
    const f = fundingScenario({ reserve_cents: c.settings.reserve_cents, committed_cents: c.settings.committed_cents, quote_cents: Math.round(a.quote_dollars * 100), floor_cents: c.settings.floor_cents, units: c.settings.member_units, months: a.months ?? 12 });
    const d = (x: number | null) => (x == null ? null : x / 100);
    const data = { cash_after_commitments: d(f.cashAfterCommitments), cash_after_project: d(f.cashAfterProject), gap_to_floor: d(f.gap), one_time_per_membership: d(f.oneTimePerUnit), monthly_per_membership: d(f.monthlyPerUnit), months: a.months ?? 12, notes: f.notes };
    return ok(f.gap > 0 ? `Short of the floor by $${(f.gap / 100).toLocaleString()}.` : 'Reserves stay above the floor.', env(data, f.state === 'ok' ? 'supported' : 'review_required', f.gap > 0 ? ['A member assessment usually needs member approval: check with check_authority (category "assessment").'] : []));
  }));

  server.registerTool('get_benchmarks', {
    title: 'Peer benchmarks', annotations: { title: 'Peer benchmarks', ...RO },
    description: 'How the club compares with peer 501(c)(7) clubs on public Form 990 figures (size, surplus, payroll, debt, leverage, non-program revenue): peer 25th/50th/75th percentile and the club\'s value. Peer groups under 15 clubs are suppressed. Finance roles only.',
    inputSchema: { peer_type: z.enum(['swim_tennis', 'tennis', 'golf_country', 'yacht', 'athletic', 'all']).optional(), club },
  }, async (a) => guard(async () => {
    const s = await sess(a.club); financeOnly(s);
    const db = getSupabaseAdmin();
    const rows: BenchRow[] = [];
    for (let from = 0; ; from += 1000) { const { data } = await db.from('br_benchmarks').select('*').order('ein').order('tax_year').range(from, from + 999); rows.push(...((data ?? []) as any)); if (!data || data.length < 1000) break; }
    const mine = rows.filter((r) => r.ein === (s.org.ein ?? '').replace(/\D/g, '')).sort((x, y) => y.tax_year - x.tax_year)[0] ?? null;
    if (!mine) return ok('No Form 990 on file for this club.', env(null, 'no_authorized_match'));
    const type = a.peer_type ?? mine.club_type ?? 'swim_tennis';
    const r = peerStats(rows, mine, { type: type === 'all' ? null : type, revenueBand: mine.revenue ? [mine.revenue / 3, mine.revenue * 3] : null });
    if (r.suppressed) return ok('Peer group too small to show.', env({ peers: r.n }, 'review_required', ['Fewer than 15 peer clubs match; try peer_type "all".']));
    return ok(`${r.n} peer clubs, tax year ${mine.tax_year}.`, env({ club: mine.name, tax_year: mine.tax_year, peer_type: type, peers: r.n, ratios: r.stats, source: 'IRS Form 990 via ProPublica Nonprofit Explorer', url: link('/boardroom/app/benchmarks') }, 'supported', ['Form 990 expenses include depreciation, so surplus runs lower than an operating margin.']));
  }));

  return server;
}

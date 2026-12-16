import { describe, expect, test } from 'vitest';
import { aiPolicy, builtInAiAllowed, builtInAiBlockedMessage, connectorGate, filterConnectorRecords, legacyConnectorMode, recordCategory, TOOL_CATEGORY, cleanPolicyInput, RECORDS_ONLY_MESSAGE } from './aiPolicy';
import { accessReview, cleanReason, operatorKind, planRemoval, roleSurvivesRemoval } from './security';
import { endSignins, removeAccessNow, revokeConnector, saveAiPolicy } from './accessOps';
import { deviceToken, deviceTokenValid } from './signinCodePolicy';
import { agendaForAi, aiViewer, attachmentForAi, channelOpen, decisionForAi, financeForAi, minutesForAi, motionForAi, retrieveForAi } from './boundary';
import { keepOutTicked, uploadAiAllowed } from './aiPolicy';

/**
 * Security build (12/12/26): club AI permissions enforced for the connector, "Records only" blocking the built-in AI,
 * and "Remove access now" ending roles and revoking connector and calendar access. Function level, with an in-memory
 * database for the writes.
 */

const real = (ai_permissions?: any, extra: Record<string, any> = {}) => ({ id: 'org-a', name: 'Oak Valley', is_demo: false, settings: { ...(ai_permissions ? { ai_permissions } : {}), ...extra } });
const ALL = { bylaws: true, decisions: true, minutes: true, agendas: true, fin_summaries: true, fin_detailed: true };
const NONE = { bylaws: false, decisions: false, minutes: false, agendas: false, fin_summaries: false, fin_detailed: false };

describe('club AI permissions: defaults', () => {
  test('a real club starts with NO AI at all ("Records only") until it chooses', () => {
    const p = aiPolicy(real());
    expect(p.mode).toBe('records_only');
    expect(p.explicit).toBe(false);
    expect(p.personal.fin_detailed).toBe(false);
    expect(connectorGate(real(), 'search_rules')).toMatch(/Records only/);
    expect(builtInAiAllowed(real())).toBe(false);
    expect(builtInAiBlockedMessage(real())).toBe(RECORDS_ONLY_MESSAGE);
  });
  test('a club that chose Boardroom AI keeps it', () => {
    expect(builtInAiAllowed(real({ mode: 'boardroom_ai', personal: NONE }))).toBe(true);
  });
  test('the sample club has personal assistants on; detailed statements still off', () => {
    const p = aiPolicy({ is_demo: true, settings: {} });
    expect(p.mode).toBe('boardroom_ai_personal');
    expect(p.personal.fin_summaries).toBe(true);
    expect(p.personal.fin_detailed).toBe(false);
    expect(connectorGate({ is_demo: true, settings: {} }, 'get_brief')).toBeNull();
  });
  test('an older explicit connector choice is kept', () => {
    expect(aiPolicy(real(undefined, { ai_connector: 'governance' })).mode).toBe('boardroom_ai_personal');
    expect(aiPolicy(real(undefined, { ai_connector: 'boardroom_only' })).mode).toBe('boardroom_ai');
    expect(aiPolicy(real(undefined, { ai_connector: 'governance_finance' })).personal.fin_detailed).toBe(true);
  });
  test('the new setting outranks the older one', () => {
    expect(aiPolicy(real({ mode: 'records_only', personal: ALL }, { ai_connector: 'governance_finance' })).mode).toBe('records_only');
  });
});

describe('connector (MCP) category filtering, server-side', () => {
  const only = (personal: any) => real({ mode: 'boardroom_ai_personal', personal });
  test('every tool is mapped; an unknown tool is refused', () => {
    expect(connectorGate(only(ALL), 'cast_vote')).toMatch(/isn’t available/);
    for (const t of Object.keys(TOOL_CATEGORY)) expect(connectorGate(only(ALL), t)).toBeNull();
  });
  test('each category switch closes exactly its tools', () => {
    const org = only({ ...ALL, minutes: false, fin_summaries: false });
    expect(connectorGate(org, 'search_minutes')).toMatch(/Approved minutes/);
    for (const t of ['get_brief', 'get_capital_plan', 'model_project', 'get_benchmarks']) expect(connectorGate(org, t)).toMatch(/financial summaries/);
    for (const t of ['search_rules', 'get_section', 'search_decisions', 'get_meeting', 'list_open_votes', 'get_context', 'ask_the_club']) expect(connectorGate(org, t)).toBeNull();
  });
  test('ask_the_club returns only allowed kinds of record; unknown kinds fail closed', () => {
    const records = [
      { kind: 'governing document', title: 'Bylaws, Quorum' },
      { kind: 'state law (maintained summary)', title: 'Cal. Corp. Code §7211' },
      { kind: 'decision', title: 'Decision of May 14, 2025' },
      { kind: 'approved minutes', title: 'Approved minutes: May 14' },
      { kind: 'current board business', title: 'Next meeting' },
      { kind: 'board packet', title: 'Board packet' },
      { kind: 'approved financial summary', title: 'Treasurer\'s Brief (Nov 2026)' },
      { kind: 'approved financial summary', title: 'Income statement, Nov 2026' },
      { kind: 'approved financial summary', title: 'Balance sheet, 2026-11-30' },
      { kind: 'something new', title: 'x' },
    ];
    const r = filterConnectorRecords(only({ ...NONE, bylaws: true, decisions: true, fin_summaries: true }), records);
    expect(r.records.map((x) => x.title)).toEqual(['Bylaws, Quorum', 'Cal. Corp. Code §7211', 'Decision of May 14, 2025', 'Treasurer\'s Brief (Nov 2026)']);
    expect(r.withheld).toBe(6);
    expect(recordCategory({ kind: 'approved financial summary', title: 'Income statement, Nov' })).toBe('fin_detailed');
    expect(recordCategory({ kind: 'current board business', title: 'Borrowing check' })).toBe('bylaws');
    // Personal assistants off: nothing at all.
    expect(filterConnectorRecords(real({ mode: 'boardroom_ai', personal: ALL }), records).records).toEqual([]);
  });
  test('boundary retrieval follows the policy (financials only when a finance category is on)', () => {
    const can = { finance: true, restricted: true };
    expect(financeForAi(aiViewer({ org: only({ ...ALL, fin_summaries: false, fin_detailed: false }), can }, 'connector'))).toBe(false);
    expect(financeForAi(aiViewer({ org: only({ ...NONE, fin_summaries: true }), can }, 'connector'))).toBe(true);
    expect(channelOpen(aiViewer({ org: real({ mode: 'records_only', personal: ALL }), can }, 'connector'))).toBe(false);
    expect(legacyConnectorMode(real())).toBe('boardroom_only');
  });
  test('never-shared records stay out whatever is switched on (no category can open them)', () => {
    // Restricted records are removed by boundary.ts before retrieval; there is no category key for them here.
    expect(Object.keys(ALL)).not.toContain('executive_session');
    expect(cleanPolicyInput({ mode: 'boardroom_ai_personal', personal: { ...ALL, executive_session: true, votes: true } as any }).personal).toEqual(ALL);
  });
});

describe('"Records only" blocks the built-in AI', () => {
  const ro = real({ mode: 'records_only', personal: ALL });
  test('Ask, Classify, drafting and AI imports are refused with a clear message', () => {
    expect(builtInAiAllowed(ro)).toBe(false);
    expect(builtInAiBlockedMessage(ro)).toBe(RECORDS_ONLY_MESSAGE);
    expect(builtInAiBlockedMessage(real({ mode: 'boardroom_ai', personal: NONE }))).toBeNull();
  });
  test('the connector is closed too, even with every category ticked', () => {
    for (const t of Object.keys(TOOL_CATEGORY)) expect(connectorGate(ro, t)).toMatch(/Records only/);
  });
  test('askTheClub checks the setting before retrieval (source guard)', async () => {
    const { readFileSync } = await import('fs');
    const src = readFileSync(new URL('./ask.ts', import.meta.url), 'utf8');
    const body = src.slice(src.indexOf('export async function askTheClub'));
    expect(body.indexOf('builtInAiBlockedMessage(s.org)')).toBeGreaterThan(-1);
    expect(body.indexOf('builtInAiBlockedMessage(s.org)')).toBeLessThan(body.indexOf('gatherSources('));
    const ai = readFileSync(new URL('./ai.ts', import.meta.url), 'utf8');
    expect(ai.indexOf('await assertBuiltInAiAllowed()')).toBeLessThan(ai.indexOf('client.messages.create'));
    const ex = readFileSync(new URL('./extract.ts', import.meta.url), 'utf8');
    expect(ex.indexOf('opts.allowAi === false')).toBeLessThan(ex.indexOf('await statementToCsv('));
  });
});

/* ---------------- an in-memory database for the writes ---------------- */

type Row = Record<string, any>;
function fakeDb(tables: Record<string, Row[]>) {
  const writes: { table: string; op: string; values?: any; filters: string[] }[] = [];
  const from = (table: string) => {
    const filters: ((r: Row) => boolean)[] = [];
    const desc: string[] = [];
    let op: 'select' | 'update' | 'insert' = 'select';
    let values: any;
    let single = false;
    const rows = () => (tables[table] ??= []);
    const run = () => {
      if (op === 'insert') { const vs = Array.isArray(values) ? values : [values]; rows().push(...vs); writes.push({ table, op, values, filters: [] }); return { data: vs, error: null }; }
      const hit = rows().filter((r) => filters.every((f) => f(r)));
      if (op === 'update') { hit.forEach((r) => Object.assign(r, values)); writes.push({ table, op, values, filters: desc }); }
      return { data: single ? hit[0] ?? null : hit.map((r) => ({ ...r })), error: null };
    };
    const b: any = {
      select: () => b,
      update: (v: any) => { op = 'update'; values = v; return b; },
      insert: (v: any) => { op = 'insert'; values = v; return b; },
      eq: (k: string, v: any) => { filters.push((r) => r[k] === v); desc.push(`${k}=${v}`); return b; },
      in: (k: string, v: any[]) => { filters.push((r) => v.includes(r[k])); desc.push(`${k} in ${v}`); return b; },
      is: (k: string, v: any) => { filters.push((r) => (r[k] ?? null) === v); desc.push(`${k} is ${v}`); return b; },
      gt: (k: string, v: any) => { filters.push((r) => r[k] > v); desc.push(`${k}>${v}`); return b; },
      maybeSingle: () => { single = true; return Promise.resolve(run()); },
      then: (res: any, rej: any) => Promise.resolve(run()).then(res, rej),
    };
    return b;
  };
  const rpcCalls: { fn: string; args: any }[] = [];
  const rpc = (fn: string, args: any) => { rpcCalls.push({ fn, args }); return Promise.resolve({ data: 2, error: null }); };
  return { db: { from, rpc }, writes, tables, rpcCalls };
}

const TODAY = '2026-12-12';
const NOW = '2026-12-12T18:00:00.000Z';
const LATER = '2027-01-01T00:00:00.000Z';
function board() {
  return fakeDb({
    br_orgs: [{ id: 'org-a', name: 'Oak Valley', settings: {} }, { id: 'org-b', name: 'Cedar Ridge', settings: {} }],
    br_people: [
      { id: 'p-pres', org_id: 'org-a', name: 'Pat President', email: 'pres@x.org', cal_token: null },
      { id: 'p-dir', org_id: 'org-a', name: 'Dana Director', email: 'dana@x.org', cal_token: 'c'.repeat(32), mcp_connected_at: NOW },
      { id: 'p-dir-b', org_id: 'org-b', name: 'Dana Director', email: 'dana@x.org' },
    ],
    br_roles: [
      { id: 'r1', org_id: 'org-a', person_id: 'p-pres', role: 'president', voting: true, term_start: '2025-01-01', term_end: null },
      { id: 'r2', org_id: 'org-a', person_id: 'p-dir', role: 'director', voting: true, term_start: '2025-01-01', term_end: '2027-12-31' },
      { id: 'r3', org_id: 'org-a', person_id: 'p-dir', role: 'treasurer', voting: true, term_start: '2026-01-01', term_end: null },
      { id: 'r4', org_id: 'org-a', person_id: 'p-dir', role: 'director', voting: true, term_start: '2022-01-01', term_end: '2024-12-31' },
      { id: 'r5', org_id: 'org-b', person_id: 'p-dir-b', role: 'director', voting: true, term_start: '2025-01-01', term_end: null },
    ],
    play_organizers: [{ id: 'o-dana', email: 'dana@x.org' }],
    mcp_oauth_grants: [
      { hash: 'a1', organizer_id: 'o-dana', kind: 'access', used_at: null, expires_at: LATER },
      { hash: 'f1', organizer_id: 'o-dana', kind: 'refresh', used_at: null, expires_at: LATER },
      { hash: 'old', organizer_id: 'o-dana', kind: 'access', used_at: null, expires_at: '2026-01-01T00:00:00.000Z' },
    ],
    br_audit: [],
  });
}
const pres = { personId: 'p-pres', email: 'pres@x.org' };

describe('Remove access now', () => {
  test('preview writes nothing and lists what will change, with warnings', async () => {
    const f = board();
    const r = await removeAccessNow(f.db, { orgId: 'org-a', isDemo: false, actor: pres, personId: 'p-dir', today: TODAY, nowIso: NOW, preview: true });
    expect(r.preview).toBe(true);
    expect(r.plan.end.map((x) => x.id).sort()).toEqual(['r2', 'r3']);
    expect(r.tokens).toBe(2);
    expect(r.calendar).toBe(true);
    expect(r.plan.warnings.join(' ')).toMatch(/all 2 of their roles/);
    expect(r.plan.warnings.join(' ')).toMatch(/Cedar Ridge/);
    expect(f.writes).toEqual([]);
  });
  test('confirmed: roles end today, tokens and calendar revoked, session cut, audited; other board untouched', async () => {
    const f = board();
    const r = await removeAccessNow(f.db, { orgId: 'org-a', isDemo: false, actor: pres, personId: 'p-dir', today: TODAY, nowIso: NOW });
    expect(r.ok && !r.preview).toBe(true);
    const roles = f.tables.br_roles;
    expect(roles.find((x) => x.id === 'r2')!.term_end).toBe(TODAY);
    expect(roles.find((x) => x.id === 'r3')!.term_end).toBe(TODAY);
    expect(roles.find((x) => x.id === 'r4')!.term_end).toBe('2024-12-31'); // past term untouched
    expect(roles.find((x) => x.id === 'r5')!.term_end).toBeNull(); // other club untouched
    const p = f.tables.br_people.find((x) => x.id === 'p-dir')!;
    expect(p.access_removed_on).toBe(TODAY);
    expect(p.cal_token).toBeNull();
    expect(p.mcp_connected_at).toBeNull();
    const g = f.tables.mcp_oauth_grants;
    expect(g.find((x) => x.hash === 'a1')!.used_at).toBe(NOW);
    expect(g.find((x) => x.hash === 'f1')!.used_at).toBe(NOW);
    expect(g.find((x) => x.hash === 'old')!.used_at).toBeNull(); // already expired: left as is
    expect(r.tokens).toBe(2);
    const a = f.tables.br_audit.find((x) => x.action === 'access_removed')!;
    expect(a.target).toBe('p-dir');
    expect(a.detail.by).toBe('pres@x.org');
    expect(a.detail.connector_tokens_revoked).toBe(2);
    // The ended roles stop counting today, not tomorrow (access.ts uses roleSurvivesRemoval).
    expect(roleSurvivesRemoval({ term_end: TODAY }, p.access_removed_on)).toBe(false);
    // A role added later counts again.
    expect(roleSurvivesRemoval({ term_end: null }, p.access_removed_on)).toBe(true);
  });
  test('refused for yourself and for the last person who can manage the board', async () => {
    const f = board();
    const self = await removeAccessNow(f.db, { orgId: 'org-a', isDemo: false, actor: pres, personId: 'p-pres', today: TODAY, nowIso: NOW });
    expect(self.blocked).toBe(true);
    expect(f.writes).toEqual([]);
    const other = await removeAccessNow(f.db, { orgId: 'org-a', isDemo: false, actor: { personId: 'p-dir', email: 'dana@x.org' }, personId: 'p-pres', today: TODAY, nowIso: NOW });
    expect(other.blocked).toBe(true);
    expect(other.plan.warnings.join(' ')).toMatch(/only person who can manage/);
    expect(f.writes).toEqual([]);
  });
  test('the sample club: a preview only, nothing written', async () => {
    const f = board();
    const r = await removeAccessNow(f.db, { orgId: 'org-a', isDemo: true, actor: pres, personId: 'p-dir', today: TODAY, nowIso: NOW });
    expect(r.preview).toBe(true);
    expect(f.writes).toEqual([]);
  });
  test('planRemoval ends future roles too, and leaves finished ones', () => {
    const p = planRemoval({ today: TODAY, roles: [
      { id: 'a', role: 'director', term_start: '2027-01-01', term_end: null },
      { id: 'b', role: 'director', term_start: '2020-01-01', term_end: '2021-01-01' },
    ] });
    expect(p.end.map((x) => x.id)).toEqual(['a']);
    expect(p.untouched).toBe(1);
  });
});

describe('Revoke a connector', () => {
  test('marks live tokens used, clears the stamps, audits', async () => {
    const f = board();
    const r = await revokeConnector(f.db, { orgId: 'org-a', isDemo: false, actor: pres, personId: 'p-dir', nowIso: NOW });
    expect(r.tokens).toBe(2);
    expect(f.tables.mcp_oauth_grants.filter((g) => g.used_at === NOW).length).toBe(2);
    expect(f.tables.br_people.find((x) => x.id === 'p-dir')!.mcp_revoked_at).toBe(NOW);
    expect(f.tables.br_roles.find((x) => x.id === 'r2')!.term_end).toBe('2027-12-31'); // roles untouched
    expect(f.tables.br_audit.some((a) => a.action === 'connector_revoked')).toBe(true);
  });
});

describe('Saving AI permissions', () => {
  test('saved to settings, audited with before and after', async () => {
    const f = board();
    const org = { id: 'org-a', is_demo: false, settings: {} };
    const r = await saveAiPolicy(f.db, { org, actor: pres, input: { mode: 'boardroom_ai_personal', personal: { bylaws: true } }, nowIso: NOW });
    expect(r.policy.mode).toBe('boardroom_ai_personal');
    const saved = f.tables.br_orgs.find((o) => o.id === 'org-a')!.settings.ai_permissions;
    expect(saved.personal).toEqual({ ...NONE, bylaws: true });
    expect(saved.updated_by).toBe('pres@x.org');
    const a = f.tables.br_audit.find((x) => x.action === 'ai_permissions_set')!;
    expect(a.detail.from.mode).toBe('records_only'); // a new club's default
    expect(a.detail.to.mode).toBe('boardroom_ai_personal');
  });
  test('rejects anything that isn’t a choice; the sample club saves nothing', async () => {
    const f = board();
    await expect(saveAiPolicy(f.db, { org: { id: 'org-a', is_demo: false, settings: {} }, actor: pres, input: { mode: 'everything' }, nowIso: NOW })).rejects.toThrow(/three options/);
    const r = await saveAiPolicy(f.db, { org: { id: 'org-a', is_demo: true, settings: {} }, actor: pres, input: { mode: 'records_only' }, nowIso: NOW });
    expect(r.preview).toBe(true);
    expect(f.writes).toEqual([]);
  });
});

describe('operator access and the access review', () => {
  test('who counts as ClubMode’s own access', () => {
    expect(operatorKind({ isOwnerEmail: true, isDemo: false, hasSeat: true, roles: [{ role: 'president' }] })).toBe('platform_owner');
    expect(operatorKind({ isOwnerEmail: true, isDemo: true, hasSeat: false, roles: [{ role: 'admin' }] })).toBeNull();
    expect(operatorKind({ isOwnerEmail: false, isDemo: false, hasSeat: false, roles: [{ role: 'admin' }] })).toBe('admin_without_seat');
    expect(operatorKind({ isOwnerEmail: false, isDemo: false, hasSeat: true, roles: [{ role: 'admin' }] })).toBeNull();
    expect(cleanReason('short')).toBeNull();
    expect(cleanReason('  Support request #12 from the secretary ')).toBe('Support request #12 from the secretary');
  });
  test('former people with a live sign-in are flagged; removed-today people are not current', () => {
    const people = [
      { id: 'a', name: 'Current', email: 'a@x', roles: [{ role: 'director', voting: true, term_start: '2025-01-01', term_end: '2027-02-01' }] },
      { id: 'b', name: 'Former', email: 'b@x', cal_token: 'x', roles: [{ role: 'director', voting: true, term_start: '2020-01-01', term_end: '2025-01-01' }] },
      { id: 'c', name: 'Removed', email: 'c@x', access_removed_on: TODAY, roles: [{ role: 'director', voting: true, term_start: '2020-01-01', term_end: TODAY }] },
    ];
    const r = accessReview(people as any, TODAY, new Set(['c@x']));
    expect(r.activeDirectors).toBe(1);
    expect(r.leftovers.map((x) => x.name).sort()).toEqual(['Former', 'Removed']);
    expect(r.expiring.map((x) => x.name)).toEqual(['Current']);
  });
});

describe('"Keep out of AI": a marked record never reaches any AI (boardroom_023)', () => {
  const org = real({ mode: 'boardroom_ai_personal', personal: ALL });
  const can = { finance: true, restricted: true };
  const ask = aiViewer({ org, can }, 'native'); // Ask the Club, drafting tools
  const mcp = aiViewer({ org, can }, 'connector'); // a director's own Claude or ChatGPT
  const dec = (id: string, ai_excluded = false) => ({ id, org_id: 'org-a', title: `Pool heater ${id}`, resolution: 'Approve the pool heater bid.', decided_on: '2026-11-01', status: 'adopted', review_status: 'approved', restricted: false, ai_excluded });
  const min = (id: string, ai_excluded = false) => ({ id, org_id: 'org-a', title: 'November minutes', meeting_date: '2026-11-01', body: 'The board discussed the pool heater.', status: 'approved', ai_excluded });
  const snap = {
    decisions: [dec('d-open'), dec('d-kept', true)],
    minutes: [min('m-open'), min('m-kept', true)],
    meeting: { id: 'mt', org_id: 'org-a', kind: 'regular', agenda: [{ title: 'Pool heater' }, { title: 'Pool heater lawsuit', ai_excluded: true }] },
    motions: [{ id: 'mo-open', org_id: 'org-a', title: 'Pool heater' }, { id: 'mo-kept', org_id: 'org-a', title: 'Pool heater settlement', ai_excluded: true }],
  };
  for (const [name, v] of [['Ask the Club', ask], ['the connector (MCP)', mcp]] as const) {
    test(`${name}: retrieval leaves out every marked record`, () => {
      const r = retrieveForAi(snap as any, v, 'pool heater');
      expect(r.blocked).toBe(false);
      expect(r.decisions.map((d) => d.id)).toEqual(['d-open']);
      expect(r.minutes.map((m) => m.id)).toEqual(['m-open']);
      expect(r.agenda.map((a) => a.title)).toEqual(['Pool heater']);
      expect(r.motions.map((m) => m.id)).toEqual(['mo-open']);
      expect(JSON.stringify(r)).not.toMatch(/lawsuit|settlement|d-kept|m-kept/);
    });
  }
  test('each predicate refuses a marked record, on every channel', () => {
    for (const v of [ask, mcp]) {
      expect(decisionForAi(dec('x', true), v)).toBe(false);
      expect(minutesForAi(min('x', true), v)).toBe(false);
      expect(motionForAi({ title: 't', org_id: 'org-a', ai_excluded: true }, v)).toBe(false);
      expect(attachmentForAi({ org_id: 'org-a', kind: 'bid', title: 'Bid', ai_excluded: true }, v)).toBe(false);
      // A paper under a marked agenda item or motion is kept out with it.
      expect(attachmentForAi({ org_id: 'org-a', kind: 'bid', title: 'Bid', agenda: { ai_excluded: true } }, v)).toBe(false);
      expect(attachmentForAi({ org_id: 'org-a', kind: 'bid', title: 'Bid', motion: { ai_excluded: true } }, v)).toBe(false);
      expect(attachmentForAi({ org_id: 'org-a', kind: 'bid', title: 'Bid' }, v)).toBe(true);
    }
    expect(agendaForAi({ title: 't', ai_excluded: true })).toBe(false);
  });
  test('marked records stay out even on a club that shares everything', () => {
    const everything = aiViewer({ org: real({ mode: 'boardroom_ai_personal', personal: ALL }), can }, 'connector');
    expect(decisionForAi(dec('x', true), everything)).toBe(false);
  });
  test('upload: a ticked box means the file is read without AI (extract route)', () => {
    const aiClub = real({ mode: 'boardroom_ai', personal: NONE });
    expect(uploadAiAllowed(aiClub, undefined)).toBe(true);
    for (const ticked of ['1', 'true', 'on', true]) expect(uploadAiAllowed(aiClub, ticked)).toBe(false);
    expect(uploadAiAllowed(real(), undefined)).toBe(false); // a new club: Records only
    expect(keepOutTicked('0')).toBe(false);
    expect(keepOutTicked('')).toBe(false);
  });
});

describe('Removing someone ends every sign-in at once (boardroom_025)', () => {
  const KEY = 'k';
  const devices = (f: ReturnType<typeof board>, email: string) => f.tables.br_user_security?.find((r) => r.email === email)?.devices_epoch ?? 0;
  test('Remove access now: remembered device refused, website sessions ended, connector tokens revoked', async () => {
    const f = board();
    // Dana passed a sign-in code yesterday: this browser is remembered at her current epoch (0).
    const cookie = deviceToken(KEY, 'user-dana', devices(f, 'dana@x.org'), Date.parse(NOW) + 29 * 86400_000);
    expect(deviceTokenValid(KEY, cookie, 'user-dana', devices(f, 'dana@x.org'), Date.parse(NOW))).toBe(true);
    const r = await removeAccessNow(f.db, { orgId: 'org-a', isDemo: false, actor: pres, personId: 'p-dir', today: TODAY, nowIso: NOW });
    expect(r.ok).toBe(true);
    // The same cookie no longer opens anything: the epoch moved on.
    expect(devices(f, 'dana@x.org')).toBe(1);
    expect(deviceTokenValid(KEY, cookie, 'user-dana', devices(f, 'dana@x.org'), Date.parse(NOW))).toBe(false);
    expect(f.rpcCalls).toEqual([{ fn: 'br_end_sessions', args: { p_email: 'dana@x.org' } }]);
    expect(f.tables.mcp_oauth_grants.filter((g) => g.used_at === NOW).map((g) => g.hash).sort()).toEqual(['a1', 'f1']);
    const a = f.tables.br_audit.find((x) => x.action === 'access_removed')!;
    expect(a.detail.website_sessions_ended).toBe(2);
    expect(a.detail.devices_forgotten).toBe(true);
  });
  test('the same helper (used for a role ended and for a deleted club) does all three, and repeats safely', async () => {
    const f = board();
    const first = await endSignins(f.db, ' Dana@X.org ', NOW);
    expect(first.tokens).toBe(2);
    expect(first.sessions).toBe(2);
    const again = await endSignins(f.db, 'dana@x.org', NOW);
    expect(again.tokens).toBe(0); // already revoked
    expect(devices(f, 'dana@x.org')).toBe(2);
  });
  test('a preview (or the sample club) ends nothing', async () => {
    const f = board();
    await removeAccessNow(f.db, { orgId: 'org-a', isDemo: false, actor: pres, personId: 'p-dir', today: TODAY, nowIso: NOW, preview: true });
    expect(f.rpcCalls).toEqual([]);
    expect(devices(f, 'dana@x.org')).toBe(0);
  });
});

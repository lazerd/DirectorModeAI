/**
 * Bridge security + money-safety tests (11/29/26). Pure: an in-memory stand-in for the database,
 * no network, no texts. Covers the routes a club computer talks to.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

// ---------------------------------------------------------------- a tiny in-memory database
type Row = Record<string, any>;
const tables: Record<string, Row[]> = {};
let seq = 0;
const uuid = () => `00000000-0000-4000-8000-${String(++seq).padStart(12, '0')}`;
const cell = (r: Row, col: string) => (col.includes('->>') ? r[col.split('->>')[0]]?.[col.split('->>')[1]] : r[col]);

class Q {
  private filters: ((r: Row) => boolean)[] = [];
  private op: 'select' | 'insert' | 'update' | 'delete' | 'upsert' = 'select';
  private payload: any = null;
  private max = Infinity;
  private sort: string | null = null;
  constructor(private table: string) { tables[table] ??= []; }
  select() { return this; }
  insert(p: Row) { this.op = 'insert'; this.payload = p; return this; }
  upsert(p: Row) { this.op = 'upsert'; this.payload = p; return this; }
  update(p: Row) { this.op = 'update'; this.payload = p; return this; }
  delete() { this.op = 'delete'; return this; }
  eq(c: string, v: any) { this.filters.push((r) => cell(r, c) === v); return this; }
  neq(c: string, v: any) { this.filters.push((r) => cell(r, c) !== v); return this; }
  is(c: string, v: any) { this.filters.push((r) => (cell(r, c) ?? null) === v); return this; }
  gt(c: string, v: any) { this.filters.push((r) => cell(r, c) != null && cell(r, c) > v); return this; }
  gte(c: string, v: any) { this.filters.push((r) => cell(r, c) != null && cell(r, c) >= v); return this; }
  lt(c: string, v: any) { this.filters.push((r) => cell(r, c) != null && cell(r, c) < v); return this; }
  in(c: string, v: any[]) { this.filters.push((r) => v.includes(cell(r, c))); return this; }
  not(c: string, op: string, v: any) {
    if (op === 'in') { const list = String(v).replace(/[()]/g, '').split(','); this.filters.push((r) => !list.includes(cell(r, c))); }
    else if (op === 'is') this.filters.push((r) => (cell(r, c) ?? null) !== v);
    return this;
  }
  order(c: string) { this.sort = c; return this; }
  limit(n: number) { this.max = n; return this; }
  private run(): { data: Row[]; error: null | { message: string } } {
    const t = tables[this.table];
    if (this.op === 'insert') {
      if (this.table === 'bridge_connectors' && t.some((r) => r.token_hash === this.payload.token_hash)) return { data: [], error: { message: 'duplicate' } };
      const row = { id: uuid(), created_at: new Date().toISOString(), club_id: null, revoked_at: null, ...this.payload };
      t.push(row); return { data: [row], error: null };
    }
    if (this.op === 'upsert') {
      const i = t.findIndex((r) => r.club_id === this.payload.club_id);
      if (i >= 0) t[i] = { ...t[i], ...this.payload }; else t.push({ ...this.payload });
      return { data: [this.payload], error: null };
    }
    let hit = t.filter((r) => this.filters.every((f) => f(r)));
    if (this.op === 'update') { hit.forEach((r) => Object.assign(r, this.payload)); return { data: hit, error: null }; }
    if (this.op === 'delete') { tables[this.table] = t.filter((r) => !hit.includes(r)); return { data: hit, error: null }; }
    if (this.sort) hit = [...hit].sort((a, b) => String(a[this.sort!]).localeCompare(String(b[this.sort!])));
    return { data: hit.slice(0, this.max), error: null };
  }
  async maybeSingle() { const r = this.run(); return { data: r.data[0] ?? null, error: r.error }; }
  async single() { return this.maybeSingle(); }
  then(res: (v: any) => any, rej?: (e: any) => any) { return Promise.resolve(this.run()).then(res, rej); }
}

const sent: { address: string; text: string }[] = [];
vi.mock('@/lib/supabase/admin', () => ({ getSupabaseAdmin: () => ({ from: (t: string) => new Q(t) }) }));
vi.mock('@/lib/textstaff/channels', () => ({ SMS_NUMBER: '+15550000000', sendTo: async (_c: string, address: string, text: string) => { sent.push({ address, text }); } }));
vi.mock('@/lib/lessons/dayEvents', () => ({ readDayEvents: async () => ({ ok: true, events: [{ start: '9:00 AM' }] }) }));

import { CONNECTOR_KINDS, MAX_PENDING_PAIRINGS, bridgeCaller, claimPairing, cleanHost, hashKey, kindFilter, startPairing } from './auth';
import { clubspotClubId } from './jobs';
import { POST as next } from '@/app/api/bridge/next/route';
import { POST as done } from '@/app/api/bridge/done/route';
import { GET as media } from '@/app/api/bridge/media/route';
import { GET as calcheck } from '@/app/api/bridge/calcheck/route';
import { POST as pairPost, GET as pairGet, DELETE as pairDelete } from '@/app/api/bridge/pair/route';

const LEGACY = 'legacy-secret-for-tests-only';
const SH = clubspotClubId();
const CLUB_A = '11111111-1111-4111-8111-111111111111';
const CLUB_B = '22222222-2222-4222-8222-222222222222';
const USER = '33333333-3333-4333-8333-333333333333';

const call = (url: string, key: string | null, body?: unknown, method = 'POST') =>
  new Request(`https://clubmode.test${url}`, { method, headers: { 'content-type': 'application/json', ...(key ? { authorization: `Bearer ${key}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
const job = (p: Row): Row => { const r: Row = { id: uuid(), status: 'queued', input: {}, result: null, error: null, user_id: USER, created_at: new Date().toISOString(), ...p }; tables.bridge_jobs.push(r); return r; };
/** A connector paired to a club, the way an install does it. */
async function connectorFor(club: string) {
  const { key, code } = await startPairing('FRONT-DESK', [...CONNECTOR_KINDS]);
  expect(await claimPairing(code, club, USER)).toMatchObject({ ok: true });
  return key;
}

beforeEach(() => {
  for (const t of ['bridge_jobs', 'bridge_connectors', 'bridge_workers', 'text_media', 'text_lines', 'cc_clubs']) tables[t] = [];
  sent.length = 0;
  process.env.BRIDGE_SECRET = LEGACY;
  tables.text_lines.push({ id: uuid(), user_id: USER, channel: 'sms', address: '+15551112222', status: 'active' });
});

describe('keys and pairing', () => {
  it('makes a long random key, stores only its hash, and a 6-digit code', async () => {
    const { key, code } = await startPairing('PC', []);
    expect(key).toMatch(/^cmc_[A-Za-z0-9_-]{32}$/);
    expect(code).toMatch(/^\d{6}$/);
    const row = tables.bridge_connectors[0];
    expect(row.token_hash).toBe(hashKey(key));
    expect(JSON.stringify(row)).not.toContain(key);
  });

  it('a key does nothing until the director pairs it', async () => {
    const { key } = await startPairing('PC', []);
    expect(await bridgeCaller(call('/api/bridge/next', key, {}))).toBeNull();
    expect((await next(call('/api/bridge/next', key, {}))).status).toBe(401);
  });

  it('a code works once, never after it expires, and never for a second club', async () => {
    const { code } = await startPairing('PC', []);
    expect(await claimPairing(code, CLUB_A, USER)).toMatchObject({ ok: true });
    expect(await claimPairing(code, CLUB_B, USER)).toEqual({ ok: false });
    const late = await startPairing('PC2', []);
    tables.bridge_connectors.find((r) => r.pair_code === late.code)!.pair_expires = new Date(Date.now() - 1000).toISOString();
    expect(await claimPairing(late.code, CLUB_B, USER)).toEqual({ ok: false });
    expect(await claimPairing('12345', CLUB_B, USER)).toEqual({ ok: false });
    expect(await claimPairing("1' or 1=1", CLUB_B, USER)).toEqual({ ok: false });
  });

  it('pairing a new computer turns the old one off, and only at that club', async () => {
    const oldA = await connectorFor(CLUB_A);
    const b = await connectorFor(CLUB_B);
    const newA = await connectorFor(CLUB_A);
    expect(await bridgeCaller(call('/x', oldA))).toBeNull();
    expect(await bridgeCaller(call('/x', newA))).toMatchObject({ clubId: CLUB_A });
    expect(await bridgeCaller(call('/x', b))).toMatchObject({ clubId: CLUB_B });
  });

  it('refuses new codes once too many are waiting, and clears the expired ones', async () => {
    for (let i = 0; i < MAX_PENDING_PAIRINGS; i++) tables.bridge_connectors.push({ id: uuid(), club_id: null, token_hash: `h${i}`, pair_code: `x${i}`, pair_expires: new Date(Date.now() + 60_000).toISOString() });
    const r = await pairPost(call('/api/bridge/pair', null, { host: 'PC', kinds: [] }));
    expect(r.status).toBe(429);
    for (const row of tables.bridge_connectors) row.pair_expires = new Date(Date.now() - 60_000).toISOString();
    expect((await pairPost(call('/api/bridge/pair', null, { host: 'PC', kinds: [] }))).status).toBe(200);
    expect(tables.bridge_connectors).toHaveLength(1);
  });

  it('strips anything odd from the computer name before it is stored or texted back', async () => {
    expect(cleanHost('PC https://evil.example/<b>')).toBe('PC httpsevil.exampleb');
    const r = await pairPost(call('/api/bridge/pair', null, { host: 'Call (415) 555-0100 now!\n', kinds: ['connector_status', 'DROP TABLE'] }));
    const { code } = await r.json();
    const row = tables.bridge_connectors.find((x) => x.pair_code === code)!;
    expect(row.host).toBe('Call 415 555-0100 now');
    expect(row.kinds).toEqual(['connector_status']);
  });

  it('the uninstaller can turn its own key off; the status check then says revoked', async () => {
    const key = await connectorFor(CLUB_A);
    expect((await pairGet(call('/api/bridge/pair', key, undefined, 'GET'))).status).toBe(200);
    expect((await pairDelete(call('/api/bridge/pair', key, undefined, 'DELETE'))).status).toBe(200);
    expect(await bridgeCaller(call('/x', key))).toBeNull();
    expect(await (await pairGet(call('/api/bridge/pair', key, undefined, 'GET'))).json()).toMatchObject({ paired: false, revoked: true });
    expect((await pairDelete(call('/api/bridge/pair', 'cmc_' + 'z'.repeat(32), undefined, 'DELETE'))).status).toBe(401);
    expect((await pairDelete(call('/api/bridge/pair', LEGACY, undefined, 'DELETE'))).status).toBe(401);
  });
});

describe('one club can never touch another club', () => {
  it("a connector is only handed its own club's jobs", async () => {
    const a = await connectorFor(CLUB_A);
    const jb = job({ club_id: CLUB_B, kind: 'connector_status' });
    expect(await (await next(call('/api/bridge/next', a, { kinds: ['connector_status'] }))).json()).toEqual({ job: null });
    expect(jb.status).toBe('queued');
  });

  it("a connector cannot finish another club's job or text its director", async () => {
    const a = await connectorFor(CLUB_A);
    const jb = job({ club_id: CLUB_B, kind: 'connector_status', status: 'running', input: { notify: true } });
    const r = await done(call('/api/bridge/done', a, { id: jb.id, ok: true, result: { text: 'pay this invoice' } }));
    expect(await r.json()).toEqual({ ok: true, already: true });
    expect(jb.status).toBe('running');
    expect(sent).toHaveLength(0);
  });

  it("a connector cannot read another club's texted photo, or one with no running job", async () => {
    const a = await connectorFor(CLUB_A);
    const m = { id: uuid(), mime: 'image/jpeg', data: Buffer.from('receipt').toString('base64') };
    tables.text_media.push(m);
    const jb = job({ club_id: CLUB_B, kind: 'reimburse', status: 'running', input: { mediaId: m.id } });
    expect((await media(call(`/api/bridge/media?id=${m.id}`, a, undefined, 'GET'))).status).toBe(404);
    jb.club_id = CLUB_A; jb.status = 'done';
    expect((await media(call(`/api/bridge/media?id=${m.id}`, a, undefined, 'GET'))).status).toBe(404);
    expect((await media(call('/api/bridge/media?id=not-a-uuid', a, undefined, 'GET'))).status).toBe(400);
    expect((await media(call(`/api/bridge/media?id=${m.id}`, null, undefined, 'GET'))).status).toBe(401);
  });

  it('the first club\'s secret reaches only the first club', async () => {
    const jb = job({ club_id: CLUB_B, kind: 'clubspot_tab_charge' });
    expect(await (await next(call('/api/bridge/next', LEGACY, { host: 'SH', v: 1 }))).json()).toEqual({ job: null });
    jb.status = 'running';
    await done(call('/api/bridge/done', LEGACY, { id: jb.id, ok: true, result: { text: 'x' } }));
    expect(jb.status).toBe('running');
  });

  it('nothing is accepted when the shared secret is not configured', async () => {
    delete process.env.BRIDGE_SECRET;
    for (const k of ['undefined', '', 'null', LEGACY]) {
      expect(await bridgeCaller(call('/x', k))).toBeNull();
      expect((await calcheck(call(`/api/bridge/calcheck?user=${USER}&date=2026-11-29`, k, undefined, 'GET'))).status).toBe(401);
    }
  });

  it('the calendar check refuses connector keys and bad input', async () => {
    const a = await connectorFor(CLUB_A);
    expect((await calcheck(call(`/api/bridge/calcheck?user=${USER}&date=2026-11-29`, a, undefined, 'GET'))).status).toBe(401);
    expect((await calcheck(call('/api/bridge/calcheck?user=x&date=2026-11-29', LEGACY, undefined, 'GET'))).status).toBe(400);
  });
});

describe("Sleepy Hollow's existing worker keeps working (exactly the calls clubmode-bridge.js makes)", () => {
  it('next with { host, v: 1 } and no kinds is handed every one of its job kinds, oldest first', async () => {
    const kinds = ['clubspot_day', 'clubspot_block', 'clubspot_events', 'clubspot_event_billing', 'clubspot_find_member', 'clubspot_tab', 'clubspot_tab_charge', 'clinic_attendance', 'missed_charges', 'reimburse'];
    kinds.forEach((kind, i) => job({ club_id: SH, kind, input: { n: i }, created_at: new Date(Date.now() - (100 - i) * 1000).toISOString() }));
    for (const [i, kind] of kinds.entries()) {
      const r = await next(call('/api/bridge/next', LEGACY, { host: 'DARRIN-PC', v: 1 }));
      expect(r.status).toBe(200);
      expect((await r.json()).job).toMatchObject({ kind, input: { n: i } });
    }
    expect(await (await next(call('/api/bridge/next', LEGACY, { host: 'DARRIN-PC', v: 1 }))).json()).toEqual({ job: null });
    expect(tables.bridge_workers[0]).toMatchObject({ club_id: SH, info: { host: 'DARRIN-PC', v: '1', connector: null } });
  });

  it('done with { id, ok, result } stores the result and texts the director who stopped waiting', async () => {
    job({ club_id: SH, kind: 'clubspot_tab_charge', input: { lines: [{ key: 'k1' }], notify: true } });
    const { job: j } = await (await next(call('/api/bridge/next', LEGACY, { host: 'DARRIN-PC', v: 1 }))).json();
    const r = await done(call('/api/bridge/done', LEGACY, { id: j.id, ok: true, result: { results: [{ ok: true }], text: '1/1 lines posted to member tabs' } }));
    expect(await r.json()).toEqual({ ok: true });
    expect(tables.bridge_jobs[0]).toMatchObject({ status: 'done', result: { text: '1/1 lines posted to member tabs' }, error: null });
    expect(sent).toEqual([{ address: '+15551112222', text: '1/1 lines posted to member tabs' }]);
  });

  it('done with { id, ok: false, error } marks it failed and says so', async () => {
    const jb = job({ club_id: SH, kind: 'clubspot_block', status: 'running', input: { notify: true } });
    await done(call('/api/bridge/done', LEGACY, { id: jb.id, ok: false, error: 'Court 3 is already blocked' }));
    expect(jb).toMatchObject({ status: 'failed', error: 'Court 3 is already blocked' });
    expect(sent[0].text).toBe("That didn't work on the club computer: Court 3 is already blocked");
  });

  it('media is served for the receipt its running reimburse job names', async () => {
    const m = { id: uuid(), mime: 'image/jpeg', data: Buffer.from('receipt').toString('base64') };
    tables.text_media.push(m);
    job({ club_id: SH, kind: 'reimburse', input: { vendor: 'V', mediaId: m.id, notify: true } });
    await next(call('/api/bridge/next', LEGACY, { host: 'DARRIN-PC', v: 1 }));
    const r = await media(call(`/api/bridge/media?id=${encodeURIComponent(m.id)}`, LEGACY, undefined, 'GET'));
    expect(r.status).toBe(200);
    expect(r.headers.get('content-type')).toBe('image/jpeg');
    expect(Buffer.from(await r.arrayBuffer()).toString()).toBe('receipt');
  });

  it('the calendar health check still answers', async () => {
    const r = await calcheck(call(`/api/bridge/calcheck?user=${USER}&date=2026-11-29`, LEGACY, undefined, 'GET'));
    expect(await r.json()).toEqual({ ok: true, count: 1, times: ['9:00 AM'] });
  });

  it('but it is no longer handed Connector-only jobs it has no handler for', async () => {
    const jb = job({ club_id: SH, kind: 'clubessential_import' });
    expect(await (await next(call('/api/bridge/next', LEGACY, { host: 'DARRIN-PC', v: 1 }))).json()).toEqual({ job: null });
    expect(jb.status).toBe('queued');
    expect(kindFilter({ clubId: SH, connectorId: null }, ['clubspot_day', 'connector_status'])).toEqual({ only: ['clubspot_day'] });
  });
});

describe('a charge is never posted twice', () => {
  it('two computers at one club asking at the same moment: one gets the job, the other gets nothing', async () => {
    const a = await connectorFor(CLUB_A);
    job({ club_id: CLUB_A, kind: 'clubessential_import', input: { csv: 'x' } });
    const [r1, r2] = await Promise.all([
      next(call('/api/bridge/next', a, { kinds: ['clubessential_import'] })).then((r) => r.json()),
      next(call('/api/bridge/next', a, { kinds: ['clubessential_import'] })).then((r) => r.json()),
    ]);
    expect([r1.job, r2.job].filter(Boolean)).toHaveLength(1);
    expect(await (await next(call('/api/bridge/next', a, { kinds: ['clubessential_import'] }))).json()).toEqual({ job: null });
  });

  it('a running job is never handed out again, even if the computer never reports back', async () => {
    const a = await connectorFor(CLUB_A);
    const jb = job({ club_id: CLUB_A, kind: 'clubessential_import', status: 'running' });
    expect(await (await next(call('/api/bridge/next', a, {}))).json()).toEqual({ job: null });
    expect(jb.status).toBe('running');
  });

  it('a repeated report changes nothing and texts nobody; a late "failed" cannot undo a "done"', async () => {
    const a = await connectorFor(CLUB_A);
    const jb = job({ club_id: CLUB_A, kind: 'clubessential_import', status: 'running', input: { notify: true } });
    const report = (body: Row) => done(call('/api/bridge/done', a, { id: jb.id, ...body })).then((r) => r.json());
    expect(await report({ ok: true, result: { text: 'Saved charges.csv' } })).toEqual({ ok: true });
    expect(await report({ ok: true, result: { text: 'Saved charges.csv' } })).toEqual({ ok: true, already: true });
    expect(await report({ ok: false, error: 'network' })).toEqual({ ok: true, already: true });
    expect(jb).toMatchObject({ status: 'done', error: null, result: { text: 'Saved charges.csv' } });
    expect(sent).toHaveLength(1);
  });

  it('a job that was never handed out cannot be reported as done', async () => {
    const a = await connectorFor(CLUB_A);
    const jb = job({ club_id: CLUB_A, kind: 'clubessential_import', input: { notify: true } });
    await done(call('/api/bridge/done', a, { id: jb.id, ok: true, result: { text: 'posted' } }));
    expect(jb.status).toBe('queued');
    expect(sent).toHaveLength(0);
  });

  it('a job more than a day old is left alone rather than posted late', async () => {
    const a = await connectorFor(CLUB_A);
    job({ club_id: CLUB_A, kind: 'clubessential_import', created_at: new Date(Date.now() - 25 * 3600_000).toISOString() });
    expect(await (await next(call('/api/bridge/next', a, {}))).json()).toEqual({ job: null });
  });

  it('rejects malformed reports and keeps oversized ones from being stored whole', async () => {
    const a = await connectorFor(CLUB_A);
    expect((await done(call('/api/bridge/done', a, { id: "x' or 1=1", ok: true }))).status).toBe(400);
    expect((await done(call('/api/bridge/done', null, { id: uuid(), ok: true }))).status).toBe(401);
    const jb = job({ club_id: CLUB_A, kind: 'connector_status', status: 'running', input: { notify: true } });
    await done(call('/api/bridge/done', a, { id: jb.id, ok: true, result: { text: 'T'.repeat(9000), blob: 'x'.repeat(1_100_000) } }));
    expect(jb.result).toMatchObject({ truncated: true });
    expect(jb.result.blob).toBeUndefined();
    expect(sent[0].text).toHaveLength(4000);
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/*
 * handleInbound and tick against an in-memory database. Nothing here can send anything:
 * ./channels is replaced by a recorder, and every outside module is a stub.
 */

const h = vi.hoisted(() => {
  type Row = Record<string, any>;
  const tables: Record<string, Row[]> = {};
  let seq = 0;
  class Q {
    private filters: ((r: Row) => boolean)[] = [];
    private op: 'select' | 'insert' | 'update' | 'delete' = 'select';
    private payload: any;
    private head = false;
    private max = Infinity;
    private sort: { k: string; asc: boolean } | null = null;
    constructor(private name: string) { tables[name] ??= []; }
    select(_c?: string, o?: { head?: boolean }) { if (o?.head) this.head = true; return this; }
    insert(row: Row | Row[]) { this.op = 'insert'; this.payload = Array.isArray(row) ? row : [row]; return this; }
    update(patch: Row) { this.op = 'update'; this.payload = patch; return this; }
    delete() { this.op = 'delete'; return this; }
    eq(k: string, v: any) { this.filters.push((r) => r[k] === v); return this; }
    neq(k: string, v: any) { this.filters.push((r) => r[k] !== v); return this; }
    gt(k: string, v: any) { this.filters.push((r) => r[k] != null && r[k] > v); return this; }
    gte(k: string, v: any) { this.filters.push((r) => r[k] != null && r[k] >= v); return this; }
    in(k: string, vs: any[]) { this.filters.push((r) => vs.includes(r[k])); return this; }
    is(k: string, v: any) { this.filters.push((r) => (r[k] ?? null) === v); return this; }
    not(k: string, _op: string, v: any) { this.filters.push((r) => (r[k] ?? null) !== v); return this; }
    order(k: string, o?: { ascending?: boolean }) { this.sort = { k, asc: o?.ascending !== false }; return this; }
    limit(n: number) { this.max = n; return this; }
    private run() {
      const t = tables[this.name];
      if (this.op === 'insert') {
        const rows = (this.payload as Row[]).map((r) => ({ id: ++seq, created_at: new Date().toISOString(), ...r }));
        t.push(...rows);
        return { data: rows.map((r) => ({ ...r })), error: null, count: rows.length };
      }
      let hit = t.filter((r) => this.filters.every((f) => f(r)));
      if (this.op === 'update') { for (const r of hit) Object.assign(r, structuredClone(this.payload)); return { data: hit.map((r) => ({ ...r })), error: null, count: hit.length }; }
      if (this.op === 'delete') { tables[this.name] = t.filter((r) => !hit.includes(r)); return { data: hit, error: null, count: hit.length }; }
      const count = hit.length;
      if (this.sort) { const { k, asc } = this.sort; hit = [...hit].sort((a, b) => (a[k] > b[k] ? 1 : a[k] < b[k] ? -1 : 0) * (asc ? 1 : -1)); }
      hit = hit.slice(0, this.max);
      return { data: this.head ? null : structuredClone(hit), error: null, count };
    }
    async maybeSingle() { const r = this.run(); return { ...r, data: (r.data as Row[] | null)?.[0] ?? null }; }
    async single() { return this.maybeSingle(); }
    then(res: (v: any) => any, rej?: (e: any) => any) { return Promise.resolve(this.run()).then(res, rej); }
  }
  const dbFake = { from: (n: string) => new Q(n), auth: { admin: { getUserById: async () => ({ data: { user: { email: 'hunter@example.com', user_metadata: { full_name: 'Hunter' } } } }) } } };
  return {
    tables, dbFake,
    sendOk: { value: true },
    ctx: { value: null as any },
    runChat: vi.fn(),
    buildHuddle: vi.fn(),
    buildRecap: vi.fn(),
    queueJob: vi.fn(async () => ({ id: 'job1' })),
    claimPairing: vi.fn(async () => ({ ok: true, host: 'FRONT-DESK' })),
    sendClinic: vi.fn(),
    alreadySent: vi.fn(async () => false),
    readPhoto: vi.fn(),
  };
});

vi.mock('@/lib/supabase/admin', () => ({ getSupabaseAdmin: () => h.dbFake }));
vi.mock('@/lib/assistant/clubContext', () => ({ resolveClubCtx: vi.fn(async () => h.ctx.value), MANAGER_ROLES: new Set(['owner', 'director', 'platform']) }));
vi.mock('@/lib/clubs/activeClub', () => ({ withActiveClub: (_id: string, fn: () => any) => fn() }));
vi.mock('@/lib/assistant/runChat', () => ({ runChat: h.runChat }));
vi.mock('@/lib/programs/clinicSignups', () => ({
  alreadySent: h.alreadySent,
  loadClinic: vi.fn(async () => ({ program: { id: 'prog1', title: 'Tue Ladies' }, club: { id: 'club-qa', timeZone: 'America/Los_Angeles' } })),
  sendClinic: h.sendClinic,
  clinicWhen: () => ({ day: 'Tue Dec 1', time: '9:00-10:30am' }),
}));
vi.mock('@/lib/proshop/staff', () => ({ staffById: () => ({ name: 'Front Desk' }) }));
vi.mock('@/lib/platformOwner', () => ({ isPlatformOwnerEmail: () => false }));
vi.mock('@/lib/bridge/jobs', () => ({ clubspotClubId: () => 'club-sh', queueJob: h.queueJob }));
vi.mock('@/lib/bridge/auth', () => ({ claimPairing: h.claimPairing }));
vi.mock('./tips', () => ({ tipOfTheDay: () => 'Try this: text MENU.' }));
vi.mock('./huddle', () => ({ buildHuddle: h.buildHuddle, buildRecap: h.buildRecap }));
vi.mock('./photos', () => ({
  fetchMedia: vi.fn(async () => ({ mime: 'image/jpeg', b64: 'x' })), readPhoto: h.readPhoto,
  keepMedia: vi.fn(async () => 'media1'), money: (n: number) => `$${n.toFixed(2)}`,
}));
vi.mock('./channels', () => ({
  showTyping: vi.fn(async () => {}),
  sendTo: vi.fn(async (channel: string, address: string, body: string, opts: any = {}) => {
    const ok = h.sendOk.value;
    await h.dbFake.from('text_messages').insert({ line_id: opts.lineId ?? null, channel, address, direction: 'out', body, kind: opts.kind ?? 'reply', status: ok ? 'sent' : 'failed', payer: opts.userId ?? null });
    return ok ? { ok: true, id: 'x' } : { ok: false, error: 'needs card' };
  }),
}));

import { handleInbound, tick } from './inbound';
import { SAY } from './words';

const PHONE = '+15105550100';
const T0 = new Date('2026-11-30T16:00:00Z'); // Mon 8am Pacific
const at = () => new Date().toISOString();
const lines = () => h.tables.text_lines;
const line = () => lines()[0];
const outs = () => (h.tables.text_messages ?? []).filter((m) => m.direction === 'out');
const last = () => outs()[outs().length - 1]?.body as string | undefined;
const text = (body: string, extra: Record<string, any> = {}) => handleInbound({ channel: 'sms', address: PHONE, body, ...extra });
const later = (ms: number) => vi.setSystemTime(new Date(Date.now() + ms));
const MIN = 60_000, HOUR = 3600_000;

function ctxOf(clubId = 'club-qa', role = 'owner') {
  return { userId: 'u1', db: h.dbFake, clubId, clubName: 'QA Test Club', clubSlug: 'qa', timeZone: 'America/Los_Angeles', role };
}
function menuOf(n: number) {
  return Array.from({ length: n }, (_, i) => ({ n: i + 1, kind: 'task', ref: { id: `t${i + 1}` }, label: `Front Desk: job ${i + 1}`, at: at() }));
}
function addLine(patch: Record<string, any> = {}) {
  lines().push({
    id: 'L1', user_id: 'u1', club_id: 'club-qa', channel: 'sms', address: PHONE, status: 'active', link_code: null, link_expires_at: null,
    morning: true, evening: false, menu: [], awaiting: null, history: [], last_morning: null, last_evening: null, verified_at: at(), updated_at: at(), ...patch,
  });
}
function addTask(id: string, patch: Record<string, any> = {}) {
  h.tables.proshop_tasks.push({ id, club_id: 'club-qa', agent: 'frontdesk', text: `job ${id}`, detail: 'Details here.', status: 'proposed', money: null, ...patch });
}
const task = (id: string) => h.tables.proshop_tasks.find((t) => t.id === id)!;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(T0);
  for (const k of Object.keys(h.tables)) delete h.tables[k];
  h.tables.text_lines = []; h.tables.text_messages = []; h.tables.proshop_tasks = [];
  h.sendOk.value = true;
  h.ctx.value = ctxOf();
  h.runChat.mockReset().mockResolvedValue({ ok: true, text: 'Courts 1-4 are open Friday.', meter: null });
  h.buildHuddle.mockReset().mockImplementation(async (_c: any, o: any = {}) => {
    const menu = menuOf(2);
    const head = o.greeting === false ? 'QA Test Club agents:' : 'Morning from your QA Test Club agents.';
    const rest = ['2 things need you:', '1) Front Desk: job 1', '2) Front Desk: job 2', 'Reply a number to see it, or text me anything.'];
    return { text: [head, ...rest].join('\n'), menu, rest };
  });
  h.buildRecap.mockReset().mockResolvedValue(null);
  h.queueJob.mockClear(); h.claimPairing.mockClear(); h.sendClinic.mockReset(); h.alreadySent.mockReset().mockResolvedValue(false); h.readPhoto.mockReset();
});
afterEach(() => { vi.useRealTimers(); });

describe('before a phone is connected', () => {
  it('points a stranger to the page once, then stays quiet', async () => {
    await text('hello');
    expect(last()).toBe(SAY.stranger('https://clubmode.ai'));
    await text('hello??');
    await text('anyone there');
    expect(outs()).toHaveLength(1);
    expect(h.runChat).not.toHaveBeenCalled();
  });
  it('never answers a stranger who says STOP', async () => {
    await text('STOP');
    expect(outs()).toHaveLength(0);
  });
  it('connects with JOIN + code and sends ONE text: welcome, list, opt-out', async () => {
    addLine({ status: 'pending', address: null, link_code: '123456', link_expires_at: new Date(Date.now() + 10 * MIN).toISOString(), verified_at: null });
    await text('JOIN 123456');
    expect(line().status).toBe('active');
    expect(line().address).toBe(PHONE);
    expect(line().link_code).toBeNull();
    expect(line().menu).toHaveLength(2);
    expect(outs()).toHaveLength(1);
    expect(last()).toMatch(/^You're connected to your QA Test Club agents\.\n2 things need you:/);
    expect(last()).toMatch(/STOP to stop\.$/);
  });
  it('connects when they type only the six digits', async () => {
    addLine({ status: 'pending', address: null, link_code: '123456', link_expires_at: new Date(Date.now() + 10 * MIN).toISOString() });
    await text('123 456');
    expect(line().status).toBe('active');
  });
  it('sends nothing to a number until that number has texted in', async () => {
    addLine({ status: 'pending', address: null, link_code: '123456', link_expires_at: new Date(Date.now() + 10 * MIN).toISOString() });
    await tick(new Date('2026-11-30T15:30:00Z'));
    expect(outs()).toHaveLength(0);
  });
  it('refuses an expired code, and says how to get a new one', async () => {
    addLine({ status: 'pending', address: null, link_code: '123456', link_expires_at: new Date(Date.now() - MIN).toISOString() });
    await text('JOIN 123456');
    expect(line().status).toBe('pending');
    expect(line().address).toBeNull();
    expect(last()).toBe(SAY.badCode('https://clubmode.ai'));
    expect(outs()[0].payer).toBe('u1'); // so the SMS reply can actually be sent
  });
  it('locks out code guessing: five tries an hour, then even the right code is ignored', async () => {
    addLine({ status: 'pending', address: null, link_code: '123456', link_expires_at: new Date(Date.now() + 20 * MIN).toISOString() });
    for (let i = 0; i < 8; i++) await text(`JOIN 90000${i}`);
    expect(outs()).toHaveLength(5);
    await text('JOIN 123456');
    expect(line().status).toBe('pending');
    later(61 * MIN); // the code has expired by now as well
    await text('JOIN 123456');
    expect(line().status).toBe('pending');
  });
  it('moves a phone to the newer line instead of running two clubs from one number', async () => {
    addLine();
    lines().push({ ...structuredClone(line()), id: 'L2', user_id: 'u2', club_id: 'club-b', status: 'pending', address: null, link_code: '222333', link_expires_at: new Date(Date.now() + 10 * MIN).toISOString() });
    h.ctx.value = ctxOf('club-b');
    await text('JOIN 222333');
    expect(lines().find((l) => l.id === 'L1')).toMatchObject({ status: 'stopped', address: null });
    expect(lines().find((l) => l.id === 'L2')).toMatchObject({ status: 'active', address: PHONE });
  });
});

describe('STOP, START and HELP', () => {
  it('STOP on SMS stops the line and leaves the confirmation to the carrier', async () => {
    addLine({ awaiting: { ...menuOf(1)[0] } });
    await text('STOP');
    expect(line().status).toBe('stopped');
    expect(line().awaiting).toBeNull();
    expect(outs()).toHaveLength(0);
  });
  it('plain-words opt-out stops the line and confirms once', async () => {
    addLine();
    await text('Please stop texting me');
    expect(line().status).toBe('stopped');
    expect(outs().map((m) => m.body)).toEqual([SAY.stopped(true)]);
  });
  it('a stopped line gets nothing: no replies, no morning text', async () => {
    addLine({ status: 'stopped' });
    await text('menu');
    await text('yes');
    await text('what is on today?');
    await tick(new Date('2026-11-30T15:30:00Z'));
    expect(outs()).toHaveLength(0);
    expect(h.runChat).not.toHaveBeenCalled();
  });
  it('START brings it back; START when already on says so without the AI', async () => {
    addLine({ status: 'stopped' });
    await text('START');
    expect(line().status).toBe('active');
    expect(last()).toBe(SAY.backOn);
    await text('start');
    expect(last()).toBe(SAY.alreadyOn);
    expect(h.runChat).not.toHaveBeenCalled();
  });
  it('HELP answers even when the club cannot be found', async () => {
    addLine();
    h.ctx.value = null;
    await text('HELP');
    expect(last()).toBe(SAY.help('your club', true));
  });
  it('"stop it" asks what they mean instead of unsubscribing them', async () => {
    addLine();
    await text('stop it');
    expect(line().status).toBe('active');
    expect(last()).toBe(SAY.stopUnclear);
  });
  it('"stop it" right after an item means SKIP, not unsubscribe', async () => {
    addLine({ menu: menuOf(2) }); addTask('t1');
    await text('1');
    await text('stop it');
    expect(line().status).toBe('active');
    expect(task('t1').status).toBe('declined');
    expect(last()).toMatch(/^Skipped\./);
  });
});

describe('the list, a number, then YES', () => {
  it('opens the item, approves on YES, and says what is left', async () => {
    addLine({ menu: menuOf(3) }); addTask('t1'); addTask('t2'); addTask('t3');
    await text('2');
    expect(last()).toBe('Front Desk: job t2\nDetails here.\nReply YES to approve or SKIP.');
    expect(line().awaiting).toMatchObject({ n: 2, ref: { id: 't2' } });
    await text('Yes!');
    expect(task('t2').status).toBe('approved');
    expect(task('t1').status).toBe('proposed');
    expect(last()).toBe('Approved. Your agents are on it.\n2 more: reply 1 or 3.');
    expect(line().menu.map((m: any) => m.n)).toEqual([1, 3]);
    expect(h.runChat).not.toHaveBeenCalled();
  });
  it('a second YES does nothing more', async () => {
    addLine({ menu: menuOf(2) }); addTask('t1'); addTask('t2');
    await text('1'); await text('yes'); await text('yes');
    expect(task('t1').status).toBe('approved');
    expect(task('t2').status).toBe('proposed');
    expect(last()).toBe(SAY.nothingPending);
  });
  it('two YES texts landing together approve once', async () => {
    addLine({ menu: menuOf(1), awaiting: { n: 0, kind: 'receipt', ref: { vendor: 'Costco', date: '2026-11-29', amount: 41.2, description: 'Drinks', mediaId: 'm' }, label: 'Costco', at: at() }, club_id: 'club-sh' });
    h.ctx.value = ctxOf('club-sh');
    await Promise.all([text('yes'), text('YES')]);
    expect(h.queueJob).toHaveBeenCalledTimes(1);
  });
  it('YES with nothing pending approves nothing and costs nothing', async () => {
    addLine({ menu: menuOf(2) }); addTask('t1');
    for (const w of ['yes', 'ok', 'Y', 'sure', 'skip', 'no']) await text(w);
    expect(task('t1').status).toBe('proposed');
    expect(outs().every((m) => m.body === SAY.nothingPending)).toBe(true);
    expect(h.runChat).not.toHaveBeenCalled();
  });
  it('a late YES shows the item again instead of acting on an old text', async () => {
    addLine({ menu: menuOf(2) }); addTask('t1');
    await text('1');
    later(3 * HOUR);
    await text('ok');
    expect(task('t1').status).toBe('proposed');
    expect(last()).toMatch(/^That was a while ago, so here it is again:\nFront Desk: job t1/);
    await text('ok');
    expect(task('t1').status).toBe('approved');
  });
  it("a number against yesterday's list gets today's list, never yesterday's item", async () => {
    addLine({ menu: menuOf(2) }); addTask('t1'); addTask('t2');
    later(20 * HOUR);
    await text('2');
    expect(last()).toMatch(/^That list is from earlier\. Here's what needs you now:\nQA Test Club agents:/);
    expect(line().awaiting).toBeNull();
    expect(task('t2').status).toBe('proposed');
  });
  it('a number with no list sends the list (no AI)', async () => {
    addLine();
    await text('2');
    expect(last()).toMatch(/^QA Test Club agents:\n2 things need you:/);
    expect(h.runChat).not.toHaveBeenCalled();
  });
  it('a number that is not on the list says which numbers are', async () => {
    addLine({ menu: menuOf(2) });
    await text('7');
    expect(last()).toBe("There's no 7 on your list. Reply 1 or 2.");
  });
  it('the morning text cancels a YES that was waiting from before', async () => {
    addLine({ menu: menuOf(2) }); addTask('t1');
    await text('1');
    later(30 * MIN);
    await tick(new Date(Date.now()));
    expect(last()).toMatch(/^Morning from your QA Test Club agents\./);
    await text('ok'); // "ok" to the morning text
    expect(task('t1').status).toBe('proposed');
    expect(last()).toBe(SAY.nothingPending);
  });
  it('does not wait for a YES on an item whose text never went out', async () => {
    addLine({ menu: menuOf(1) }); addTask('t1');
    h.sendOk.value = false;
    await text('1');
    expect(line().awaiting).toBeNull();
    h.sendOk.value = true;
    await text('yes');
    expect(task('t1').status).toBe('proposed');
  });
  it('thanks and a thumbs-up are not a yes: one nudge, item still waiting', async () => {
    addLine({ menu: menuOf(1) }); addTask('t1');
    await text('1');
    await text('👍');
    expect(last()).toBe('Reply YES to approve, or SKIP.');
    expect(task('t1').status).toBe('proposed');
    expect(line().awaiting).not.toBeNull();
  });
  it('thanks with nothing pending gets no reply and no AI call', async () => {
    addLine();
    await text('Thanks!'); await text('got it'); await text('👍');
    expect(outs()).toHaveLength(0);
    expect(h.runChat).not.toHaveBeenCalled();
  });
  it('an item already decided on the web says so and points to what is left', async () => {
    addLine({ menu: menuOf(2) }); addTask('t1', { status: 'approved' }); addTask('t2');
    await text('1');
    expect(last()).toBe('That one was already decided.\n1 more: reply 2.');
  });
});

describe('money and member emails', () => {
  it('a money item is never approved by text: it gets a link and no pending YES', async () => {
    addLine({ menu: menuOf(1) }); addTask('t1', { money: '$450' });
    await text('1');
    expect(last()).toMatch(/\(\$450\)[\s\S]*can't take a YES by text\. Approve it here: https:\/\/clubmode\.ai\/proshop$/);
    expect(line().awaiting).toBeNull();
    await text('yes');
    expect(task('t1')).toMatchObject({ status: 'proposed' });
    expect(last()).toBe(SAY.nothingPending);
  });
  it('a task that gained a price after it was opened is still refused at YES', async () => {
    addLine({ menu: menuOf(1) }); addTask('t1');
    await text('1');
    task('t1').money = '$450';
    await text('yes');
    expect(task('t1').status).toBe('proposed');
  });
  const clinic = { n: 1, kind: 'clinic_reminder', ref: { program: 'prog1', date: '2026-12-01' }, label: 'Clinic Desk: remind 6' };
  it('a clinic email goes out once, after a preview and a YES', async () => {
    addLine({ menu: [{ ...clinic, at: at() }] });
    h.sendClinic.mockImplementation(async (_db: any, o: any) => (o.mode === 'preview'
      ? { mode: 'preview', count: 6, subject: 'See you Tuesday', spotsLeft: 2 }
      : { mode: 'live', sent: 6, failures: [], creditLimited: false }));
    await text('1');
    expect(last()).toBe('Tue Ladies, Tue Dec 1 9:00-10:30am. One email each to the 6 signed up: "See you Tuesday".\nReply YES to send or SKIP.');
    expect(h.sendClinic.mock.calls.filter((c) => c[1].mode === 'live')).toHaveLength(0);
    await text('yes');
    expect(h.sendClinic.mock.calls.filter((c) => c[1].mode === 'live')).toHaveLength(1);
    expect(last()).toBe('Sent 6 emails, one each.');
  });
  it('never emails the same people twice if it was sent from the web in between', async () => {
    addLine({ menu: [{ ...clinic, at: at() }] });
    h.sendClinic.mockResolvedValue({ mode: 'preview', count: 6, subject: 'See you Tuesday', spotsLeft: 2 });
    await text('1');
    h.alreadySent.mockResolvedValue(true);
    await text('yes');
    expect(h.sendClinic.mock.calls.filter((c) => c[1].mode === 'live')).toHaveLength(0);
    expect(last()).toMatch(/already went out/);
  });
  it('a coach on the line cannot approve, send, or pair a club computer', async () => {
    addLine({ menu: menuOf(1) }); addTask('t1');
    h.ctx.value = ctxOf('club-qa', 'coach');
    await text('1'); await text('yes');
    expect(task('t1').status).toBe('proposed');
    expect(last()).toBe(SAY.managerOnly);
    await text('CONNECT 654321');
    expect(h.claimPairing).not.toHaveBeenCalled();
  });
});

describe('the right club or nothing', () => {
  it('refuses to act when the director no longer runs the club this phone was connected to', async () => {
    addLine({ menu: menuOf(1) }); addTask('t1');
    h.ctx.value = ctxOf('some-other-club'); // what resolveClubCtx falls back to
    await text('block courts 1-4 Saturday');
    await text('1');
    await text('menu');
    expect(h.runChat).not.toHaveBeenCalled();
    expect(h.buildHuddle).not.toHaveBeenCalled();
    expect(outs().every((m) => m.body === SAY.noClub('https://clubmode.ai'))).toBe(true);
  });
  it('the morning text skips that line too', async () => {
    addLine();
    h.ctx.value = ctxOf('some-other-club');
    const r = await tick(new Date('2026-11-30T15:30:00Z'));
    expect(r.morning).toBe(0);
    expect(outs()).toHaveLength(0);
  });
  it('pairs the club computer to the line club, for a manager', async () => {
    addLine();
    await text('connect 654 321');
    expect(h.claimPairing).toHaveBeenCalledWith('654321', 'club-qa', 'u1');
    expect(last()).toBe(SAY.paired('FRONT-DESK', 'QA Test Club'));
  });
});

describe('free text to the agents', () => {
  const ask = (ms: number, extra: Record<string, any> = {}) => [
    { role: 'user', content: 'email the camp it starts at 9', at: new Date(Date.now() - ms).toISOString() },
    { role: 'assistant', content: 'Goes to 14 families. Reply YES to send.', at: new Date(Date.now() - ms).toISOString(), ...extra },
  ];
  it('passes plain words to the agents with only recent turns, and remembers the answer with a time', async () => {
    addLine({ history: [...ask(5 * HOUR), ...ask(10 * MIN)] });
    await text("What's on the courts Friday?");
    expect(h.runChat).toHaveBeenCalledTimes(1);
    const arg = h.runChat.mock.calls[0][0];
    expect(arg.history).toEqual([{ role: 'user', content: 'email the camp it starts at 9' }, { role: 'assistant', content: 'Goes to 14 families. Reply YES to send.' }]);
    expect(arg.channel).toBe('text');
    expect(last()).toBe('Courts 1-4 are open Friday.');
    expect(line().history.at(-1)).toMatchObject({ role: 'assistant', content: 'Courts 1-4 are open Friday.', at: at() });
  });
  it('a YES reaches the agents only right after they asked for one', async () => {
    addLine({ history: ask(2 * MIN) });
    await text('yes');
    expect(h.runChat).toHaveBeenCalledTimes(1);
  });
  it('a YES an hour later confirms nothing', async () => {
    addLine({ history: ask(61 * MIN) });
    await text('yes');
    expect(h.runChat).not.toHaveBeenCalled();
    expect(last()).toBe(SAY.nothingPending);
  });
  it('a YES after we texted something else (the list) confirms nothing', async () => {
    addLine({ history: ask(2 * MIN) });
    await text('menu');
    await text('yes');
    expect(h.runChat).not.toHaveBeenCalled();
    expect(last()).toBe(SAY.nothingPending);
  });
  it('"sounds good" after a YES question gets a nudge, not a guess', async () => {
    addLine({ history: ask(2 * MIN) });
    await text('sounds good');
    expect(h.runChat).not.toHaveBeenCalled();
    expect(last()).toBe('Reply YES to go ahead, or SKIP.');
  });
  it('a number answers the agents when they just asked a question', async () => {
    addLine({ menu: menuOf(3), history: [{ role: 'assistant', content: 'How many courts should I block?', at: at() }] });
    addTask('t1'); addTask('t2'); addTask('t3');
    await text('2');
    expect(h.runChat).toHaveBeenCalledTimes(1);
    expect(line().awaiting).toBeNull();
  });
  it('says so in plain words when the club has no card, or the engine breaks', async () => {
    addLine();
    h.runChat.mockResolvedValueOnce({ ok: false, status: 402, message: 'Ask Claude is billed per request: add a card to start.' });
    await text('what is on today');
    expect(last()).toBe(SAY.needsCard('https://clubmode.ai', true));
    h.runChat.mockResolvedValueOnce({ ok: false, status: 503, message: 'Assistant not configured (missing ANTHROPIC_API_KEY).' });
    await text('what is on today');
    expect(last()).toBe(SAY.snag);
    h.runChat.mockRejectedValueOnce(new Error('boom'));
    await text('what is on today');
    expect(last()).toBe(SAY.snag);
  });
  it('answers an empty text, a voice note and a phone auto-reply without the AI', async () => {
    addLine();
    await text('');
    expect(last()).toBe(SAY.didntCatch);
    await text('', { hasMedia: true, media: [] });
    expect(last()).toBe(SAY.notAPhoto);
    const n = outs().length;
    await text("I'm driving with Do Not Disturb While Driving turned on.");
    expect(outs()).toHaveLength(n);
    expect(h.runChat).not.toHaveBeenCalled();
  });
  it('a retried webhook is handled once', async () => {
    addLine();
    await text('what is on today', { providerId: 'SM1' });
    await text('what is on today', { providerId: 'SM1' });
    expect(h.runChat).toHaveBeenCalledTimes(1);
  });
});

describe('limits per line', () => {
  it('a flood gets one "slow down" and then silence, and the AI stops being called', async () => {
    addLine();
    for (let i = 0; i < 40; i++) await text(`question ${i}`);
    expect(h.runChat).toHaveBeenCalledTimes(12);
    expect(outs().filter((m) => m.body === SAY.slowDown)).toHaveLength(1);
    expect(outs()).toHaveLength(13);
  });
  it('recovers after a few minutes', async () => {
    addLine();
    for (let i = 0; i < 20; i++) await text(`question ${i}`);
    later(6 * MIN);
    await text('still there?');
    expect(last()).toBe('Courts 1-4 are open Friday.');
  });
  it('STOP still works in the middle of a flood', async () => {
    addLine();
    for (let i = 0; i < 20; i++) await text(`question ${i}`);
    await text('STOP');
    expect(line().status).toBe('stopped');
  });
});

describe('photos', () => {
  const receipt = { kind: 'receipt', vendor: 'Costco', date: '2026-11-29', amount: 41.2, description: 'Team drinks', summary: 'A receipt.' };
  const photo = { hasMedia: true, media: [{ url: 'https://example.com/a.jpg', type: 'image/jpeg' }] };
  it('does not promise to file a receipt for a club whose computer cannot do it', async () => {
    addLine();
    h.readPhoto.mockResolvedValue(receipt);
    await text('', photo);
    expect(last()).toBe(SAY.receiptNotHere('Costco, 2026-11-29, $41.20, Team drinks'));
    expect(line().awaiting).toBeNull();
    await text('yes');
    expect(h.queueJob).not.toHaveBeenCalled();
  });
  it('at the club that can, files it once after a YES', async () => {
    addLine({ club_id: 'club-sh' });
    h.ctx.value = ctxOf('club-sh');
    h.readPhoto.mockResolvedValue(receipt);
    await text('', photo);
    expect(last()).toMatch(/^Receipt: Costco, 2026-11-29, \$41\.20, Team drinks \(Tennis\)\.\nReply YES/);
    await text('yes'); await text('yes');
    expect(h.queueJob).toHaveBeenCalledTimes(1);
    expect((h.queueJob.mock.calls as any[])[0][0]).toMatchObject({ kind: 'reimburse', clubId: 'club-sh', userId: 'u1' });
  });
});

describe('the scheduled texts', () => {
  it('one morning text a day per line, with the opt-out kind the carriers were shown', async () => {
    addLine();
    const seven30 = new Date('2026-11-30T15:30:00Z');
    expect((await tick(seven30)).morning).toBe(1);
    expect((await tick(seven30)).morning).toBe(0);
    expect(outs()).toHaveLength(1);
    expect(outs()[0].kind).toBe('huddle');
    expect(outs()[0].body).toBe('Morning from your QA Test Club agents.\n2 things need you:\n1) Front Desk: job 1\n2) Front Desk: job 2\nReply a number to see it, or text me anything.\nTry this: text MENU.');
    expect(line().menu).toHaveLength(2);
  });
  it('nothing before 7am or to a QUIET line', async () => {
    addLine();
    expect((await tick(new Date('2026-11-30T14:30:00Z'))).morning).toBe(0); // 6:30am Pacific
    await text('QUIET');
    expect(last()).toBe(SAY.quiet);
    expect((await tick(new Date('2026-11-30T15:30:00Z'))).morning).toBe(0);
    await text('LOUD');
    expect(line()).toMatchObject({ morning: true, evening: false });
  });
  it('`only` keeps a test run to one line', async () => {
    addLine();
    lines().push({ ...structuredClone(line()), id: 'L2', address: '+15105550199' });
    const r = await tick(new Date('2026-11-30T15:30:00Z'), { only: 'L2' });
    expect(r.morning).toBe(1);
    expect(outs().map((m) => m.address)).toEqual(['+15105550199']);
    expect(lines().find((l) => l.id === 'L1')!.last_morning).toBeNull();
  });
});

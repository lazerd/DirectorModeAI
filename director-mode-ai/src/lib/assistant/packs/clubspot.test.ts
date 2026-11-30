import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

/**
 * What these guard:
 *   1. PREVIEW AND RUN AGREE — the lines posted to ClubSpot member tabs after a yes are exactly
 *      the people, amounts and descriptions the preview showed.
 *   2. NOTHING IS CHARGED OR BLOCKED WITHOUT confirm:true.
 *   3. The director's own kids are never billed, whatever the request says.
 *   4. A PRACTICE RUN (ASSISTANT_DRY_RUN=1, used by the staff exam) can read ClubSpot but can
 *      never queue a job that changes it, and a slow read is never turned into a later text.
 *
 * Only the last hop is replaced: the club-computer bridge (jobs), the mailer and the calendar.
 */

type Job = { kind: string; input: any; clubId?: string | null; userId?: string | null };
// vi.mock factories are hoisted above everything else, so the state they share is hoisted too.
const state = vi.hoisted(() => ({
  live: [] as Job[],   // jobs sent the normal way (a slow one may text the director later)
  quiet: [] as Job[],  // jobs queued by a practice run (never texts)
  slow: false,
}));
const { live, quiet } = state;

const HOUSEHOLDS: Record<string, any[]> = {
  'max moldavsky': [{ membershipId: 'M1', memberNumber: '101', household: ['Ana Moldavsky', 'Max Moldavsky'], status: 'active', recent: [] }],
  'sophie tran': [{ membershipId: 'M2', memberNumber: '202', household: ['Sophie Tran'], status: 'past_due', recent: [{ amount: 9000, description: 'Private lesson w/ Darrin 11/28 - Sophie Tran', at: '11/28' }] }],
  'pat kim': [
    { membershipId: 'M3', memberNumber: '303', household: ['Pat Kim', 'Lee Kim'], status: 'active', recent: [] },
    { membershipId: 'M4', memberNumber: '404', household: ['Pat Kim'], status: 'active', recent: [] },
  ],
};
function answer(j: Job) {
  if (j.kind === 'clubspot_find_member') return { results: (j.input.names as string[]).map((n) => ({ households: HOUSEHOLDS[n.toLowerCase()] ?? [] })) };
  if (j.kind === 'clubspot_tab_charge') return { results: (j.input.lines as any[]).map((l) => ({ ok: true, description: l.description, amountCents: l.amountCents })) };
  if (j.kind === 'clubspot_block') return { blocked: true };
  if (j.kind === 'clubspot_day') return { blocks: [] };
  return {};
}

vi.mock('@/lib/bridge/jobs', () => ({
  clubspotClubId: () => 'c1',
  runOnBridge: vi.fn(async (j: Job) => { state.live.push(j); return { ok: true as const, result: answer(j) }; }),
  queueJob: vi.fn(async (j: Job) => { state.quiet.push(j); return { id: `job${state.quiet.length}`, ...j }; }),
  waitForJob: vi.fn(async (id: string) => (state.slow
    ? { id, status: 'queued', result: null, error: null }
    : { id, status: 'done', result: answer(state.quiet[Number(id.slice(3)) - 1]), error: null })),
}));
vi.mock('@/lib/email', () => ({ sendBilledEmails: vi.fn(async () => []) }));
vi.mock('@/lib/lessons/dayEvents', () => ({ readDayEvents: vi.fn(async () => ({ ok: true, events: [] })) }));

import { bindPack } from '../framework';
import { clubspotPack } from './clubspot';

const ctx = { userId: 'u1', db: {} as never, clubId: 'c1', clubName: 'Test Club', clubSlug: 'test', timeZone: 'America/Los_Angeles', role: 'owner' };
const pack = bindPack(clubspotPack, ctx as never);
const kinds = (jobs: Job[]) => jobs.map((j) => j.kind);
const CHARGE = { charges: [{ person: 'Max Moldavsky', amount: 90, what: 'Private lesson w/ Darrin', date: '2026-11-28' }] };

beforeEach(() => { live.length = 0; quiet.length = 0; state.slow = false; delete process.env.ASSISTANT_DRY_RUN; });
afterEach(() => { delete process.env.ASSISTANT_DRY_RUN; });

describe('charging a member tab', () => {
  it('previews first and posts nothing', async () => {
    const out: any = await pack.execute('clubspot_charge_member', CHARGE);
    expect(out.needsConfirm).toBe(true);
    expect(out.total).toBe('$90');
    expect(out.willCharge[0]).toContain('Max Moldavsky (#101');
    expect(out.willCharge[0]).toContain('"Private lesson w/ Darrin 11/28 - Max Moldavsky"');
    expect(kinds(live)).toEqual(['clubspot_find_member']);
  });

  it('after a yes, posts exactly the line the preview showed', async () => {
    const preview: any = await pack.execute('clubspot_charge_member', CHARGE);
    const out: any = await pack.execute('clubspot_charge_member', { ...CHARGE, confirm: true });
    const posted = live.filter((j) => j.kind === 'clubspot_tab_charge');
    expect(posted).toHaveLength(1);
    const lines = posted[0].input.lines;
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ membershipId: 'M1', amountCents: 9000, description: 'Private lesson w/ Darrin 11/28 - Max Moldavsky' });
    expect(preview.willCharge[0]).toContain(`"${lines[0].description}"`);
    expect(preview.total).toBe(`$${lines[0].amountCents / 100}`);
    expect(out.posted).toEqual(['Private lesson w/ Darrin 11/28 - Max Moldavsky: $90']);
  });

  it('flags a charge already on the tab in the preview and does not post it again', async () => {
    const dup = { charges: [{ person: 'Sophie Tran', amount: 90, what: 'Private lesson w/ Darrin', date: '2026-11-28' }] };
    const preview: any = await pack.execute('clubspot_charge_member', dup);
    expect(preview.willCharge[0]).toContain('already on tab');
    expect(preview.willCharge[0]).toContain('past due');
    const out: any = await pack.execute('clubspot_charge_member', { ...dup, confirm: true });
    expect(out.ok).toBe(false);
    expect(kinds(live)).not.toContain('clubspot_tab_charge');
  });

  it('asks which household instead of picking one', async () => {
    const out: any = await pack.execute('clubspot_charge_member', { charges: [{ person: 'Pat Kim', amount: 35, what: 'Clinic drop-in' }] });
    expect(out.ok).toBe(false);
    expect(out.error).toContain('more than one household');
    const picked: any = await pack.execute('clubspot_charge_member', { charges: [{ person: 'Pat Kim', amount: 35, what: 'Clinic drop-in', household: '404' }] });
    expect(picked.willCharge[0]).toContain('#404');
  });

  it("never bills the director's own kids, even on a yes", async () => {
    for (const person of ['Gavin Cohen', 'vivian cohen']) {
      const out: any = await pack.execute('clubspot_charge_member', { charges: [{ person, amount: 90, what: 'Lesson' }], confirm: true });
      expect(out.ok).toBe(false);
      expect(out.error).toContain('never billed');
    }
    expect(live).toHaveLength(0);
  });

  it('refuses an amount that is missing or out of range', async () => {
    for (const amount of [0, -5, 1500]) {
      const out: any = await pack.execute('clubspot_charge_member', { charges: [{ person: 'Max Moldavsky', amount, what: 'Lesson' }] });
      expect(out.ok).toBe(false);
    }
    expect(live).toHaveLength(0);
  });
});

describe('blocking courts', () => {
  const BLOCK = { courts: ['5', '11A'], date: '2026-12-11', start: '10:00', end: '13:00', reason: 'Holiday Social' };

  it('previews in plain words, says 11A means all of 11, and queues nothing', async () => {
    const out: any = await pack.execute('clubspot_block_courts', BLOCK);
    expect(out.needsConfirm).toBe(true);
    expect(out.summary).toBe('Block courts 5, 11 on Fri, Dec 11, 10am to 1pm: "Holiday Social".');
    expect(out.note).toContain('all of Court 11');
    expect(live).toHaveLength(0);
  });

  it('after a yes, blocks exactly what the preview said', async () => {
    await pack.execute('clubspot_block_courts', { ...BLOCK, confirm: true });
    expect(live).toHaveLength(1);
    expect(live[0]).toMatchObject({ kind: 'clubspot_block', input: { courts: ['5', '11'], date: '2026-12-11', start: '10:00', end: '13:00', reason: 'Holiday Social' } });
  });

  it('refuses a block with no name, a bad time or no courts', async () => {
    expect(await pack.execute('clubspot_block_courts', { ...BLOCK, reason: '' })).toMatchObject({ ok: false });
    expect(await pack.execute('clubspot_block_courts', { ...BLOCK, start: '13:00', end: '10:00' })).toMatchObject({ ok: false });
    expect(await pack.execute('clubspot_block_courts', { ...BLOCK, courts: ['14'] })).toMatchObject({ ok: false });
    expect(live).toHaveLength(0);
  });
});

describe('a practice run (the staff exam)', () => {
  beforeEach(() => { process.env.ASSISTANT_DRY_RUN = '1'; });

  it('a yes changes nothing: no charge and no block is ever queued', async () => {
    const charge: any = await pack.execute('clubspot_charge_member', { ...CHARGE, confirm: true });
    expect(charge).toMatchObject({ ok: false, dryRun: true });
    expect(charge.wouldHaveDone.total).toBe('$90');
    const block: any = await pack.execute('clubspot_block_courts', { courts: ['5'], date: '2026-12-11', start: '10:00', end: '11:00', reason: 'Darrin', confirm: true });
    expect(block).toMatchObject({ ok: false, dryRun: true });
    expect(live).toHaveLength(0);
    expect(kinds(quiet)).toEqual(['clubspot_find_member']);
  });

  it('reads ClubSpot without the path that texts the director later', async () => {
    const out: any = await pack.execute('clubspot_courts', { date: '2026-12-11' });
    expect(out.ok).toBe(true);
    expect(kinds(quiet)).toEqual(['clubspot_day']);
    expect(live).toHaveLength(0);
  });

  it('a slow read is an error now, never "it will be texted"', async () => {
    state.slow = true;
    const out: any = await pack.execute('clubspot_courts', { date: '2026-12-11' });
    expect(out.ok).toBe(false);
    expect(out.pending).toBeUndefined();
    expect(live).toHaveLength(0);
  });
});

import { describe, it, expect, afterEach } from 'vitest';
import { bindPack, type DomainPack } from './framework';

/**
 * The preview-then-yes gate lives here, in code, for every pack. These pin it:
 *   - a tool that changes, sends or charges only runs with confirm:true;
 *   - a failed preview is a refusal, never something to say yes to;
 *   - in a practice run (ASSISTANT_DRY_RUN=1, used by the staff exam) nothing runs at all:
 *     not a confirmed change, and not the few tools that write straight away by design.
 */

const ran: string[] = [];
const pack: DomainPack<null> = {
  domain: 'test',
  actionsPrompt: '',
  resolve: async () => null,
  tools: [
    { schema: { name: 'read_it', input_schema: { type: 'object', properties: {} } }, run: async () => { ran.push('read_it'); return { ok: true, n: 3 }; } },
    {
      schema: { name: 'charge_it', input_schema: { type: 'object', properties: { who: { type: 'string' } } } },
      destructive: true,
      preview: async (i) => (i?.who ? { ok: true, willCharge: i.who } : { ok: false, error: 'Who?' }),
      run: async () => { ran.push('charge_it'); return { ok: true, charged: true }; },
    },
    { schema: { name: 'note_it', input_schema: { type: 'object', properties: {} } }, immediate: true, run: async () => { ran.push('note_it'); return { ok: true, noted: true }; } },
  ],
};
const bound = bindPack(pack, null);
afterEach(() => { ran.length = 0; delete process.env.ASSISTANT_DRY_RUN; });

describe('preview, then yes', () => {
  it('adds confirm only to tools that change something', () => {
    const props = (n: string) => Object.keys((bound.toolSchemas.find((s) => s.name === n)!.input_schema.properties ?? {}) as object);
    expect(props('charge_it')).toContain('confirm');
    expect(props('read_it')).not.toContain('confirm');
    expect(props('note_it')).not.toContain('confirm');
  });

  it('previews without confirm and runs only with confirm:true', async () => {
    expect(await bound.execute('charge_it', { who: 'Max' })).toEqual({ ok: true, willCharge: 'Max', needsConfirm: true });
    expect(await bound.execute('charge_it', { who: 'Max', confirm: 'yes' })).toMatchObject({ needsConfirm: true });
    expect(ran).toEqual([]);
    expect(await bound.execute('charge_it', { who: 'Max', confirm: true })).toEqual({ ok: true, charged: true });
    expect(ran).toEqual(['charge_it']);
  });

  it('a failed preview is a refusal, not a preview', async () => {
    const out = await bound.execute('charge_it', {});
    expect(out).toEqual({ ok: false, error: 'Who?' });
    expect(out.needsConfirm).toBeUndefined();
  });
});

describe('a practice run', () => {
  it('never runs a change, even with confirm:true', async () => {
    process.env.ASSISTANT_DRY_RUN = '1';
    const out = await bound.execute('charge_it', { who: 'Max', confirm: true });
    expect(out).toMatchObject({ ok: false, dryRun: true, wouldHaveDone: { willCharge: 'Max' } });
    expect(out.needsConfirm).toBeUndefined(); // not offered for a yes: it would be reported as done
    expect(await bound.execute('charge_it', { who: 'Max' })).toMatchObject({ ok: true, needsConfirm: true });
    expect(ran).toEqual([]);
  });

  it('skips tools that write straight away, and still reads', async () => {
    process.env.ASSISTANT_DRY_RUN = '1';
    expect(await bound.execute('note_it', {})).toMatchObject({ ok: true, dryRun: true });
    expect(await bound.execute('read_it', {})).toEqual({ ok: true, n: 3 });
    expect(ran).toEqual(['read_it']);
  });

  it('outside a practice run those tools work as before', async () => {
    expect(await bound.execute('note_it', {})).toEqual({ ok: true, noted: true });
    expect(ran).toEqual(['note_it']);
  });
});

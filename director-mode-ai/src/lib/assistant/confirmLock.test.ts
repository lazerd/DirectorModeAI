import { describe, it, expect } from 'vitest';
import { confirmLock } from './confirmLock';

const said = [{ role: 'user' as const }, { role: 'assistant' as const }];

describe('confirmLock: a change only runs after the director could have seen its preview', () => {
  it('holds a confirm on the first message of a conversation', () => {
    const g = confirmLock([]).gate('charge_tab', { member: 'A', amount: 90, confirm: true });
    expect(g.held).toBe(true);
    expect(g.input).toEqual({ member: 'A', amount: 90, confirm: false });
  });

  it('holds a confirm when only the director has spoken so far', () => {
    expect(confirmLock([{ role: 'user' }]).gate('charge_tab', { confirm: true }).held).toBe(true);
  });

  it('holds a confirm for a tool previewed while answering the same message', () => {
    const lock = confirmLock(said);
    expect(lock.gate('email_event', { event: 'Camp' }).held).toBe(false); // the preview
    expect(lock.gate('email_event', { event: 'Camp', confirm: true }).held).toBe(true); // self-approval
    expect(lock.gate('email_event', { event: 'Camp', confirm: true }).held).toBe(true); // and again
  });

  it('lets a confirm through on the message after the staff showed a preview', () => {
    const g = confirmLock(said).gate('charge_tab', { member: 'A', amount: 90, confirm: true });
    expect(g.held).toBe(false);
    expect(g.input).toEqual({ member: 'A', amount: 90, confirm: true });
  });

  it('a preview of one tool does not block the approved run of another', () => {
    const lock = confirmLock(said);
    lock.gate('block_courts', { courts: [3] });
    expect(lock.gate('charge_tab', { confirm: true }).held).toBe(false);
  });

  it('leaves previews and odd inputs alone', () => {
    const lock = confirmLock([]);
    expect(lock.gate('x', { a: 1 })).toEqual({ input: { a: 1 }, held: false });
    expect(lock.gate('y', null)).toEqual({ input: null, held: false });
    expect(lock.gate('z', { confirm: 'true' }).held).toBe(false); // only a real boolean true is a confirm
  });
});

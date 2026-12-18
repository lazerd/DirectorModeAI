import { describe, expect, test, vi } from 'vitest';
import { AI_CAP_MESSAGE, AI_CLUB_CAP_MICRO, withAiCap, worstCaseMicro } from './aiCap';

function fake(start = 0) {
  const st = { spent: start };
  return { st, rpc: async (fn: string, a: any) => {
    if (fn === 'br_ai_reserve') { if (st.spent + a.p_amount > a.p_cap) return { data: null, error: null }; st.spent += a.p_amount; return { data: '2026-12-01', error: null }; }
    st.spent += a.p_actual - a.p_reserved; return { data: null, error: null };
  } };
}
const org = { id: 'o' };

describe('monthly AI limit per club', () => {
  test('is $20', () => expect(AI_CLUB_CAP_MICRO).toBe(20_000_000));
  test('records the real cost, not the reservation', async () => {
    const d = fake(); await withAiCap(d, org, 100_000, async () => ({ result: 1, costMicro: 36_000 })); expect(d.st.spent).toBe(36_000);
  });
  test('refuses before calling the AI when the worst case would pass the limit', async () => {
    const d = fake(AI_CLUB_CAP_MICRO - 50_000), run = vi.fn();
    await expect(withAiCap(d, org, 50_001, run)).rejects.toThrow(AI_CAP_MESSAGE); expect(run).not.toHaveBeenCalled();
  });
  test('many calls at once never pass the limit', async () => {
    const d = fake(); let real = 0;
    await Promise.allSettled(Array.from({ length: 500 }, () => withAiCap(d, org, 100_000, async () => { await null; real += 100_000; return { result: 0, costMicro: 100_000 }; })));
    expect(real).toBe(AI_CLUB_CAP_MICRO);
  });
  test('an unbilled error gives the money back; a dropped connection keeps it counted', async () => {
    const d = fake();
    await expect(withAiCap(d, org, 9, async () => { throw Object.assign(new Error('busy'), { status: 529 }); })).rejects.toThrow('busy'); expect(d.st.spent).toBe(0);
    await expect(withAiCap(d, org, 9, async () => { throw new Error('dropped'); })).rejects.toThrow('dropped'); expect(d.st.spent).toBe(9);
  });
  test('if the allowance can’t be checked, nothing is sent', async () => {
    const run = vi.fn(); await expect(withAiCap({ rpc: async () => ({ data: null, error: { message: 'x' } }) }, org, 9, run)).rejects.toThrow(/nothing was sent/); expect(run).not.toHaveBeenCalled();
  });
  test('worst case covers input at the cache-write price plus full output', () => expect(worstCaseMicro('claude-sonnet-5-5', 'a'.repeat(1000), 8000)).toBe(87_500));
  test('only ai.ts creates an AI client in Boardroom', async () => {
    const fs = await import('fs'); const dir = new URL('./', import.meta.url);
    const bad = fs.readdirSync(dir).filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts') && f !== 'ai.ts' && /new Anthropic\(/.test(fs.readFileSync(new URL(f, dir), 'utf8')));
    expect(bad).toEqual([]);
  });
});

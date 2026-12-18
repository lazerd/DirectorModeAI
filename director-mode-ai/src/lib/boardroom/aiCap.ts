import { ratesFor } from '@/lib/assistant/meter';

/**
 * The hard monthly AI limit per real club (boardroom_027). Every paid Boardroom AI call runs inside withAiCap().
 * The limit is a constant here, not a club setting, so nobody at a club can raise it. The sample club is not limited.
 */
export const AI_CLUB_CAP_USD = 20;
export const AI_CLUB_CAP_MICRO = AI_CLUB_CAP_USD * 1_000_000;
export const AI_CAP_MESSAGE = 'Your club has used its Boardroom AI allowance for this month, so nothing was sent to the AI. It starts again on the 1st. Everything else in Boardroom still works.';

/**
 * The most one call can cost. A token is at least one byte of text, so the byte count is a ceiling on input tokens
 * (plus room for the request's own wrapping); cache writes cost 1.25x; output is bounded by max_tokens.
 */
export function worstCaseMicro(model: string, inputText: string, maxTokens: number): number {
  const r = ratesFor(model);
  return Math.ceil((Buffer.byteLength(inputText, 'utf8') + 2000) * r.input * 1.25 + maxTokens * r.output);
}

type Rpc = { rpc: (fn: string, args: any) => PromiseLike<{ data: any; error: any }> };

/** An HTTP error reply from the API means the request wasn't billed. A dropped connection might have been. */
const notBilled = (e: any) => typeof e?.status === 'number' && e.status >= 400;

/** Reserve, run, then record the real cost. Anything uncertain keeps the full reservation; a failed check blocks the call. */
export async function withAiCap<T>(db: Rpc, org: { id: string; is_demo?: boolean } | null, reserve: number, run: () => Promise<{ result: T; costMicro: number }>): Promise<T> {
  if (!org || org.is_demo) return (await run()).result;
  const { data: month, error } = await db.rpc('br_ai_reserve', { p_org: org.id, p_amount: reserve, p_cap: AI_CLUB_CAP_MICRO });
  if (error) throw new Error('Couldn’t check your club’s AI allowance, so nothing was sent to the AI. Try again.');
  if (!month) throw new Error(AI_CAP_MESSAGE);
  const settle = async (actual: number) => { try { await db.rpc('br_ai_settle', { p_org: org.id, p_month: month, p_reserved: reserve, p_actual: actual }); } catch { /* the reservation stands */ } };
  let out: { result: T; costMicro: number };
  try { out = await run(); } catch (e) { if (notBilled(e)) await settle(0); throw e; }
  if (Number.isFinite(out.costMicro) && out.costMicro > 0) await settle(out.costMicro);
  return out.result;
}

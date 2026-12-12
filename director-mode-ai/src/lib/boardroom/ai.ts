import 'server-only';
import Anthropic from '@anthropic-ai/sdk';
import { costMicro } from '@/lib/assistant/meter';

/** One place Boardroom talks to Claude. Returns text plus what it cost (micro-dollars, before markup). */

export const BR_MODEL = process.env.AI_MODEL_BOARDROOM ?? 'claude-sonnet-5-5';
const KEY = process.env.ANTHROPIC_API_KEY ?? process.env.AI_API_KEY;
export const aiReady = () => !!KEY;

/**
 * A club on "Records only" (aiPolicy.ts) sends nothing to an AI provider. Every Boardroom AI call (Ask, Classify,
 * drafting, rules and decision extraction) goes through claude(), so the club's choice is checked here, against the
 * signed-in person's current board, before anything leaves. Outside a web request (scripts, the eval harness) there is
 * no club session and nothing to check.
 */
export async function assertBuiltInAiAllowed(): Promise<void> {
  let org: { is_demo?: boolean; settings?: Record<string, any> | null } | null = null;
  try {
    const { getSession } = await import('./access');
    org = (await getSession())?.org ?? null;
  } catch (e: any) {
    // No request scope (a script): not a club request. Anything else fails closed.
    if (/request scope|outside a request|cookies|headers/i.test(String(e?.message ?? ''))) return;
    throw new Error('Couldn’t confirm your club’s AI setting, so nothing was sent to the AI. Try again.');
  }
  if (org) {
    const { builtInAiBlockedMessage } = await import('./aiPolicy');
    const msg = builtInAiBlockedMessage(org);
    if (msg) throw new Error(msg);
  }
}

export async function claude(opts: { system: string; user: string; cachedPrefix?: string; maxTokens?: number; model?: string }): Promise<{ text: string; costMicro: number; usage?: any }> {
  await assertBuiltInAiAllowed();
  if (!KEY) throw new Error('AI is not configured (ANTHROPIC_API_KEY).');
  const client = new Anthropic({ apiKey: KEY });
  const model = opts.model ?? BR_MODEL;
  const res = await client.messages.create({
    model,
    // Current models think before answering, and thinking counts toward max_tokens: leave room.
    max_tokens: Math.max(opts.maxTokens ?? 1500, 8000),
    system: opts.system,
    messages: [{ role: 'user', content: opts.cachedPrefix ? ([{ type: 'text', text: opts.cachedPrefix, cache_control: { type: 'ephemeral' } }, { type: 'text', text: opts.user }] as any) : opts.user }],
  });
  if (res.stop_reason === 'max_tokens') throw new Error('The AI ran out of room before finishing its answer. Try a narrower question.');
  if ((res.stop_reason as string) === 'refusal') throw new Error('The AI declined to answer that question.');
  const text = res.content.map((b: any) => (b.type === 'text' ? b.text : '')).join('');
  let cost = 0;
  try { const u: any = res.usage; cost = costMicro(model, { input_tokens: u.input_tokens, output_tokens: u.output_tokens, cache_write_tokens: u.cache_creation_input_tokens ?? 0, cache_read_tokens: u.cache_read_input_tokens ?? 0 } as any); } catch { cost = 0; }
  return { text, costMicro: cost, usage: res.usage };
}

/** Pull the first JSON object out of a model reply (tolerates ```json fences). */
export function parseJson<T>(text: string): T | null {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/.exec(text)?.[1];
  const raw = fenced ?? text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1);
  try { return JSON.parse(raw) as T; } catch { return null; }
}

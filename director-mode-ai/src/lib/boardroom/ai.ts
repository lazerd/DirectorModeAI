import 'server-only';
import Anthropic from '@anthropic-ai/sdk';
import { costMicro } from '@/lib/assistant/meter';

/** One place Boardroom talks to Claude. Returns text plus what it cost (micro-dollars, before markup). */

export const BR_MODEL = process.env.AI_MODEL_BOARDROOM ?? 'claude-sonnet-5-5';
const KEY = process.env.ANTHROPIC_API_KEY ?? process.env.AI_API_KEY;
export const aiReady = () => !!KEY;

export async function claude(opts: { system: string; user: string; maxTokens?: number; model?: string }): Promise<{ text: string; costMicro: number }> {
  if (!KEY) throw new Error('AI is not configured (ANTHROPIC_API_KEY).');
  const client = new Anthropic({ apiKey: KEY });
  const model = opts.model ?? BR_MODEL;
  const res = await client.messages.create({
    model,
    max_tokens: opts.maxTokens ?? 1500,
    system: opts.system,
    messages: [{ role: 'user', content: opts.user }],
  });
  const text = res.content.map((b: any) => (b.type === 'text' ? b.text : '')).join('');
  let cost = 0;
  try { cost = costMicro(model, { input_tokens: res.usage.input_tokens, output_tokens: res.usage.output_tokens, cache_write_tokens: 0, cache_read_tokens: 0 } as any); } catch { cost = 0; }
  return { text, costMicro: cost };
}

/** Pull the first JSON object out of a model reply (tolerates ```json fences). */
export function parseJson<T>(text: string): T | null {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/.exec(text)?.[1];
  const raw = fenced ?? text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1);
  try { return JSON.parse(raw) as T; } catch { return null; }
}

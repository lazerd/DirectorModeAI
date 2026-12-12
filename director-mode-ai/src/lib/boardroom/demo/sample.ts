/**
 * Small constants for the public demo board (the fictional Oak Valley Swim & Tennis Club), kept
 * apart from the seeding code so pages and routes can import them cheaply.
 */

/** Shown on every page of a demo board and at the top of its exports. */
export const SAMPLE_LABEL = 'Sample club — all records are fictional';

/**
 * Each demo visitor gets a random id in this cookie (set by /boardroom/demo). Visitors share one
 * login, so their Ask history is kept apart by this id instead.
 */
export const DEMO_VISITOR_COOKIE = 'br_demo_visitor';

/**
 * Visitors with no ClubMode login share this account on the demo board (see /boardroom/demo). It must
 * never own or join a real club: see isDemoPrincipal.
 */
export const SHARED_DEMO_EMAIL = 'boardroom-demo@clubmode.ai';

/** Year-end figures the demo's Benchmarks page compares, as if the club had typed them in (it has no 990). */
export const DEMO_BENCHMARK_FIGURES = { rev: '2350000', exp: '2190000', pay: '1120000', debt: '1610000', assets: '3640000', liab: '1730000' };

/**
 * What a demo visitor may do on the demo board: read-only work (Ask, previews, drafts) and
 * switching persona. Anything that would change the board for the next visitor is refused with
 * a friendly note instead. The platform owner is not limited.
 */
export const DEMO_VISITOR_OPS = new Set([
  'ask', 'act_as', 'switch_org', 'motion_suggest', 'motion_preflight', 'scenario', 'gen_member_comm', 'gen_onboarding', 'gen_committee', 'my_connection',
]);

export function demoNotSavedMessage(op: string, b: Record<string, unknown> = {}): string {
  const tail = 'On the sample club nothing you change is saved, so every visitor sees the same board. On your own club’s Boardroom it would be recorded.';
  if (op === 'vote') return `Your vote${b.choice ? ` (${String(b.choice)})` : ''} wasn’t saved. ${tail}`;
  if (op === 'poll_answer') return `Your answer wasn’t saved. ${tail}`;
  return `That change wasn’t saved. ${tail}`;
}

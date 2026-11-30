/**
 * The server-side half of "preview, then YES".
 *
 * The model is told to preview first and to pass confirm:true only after the director says yes.
 * That is an instruction, not a lock. This is the lock: within one message from the director,
 * a change can only run if the director could already have seen its preview.
 *
 *   1. No earlier reply from the staff in this conversation  -> nothing to say yes to. Preview only.
 *   2. The same tool was previewed while answering THIS message -> the director hasn't seen it yet.
 *      Preview only.
 *
 * A stripped confirm comes back as an ordinary preview, plus a note telling the model to show it
 * and wait. The director's next message ("yes") is a new call to runChat, where the rules pass.
 */
export type ConfirmLock = {
  /** Returns the input to actually execute, and whether a confirm was held back. */
  gate: (tool: string, input: unknown) => { input: unknown; held: boolean };
};

export const HELD_NOTE =
  'Not run yet: the director has not seen this preview. Show it to them now, ask for a YES, and stop. Do not say it was done.';

export function confirmLock(history: { role: 'user' | 'assistant' }[]): ConfirmLock {
  const staffHasSpoken = history.some((t) => t.role === 'assistant');
  const previewedThisMessage = new Set<string>();
  return {
    gate(tool, input) {
      const wantsConfirm = !!input && typeof input === 'object' && (input as { confirm?: unknown }).confirm === true;
      if (!wantsConfirm) { previewedThisMessage.add(tool); return { input, held: false }; }
      if (staffHasSpoken && !previewedThisMessage.has(tool)) return { input, held: false };
      previewedThisMessage.add(tool);
      return { input: { ...(input as Record<string, unknown>), confirm: false }, held: true };
    },
  };
}

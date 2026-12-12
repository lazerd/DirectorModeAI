/**
 * The sample club's one-line guide above Assignments, written for whoever is acting: their own missing
 * paper first, then who still owes one and whom to switch to, then a reset once everything is attached.
 * Pure, so the page and the tests share it.
 */
export type SampleTask = { ownerId: string | null; ownerName: string | null; done: boolean; sourceKey: string };

const PAPER: Record<string, string> = { 'readiness:gm_recommendation': 'recommendation', 'readiness:funding_plan': 'funding plan' };
const paperOf = (k: string) => PAPER[k] ?? 'paper';
const first = (name: string) => name.split(/\s+/)[0];
const list = (xs: string[]) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);
const count = (n: number) => (n === 2 ? 'Both papers are' : n === 1 ? 'The paper is' : 'All the papers are');

export type SampleHint = { text: string; reset: boolean };

export function sampleHint(viewerId: string | null | undefined, tasks: SampleTask[]): SampleHint | null {
  if (!tasks.length) return null;
  const pending = tasks.filter((t) => !t.done);
  if (!pending.length) return { text: `${count(tasks.length)} attached. Reset the sample to try again.`, reset: true };
  const mine = pending.filter((t) => viewerId && t.ownerId === viewerId);
  if (mine.length) {
    const p = paperOf(mine[0].sourceKey);
    return { text: `Your ${p} is still missing. Open your assignment below to attach the sample ${p}.`, reset: false };
  }
  const owed = pending.filter((t) => t.ownerName);
  if (!owed.length) return null;
  if (owed.length === 1) {
    const t = owed[0];
    return { text: `${t.ownerName} still needs to attach the ${paperOf(t.sourceKey)}. Switch to ${first(t.ownerName!)} at the top of the page to complete the packet.`, reset: false };
  }
  const parts = owed.map((t, i) => (i === 0 ? `${t.ownerName} still needs to attach the ${paperOf(t.sourceKey)}` : `${t.ownerName} the ${paperOf(t.sourceKey)}`));
  const names = Array.from(new Set(owed.map((t) => first(t.ownerName!))));
  return { text: `${list(parts)}. Switch to ${names.join(' or ')} at the top of the page to attach them.`, reset: false };
}

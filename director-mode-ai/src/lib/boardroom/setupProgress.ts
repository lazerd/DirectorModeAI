/**
 * Setup checklist arithmetic, shared by the setup page and the home page. A step can be optional (never
 * counts as unfinished) or not applicable (the sample board's invitations: its people are fictional, so
 * there is no one to invite). Neither kind is in the "n of m done" count or the completion percentage.
 */
export type ProgressStep = { done: boolean; optional?: boolean; notApplicable?: boolean };

export const SAMPLE_INVITES_NA = 'Not applicable in the sample. The people on this board are fictional, so there is no one to invite. On your own board, each director, officer and the GM gets an email invitation from here.';

export function setupProgress<T extends ProgressStep>(steps: T[]) {
  const counted = steps.filter((x) => !x.optional && !x.notApplicable);
  const done = counted.filter((x) => x.done).length;
  return {
    counted, done, total: counted.length,
    pct: counted.length ? Math.round((done / counted.length) * 100) : 100,
    ready: done === counted.length,
    next: counted.find((x) => !x.done) ?? null,
  };
}

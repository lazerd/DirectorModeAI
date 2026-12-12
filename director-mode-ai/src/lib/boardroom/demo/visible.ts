/**
 * Visitor-scoped sample papers, as pure functions (no database), so a test can pin the rules.
 *
 * On the public sample board a visitor acting as the GM or the treasurer can attach a sample paper.
 * That row carries the visitor's id (br_attachments.demo_visitor). Everyone else must read the
 * board as if it weren't there: every place that reads papers keeps only rows with no visitor id
 * (the shared sample, and every row on a real board) or this visitor's own.
 */

/** How long a visitor's sample papers last before they're cleared. */
export const DEMO_ROW_TTL_MS = 24 * 3600_000;

export function visibleToVisitor<T extends { demo_visitor?: string | null }>(rows: T[], visitor: string | null | undefined): T[] {
  return rows.filter((r) => !r.demo_visitor || (!!visitor && r.demo_visitor === visitor));
}

/** The paper each readiness-linked assignment waits for, by kind. */
export const PAPER_FOR_ASSIGNMENT: Record<string, { kind: string; test: RegExp }> = {
  'readiness:gm_recommendation': { kind: 'recommendation', test: /recommend/i },
  'readiness:funding_plan': { kind: 'funding_plan', test: /funding[ _]plan/i },
};

/** The attachment kind an assignment's paper should be filed as (null: not a single-paper assignment). */
export const kindForAssignment = (sourceKey: string | null | undefined) => (sourceKey ? PAPER_FOR_ASSIGNMENT[sourceKey]?.kind ?? null : null);

/**
 * A visitor's own sample papers close the matching assignment for that visitor only. The shared row
 * stays open in the database; this is how it reads for the visitor who attached the paper.
 */
export function overlayAssignments<T extends { motion_id?: string | null; source_key?: string | null; status: string; notes?: string | null }>(
  rows: T[], papers: { motion_id: string | null; kind: string | null; title: string }[],
): T[] {
  if (!papers.length) return rows;
  return rows.map((a) => {
    const want = a.source_key ? PAPER_FOR_ASSIGNMENT[a.source_key] : null;
    if (!want || a.status === 'completed' || !a.motion_id) return a;
    const hit = papers.some((p) => p.motion_id === a.motion_id && want.test.test(`${p.kind ?? ''} ${p.title}`));
    return hit ? { ...a, status: 'completed', notes: 'Closed automatically: the paper is attached to the motion.' } : a;
  });
}

/** The sample papers a visitor can attach on the sample board, one per owner. */
export const DEMO_PAPERS: Record<string, { kind: string; button: string; title: string; body: string; ownerRole: 'gm' | 'treasurer' }> = {
  'readiness:gm_recommendation': {
    kind: 'recommendation', ownerRole: 'gm', button: 'Attach sample recommendation',
    title: 'GM recommendation: award Courts 1–8 to Briarwood Court Surfaces',
    body: 'I recommend awarding the Courts 1–8 resurfacing contract to Briarwood Court Surfaces at $121,200. It is the lowest of the three bids, it includes crack repair on Courts 3 and 6, and it carries a 5-year warranty. ProCourt West ($128,500) offers only a 3-year warranty. Valley Sport Surfaces ($134,900) bills crack repair separately, about $6,000 more. Briarwood can do the work in March 2027, before the spring season. Chris Walker, General Manager.',
  },
  'readiness:funding_plan': {
    kind: 'funding_plan', ownerRole: 'treasurer', button: 'Attach sample funding plan',
    title: 'Treasurer’s funding plan: Courts 1–8 resurfacing',
    body: 'Pay the $121,200 from the capital reserve in March 2027, when the work is done. That relies on the scheduled reserve contributions of $14,400 a month continuing from January; with them, the monthly forecast’s low point is $178,525 in March, $28,525 above the $150,000 floor. If the contractor must be paid sooner, transfer $1,200 from the 2026 operating surplus to the reserve first, so the balance never drops below the floor. No special assessment is needed. Morgan Ellis, Treasurer.',
  },
};

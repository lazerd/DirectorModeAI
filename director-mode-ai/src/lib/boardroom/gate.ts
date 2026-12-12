/**
 * One resolved interpretation, enforced at every transition. Each step a motion can take (saved, amended,
 * opened for voting, a consent signed, a ballot cast, a vote recorded at the meeting or from the floor, an
 * outcome recorded) and anything the AI connector reports runs through gateTransition, on a preflight the
 * server recomputed from the motion as stored (preflightInputFromMotion). Nothing the browser sends about
 * authority (a preflight, a status, a stale AI reading, a confirmation for other wording) is trusted. Pure.
 */
import { cleanAi, cleanAnswers, cleanCategorySource, motionSubject, wordingKey } from './elements';
import { cleanAiNumbers, cleanFigureConfirmations } from './numbers';
import { cleanBorrowing } from './borrowing';
import { cleanFactConfirmations, cleanFactValues } from './facts';
import { transitionBlockers, type Category, type Preflight, type PreflightInput } from './preflight';
import type { Method } from './rules';

export type Transition =
  | 'save'          // a new draft
  | 'amend'         // new wording, or a new answer, on a draft or open motion
  | 'open'          // voting opens
  | 'consent'       // a director signs a written consent (and it completes)
  | 'ballot'        // a secret ballot is cast
  | 'record_room'   // the vote taken at the meeting is recorded
  | 'record_floor'  // a motion made from the floor and its vote, recorded together
  | 'close'         // a binding outcome is recorded
  | 'connector';    // an AI connector reports who decides

export type GateResult = {
  ok: boolean;
  /**
   * proceed: nothing unresolved. refuse: the step doesn't happen. draft_only: saved, but it can't go further
   * until resolved. pause: an open motion goes back to draft (voting paused) until resolved and reopened.
   * report: the connector says it isn't settled, with the reasons.
   */
  outcome: 'proceed' | 'refuse' | 'draft_only' | 'pause' | 'report';
  blockers: string[];
  message: string | null;
};

const WHAT: Record<Transition, string> = {
  save: 'this motion can go further than a draft', amend: 'voting continues', open: 'voting opens',
  consent: 'anyone signs this written consent', ballot: 'ballots are cast', record_room: 'the vote taken at the meeting is recorded',
  record_floor: 'this vote is recorded (propose it as a motion and resolve these first)', close: 'a binding result is recorded', connector: 'relying on who decides',
};

/**
 * Round 8: every step past a draft requires "Authority confirmed": no unresolved interpretation (transitionBlockers),
 * every applicable material fact confirmed by a person for exactly what is shown, no Classify disagreement, and
 * any required review recorded. "Likely decision maker" and "Needs review" both keep the motion where it is.
 */
export function authorityBlockers(pf: Pick<Preflight, 'route' | 'decision'> & Partial<Preflight>, motion: { status?: string | null; restricted?: boolean | null } | null): string[] {
  const out = transitionBlockers(pf, motion);
  const a = pf.authority;
  if (a && a.state !== 'confirmed') for (const r of a.reasons.length ? a.reasons : [a.label]) if (!out.includes(r)) out.push(r);
  return out;
}

export function gateTransition(t: Transition, pf: Pick<Preflight, 'route' | 'decision'> & Partial<Preflight>, motion: { status?: string | null; restricted?: boolean | null } | null): GateResult {
  const blockers = authorityBlockers(pf, motion);
  if (!blockers.length) return { ok: true, outcome: 'proceed', blockers, message: null };
  const message = `Resolve this before ${WHAT[t]}: ${blockers.join(' ')}`;
  if (t === 'save') return { ok: true, outcome: 'draft_only', blockers, message };
  if (t === 'amend') return motion?.status === 'open' ? { ok: true, outcome: 'pause', blockers, message: `Voting is paused and the motion is back in draft. ${message}` } : { ok: true, outcome: 'draft_only', blockers, message };
  if (t === 'connector') return { ok: false, outcome: 'report', blockers, message };
  return { ok: false, outcome: 'refuse', blockers, message };
}

/** Context the database supplies: the club, its voting directors and who has recused on this motion. */
export type MotionContext = { inOffice: number; interested: number; state: string; entity_form?: string | null; directorNames: string[]; /** Round 10: who holds each office, so "the club treasurer" resolves to a person. */ officers?: Record<string, string> | null };
export type StoredMotion = { category: string; amount_cents: number | null; params?: any; method: string; title?: string | null; body?: string | null };

/**
 * The preflight input for a motion as stored. The AI's elements and figures count only if they were read
 * for this exact wording; a confirmed figure reading counts only for the wording it was confirmed on
 * (runPreflight checks the basis); answers are cleaned. Round 9: entered fact values count only if they are stamped
 * with this exact wording (facts.ts factBasis): values from earlier wording or another proposal are dropped. Fields a client might add (a stored preflight, a
 * status, "authority confirmed") are never read.
 */
export function preflightInputFromMotion(m: StoredMotion, ctx: MotionContext): PreflightInput {
  const fresh = !!m.params?.ai_for && m.params.ai_for === wordingKey(m.title, m.body);
  return {
    category: m.category as Category, amount_cents: m.amount_cents, dues_pct: m.params?.dues_pct ?? null, method: m.method as Method,
    inOffice: ctx.inOffice, interested: ctx.interested, state: ctx.state, entity_form: ctx.entity_form ?? undefined,
    subject: motionSubject(m.title, m.body), title: m.title ?? null, elements: cleanAnswers(m.params?.elements),
    aiElements: fresh ? cleanAi(m.params.ai_elements) : null, directorNames: ctx.directorNames, borrowing: cleanBorrowing(m.params?.borrowing),
    categorySource: cleanCategorySource(m.params?.category_source), aiNumbers: fresh ? cleanAiNumbers(m.params?.ai_numbers) : null,
    figures: cleanFigureConfirmations(m.params?.figures),
    factValues: cleanFactValues(m.params?.fact_values, motionSubject(m.title, m.body)), factConfirmations: cleanFactConfirmations(m.params?.facts),
    legalReviewDone: legalReviewOnFile(m.params?.legal_review), officers: ctx.officers ?? null,
  };
}

/** A recorded legal review with every item filled in (motions.ts recordLegalReview refuses an incomplete one). */
function legalReviewOnFile(r: any): boolean {
  if (!r || typeof r !== 'object' || !r.notes || typeof r.notes !== 'object') return false;
  const v = Object.values(r.notes as Record<string, unknown>);
  return v.length > 0 && v.every((x) => typeof x === 'string' && x.trim().length > 0);
}

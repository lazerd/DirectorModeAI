import type { Method, Quorum, Threshold } from './rules';
import { thresholdLabel } from './rules';

/**
 * Motion preflight: before a motion reaches the agenda, say who can approve it, under which
 * provision, with what quorum and threshold, and what's missing. Deterministic: it reads the
 * club's VERIFIED rules (br_rules). The AI only suggests the category; a person confirms it.
 */

export type Route = 'delegated' | 'committee_recommendation' | 'board_meeting' | 'written_consent' | 'members' | 'multiple_steps' | 'needs_review';

export type RuleRow = {
  key: string;
  label: string;
  route: Route;
  params: {
    quorum?: Quorum;
    threshold?: Threshold;
    cap_pct?: number;
    limit_cents?: number;
    steps?: string[];
    conflicts_with?: string;
    member_threshold?: string;
  };
  section_ref: string | null;
  quote: string | null;
  status: 'extracted' | 'verified';
};

export const CATEGORIES = [
  ['general', 'General board business'],
  ['spend', 'Contract or spending'],
  ['budget', 'Annual budget'],
  ['dues_change', 'Dues change'],
  ['assessment', 'Special assessment'],
  ['borrowing', 'Borrowing / loan'],
  ['real_property', 'Sell or encumber real property'],
  ['bylaw_amendment', 'Bylaw amendment'],
  ['rules_change', 'Club rules & regulations'],
  ['admission', 'Admit new members'],
  ['discipline', 'Suspend or terminate a member'],
  ['committee', 'Create a committee / appoint members'],
  ['self_dealing', 'Transaction with a director (self-dealing)'],
  ['officers', 'Elect or remove officers'],
  ['vacancy', 'Fill a board vacancy'],
] as const;
export type Category = (typeof CATEGORIES)[number][0];

export type PreflightInput = {
  category: Category;
  amount_cents?: number | null;
  dues_pct?: number | null;
  method: Method;
  inOffice: number;
  interested?: number; // directors with a disclosed conflict on this motion
};

export type Authority = { key: string; label: string; ref: string | null; quote: string | null; verified: boolean };

export type Preflight = {
  route: Route;
  steps: string[];
  quorum: string | null;
  threshold: string | null;
  thresholdRule: Threshold | null;
  quorumRule: Quorum | null;
  methodOk: boolean;
  unresolved: string[];
  authorities: Authority[];
  status: 'eligible' | 'additional_requirements' | 'conflicting_rules' | 'review_required';
};

const fmt$ = (c: number) => '$' + Math.round(c / 100).toLocaleString('en-US');

export function runPreflight(input: PreflightInput, rules: RuleRow[]): Preflight {
  const by = new Map(rules.map((r) => [r.key, r]));
  const auth: Authority[] = [];
  const unresolved: string[] = [];
  const steps: string[] = [];
  const use = (k: string) => {
    const r = by.get(k);
    if (r) auth.push({ key: r.key, label: r.label, ref: r.section_ref, quote: r.quote, verified: r.status === 'verified' });
    return r;
  };

  const boardAct = use('board_action');
  const boardQuorum = use('board_quorum');
  let threshold: Threshold | null = boardAct?.params.threshold ?? null;
  let route: Route = 'board_meeting';
  let conflicting = false;

  if (!boardAct || !boardQuorum) unresolved.push('The board’s quorum and voting rule have not been set up and verified yet.');

  switch (input.category) {
    case 'dues_change': {
      const r = use('dues_increase_cap');
      const cap = r?.params.cap_pct;
      if (cap == null) unresolved.push('No dues-increase limit on file.');
      else if (input.dues_pct == null) unresolved.push(`Enter the annual dues increase in percent. Above ${cap}% needs a member vote.`);
      else if (input.dues_pct > cap) {
        route = 'multiple_steps';
        steps.push(`Board approves recommending a ${input.dues_pct}% increase.`, `Majority of the members approve it (it exceeds the ${cap}% board limit).`);
      }
      break;
    }
    case 'assessment':
    case 'borrowing':
    case 'real_property': {
      const r = use(input.category);
      if (r?.route === 'members') {
        route = 'multiple_steps';
        steps.push('Board approves putting it to the members.', `Members approve it${r.params.member_threshold ? ` (${r.params.member_threshold})` : ''}.`);
      } else if (!r) unresolved.push('No rule on file for this kind of action. Ask the secretary to check the bylaws.');
      break;
    }
    case 'bylaw_amendment': {
      const r = use('bylaw_amendment_board');
      const m = use('bylaw_amendment_members');
      if (r?.params.threshold) threshold = r.params.threshold;
      if (r?.params.conflicts_with) {
        const other = use(r.params.conflicts_with);
        conflicting = true;
        unresolved.push(`Two provisions disagree on the board vote needed${other?.section_ref ? ` (${r.section_ref} vs ${other.section_ref})` : ''}. ClubMode applies the stricter one; ask the secretary or counsel to settle it.`);
      }
      steps.push('Send the written amendment to every director at least one week before the meeting, with the substance set out in the notice.');
      if (m) steps.push('Or: put it to the members by ballot (majority of votes cast, at least 51% of active Proprietary members voting).');
      steps.push('The board alone can’t remove a limit on its own powers or take away a power the bylaws reserve to members.');
      break;
    }
    case 'admission': {
      const r = use('admission');
      if (r?.params.threshold) threshold = r.params.threshold;
      if (input.method === 'written_consent') steps.push('By email: 100% of directors must approve.');
      else steps.push('In person: two-thirds of the directors must vote yes.');
      steps.push('Membership is granted only after the initiation fee and any assessments are received.');
      break;
    }
    case 'discipline': {
      use('discipline');
      steps.push('Give the member 10 days’ notice of the proposed action and the reasons.', 'Accept a written response up to 3 days before it takes effect.', 'Board decides; restrict the item to executive session.');
      break;
    }
    case 'committee': {
      const r = use('committee');
      if (r?.params.threshold) threshold = r.params.threshold;
      break;
    }
    case 'self_dealing': {
      const r = use('self_dealing');
      if (r?.params.threshold) threshold = r.params.threshold;
      steps.push('Interested directors disclose and don’t vote.', 'Before the transaction, the board finds it is for the club’s benefit, fair and reasonable, and the best available arrangement.');
      if (!input.interested) unresolved.push('Record which director has the interest before voting.');
      break;
    }
    case 'spend': {
      const d = use('delegated_spend');
      const limit = d?.params.limit_cents;
      if (input.amount_cents == null) unresolved.push('Enter the amount.');
      else if (limit != null && input.amount_cents <= limit) {
        route = 'delegated';
        steps.push(`Within the ${fmt$(limit)} delegated limit, so management can approve it without a board vote.`);
      } else if (limit == null) unresolved.push('No delegated spending limit is on file, so every contract goes to the board.');
      use('contracts');
      break;
    }
    case 'rules_change':
      use('rules_change');
      steps.push('New rules take effect one week after they’re made available to members online.');
      break;
    case 'budget':
      use('budget');
      break;
    default:
      break;
  }

  // Method checks.
  let methodOk = true;
  if (input.method === 'written_consent') {
    const wc = use('written_consent');
    if ((route as string) === 'multiple_steps' || (route as string) === 'members') steps.unshift('Written consent can only cover the board’s step.');
    threshold = { kind: 'unanimous_in_office' };
    if (!wc) unresolved.push('No written-consent rule verified for this club.');
    if (route !== 'delegated') route = route === 'board_meeting' ? 'written_consent' : route;
  }
  if (input.method === 'secret_ballot' && input.category !== 'officers' && input.category !== 'vacancy') {
    methodOk = false;
    unresolved.push('Board decisions are normally recorded by name. Use a secret ballot only where the bylaws allow it, such as officer elections.');
  }

  if (route === 'delegated') threshold = null;
  const q = route === 'delegated' || input.method === 'written_consent' ? null : boardQuorum?.params.quorum ?? null;
  const qText = q && q.kind === 'fraction_in_office'
    ? `${Math.max(q.min ?? 0, Math.ceil((input.inOffice * q.num) / q.den))} of ${input.inOffice} directors in office must be present`
    : null;

  const unverified = auth.some((a) => !a.verified);
  if (unverified) unresolved.push('One or more provisions used here haven’t been verified by the secretary yet.');

  const status: Preflight['status'] = conflicting ? 'conflicting_rules'
    : unverified || (!boardAct && route !== 'delegated') ? 'review_required'
    : unresolved.length || !methodOk ? 'additional_requirements' : 'eligible';

  return {
    route, steps, quorum: qText, threshold: threshold ? thresholdLabel(threshold) : null,
    thresholdRule: threshold, quorumRule: q, methodOk, unresolved, authorities: auth, status,
  };
}

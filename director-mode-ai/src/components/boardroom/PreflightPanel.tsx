import type { ReactNode } from 'react';
import { Badge, STATUS_TONE, label } from './kit';
import { CONFIRM_ELEMENTS, decisionOf, readinessLine, shortRef, type AuthoritySummary, type Readiness, type ReadinessItem, type VoteStep } from '@/lib/boardroom/preflight';
import ElementsConfirm, { type ElementAnswerFn } from './ElementsConfirm';
import BorrowingQuestions from './BorrowingQuestions';
import FigureConfirm, { type FigureAnswerFn } from './FigureConfirm';
import FactsPanel, { type FactAnswerFn } from './FactsPanel';
import type { BorrowingFacts } from '@/lib/boardroom/borrowing';

/** One vote, in full and in the same words everywhere: who votes, quorum, denominator, abstentions, votes needed. */
export function VoteStepBlock({ v }: { v: VoteStep }) {
  return (
    <div className="rounded-md bg-white p-2.5 ring-1 ring-[#EFE9DE]">
      <p className="text-[13px] font-semibold">{v.body === 'board' ? 'Board vote' : 'Member vote'}: {v.rule}{v.ref && <span className="font-normal text-[#6B675F]"> ({shortRef(v.ref)})</span>}</p>
      <p className="mt-1 text-[13px]">{v.purpose}</p>
      <dl className="mt-1.5 grid gap-0.5 text-[13px] text-[#5C5A55]">
        <div><dt className="inline text-[#6B675F]">Who votes: </dt><dd className="inline">{v.explain.eligible}</dd></div>
        <div><dt className="inline text-[#6B675F]">Quorum: </dt><dd className="inline">{v.explain.quorum}</dd></div>
        <div><dd>{v.explain.counts}</dd></div>
        <div><dd>{v.explain.abstentions}</dd></div>
        <div><dt className="inline text-[#6B675F]">Votes needed: </dt><dd className="inline">{v.explain.needed}</dd></div>
      </dl>
    </div>
  );
}

/** Authority labels. Never a bare "eligible": authority is one question, readiness is another. */
export const PF_STATUS_LABEL: Record<string, string> = {
  eligible: 'Authority confirmed', additional_requirements: 'Needs information', conflicting_rules: 'Provisions disagree', review_required: 'Needs review',
  confirm_elements: 'Confirm these before authority is final', discrepancy: 'Needs review',
};
const PF_TONE: Record<string, string> = { eligible: 'green', additional_requirements: 'amber', conflicting_rules: 'red', review_required: 'amber', confirm_elements: 'amber', discrepancy: 'red' };

/**
 * Who decides, from the one preflight record. `onAnswer` (propose form) or `motionId` + `canAnswer`
 * (saved motion) let the proposer confirm the material elements the answer rests on.
 */
export default function PreflightPanel({ pf, onAnswer, onFigure, onFacts, factValues, motionId, canAnswer = false, canAccept = false, borrowing, onBorrowing }: { pf: any; onAnswer?: ElementAnswerFn; onFigure?: FigureAnswerFn; onFacts?: FactAnswerFn; factValues?: Record<string, Record<string, any>>; motionId?: string; canAnswer?: boolean; canAccept?: boolean; borrowing?: BorrowingFacts; onBorrowing?: (f: BorrowingFacts) => void }) {
  // Who decides comes first, from the one authority record (the subject is tested before any threshold).
  const d = decisionOf(pf);
  const members = d.decider === 'members' || d.decider === 'members_maybe';
  // Where the wording, the fields, the answers and the rules disagree. Element disputes are shown with their question.
  const disc: { key: string; kind: string; message: string }[] = pf.discrepancies ?? [];
  const discMessages = new Set(disc.map((x) => x.message));
  // Element disputes and proposer overrides are shown with their question (ElementsConfirm).
  // A figure the parser proposes a reading for is shown with its Confirm button (FigureConfirm), not as a dead end.
  const topDisc = disc.filter((x: any) => x.kind !== 'element' && x.kind !== 'override' && !x.proposal && x.message !== d.reason);
  return (
    <div className="space-y-3 rounded-xl border border-[#E4DDD0] bg-[#FBF9F5] p-4 text-sm">
      <div className="flex items-center justify-between gap-2">
        <p className={`font-br-serif text-base font-semibold ${members ? 'text-[#8E3A28]' : ''}`}>{d.headline}</p>
        {/* Round 8: the three states ("Likely decision maker: …", "Needs review", "Authority confirmed") when known. */}
        {pf.authority ? <Badge tone={pf.authority.tone}>{pf.authority.label}</Badge> : <Badge tone={PF_TONE[pf.status] ?? STATUS_TONE[pf.status]}>{PF_STATUS_LABEL[pf.status] ?? label(pf.status)}</Badge>}
      </div>
      {/* Round 10: the final presentation, only once authority is confirmed. */}
      {pf.authority?.state === 'confirmed' && pf.confirmation?.text && <p role="status" className="rounded-md bg-[#EEF5EC] px-2.5 py-1.5 text-[13px] font-semibold text-[#2F5A2A]">{pf.confirmation.text}</p>}
      {d.reason && <p className={`rounded-md px-2.5 py-1.5 text-[13px] ${members ? 'bg-[#FBF1EE] text-[#8E3A28]' : 'bg-white text-[#5C5A55] ring-1 ring-[#EFE9DE]'}`}>{d.reason}</p>}
      {topDisc.length > 0 && (
        <div className="rounded-md border border-[#EBCFC6] bg-[#FBF1EE] p-2.5">
          <p className="text-[13px] font-semibold text-[#8E3A28]">Needs review: these must agree before authority can be confirmed</p>
          <ul className="mt-1 space-y-1 text-[13px] text-[#8E3A28]">{topDisc.map((x, i) => <li key={i}>{x.message}</li>)}</ul>
        </div>
      )}
      {(() => {
        // A recorded review still outstanding (or anything else Needs review rests on) not said elsewhere on the panel.
        if (pf.authority?.state !== 'needs_review') return null;
        const shown = new Set<string>([...(d.reason ? [d.reason] : []), ...disc.map((x) => x.message), ...(pf.facts ?? []).flatMap((g: any) => [...g.unknown, ...g.disputes])]);
        const rest = pf.authority.reasons.filter((r: string) => !shown.has(r) && r !== d.headline);
        return rest.length > 0 && <ul className="space-y-1">{rest.map((r: string, i: number) => <li key={i} className="rounded-md bg-[#FBF1EE] px-2.5 py-1.5 text-[13px] text-[#8E3A28]">{r}</li>)}</ul>;
      })()}
      {pf.facts?.length > 0 && <FactsPanel facts={pf.facts} onAnswer={onFacts} motionId={motionId} editable={!!onFacts || canAnswer} values={factValues ?? {}} canAccept={canAccept} />}
      {pf.proposals?.length > 0 && <FigureConfirm proposals={pf.proposals} onAnswer={onFigure} motionId={motionId} editable={!!onFigure || canAnswer} />}
      {pf.kind?.reverted && pf.kind.message && <p role="status" className="rounded-md bg-[#FBF0D9] px-2.5 py-1.5 text-[13px] text-[#8A5A00]">{pf.kind.message}</p>}
      {d.provisional && <p className="text-[13px] text-[#8A5A00]">Not final: this counts the suggested elements below until they are confirmed.</p>}
      {pf.borrowing && <BorrowingQuestions check={pf.borrowing} value={borrowing} onChange={onBorrowing} motionId={motionId} editable={!!onBorrowing || canAnswer} />}
      {(pf.elements?.length > 0 || ((!!onAnswer || canAnswer) && Array.isArray(pf.elements))) && <ElementsConfirm elements={pf.elements} onAnswer={onAnswer} motionId={motionId} editable={!!onAnswer || canAnswer} canAccept={canAccept} />}
      {pf.restricted && <p className="rounded-md bg-[#FBF1EE] px-2.5 py-1.5 text-[13px] text-[#8E3A28]">Executive session, set automatically: directors only. Kept out of AI processing, member letters and ordinary packets.</p>}
      {pf.votes?.length > 0 ? <div className="space-y-2">{pf.votes.map((v: VoteStep, i: number) => <VoteStepBlock key={i} v={v} />)}</div> : (
        <>
          {pf.quorum && <p><span className="text-[#6B675F]">Quorum:</span> {pf.quorum}</p>}
          {pf.threshold && <p><span className="text-[#6B675F]">To pass:</span> {pf.threshold}</p>}
        </>
      )}
      {pf.competing?.length > 0 && (
        <div className="space-y-2">
          <p className="text-[13px] font-semibold text-[#8E3A28]">Two provisions disagree. ClubMode doesn’t choose between them.</p>
          {pf.competing.map((c: any) => (
            <div key={c.key} className="rounded-md bg-white p-2.5 ring-1 ring-[#EFE9DE]">
              <p className="text-[13px] font-semibold">{c.ref ?? c.label}: {c.thresholdText ?? 'threshold not stated'}</p>
              {c.quote && <p className="mt-1 font-br-serif text-[13px] italic text-[#2A3340]">“{c.quote}”</p>}
            </div>
          ))}
        </div>
      )}
      {(() => {
        // Steps the vote blocks above already say in full aren't repeated.
        const said = (pf.votes ?? []).map((v: VoteStep) => v.purpose);
        const steps = (pf.steps ?? []).filter((x: string) => !said.some((p: string) => x.startsWith(p)));
        return steps.length > 0 && <ol className="list-decimal space-y-1 pl-5">{steps.map((x: string, i: number) => <li key={i}>{x}</li>)}</ol>;
      })()}
      {pf.counsel?.length > 0 && (
        <div className="rounded-md border border-[#E8C9A0] bg-[#FFF8EC] p-2.5">
          <p className="text-[13px] font-semibold text-[#8A5A00]">Confirm with counsel</p>
          <ul className="mt-1 space-y-1 text-[13px] text-[#5C4518]">{pf.counsel.map((x: string, i: number) => <li key={i}>{x}</li>)}</ul>
        </div>
      )}
      {pf.legalReview && <p className="text-[13px] text-[#8A5A00]">A recorded legal review is required before a binding result can be recorded.</p>}
      {(() => {
        const open = (pf.unresolved ?? []).filter((x: string) => x !== d.reason && !x.startsWith(CONFIRM_ELEMENTS) && !discMessages.has(x));
        return open.length > 0 && <ul className="space-y-1">{open.map((x: string, i: number) => <li key={i} className="rounded-md bg-[#FBF0D9] px-2.5 py-1.5 text-[13px] text-[#8A5A00]">{x}</li>)}</ul>;
      })()}
      {pf.authorities?.length > 0 && (
        <details className="group">
          <summary className="flex min-h-[44px] cursor-pointer items-center text-sm font-semibold text-[#7A5C2E]">Sources ({pf.authorities.length})</summary>
          <div className="mt-2 space-y-2">
            {pf.authorities.map((a: any) => (
              <div key={a.key} className="rounded-md bg-white p-2.5 ring-1 ring-[#EFE9DE]">
                <p className="text-[13px] font-semibold">{a.label} {!a.verified && <Badge tone="amber">Not verified</Badge>}</p>
                {a.quote && <p className="mt-1 font-br-serif text-[13px] italic text-[#2A3340]">“{a.quote}”</p>}
                {a.ref && <p className="mt-1 text-[13px] text-[#6B675F]">{a.ref}</p>}
              </div>
            ))}
          </div>
        </details>
      )}
    </div>
  );
}

/** "Who decides": authority only. */
export function AuthorityPanel({ a }: { a: AuthoritySummary }) {
  return (
    <dl className="space-y-2 text-sm">
      <div><dt className="text-[13px] text-[#6B675F]">Decided by</dt><dd className={`font-semibold ${a.boardRole === 'recommends' || a.boardRole === 'unsettled' ? 'text-[#8E3A28]' : ''}`}>{a.decider}</dd></div>
      {a.reason && <p className="text-[13px] text-[#5C5A55]">{a.reason}</p>}
      {a.quorum && <div><dt className="text-[13px] text-[#6B675F]">Board quorum</dt><dd>{a.quorum}</dd></div>}
      {a.votesNeeded && <div><dt className="text-[13px] text-[#6B675F]">{a.boardRole === 'recommends' || a.votes.some((v) => v.body === 'members') ? 'Board vote to recommend it (not approval)' : 'Votes needed'}</dt><dd>{a.votesNeeded}</dd></div>}
      {a.votes.filter((v) => v.body === 'members').map((v, i) => (
        <div key={i}><dt className="text-[13px] text-[#6B675F]">Then the members decide</dt><dd>{`Approval needs ${v.rule}${v.ref ? ` (${shortRef(v.ref)})` : ''}. ${v.explain.needed}`}</dd></div>
      ))}
      {a.sources.length > 0 && <div><dt className="text-[13px] text-[#6B675F]">Source</dt><dd className="text-[13px]">{a.sources.map((s) => s.ref ?? s.label).filter((x, i, arr) => arr.indexOf(x) === i).join(' · ')}</dd></div>}
      {!a.settled && <p className="text-[13px] text-[#8E3A28]">Not settled until the review records which provision governs.</p>}
    </dl>
  );
}

const R_TONE: Record<string, string> = { ready: 'green', not_confirmed: 'red', not_ready: 'red' };
const R_LABEL: Record<string, string> = { ready: 'Ready', not_confirmed: 'Not ready', not_ready: 'Not ready' };

/** Done items get a green check; anything missing is red and says who brings it and by when. */
export function ReadinessMark({ i, className = '', size = 'sm' }: { i: Pick<ReadinessItem, 'state'>; className?: string; size?: 'sm' | 'md' }) {
  const done = i.state === 'met';
  return (
    <span aria-hidden className={`inline-flex shrink-0 items-center justify-center rounded-full font-bold text-white ${size === 'md' ? 'h-5 w-5 text-[13px]' : 'h-4 w-4 text-[10px]'} ${done ? 'bg-[#2F5D45]' : 'bg-[#A24936]'} ${className}`}>{done ? '✓' : '!'}</span>
  );
}

const shortDue = (d: string) => new Date(d.length === 10 ? d + 'T12:00:00Z' : d).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: d.length === 10 ? 'UTC' : 'America/Los_Angeles' });

/**
 * "Ready to decide?": prerequisites from the record. Missing evidence shows as missing, never as done.
 * Missing items come first, each with who brings it and by when; completed items collapse to one line.
 * `actions` (by item key) puts the matching assignment link or "Attach" control right under the missing item.
 */
export function ReadinessPanel({ r, actions }: { r: Readiness; actions?: Record<string, ReactNode> }) {
  const checks = r.items.filter((i) => i.state !== 'info');
  const open = checks.filter((i) => i.state !== 'met');
  const done = checks.filter((i) => i.state === 'met');
  const record = r.items.filter((i) => i.state === 'info');
  return (
    <div className="space-y-4 text-[15px]">
      <div className="flex items-center justify-between gap-3">
        <p className="text-[#55534E]">{r.status === 'ready' ? r.summary : `${open.length} of ${checks.length} still missing.`}</p>
        <Badge tone={R_TONE[r.status]}>{R_LABEL[r.status]}</Badge>
      </div>
      {open.length > 0 && (
        <ul className="space-y-3">
          {open.map((i) => {
            const who = i.ownerName ?? i.owner;
            return (
              <li key={i.key} className="rounded-lg bg-[#FBF1EE] p-3 ring-1 ring-[#EBCFC6] sm:p-4">
                <div className="flex items-start gap-3">
                  <ReadinessMark i={i} size="md" className="mt-0.5" />
                  <div className="min-w-0 flex-1">
                    <p className="text-base font-semibold leading-snug text-[#8E3A28]">{i.kind === 'warning' ? readinessLine(i) : i.label}</p>
                    {i.kind !== 'warning' && (who || i.due) && <p className="mt-0.5 text-sm font-semibold text-[#0B1B2B]">{[who, i.due ? `due ${shortDue(i.due)}` : null].filter(Boolean).join(' · ')}</p>}
                    {i.detail && <p className="mt-1.5 text-sm text-[#55534E]">{i.detail}</p>}
                    {actions?.[i.key] && <div className="mt-3">{actions[i.key]}</div>}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {done.length > 0 && (
        <ul className="divide-y divide-[#EFE9DE] rounded-lg border border-[#EFE9DE]">
          {done.map((i) => (
            <li key={i.key}>
              <details className="group">
                <summary className="flex min-h-[44px] cursor-pointer list-none items-center gap-3 px-3 py-2 [&::-webkit-details-marker]:hidden">
                  <ReadinessMark i={i} size="md" />
                  <span className="min-w-0 flex-1 font-semibold text-[#2F5D45]">{i.kind === 'warning' ? readinessLine(i) : i.label}</span>
                  {i.detail && <span className="text-[13px] text-[#6B675F] group-open:hidden">Details</span>}
                </summary>
                {i.detail && <p className="px-3 pb-3 pl-11 text-sm text-[#55534E]">{i.detail}</p>}
              </details>
            </li>
          ))}
        </ul>
      )}
      {record.length > 0 && (
        <details className="group">
          <summary className="flex min-h-[44px] cursor-pointer list-none items-center text-sm font-semibold text-[#7A5C2E] hover:underline [&::-webkit-details-marker]:hidden">From the record ({record.length})</summary>
          <ul className="space-y-2">
            {record.map((i) => <li key={i.key} className="rounded-md bg-[#FBF9F5] p-3 text-sm">{i.detail}</li>)}
          </ul>
        </details>
      )}
    </div>
  );
}

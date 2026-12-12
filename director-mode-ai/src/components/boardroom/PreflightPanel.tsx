import { Badge, STATUS_TONE, label } from './kit';
import { CONFIRM_ELEMENTS, decisionOf, readinessLine, shortRef, type AuthoritySummary, type Readiness, type ReadinessItem, type VoteStep } from '@/lib/boardroom/preflight';
import ElementsConfirm, { type ElementAnswerFn } from './ElementsConfirm';
import BorrowingQuestions from './BorrowingQuestions';
import type { BorrowingFacts } from '@/lib/boardroom/borrowing';

/** One vote, in full and in the same words everywhere: who votes, quorum, denominator, abstentions, votes needed. */
export function VoteStepBlock({ v }: { v: VoteStep }) {
  return (
    <div className="rounded-md bg-white p-2.5 ring-1 ring-[#EFE9DE]">
      <p className="text-xs font-semibold">{v.body === 'board' ? 'Board vote' : 'Member vote'}: {v.rule}{v.ref && <span className="font-normal text-[#7A766C]"> ({shortRef(v.ref)})</span>}</p>
      <p className="mt-1 text-[13px]">{v.purpose}</p>
      <dl className="mt-1.5 grid gap-0.5 text-xs text-[#5C5A55]">
        <div><dt className="inline text-[#7A766C]">Who votes: </dt><dd className="inline">{v.explain.eligible}</dd></div>
        <div><dt className="inline text-[#7A766C]">Quorum: </dt><dd className="inline">{v.explain.quorum}</dd></div>
        <div><dd>{v.explain.counts}</dd></div>
        <div><dd>{v.explain.abstentions}</dd></div>
        <div><dt className="inline text-[#7A766C]">Votes needed: </dt><dd className="inline">{v.explain.needed}</dd></div>
      </dl>
    </div>
  );
}

/** Authority labels. Never a bare "eligible": authority is one question, readiness is another. */
export const PF_STATUS_LABEL: Record<string, string> = {
  eligible: 'Authority clear', additional_requirements: 'Needs information', conflicting_rules: 'Provisions disagree', review_required: 'Needs review',
  confirm_elements: 'Confirm these before authority is final', discrepancy: 'Needs review',
};
const PF_TONE: Record<string, string> = { eligible: 'green', additional_requirements: 'amber', conflicting_rules: 'red', review_required: 'amber', confirm_elements: 'amber', discrepancy: 'red' };

/**
 * Who decides, from the one preflight record. `onAnswer` (propose form) or `motionId` + `canAnswer`
 * (saved motion) let the proposer confirm the material elements the answer rests on.
 */
export default function PreflightPanel({ pf, onAnswer, motionId, canAnswer = false, borrowing, onBorrowing }: { pf: any; onAnswer?: ElementAnswerFn; motionId?: string; canAnswer?: boolean; borrowing?: BorrowingFacts; onBorrowing?: (f: BorrowingFacts) => void }) {
  // Who decides comes first, from the one authority record (the subject is tested before any threshold).
  const d = decisionOf(pf);
  const members = d.decider === 'members' || d.decider === 'members_maybe';
  // Where the wording, the fields, the answers and the rules disagree. Element disputes are shown with their question.
  const disc: { key: string; kind: string; message: string }[] = pf.discrepancies ?? [];
  const discMessages = new Set(disc.map((x) => x.message));
  const topDisc = disc.filter((x) => x.kind !== 'element' && x.message !== d.reason);
  return (
    <div className="space-y-3 rounded-xl border border-[#E4DDD0] bg-[#FBF9F5] p-4 text-sm">
      <div className="flex items-center justify-between gap-2">
        <p className={`font-br-serif text-base font-semibold ${members ? 'text-[#8E3A28]' : ''}`}>{d.headline}</p>
        <Badge tone={PF_TONE[pf.status] ?? STATUS_TONE[pf.status]}>{PF_STATUS_LABEL[pf.status] ?? label(pf.status)}</Badge>
      </div>
      {d.reason && <p className={`rounded-md px-2.5 py-1.5 text-[13px] ${members ? 'bg-[#FBF1EE] text-[#8E3A28]' : 'bg-white text-[#5C5A55] ring-1 ring-[#EFE9DE]'}`}>{d.reason}</p>}
      {topDisc.length > 0 && (
        <div className="rounded-md border border-[#EBCFC6] bg-[#FBF1EE] p-2.5">
          <p className="text-xs font-semibold text-[#8E3A28]">Needs review: these must agree before authority is clear</p>
          <ul className="mt-1 space-y-1 text-[13px] text-[#8E3A28]">{topDisc.map((x, i) => <li key={i}>{x.message}</li>)}</ul>
        </div>
      )}
      {d.provisional && <p className="text-[11px] text-[#8A5A00]">Not final: this counts the suggested elements below until they are confirmed.</p>}
      {pf.borrowing && <BorrowingQuestions check={pf.borrowing} value={borrowing} onChange={onBorrowing} motionId={motionId} editable={!!onBorrowing || canAnswer} />}
      {(pf.elements?.length > 0 || ((!!onAnswer || canAnswer) && Array.isArray(pf.elements))) && <ElementsConfirm elements={pf.elements} onAnswer={onAnswer} motionId={motionId} editable={!!onAnswer || canAnswer} />}
      {pf.restricted && <p className="rounded-md bg-[#FBF1EE] px-2.5 py-1.5 text-xs text-[#8E3A28]">Executive session, set automatically: directors only. Kept out of AI processing, member letters and ordinary packets.</p>}
      {pf.votes?.length > 0 ? <div className="space-y-2">{pf.votes.map((v: VoteStep, i: number) => <VoteStepBlock key={i} v={v} />)}</div> : (
        <>
          {pf.quorum && <p><span className="text-[#7A766C]">Quorum:</span> {pf.quorum}</p>}
          {pf.threshold && <p><span className="text-[#7A766C]">To pass:</span> {pf.threshold}</p>}
        </>
      )}
      {pf.competing?.length > 0 && (
        <div className="space-y-2">
          <p className="text-xs font-semibold text-[#8E3A28]">Two provisions disagree. ClubMode doesn’t choose between them.</p>
          {pf.competing.map((c: any) => (
            <div key={c.key} className="rounded-md bg-white p-2.5 ring-1 ring-[#EFE9DE]">
              <p className="text-xs font-semibold">{c.ref ?? c.label}: {c.thresholdText ?? 'threshold not stated'}</p>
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
          <p className="text-xs font-semibold text-[#8A5A00]">Confirm with counsel</p>
          <ul className="mt-1 space-y-1 text-xs text-[#5C4518]">{pf.counsel.map((x: string, i: number) => <li key={i}>{x}</li>)}</ul>
        </div>
      )}
      {pf.legalReview && <p className="text-xs text-[#8A5A00]">A recorded legal review is required before a binding result can be recorded.</p>}
      {(() => {
        const open = (pf.unresolved ?? []).filter((x: string) => x !== d.reason && !x.startsWith(CONFIRM_ELEMENTS) && !discMessages.has(x));
        return open.length > 0 && <ul className="space-y-1">{open.map((x: string, i: number) => <li key={i} className="rounded-md bg-[#FBF0D9] px-2.5 py-1.5 text-xs text-[#8A5A00]">{x}</li>)}</ul>;
      })()}
      {pf.authorities?.length > 0 && (
        <details className="group">
          <summary className="cursor-pointer text-xs font-semibold text-[#7A5C2E]">Sources ({pf.authorities.length})</summary>
          <div className="mt-2 space-y-2">
            {pf.authorities.map((a: any) => (
              <div key={a.key} className="rounded-md bg-white p-2.5 ring-1 ring-[#EFE9DE]">
                <p className="text-xs font-semibold">{a.label} {!a.verified && <Badge tone="amber">unverified</Badge>}</p>
                {a.quote && <p className="mt-1 font-br-serif text-[13px] italic text-[#2A3340]">“{a.quote}”</p>}
                {a.ref && <p className="mt-1 text-[11px] text-[#7A766C]">{a.ref}</p>}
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
      <div><dt className="text-xs text-[#7A766C]">Decided by</dt><dd className={`font-semibold ${a.boardRole === 'recommends' || a.boardRole === 'unsettled' ? 'text-[#8E3A28]' : ''}`}>{a.decider}</dd></div>
      {a.reason && <p className="text-[13px] text-[#5C5A55]">{a.reason}</p>}
      {a.quorum && <div><dt className="text-xs text-[#7A766C]">Board quorum</dt><dd>{a.quorum}</dd></div>}
      {a.votesNeeded && <div><dt className="text-xs text-[#7A766C]">{a.boardRole === 'recommends' || a.votes.some((v) => v.body === 'members') ? 'Board vote to recommend it (not approval)' : 'Votes needed'}</dt><dd>{a.votesNeeded}</dd></div>}
      {a.votes.filter((v) => v.body === 'members').map((v, i) => (
        <div key={i}><dt className="text-xs text-[#7A766C]">Then the members decide</dt><dd>{`Approval needs ${v.rule}${v.ref ? ` (${shortRef(v.ref)})` : ''}. ${v.explain.needed}`}</dd></div>
      ))}
      {a.sources.length > 0 && <div><dt className="text-xs text-[#7A766C]">Source</dt><dd className="text-xs">{a.sources.map((s) => s.ref ?? s.label).filter((x, i, arr) => arr.indexOf(x) === i).join(' · ')}</dd></div>}
      {!a.settled && <p className="text-xs text-[#8E3A28]">Not settled until the review records which provision governs.</p>}
    </dl>
  );
}

const R_TONE: Record<string, string> = { ready: 'green', not_confirmed: 'red', not_ready: 'red' };
const R_LABEL: Record<string, string> = { ready: 'Ready', not_confirmed: 'Not ready', not_ready: 'Not ready' };

/** Done items get a green check; anything missing is red and says who brings it and by when. */
export function ReadinessMark({ i, className = '' }: { i: Pick<ReadinessItem, 'state'>; className?: string }) {
  const done = i.state === 'met';
  return (
    <span aria-hidden className={`inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[10px] font-bold text-white ${done ? 'bg-[#2F5D45]' : 'bg-[#A24936]'} ${className}`}>{done ? '✓' : '!'}</span>
  );
}

/** "Ready to decide?": prerequisites from the record. Missing evidence shows as missing, never as done. */
export function ReadinessPanel({ r }: { r: Readiness }) {
  const checks = r.items.filter((i) => i.state !== 'info');
  const record = r.items.filter((i) => i.state === 'info');
  return (
    <div className="space-y-3 text-sm">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[#5C5A55]">{r.status === 'ready' ? r.summary : `${checks.filter((i) => i.state !== 'met').length} of ${checks.length} still open.`}</p>
        <Badge tone={R_TONE[r.status]}>{R_LABEL[r.status]}</Badge>
      </div>
      {checks.length > 0 && (
        <ul className="space-y-2">
          {checks.map((i) => {
            const open = i.state !== 'met';
            return (
              <li key={i.key} className={`rounded-md p-2.5 ${open ? 'bg-[#FBF1EE] ring-1 ring-[#EBCFC6]' : 'bg-[#F1F6F2]'}`}>
                <p className={`flex items-start gap-2 text-[13px] font-semibold ${open ? 'text-[#8E3A28]' : 'text-[#2F5D45]'}`}><ReadinessMark i={i} className="mt-0.5" />{readinessLine(i)}</p>
                <p className="mt-1 pl-6 text-[13px] text-[#5C5A55]">{i.detail}</p>
              </li>
            );
          })}
        </ul>
      )}
      {record.length > 0 && (
        <ul className="space-y-2">
          {record.map((i) => <li key={i.key} className="rounded-md bg-[#FBF9F5] p-2.5"><p className="text-xs font-semibold text-[#7A766C]">From the record</p><p className="mt-1 text-[13px]">{i.detail}</p></li>)}
        </ul>
      )}
    </div>
  );
}

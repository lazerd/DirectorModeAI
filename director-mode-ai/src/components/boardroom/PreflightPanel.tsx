import { Badge, STATUS_TONE, label } from './kit';
import { ROUTE_LABEL, type AuthoritySummary, type Readiness } from '@/lib/boardroom/preflight';

/** Authority labels. Never a bare "eligible": authority is one question, readiness is another. */
export const PF_STATUS_LABEL: Record<string, string> = {
  eligible: 'Authority clear', additional_requirements: 'Needs information', conflicting_rules: 'Provisions disagree', review_required: 'Needs review',
};
const PF_TONE: Record<string, string> = { eligible: 'green', additional_requirements: 'amber', conflicting_rules: 'red', review_required: 'amber' };

export default function PreflightPanel({ pf }: { pf: any }) {
  return (
    <div className="space-y-3 rounded-xl border border-[#E4DDD0] bg-[#FBF9F5] p-4 text-sm">
      <div className="flex items-center justify-between gap-2">
        <p className="font-br-serif text-base font-semibold">{(ROUTE_LABEL as any)[pf.route] ?? pf.route}</p>
        <Badge tone={PF_TONE[pf.status] ?? STATUS_TONE[pf.status]}>{PF_STATUS_LABEL[pf.status] ?? label(pf.status)}</Badge>
      </div>
      {pf.restricted && <p className="rounded-md bg-[#FBF1EE] px-2.5 py-1.5 text-xs text-[#8E3A28]">Executive session, set automatically: directors only. Kept out of AI processing, member letters and ordinary packets.</p>}
      {pf.quorum && <p><span className="text-[#7A766C]">Quorum:</span> {pf.quorum}</p>}
      {pf.threshold && <p><span className="text-[#7A766C]">To pass:</span> {pf.threshold}</p>}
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
      {pf.steps?.length > 0 && <ol className="list-decimal space-y-1 pl-5">{pf.steps.map((x: string, i: number) => <li key={i}>{x}</li>)}</ol>}
      {pf.counsel?.length > 0 && (
        <div className="rounded-md border border-[#E8C9A0] bg-[#FFF8EC] p-2.5">
          <p className="text-xs font-semibold text-[#8A5A00]">Confirm with counsel</p>
          <ul className="mt-1 space-y-1 text-xs text-[#5C4518]">{pf.counsel.map((x: string, i: number) => <li key={i}>{x}</li>)}</ul>
        </div>
      )}
      {pf.legalReview && <p className="text-xs text-[#8A5A00]">A recorded legal review is required before a binding result can be recorded.</p>}
      {pf.unresolved?.length > 0 && <ul className="space-y-1">{pf.unresolved.map((x: string, i: number) => <li key={i} className="rounded-md bg-[#FBF0D9] px-2.5 py-1.5 text-xs text-[#8A5A00]">{x}</li>)}</ul>}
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
      <div><dt className="text-xs text-[#7A766C]">Decided by</dt><dd className="font-semibold">{a.decider}</dd></div>
      {a.quorum && <div><dt className="text-xs text-[#7A766C]">Quorum</dt><dd>{a.quorum}</dd></div>}
      {a.votesNeeded && <div><dt className="text-xs text-[#7A766C]">Votes needed</dt><dd>{a.votesNeeded}</dd></div>}
      {a.sources.length > 0 && <div><dt className="text-xs text-[#7A766C]">Source</dt><dd className="text-xs">{a.sources.map((s) => s.ref ?? s.label).filter((x, i, arr) => arr.indexOf(x) === i).join(' · ')}</dd></div>}
      {!a.settled && <p className="text-xs text-[#8E3A28]">Not settled until the review records which provision governs.</p>}
    </dl>
  );
}

const R_TONE: Record<string, string> = { ready: 'green', not_confirmed: 'amber', not_ready: 'red' };
const R_LABEL: Record<string, string> = { ready: 'No open items found', not_confirmed: 'Not confirmed', not_ready: 'Not ready' };
const I_LABEL: Record<string, [string, string]> = { met: ['In place', 'green'], not_confirmed: ['Not confirmed', 'amber'], missing: ['Missing', 'red'], info: ['Record', 'gray'] };

/** "Ready to decide?": prerequisites from the record. Missing evidence shows as not confirmed. */
export function ReadinessPanel({ r }: { r: Readiness }) {
  return (
    <div className="space-y-3 text-sm">
      <div className="flex items-center justify-between gap-2"><p className="text-[#5C5A55]">{r.summary}</p><Badge tone={R_TONE[r.status]}>{R_LABEL[r.status]}</Badge></div>
      {r.items.length > 0 && (
        <ul className="space-y-2">
          {r.items.map((i) => (
            <li key={i.key} className="rounded-md bg-[#FBF9F5] p-2.5">
              <p className="flex items-center justify-between gap-2 text-xs font-semibold">{i.label} <Badge tone={I_LABEL[i.state][1]}>{I_LABEL[i.state][0]}</Badge></p>
              <p className="mt-1 text-[13px]">{i.detail}</p>
              {i.owner && i.state !== 'met' && <p className="mt-1 text-xs text-[#7A766C]">Next: {i.owner}</p>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

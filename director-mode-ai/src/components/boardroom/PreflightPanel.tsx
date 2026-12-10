import { Badge, STATUS_TONE, label } from './kit';

const ROUTE: Record<string, string> = {
  delegated: 'Management can approve this (delegated authority)', board_meeting: 'Board vote at a meeting', written_consent: 'Board written consent (unanimous)',
  members: 'Members must approve', multiple_steps: 'Board, then the members', committee_recommendation: 'Committee recommends, board decides', needs_review: 'Needs the secretary’s review',
};

export default function PreflightPanel({ pf }: { pf: any }) {
  return (
    <div className="space-y-3 rounded-xl border border-[#E4DDD0] bg-[#FBF9F5] p-4 text-sm">
      <div className="flex items-center justify-between gap-2">
        <p className="font-br-serif text-base font-semibold">{ROUTE[pf.route] ?? pf.route}</p>
        <Badge tone={STATUS_TONE[pf.status]}>{label(pf.status)}</Badge>
      </div>
      {pf.quorum && <p><span className="text-[#7A766C]">Quorum:</span> {pf.quorum}</p>}
      {pf.threshold && <p><span className="text-[#7A766C]">To pass:</span> {pf.threshold}</p>}
      {pf.steps?.length > 0 && <ol className="list-decimal space-y-1 pl-5">{pf.steps.map((x: string, i: number) => <li key={i}>{x}</li>)}</ol>}
      {pf.unresolved?.length > 0 && <ul className="space-y-1">{pf.unresolved.map((x: string, i: number) => <li key={i} className="rounded-md bg-[#FBF0D9] px-2.5 py-1.5 text-xs text-[#8A5A00]">{x}</li>)}</ul>}
      {pf.authorities?.length > 0 && (
        <details className="group">
          <summary className="cursor-pointer text-xs font-semibold text-[#7A5C2E]">Authority ({pf.authorities.length})</summary>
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

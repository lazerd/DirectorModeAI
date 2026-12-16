'use client';

import { useAct } from './ui';

/**
 * "Keep out of AI" on one record (migration boardroom_023, act route op ai_exclude). Shows a small lock badge when the
 * record is kept out; people who can edit that kind of record also get the switch. The rule itself is enforced on the
 * server (boundary.ts and the AI read paths), not here.
 */
export type KeepOutKind = 'document' | 'minutes' | 'decision' | 'agenda' | 'motion' | 'paper' | 'reference';

export function KeptOutBadge() {
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-[#D9D3C7] bg-[#F4F1EA] px-2 py-0.5 text-[11px] font-semibold text-[#5C5A55]" title="No AI reads this record: not Ask the Club, not Boardroom’s drafting tools, not a director’s own ChatGPT or Claude.">
      <svg aria-hidden="true" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><rect x="4" y="11" width="16" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" /></svg>
      Kept out of AI
    </span>
  );
}

export default function KeepOutOfAi({ kind, id, excluded, canEdit }: { kind: KeepOutKind; id: string; excluded: boolean; canEdit: boolean }) {
  const { run, busy, error } = useAct();
  if (!canEdit) return excluded ? <KeptOutBadge /> : null;
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      {excluded && <KeptOutBadge />}
      <button
        type="button"
        disabled={!!busy}
        onClick={() => run('ai_exclude', { kind, id, excluded: !excluded }, { key: `ai:${id}` })}
        className="text-[12px] font-semibold text-[#7A5C2E] underline decoration-dotted underline-offset-2 hover:text-[#5E4520] disabled:opacity-50"
      >
        {busy ? 'Saving…' : excluded ? 'Let AI read this again' : 'Keep out of AI'}
      </button>
      {error && <span role="alert" className="text-[12px] text-[#9B2C2C]">{error}</span>}
    </span>
  );
}

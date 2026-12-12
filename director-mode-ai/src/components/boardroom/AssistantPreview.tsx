/**
 * The example conversation on Connect AI: the assistant uses Boardroom's records on the court
 * resurfacing question. No AI call, no sign-in. On the sample club it reflects this visitor's
 * readiness (below); on a real club it is labelled as an example from the sample club.
 * The four short setup steps (SetupSteps) are what the sample club shows instead of the real steps,
 * since visitors share one demo login and can't receive a sign-in code.
 * The figures match the sample club's December 15 board packet. What is "still missing" comes from
 * the same readiness check the packet shows, for this visitor (their own sample papers count), so
 * the answer changes once they attach the recommendation or the funding plan. Without that data the
 * conversation is labelled as an example from before the papers were attached.
 */

/** The readiness check for the court resurfacing motion, as this visitor sees it. null = not available. */
export type PreviewReadiness = { open: { key: string; line: string; ownerName: string | null }[]; done: { key: string; label: string }[] } | null;

export type Host = 'chatgpt' | 'claude';

export const NAME: Record<Host, string> = { chatgpt: 'ChatGPT', claude: 'Claude' };

const SETUP: Record<Host, string[]> = {
  claude: [
    'In Claude, open Customize, then Connectors, and add a custom connector.',
    'Paste your club’s Boardroom address.',
    'Sign in with the email your board has on file. We email a 6-digit code to that address.',
    'Switch on ClubMode Boardroom in a chat and ask about your club.',
  ],
  chatgpt: [
    'In ChatGPT on a computer, open Plugins, click +, then Add custom MCP server (on plans that offer it).',
    'Paste your club’s Boardroom address, choose OAuth sign-in, then install the plugin.',
    'Sign in with the email your board has on file. We email a 6-digit code to that address.',
    'Type @ in a chat, pick ClubMode Boardroom and ask about your club.',
  ],
};

/** The records the assistant consulted, in plain words (the tool behind each is shown only when expanded). */
const TOOLS: { what: string; tool: string }[] = [
  { what: 'The next meeting and its agenda', tool: 'get_meeting' },
  { what: 'Who can approve $121,200', tool: 'check_authority' },
  { what: 'Past decisions on the courts and the reserve floor', tool: 'search_decisions' },
];

const COUNT = ['Nothing is', 'One thing is', 'Two things are', 'Three things are', 'Four things are'];

/** The four setup steps, as the sample club shows them (a real club shows the full steps on the page). */
export function SetupSteps({ host }: { host: Host }) {
  return (
    <ol className="list-decimal space-y-1.5 pl-5 text-[#3F3D39]">
      {SETUP[host].map((t) => <li key={t}>{t}</li>)}
    </ol>
  );
}

/**
 * `context`: 'sample' on the sample club (readiness given: it reflects this visitor's papers now; null: the
 * original example, labelled as from before the papers were attached); 'real' on a club's own Boardroom,
 * labelled as an example from the sample club.
 */
export function AssistantPreview({ host, readiness = null, context = 'sample' }: { host: Host; readiness?: PreviewReadiness; context?: 'sample' | 'real' }) {
  const n = NAME[host];
  const dark = host === 'chatgpt';
  // Live: this visitor's readiness. Not available: the original example, labelled as from before the papers were attached.
  const open = readiness ? readiness.open : [{ key: 'gm_recommendation', line: '', ownerName: 'Chris Walker' }, { key: 'funding_plan', line: '', ownerName: 'Morgan Ellis' }];
  const doneLabels = readiness ? readiness.done.filter((d) => d.key === 'gm_recommendation' || d.key === 'funding_plan' || d.key === 'bid_comparison').map((d) => d.label) : [];
  const countText = COUNT[open.length] ?? `${open.length} things are`;
  // Mid-sentence: “the GM’s written recommendation”, “the treasurer’s funding plan”.
  const inSentence = (l: string, i: number) => (i === 0 ? l : /^[A-Z][a-z]/.test(l) ? l.charAt(0).toLowerCase() + l.slice(1) : l).replace(/^(GM|treasurer)’s/i, (m) => `the ${m.startsWith('GM') ? m : m.toLowerCase()}`);
  const doneText = doneLabels.map(inSentence);
  const item = (o: { key: string; line: string; ownerName: string | null }) => {
    if (o.key === 'gm_recommendation') return <><b>{o.ownerName ?? 'The GM'} (GM):</b> attach a written recommendation. The May 14, 2026 motion (carried 7–2) asked for one “before the contract is awarded.” That vote approved getting bids, not the contract.</>;
    if (o.key === 'funding_plan') return <><b>{o.ownerName ?? 'The treasurer'} (treasurer):</b> attach a funding plan for the $150,000 reserve floor the board set on September 19, 2023. Paid today, $121,200 from reserves leaves $148,800: $1,200 below the floor. On the March 2027 schedule the motion actually uses, contributions keep arriving until the payment, so cash is lowest right after it at $178,525: $28,525 above the floor. The plan should confirm that date, and cover the $1,200 if the contractor is paid sooner.</>;
    return <>{o.line}</>;
  };
  return (
      <figure aria-label={`Example conversation in ${n}`} className={`overflow-hidden rounded-xl border ${dark ? 'border-[#2A2A2A] bg-[#212121] text-[#ECECEC]' : 'border-[#E4DDD0] bg-[#FAF9F5] text-[#1F1E1D]'}`}>
        <div className={`flex items-center justify-between px-4 py-2 text-[13px] ${dark ? 'bg-[#171717] text-[#B4B4B4]' : 'bg-[#F0EEE6] text-[#6B6A66]'}`}>
          <span className="font-semibold">{n}</span>
          <span className="text-right">{context === 'real' ? 'Example from the Boardroom sample club, December 2026' : readiness ? 'Example on the sample club, as its papers stand now' : 'Example from before the sample club’s papers were attached'}</span>
        </div>
        <div className="space-y-4 p-4 text-[15px] leading-relaxed">
          <p className={`ml-auto w-fit max-w-[85%] rounded-2xl px-4 py-2.5 ${dark ? 'bg-[#303030]' : 'bg-[#E9E5DA]'}`}>
            What does the board need before it can award the court resurfacing contract on December 15? Are the three bids in the packet?
          </p>
          <details className={`group text-sm ${dark ? 'text-[#B4B4B4]' : 'text-[#6B6A66]'}`}>
            <summary className="inline-flex min-h-[44px] cursor-pointer list-none items-center gap-1.5 [&::-webkit-details-marker]:hidden">
              <span aria-hidden className="transition-transform group-open:rotate-90">›</span> Consulted {TOOLS.length} club records
            </summary>
            <ul className="mt-1 space-y-0.5 pl-4">
              {TOOLS.map((t) => <li key={t.tool}>{t.what} <span className="opacity-60">({t.tool})</span></li>)}
            </ul>
          </details>
          <div className="space-y-3">
            <p><b>The board can decide it on December 15.</b> It needs a quorum of 5 of the 9 directors, and then a majority of the directors present (Bylaws §6.11). No member vote: repairs paid from reserves aren’t on the list of powers reserved to the members in §6.2. At $121,200 it is far above the GM’s $7,500 spending authority, so the board must vote.</p>
            <p><b>Yes, all three bids are in the packet:</b> Briarwood Court Surfaces $121,200 (5-year warranty), ProCourt West $128,500 (3-year) and Valley Sport Surfaces $134,900 plus about $6,000 of crack repair.</p>
            {open.length ? (
              <>
                <p><b>{countText} still missing</b> (the packet’s readiness check):</p>
                <ol className="list-decimal space-y-1 pl-5">
                  {open.map((o) => <li key={o.key}>{item(o)}</li>)}
                </ol>
                {doneLabels.length > 0 && <p>Already attached: {doneText.join(', ')}.</p>}
              </>
            ) : (
              // Only this motion's papers are complete: other agenda items (the dues proposal) still have open work.
              <p><b>All supporting papers for the court resurfacing motion are attached.</b>{doneLabels.length ? ` (${doneText.join(', ').replace(/, ([^,]*)$/, ' and $1')}.)` : ''} The board still needs to vote, on December 15.</p>
            )}
            <div className={`rounded-lg px-3 py-2 text-[13px] ${dark ? 'bg-[#2A2A2A] text-[#B4B4B4]' : 'bg-white text-[#5C5A55] ring-1 ring-[#E4DDD0]'}`}>
              <p className="font-semibold">Sources from Boardroom</p>
              <p>Bylaws §6.11 Action of the Board · Bylaws §6.2 Limits on the Board’s Powers · Decision: Get three bids for resurfacing Courts 1–8 (May 14, 2026) · Decision: Capital reserve floor of $150,000 (Sept. 19, 2023) · December 15 board packet: bids and readiness</p>
            </div>
          </div>
        </div>
      </figure>
  );
}

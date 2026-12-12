/**
 * "See how ChatGPT works" / "See how Claude works" on the sample club. Visitors share one demo login
 * and can't receive a sign-in code, so instead of the real connect steps they get an illustrated
 * walkthrough: what a director does once on their own club, then an example conversation in which the
 * assistant uses Boardroom's tools on the court resurfacing question. No AI call, no sign-in.
 * The figures match the sample club's December 15 board packet. What is "still missing" comes from
 * the same readiness check the packet shows, for this visitor (their own sample papers count), so
 * the answer changes once they attach the recommendation or the funding plan. Without that data the
 * conversation is labelled as an example from before the papers were attached.
 */

/** The readiness check for the court resurfacing motion, as this visitor sees it. null = not available. */
export type PreviewReadiness = { open: { key: string; line: string; ownerName: string | null }[]; done: { key: string; label: string }[] } | null;

type Host = 'chatgpt' | 'claude';

const NAME: Record<Host, string> = { chatgpt: 'ChatGPT', claude: 'Claude' };

const SETUP: Record<Host, string[]> = {
  claude: [
    'In Claude, open Customize, then Connectors, and add a custom connector.',
    'Paste your club’s Boardroom address.',
    'Sign in with the email your board has on file. We email a 6-digit code to that address.',
    'Switch on ClubMode Boardroom in a chat and ask about your club.',
  ],
  chatgpt: [
    'In ChatGPT on a computer, add a custom MCP server (on plans that allow it).',
    'Paste your club’s Boardroom address and choose OAuth sign-in.',
    'Sign in with the email your board has on file. We email a 6-digit code to that address.',
    'Type @ in a chat, pick ClubMode Boardroom and ask about your club.',
  ],
};

const TOOLS = ['get_meeting: next meeting and agenda', 'check_authority: who can approve $121,200', 'search_decisions: courts, reserve floor'];

const COUNT = ['Nothing is', 'One thing is', 'Two things are', 'Three things are', 'Four things are'];

export function AssistantPreview({ host, readiness = null }: { host: Host; readiness?: PreviewReadiness }) {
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
    if (o.key === 'funding_plan') return <><b>{o.ownerName ?? 'The treasurer'} (treasurer):</b> attach a funding plan. Paying $121,200 from reserves leaves $148,800, which is $1,200 below the $150,000 floor the board set on September 19, 2023.</>;
    return <>{o.line}</>;
  };
  return (
    <div className="space-y-5">
      <div>
        <h3 className="font-semibold">On your own club: four steps, once</h3>
        <ol className="mt-2 list-decimal space-y-1 pl-5 text-[#3F3D39]">
          {SETUP[host].map((t) => <li key={t}>{t}</li>)}
        </ol>
        <p className="mt-2 text-sm text-[#7A766C]">The sample club can’t send you a sign-in code, so here is what the result looks like instead.</p>
      </div>

      <figure aria-label={`Example conversation in ${n}`} className={`overflow-hidden rounded-xl border ${dark ? 'border-[#2A2A2A] bg-[#212121] text-[#ECECEC]' : 'border-[#E4DDD0] bg-[#FAF9F5] text-[#1F1E1D]'}`}>
        <div className={`flex items-center justify-between px-4 py-2 text-xs ${dark ? 'bg-[#171717] text-[#B4B4B4]' : 'bg-[#F0EEE6] text-[#6B6A66]'}`}>
          <span className="font-semibold">{n}</span>
          <span>{readiness ? 'Example · ClubMode Boardroom connected · reflects this sample’s papers now' : 'Example conversation from before the papers were attached'}</span>
        </div>
        <div className="space-y-4 p-4 text-[15px] leading-relaxed">
          <p className={`ml-auto w-fit max-w-[85%] rounded-2xl px-4 py-2.5 ${dark ? 'bg-[#303030]' : 'bg-[#E9E5DA]'}`}>
            What does the board need before it can award the court resurfacing contract on December 15? Are the three bids in the packet?
          </p>
          <ul className={`space-y-1 text-xs ${dark ? 'text-[#9B9B9B]' : 'text-[#7A766C]'}`}>
            {TOOLS.map((t) => <li key={t}>Used ClubMode Boardroom · {t}</li>)}
          </ul>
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
              <p><b>Nothing is missing</b> (the packet’s readiness check). {doneLabels.length ? `${doneText.join(', ').replace(/, ([^,]*)$/, ' and $1').replace(/^the /, 'The ')} ${doneLabels.length === 1 ? 'is' : 'are'} attached, so the packet is complete.` : 'Everything the record asks for is in place.'} The decision itself is still the board’s, by vote on December 15.</p>
            )}
            <div className={`rounded-lg px-3 py-2 text-xs ${dark ? 'bg-[#2A2A2A] text-[#B4B4B4]' : 'bg-white text-[#5C5A55] ring-1 ring-[#E4DDD0]'}`}>
              <p className="font-semibold">Sources from Boardroom</p>
              <p>Bylaws §6.11 Action of the Board · Bylaws §6.2 Limits on the Board’s Powers · Decision: Get three bids for resurfacing Courts 1–8 (May 14, 2026) · Decision: Capital reserve floor of $150,000 (Sept. 19, 2023) · December 15 board packet: bids and readiness</p>
            </div>
          </div>
        </div>
      </figure>
      <p className="text-sm text-[#7A766C]">Your assistant only reads. It can’t vote, change a record or see anything your own role can’t. You can ask the same question here in <a href="/boardroom/app/ask" className="font-semibold text-[#7A5C2E] underline">Ask the Club</a>.</p>
    </div>
  );
}

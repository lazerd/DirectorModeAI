import Link from 'next/link';
import LeadForm from '@/components/boardroom/LeadForm';

export const metadata = {
  title: 'ClubMode Boardroom: the governance hub for private club boards',
  description: 'Your club’s bylaws, decisions, votes and finances in one place, and in the AI assistant every director already uses. Built for private club boards and general managers.',
  openGraph: { title: 'ClubMode Boardroom', description: 'The institutional memory and decision system for private club boards.' },
};

const PILLARS = [
  { k: 'Ask the Club', h: 'Every answer quotes your bylaws, word for word.', p: '“Can the board approve $121,200 for courts without a member vote?” Boardroom answers from your own governing documents, decision log and approved minutes, and shows the exact sentences. If the words aren’t in your records, it says so. It never makes up a quote.' },
  { k: 'Motion preflight', h: 'Know who can decide before anyone votes.', p: 'Type the motion. Boardroom tells you whether it’s a board vote, a unanimous written consent, a member vote, or within the GM’s authority, with quorum, the votes needed and the bylaw behind each rule. Conflicting provisions are flagged, not guessed.' },
  { k: 'Voting', h: 'Votes that hold up.', p: 'Vote in the room and the secretary records it in a minute, or vote online between meetings. Roll call, written consent and true secret ballot, with quorum and thresholds computed from your bylaws. Amend a motion and the vote resets. Recusals are recorded. Directors who haven’t voted get a polite nudge, and opening the email never casts a vote.' },
  { k: 'Institutional memory', h: 'The board that remembers.', p: 'Every decision, with why it was made, what it replaced, and the minutes sentence it came from. AI drafts the minutes from the secretary’s notes and pulls decisions into the log for review. New directors get a first-week brief instead of a binder.' },
  { k: 'Treasurer’s Brief', h: 'Five findings, not fifty pages.', p: 'Import the month-end package. Boardroom maps every account to a standard club chart, computes the ratios boards actually need (operating result vs budget, days of cash, payroll creep, reinvestment) and writes the five things the board should ask about. The treasurer approves before directors see it.' },
  { k: 'Strategic plan', h: 'The plan survives the next election.', p: 'The board’s handful of objectives, each with an owner, a target date and a red, yellow or green status. When officers rotate, the new board picks up the plan where the last one left it. Meetings, vote deadlines and assignments flow into each director’s own Outlook, Google or iPhone calendar.' },
  { k: 'Capital & reserves', h: 'See the cliff before you drive off it.', p: 'A component-by-component capital plan, a 30-year reserve projection, percent funded and deferred maintenance. Model any project: what it does to reserves, and exactly what an assessment would cost each membership.' },
];

export default function Landing() {
  return (
    <div className="bg-[#F7F4EE]">
      <header className="absolute inset-x-0 top-0 z-10">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-5">
          <Link href="/boardroom" className="flex items-center gap-2.5 text-white">
            <svg width="30" height="30" viewBox="0 0 32 32" aria-hidden><rect x="1" y="1" width="30" height="30" rx="7" fill="#B08D57" /><path d="M8 22h16M10 22V13m4 9V13m4 9V13m4 9V13M7 12l9-5 9 5" stroke="#0B1B2B" strokeWidth="2" fill="none" strokeLinecap="round" strokeLinejoin="round" /></svg>
            <span className="font-br-serif text-xl font-semibold">Boardroom</span><span className="text-[10px] uppercase tracking-[0.2em] text-[#C9B48C]">by ClubMode</span>
          </Link>
          <nav className="flex items-center gap-5 text-sm text-white/80">
            <a href="#how" className="hidden hover:text-white sm:inline">How it works</a>
            <a href="#pricing" className="hidden hover:text-white sm:inline">Pricing</a>
            <Link href="/boardroom/app" className="hover:text-white">Sign in</Link>
            <Link href="/boardroom/demo" className="rounded-lg bg-[#B08D57] px-4 py-2 font-semibold text-white hover:bg-[#9A7843]">Try the demo</Link>
          </nav>
        </div>
      </header>

      <section className="relative overflow-hidden bg-[#0B1B2B] pb-24 pt-36 text-white">
        <div className="pointer-events-none absolute inset-0 opacity-[0.07]" style={{ backgroundImage: 'radial-gradient(circle at 1px 1px, #fff 1px, transparent 0)', backgroundSize: '28px 28px' }} />
        <div className="relative mx-auto max-w-6xl px-6">
          <p className="text-xs font-semibold uppercase tracking-[0.25em] text-[#C9B48C]">For private club boards &amp; general managers</p>
          <h1 className="mt-5 max-w-4xl font-br-serif text-5xl font-semibold leading-[1.05] sm:text-6xl">Your club’s rules, history and financial future. In one place, and in the AI every director already uses.</h1>
          <p className="mt-6 max-w-2xl text-lg text-white/70">Boards turn over every two or three years. The bylaws sit in a PDF nobody has read, the decisions live in old minutes, and the capital plan lives in the GM’s head. Boardroom is the club’s institutional memory and decision system, built around your bylaws.</p>
          <div className="mt-9 flex flex-wrap gap-3">
            <Link href="/boardroom/demo" className="rounded-lg bg-[#B08D57] px-6 py-3.5 font-semibold hover:bg-[#9A7843]">Walk through a live demo board</Link>
            <Link href="/boardroom/start" className="rounded-lg px-6 py-3.5 font-semibold ring-1 ring-white/30 hover:bg-white/5">Start your club’s Boardroom</Link>
          </div>
          <div className="mt-16 grid gap-4 md:grid-cols-[1.25fr_1fr]">
            <div className="rounded-2xl bg-white p-6 text-[#0B1B2B] shadow-2xl">
              <p className="text-xs font-semibold uppercase tracking-wide text-[#7A766C]">Ask the Club</p>
              <p className="mt-3 ml-auto w-fit max-w-[90%] rounded-2xl rounded-br-sm bg-[#0B1B2B] px-4 py-2.5 text-sm text-white">Can the board raise dues 6% next year on its own?</p>
              <div className="mt-3 rounded-2xl rounded-tl-sm border border-[#E4DDD0] p-4 text-sm">
                <span className="inline-flex rounded-full bg-[#E7F0EA] px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-[#2F5D45]">Backed by your records</span>
                <p className="mt-2 leading-relaxed">No. The board can raise annual dues by up to 5% in a calendar year on its own. A 6% increase needs approval of a majority of the active Proprietary Members.</p>
                <figure className="mt-3 rounded-lg bg-[#FBF9F5] px-3 py-2.5">
                  <blockquote className="font-br-serif text-[14px] italic leading-snug">“The Board shall not increase the annual dues by more than five percent (5%) in any calendar year, except by the approval of a majority of the active Proprietary Members.”</blockquote>
                  <figcaption className="mt-1 text-[11px] text-[#7A766C]">Bylaws · Membership › Fees, Dues and Assessments</figcaption>
                </figure>
              </div>
            </div>
            <div className="space-y-4">
              <div className="rounded-2xl bg-white/5 p-5 ring-1 ring-white/10">
                <p className="text-xs font-semibold uppercase tracking-wide text-[#C9B48C]">Open vote</p>
                <p className="mt-1 font-br-serif text-lg">Resurface Courts 1–8 · $121,200</p>
                <div className="mt-3 flex gap-1">{[1, 1, 1, 1, 0, 0, 0, 0, 0].map((v, i) => <span key={i} className={`h-2 flex-1 rounded-full ${v ? 'bg-[#B08D57]' : 'bg-white/15'}`} />)}</div>
                <p className="mt-2 text-xs text-white/60">4 of 9 directors have voted · decided at the Dec 15 meeting</p>
              </div>
              <div className="rounded-2xl bg-white/5 p-5 ring-1 ring-white/10">
                <p className="text-xs font-semibold uppercase tracking-wide text-[#C9B48C]">Treasurer’s Brief · finding 1 of 5</p>
                <p className="mt-1 text-sm">Reserves fall below the board’s floor in 2026, with $121,200 of maintenance already past due.</p>
                <p className="mt-2 text-xs text-white/60">Question for the board: fund it from operations, borrow, or assess?</p>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="border-b border-[#E4DDD0] bg-white">
        <div className="mx-auto grid max-w-6xl gap-8 px-6 py-12 text-center sm:grid-cols-3">
          {[['Every quote verified', 'Answers quote your documents word for word, checked by machine before you see them.'], ['Built on your bylaws', 'Quorum, thresholds, dues caps and approval routes come from your own governing documents.'], ['Votes stay votes', 'Voting happens only on the website, by the director, never through an AI or an email link.']].map(([h, p]) => (
            <div key={h}><p className="font-br-serif text-xl font-semibold">{h}</p><p className="mt-2 text-sm text-[#5C5A55]">{p}</p></div>
          ))}
        </div>
      </section>

      <section id="how" className="mx-auto max-w-6xl px-6 py-24">
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#B08D57]">What it does</p>
        <h2 className="mt-2 max-w-3xl font-br-serif text-4xl font-semibold">Six jobs every club board does, done properly.</h2>
        <div className="mt-12 grid gap-x-10 gap-y-12 md:grid-cols-2 lg:grid-cols-3">
          {PILLARS.map((x, i) => (
            <div key={x.k}>
              <p className="font-br-serif text-sm text-[#B08D57]">0{i + 1} · {x.k}</p>
              <h3 className="mt-2 font-br-serif text-2xl font-semibold leading-snug">{x.h}</h3>
              <p className="mt-3 text-[15px] leading-relaxed text-[#4A4842]">{x.p}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="bg-[#0B1B2B] text-white">
        <div className="mx-auto grid max-w-6xl items-center gap-12 px-6 py-24 lg:grid-cols-2">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#C9B48C]">Your AI, your board</p>
            <h2 className="mt-2 font-br-serif text-4xl font-semibold">Works inside Claude and ChatGPT.</h2>
            <p className="mt-4 text-white/70">Directors don’t want another app. Each one connects Boardroom to the AI assistant they already use, signs in with their own email, and asks about the club in plain English, on the train, the night before the meeting.</p>
            <ul className="mt-6 space-y-3 text-sm text-white/80">
              <li className="flex gap-3"><span className="text-[#C9B48C]">✓</span>Each director sees only what their seat allows. Finance detail goes to finance roles.</li>
              <li className="flex gap-3"><span className="text-[#C9B48C]">✓</span>Read-only. The AI can’t vote, edit minutes or email anyone.</li>
              <li className="flex gap-3"><span className="text-[#C9B48C]">✓</span>Executive session, draft minutes and individual votes are never shared with any AI.</li>
            </ul>
          </div>
          <div className="rounded-2xl bg-white/5 p-6 font-mono text-[13px] leading-relaxed ring-1 ring-white/10">
            <p className="text-white/50">You → Claude</p>
            <p className="mt-1">What does the board need to decide on the 15th, and can we afford the courts?</p>
            <p className="mt-4 text-white/50">Claude · using ClubMode Boardroom</p>
            <p className="mt-1 text-white/85">On December 15 the board approves the November minutes, decides the $121,200 court resurfacing, and discusses the 2027 dues proposal. On the courts: Reserves after commitments are $270,000, so paying cash leaves $148,800: <span className="text-[#E7B9AC]">$1,200 under your $150,000 floor</span>. Covering that by assessment would be $3.34 per membership. The bylaws say the board can’t “levy any assessment” without the approval of a majority of the members (Board of Directors › Powers), so the cleaner path is a small budget transfer…</p>
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-6 py-24">
        <div className="grid gap-12 lg:grid-cols-2">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#B08D57]">Benchmarks</p>
            <h2 className="mt-2 font-br-serif text-4xl font-semibold">How do we compare?</h2>
            <p className="mt-4 text-[#4A4842]">Boardroom compares your club with peer tax-exempt clubs of your type and size, using their public IRS Form 990 filings: payroll as a share of revenue, surplus, debt, leverage. Peer groups under 15 clubs are never shown.</p>
          </div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#B08D57]">Trust</p>
            <h2 className="mt-2 font-br-serif text-4xl font-semibold">Built for fiduciaries.</h2>
            <ul className="mt-4 space-y-2 text-[#4A4842]">
              <li>• A full audit trail of who did what, when.</li>
              <li>• Versioned bylaws: ask what the rules said on any past date.</li>
              <li>• Secret ballots store who voted apart from how, with no link between them.</li>
              <li>• Your board’s records are yours. Export anytime. Never used to train AI models.</li>
              <li>• Not a law firm or a CPA. Boardroom says when to ask counsel.</li>
            </ul>
          </div>
        </div>
      </section>

      <section id="pricing" className="border-y border-[#E4DDD0] bg-white">
        <div className="mx-auto max-w-6xl px-6 py-24 text-center">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#B08D57]">Pricing</p>
          <h2 className="mt-2 font-br-serif text-4xl font-semibold">One price for the whole board.</h2>
          <div className="mx-auto mt-10 grid max-w-3xl gap-6 sm:grid-cols-2">
            <div className="rounded-2xl border border-[#E4DDD0] p-8">
              <p className="text-sm font-semibold text-[#7A766C]">Monthly</p>
              <p className="mt-2 font-br-serif text-5xl font-semibold">$99<span className="text-lg font-normal text-[#7A766C]">/mo</span></p>
              <p className="mt-2 text-sm text-[#5C5A55]">per club · cancel anytime</p>
            </div>
            <div className="relative rounded-2xl bg-[#0B1B2B] p-8 text-white">
              <span className="absolute -top-3 left-1/2 -translate-x-1/2 rounded-full bg-[#B08D57] px-3 py-1 text-xs font-semibold">2 months free</span>
              <p className="text-sm font-semibold text-white/60">Annual</p>
              <p className="mt-2 font-br-serif text-5xl font-semibold">$1,000<span className="text-lg font-normal text-white/60">/yr</span></p>
              <p className="mt-2 text-sm text-white/60">per club · paid yearly</p>
            </div>
          </div>
          <p className="mx-auto mt-8 max-w-2xl text-sm text-[#5C5A55]">Every director, officer, the GM and committee members included. All features, the Claude and ChatGPT connector, and setup help: we load your bylaws, past minutes and first financial package with you.</p>
        </div>
      </section>

      <section id="start" className="mx-auto max-w-3xl px-6 py-24">
        <h2 className="text-center font-br-serif text-4xl font-semibold">Start your club’s Boardroom</h2>
        <p className="mt-3 text-center text-[#5C5A55]">Live in an afternoon, with what you already have. No data entry.</p>
        <ol className="mx-auto mt-8 grid max-w-3xl gap-4 text-left sm:grid-cols-3">
          {[['1', 'Upload the bylaws', 'The PDF or Word file. Boardroom finds every quorum, threshold and approval rule, with the exact words, for your secretary to confirm.'],
            ['2', 'Add the board', 'Names and emails. Each director gets an invitation, signs in with a code (no password) and connects Claude or ChatGPT in two minutes.'],
            ['3', 'Drop in last month’s statements', 'The Excel or PDF package your controller already sends. The treasurer’s brief writes itself.']].map(([n, h, p]) => (
            <li key={n} className="rounded-xl border border-[#E4DDD0] bg-white p-5"><p className="font-br-serif text-2xl font-semibold text-[#B08D57]">{n}</p><p className="mt-1 font-semibold">{h}</p><p className="mt-1 text-sm text-[#5C5A55]">{p}</p></li>
          ))}
        </ol>
        <div className="mt-8 text-center"><Link href="/boardroom/start" className="inline-block rounded-lg bg-[#0B1B2B] px-8 py-4 text-lg font-semibold text-white hover:bg-[#1A2F45]">Start your club’s Boardroom</Link></div>
        <p className="mt-12 text-center font-br-serif text-2xl font-semibold">Rather talk first?</p>
        <p className="mt-2 text-center text-[#5C5A55]">Tell us about your club and we’ll set it up with you.</p>
        <div className="mt-6 rounded-2xl border border-[#E4DDD0] bg-white p-6 sm:p-8"><LeadForm /></div>
      </section>

      <footer className="border-t border-[#E4DDD0] py-10 text-center text-xs text-[#7A766C]">
        <p>ClubMode Boardroom · <Link href="/" className="underline">clubmode.ai</Link> · <Link href="/privacy" className="underline">Privacy</Link> · <Link href="/terms" className="underline">Terms</Link></p>
        <p className="mt-2">Boardroom provides governance tools and information, not legal, tax or accounting advice.</p>
      </footer>
    </div>
  );
}

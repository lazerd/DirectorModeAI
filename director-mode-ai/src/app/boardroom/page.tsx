import Link from 'next/link';
import LeadForm from '@/components/boardroom/LeadForm';

export const metadata = {
  title: 'ClubMode Boardroom: software for private club boards',
  description: 'Your club board’s bylaws, votes, decisions and finances in one place. Directors and the GM ask questions and see the records behind every answer. $99 a month or $1,000 a year for the whole club.',
  openGraph: { title: 'ClubMode Boardroom', description: 'Software for private club boards. Know the rules, vote properly, see money trouble coming.' },
};

const PROBLEMS = [
  { pain: 'Find the rule in the bylaws.', fix: 'Ask in plain English. The answer quotes the exact sentence from your bylaws, so anyone can check it.' },
  { pain: 'Understand what the board decided and why.', fix: 'Every motion, vote and reason is kept, so a new director can see what the last board did without asking the GM.' },
  { pain: 'Keep financial context and reserve concerns in view.', fix: 'Boardroom reads your monthly financials and reserve plan and warns the board before reserves run short, not after.' },
];

function Logo() {
  return (
    <svg width="30" height="30" viewBox="0 0 32 32" aria-hidden><rect x="1" y="1" width="30" height="30" rx="7" fill="#B08D57" /><path d="M8 22h16M10 22V13m4 9V13m4 9V13m4 9V13M7 12l9-5 9 5" stroke="#0B1B2B" strokeWidth="2" fill="none" strokeLinecap="round" strokeLinejoin="round" /></svg>
  );
}

export default function Landing() {
  return (
    <div className="bg-[#F7F4EE] text-[#0B1B2B]">
      <section className="bg-[#0B1B2B] text-white">
        <header className="mx-auto flex max-w-6xl items-center justify-between px-6 py-5">
          <Link href="/boardroom" className="flex items-center gap-2.5">
            <Logo />
            <span className="font-br-serif text-xl font-semibold">Boardroom</span><span className="text-sm text-[#C9B48C]">by ClubMode</span>
          </Link>
          <nav className="flex items-center gap-5 text-sm text-white/80">
            <a href="#pricing" className="hidden hover:text-white sm:inline">Pricing</a>
            <Link href="/boardroom/app" className="hover:text-white">Sign in</Link>
          </nav>
        </header>

        <div className="mx-auto grid max-w-6xl items-center gap-8 px-6 pb-16 pt-6 sm:gap-12 sm:pb-24 sm:pt-14 lg:grid-cols-[1.1fr_1fr]">
          <div>
            <p className="text-[11px] font-semibold uppercase leading-relaxed tracking-[0.08em] text-[#D8BE8C] sm:text-xs sm:tracking-[0.14em]">Private club governance, in the AI tools your board already uses</p>
            <h1 className="mt-3 font-br-serif text-[2.4rem] font-semibold leading-[1.08] [text-wrap:balance] sm:text-6xl">Ask ChatGPT or Claude about your club.</h1>
            <p className="mt-4 max-w-xl text-lg leading-relaxed text-white/80 sm:mt-6 sm:text-xl">Boardroom connects each director’s assistant to the bylaws, minutes and financials the club has authorized, so answers come with the source behind them.</p>
            <div className="mt-6 flex flex-col items-start gap-y-3 sm:mt-9">
              <Link href="/boardroom/demo" className="inline-block whitespace-nowrap rounded-lg bg-[#B08D57] px-5 py-3.5 text-base font-semibold hover:bg-[#9A7843] sm:px-6 sm:text-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white">Explore a sample club’s Boardroom</Link>
              <span className="text-sm text-white/60">No signup. See a made-up club’s bylaws, votes and finances, and ask it questions.<br />$99 a month or $1,000 a year for your club, including the GM, the controller and every director.</span>
            </div>
          </div>

          <figure className="text-[#0B1B2B]">
            <div className="overflow-hidden rounded-2xl bg-white shadow-2xl">
              <div className="flex items-center justify-between gap-3 border-b border-[#EDE7DC] px-4 py-2.5 text-[12px] sm:text-[13px]">
                <span className="whitespace-nowrap font-semibold">Director’s assistant</span>
                <span className="flex items-center gap-1.5 whitespace-nowrap text-[#2F5D45]"><span aria-hidden className="h-2 w-2 rounded-full bg-[#2F5D45]" />Connected to Boardroom</span>
              </div>
              <div className="space-y-3 p-4 sm:p-5">
                <p className="ml-auto w-fit max-w-[88%] rounded-2xl rounded-br-sm bg-[#0B1B2B] px-4 py-2.5 text-[15px] text-white">Can the board raise dues 6% without a member vote?</p>
                <div className="max-w-[94%] text-[15px] leading-relaxed">
                  <p><strong>No.</strong> Section 3.3 of the club’s bylaws lets the board raise Regular dues by up to 5% a year. A 6% increase needs a majority of the votes cast by the Regular Members.</p>
                  <details className="mt-3 rounded-lg border border-[#E4DDD0] bg-[#FBF9F5] px-3 py-2.5">
                    <summary className="cursor-pointer text-[13px] font-semibold text-[#7A5C2E]">From Boardroom: Bylaws, Section 3.3 (sample club)</summary>
                    <blockquote className="mt-2 font-br-serif text-[14px] italic leading-snug">“The Board may increase the annual dues for Regular Memberships by not more than five percent (5%) in any fiscal year. Any larger increase requires the approval of a majority of the votes cast by the Regular Members, at a meeting of members or by written ballot.”</blockquote>
                  </details>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 border-t border-[#EDE7DC] bg-[#FBF9F5] px-4 py-2.5 text-[12px] text-[#55534E]">
                <span>Sources:</span>
                {['Bylaws', 'Minutes', 'Financials'].map((x) => <span key={x} className="rounded-full border border-[#D9D1C2] bg-white px-2.5 py-0.5 font-semibold text-[#0B1B2B]">{x}</span>)}
              </div>
            </div>
            <figcaption className="mt-3 text-[13px] leading-relaxed text-white/60">Works when your club turns the connection on and a director’s ChatGPT or Claude plan supports custom connectors. Everything also works inside Boardroom.</figcaption>
          </figure>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-6 py-16 sm:py-24">
        <h2 className="max-w-2xl font-br-serif text-3xl font-semibold leading-tight sm:text-4xl">When board seats change, the club’s history shouldn’t depend on who remembers it.</h2>
        <div className="mt-12 divide-y divide-[#E4DDD0] border-y border-[#E4DDD0]">
          {PROBLEMS.map((p) => (
            <div key={p.pain} className="grid gap-3 py-8 md:grid-cols-2 md:gap-12">
              <p className="font-br-serif text-2xl font-semibold leading-snug">{p.pain}</p>
              <p className="text-lg leading-relaxed text-[#4A4842]">{p.fix}</p>
            </div>
          ))}
        </div>
      </section>

      <section id="security" className="border-t border-[#E4DDD0]">
        <div className="mx-auto max-w-6xl px-6 py-14 sm:py-20">
          <h2 className="max-w-2xl font-br-serif text-3xl font-semibold leading-tight sm:text-4xl">Your club controls who sees what.</h2>
          <div className="mt-6 max-w-3xl space-y-4 text-lg leading-relaxed text-[#4A4842]">
            <p>Invite your directors and GM by email. Each person sees what their role allows.</p>
            <p>A director’s access tied to a term ends automatically on the end date your club records.</p>
            <p>Executive-session records, draft minutes and individual votes are filtered out before Ask the Club or a connected assistant looks anything up. Board packets show an executive-session item only as a neutral heading.</p>
            <p>AI can read records your club allows. It can never vote. Your club chooses whether AI is used at all, and can export its complete record at any time.</p>
          </div>
          <p className="mt-6"><Link href="/boardroom/security" className="text-lg font-semibold text-[#7A5C2E] underline-offset-2 hover:underline">See how we protect your club’s information →</Link></p>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-6 py-14 sm:py-20">
        <h2 className="max-w-2xl font-br-serif text-2xl font-semibold leading-tight sm:text-3xl">Use the AI your directors already have</h2>
        <p className="mt-4 max-w-2xl text-lg leading-relaxed text-[#4A4842]">If your club allows it and a director’s ChatGPT or Claude plan supports custom connectors, they can ask about the club from there, limited to the kinds of records the club switches on.</p>
      </section>

      <section id="pricing" className="border-y border-[#E4DDD0] bg-white">
        <div className="mx-auto max-w-6xl px-6 py-14 text-center sm:py-20">
          <h2 className="font-br-serif text-3xl font-semibold sm:text-4xl">One price for the whole club</h2>
          <p className="mt-6 font-br-serif text-6xl font-semibold">$99<span className="text-xl font-normal text-[#7A766C]"> a month</span></p>
          <p className="mt-3 text-[#5C5A55]">or $1,000 a year (save $188), for the whole club: the GM, the controller, every director and committees. Cancel anytime.</p>
          <p className="mt-2 text-sm text-[#7A766C]">On the annual plan, that’s about 23 cents per membership per month for a 360-membership club.</p>
        </div>
      </section>

      <section id="start" className="mx-auto max-w-3xl px-6 py-16 text-center sm:py-24">
        <h2 className="font-br-serif text-3xl font-semibold sm:text-4xl">Set up in an afternoon</h2>
        <p className="mt-4 text-lg text-[#4A4842]">Upload your bylaws, past minutes and financial statements yourself, one document at a time, then add your directors’ emails.</p>
        <p className="mt-3 text-lg text-[#4A4842]">Only the people your club invites can see your documents. Other clubs never can.</p>
        <p className="mt-3"><Link href="/boardroom/security" className="text-base font-semibold text-[#7A5C2E] underline underline-offset-4">How we protect your club’s information</Link></p>
        <div className="mt-8 flex flex-wrap justify-center gap-3">
          <Link href="/boardroom/start" className="rounded-lg bg-[#0B1B2B] px-8 py-4 text-lg font-semibold text-white hover:bg-[#1A2F45]">Start your club’s Boardroom</Link>
          <Link href="/boardroom/demo" className="rounded-lg px-8 py-4 text-lg font-semibold ring-1 ring-[#0B1B2B]/25 hover:bg-white">Explore the sample club first</Link>
        </div>
        <p className="mt-16 font-br-serif text-2xl font-semibold">Rather talk first?</p>
        <p className="mt-2 text-[#5C5A55]">Tell us about your club and we’ll set it up with you.</p>
        <div className="mt-6 rounded-2xl border border-[#E4DDD0] bg-white p-6 text-left sm:p-8"><LeadForm /></div>
      </section>

      <footer className="border-t border-[#E4DDD0] py-10 text-center text-xs text-[#7A766C]">
        <p>ClubMode Boardroom · <Link href="/" className="underline">clubmode.ai</Link> · <Link href="/boardroom/privacy" className="underline">Privacy</Link> · <Link href="/boardroom/security" className="underline">Security</Link> · <Link href="/boardroom/terms" className="underline">Terms</Link> · <Link href="/boardroom/support" className="underline">Support</Link></p>
        <p className="mt-2">Boardroom provides governance tools and information, not legal, tax or accounting advice.</p>
      </footer>
    </div>
  );
}

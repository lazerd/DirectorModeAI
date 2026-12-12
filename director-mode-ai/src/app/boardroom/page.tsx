import Link from 'next/link';
import LeadForm from '@/components/boardroom/LeadForm';

export const metadata = {
  title: 'ClubMode Boardroom: software for private club boards',
  description: 'Your club board’s bylaws, votes, decisions and finances in one place. Directors and the GM ask questions and see the records behind every answer. $99 a month for the whole board.',
  openGraph: { title: 'ClubMode Boardroom', description: 'Software for private club boards. Know the rules, vote properly, see money trouble coming.' },
};

const PROBLEMS = [
  {
    pain: 'Every two years, a new board that doesn’t know the rules.',
    fix: 'Any director or your GM asks a question in plain English. The answer quotes the exact sentence from your bylaws or minutes, so anyone can check it.',
  },
  {
    pain: 'Big decisions made by reply-all email.',
    fix: 'Real votes with quorum and vote counts from your bylaws, and a permanent record of what was decided and why.',
  },
  {
    pain: 'Money surprises nobody saw coming.',
    fix: 'It reads your monthly financials and warns the board before reserves run short, not after.',
  },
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

        <div className="mx-auto grid max-w-6xl items-center gap-12 px-6 pb-24 pt-14 lg:grid-cols-[1.1fr_1fr]">
          <div>
            <p className="text-sm font-semibold text-[#D8BE8C]">Governance software for private clubs</p>
            <h1 className="mt-3 font-br-serif text-5xl font-semibold leading-[1.05] sm:text-6xl">Boards change. Your club remembers.</h1>
            <p className="mt-6 max-w-xl text-xl leading-relaxed text-white/80">Give every director and your general manager instant access to your club’s bylaws, past decisions and financial history. Ask right inside Boardroom, or from your own ChatGPT or Claude if your club allows it and your plan supports custom connectors. Every answer shows the records behind it.</p>
            <div className="mt-9 flex flex-wrap gap-3">
              <Link href="/boardroom/demo" className="rounded-lg bg-[#B08D57] px-6 py-3.5 text-lg font-semibold hover:bg-[#9A7843] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white">Try the demo board</Link>
              <Link href="/boardroom/start" className="rounded-lg px-6 py-3.5 text-lg font-semibold ring-1 ring-white/30 hover:bg-white/5">Get started</Link>
            </div>
            <p className="mt-5 text-sm text-white/60">$99 a month for your entire board. No signup needed to explore.</p>
          </div>

          <div className="rounded-2xl bg-white p-6 text-[#0B1B2B] shadow-2xl">
            <p className="text-sm text-[#7A766C]">A director asks</p>
            <p className="mt-2 ml-auto w-fit max-w-[90%] rounded-2xl rounded-br-sm bg-[#0B1B2B] px-4 py-2.5 text-[15px] text-white">Can the board raise dues 6% next year on its own?</p>
            <p className="mt-4 text-sm text-[#7A766C]">Boardroom answers</p>
            <div className="mt-2 rounded-2xl rounded-tl-sm border border-[#E4DDD0] p-4 text-[15px]">
              <p className="leading-relaxed"><strong>No.</strong> The board can raise dues by up to 5% a year on its own. A 6% increase needs the approval of “a majority of the votes cast by the Regular Members,” at a meeting of members or by written ballot.</p>
              <figure className="mt-3 rounded-lg bg-[#FBF9F5] px-3 py-2.5">
                <blockquote className="font-br-serif text-[14px] italic leading-snug">“The Board may increase the annual dues for Regular Memberships by not more than five percent (5%) in any fiscal year. Any larger increase requires the approval of a majority of the votes cast by the Regular Members, at a meeting of members or by written ballot.”</blockquote>
                <figcaption className="mt-1 text-xs text-[#7A766C]">Quoted word for word from the bylaws (sample club, Section 3.3)</figcaption>
              </figure>
            </div>
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-6 py-24">
        <h2 className="max-w-2xl font-br-serif text-4xl font-semibold leading-tight">Why clubs need it</h2>
        <div className="mt-12 divide-y divide-[#E4DDD0] border-y border-[#E4DDD0]">
          {PROBLEMS.map((p) => (
            <div key={p.pain} className="grid gap-3 py-8 md:grid-cols-2 md:gap-12">
              <p className="font-br-serif text-2xl font-semibold leading-snug">{p.pain}</p>
              <p className="text-lg leading-relaxed text-[#4A4842]">{p.fix}</p>
            </div>
          ))}
        </div>
        <p className="mt-10 max-w-2xl text-lg text-[#4A4842]">If your club allows it and a director’s ChatGPT or Claude plan supports custom connectors, directors can also ask about the club from the AI they already use, limited to the kinds of records the club switches on. The AI can read, but it can never vote.</p>
      </section>

      <section id="security" className="border-t border-[#E4DDD0]">
        <div className="mx-auto max-w-6xl px-6 py-20">
          <h2 className="max-w-2xl font-br-serif text-4xl font-semibold leading-tight">Your club controls who sees what.</h2>
          <div className="mt-6 max-w-3xl space-y-4 text-lg leading-relaxed text-[#4A4842]">
            <p>Invite your directors and GM by email. Each person sees what their role allows, and a director’s access expires automatically when their term ends.</p>
            <p>Records marked executive session, draft minutes and individual votes are filtered out before Ask the Club or a director’s connected assistant looks anything up, and board packets show an executive-session item only as a neutral heading. Your club chooses whether AI is used at all, and can export its complete record at any time.</p>
          </div>
          <p className="mt-6"><Link href="/boardroom/security" className="text-lg font-semibold text-[#7A5C2E] underline-offset-2 hover:underline">See how we protect your club’s information →</Link></p>
        </div>
      </section>

      <section id="pricing" className="border-y border-[#E4DDD0] bg-white">
        <div className="mx-auto max-w-6xl px-6 py-20 text-center">
          <h2 className="font-br-serif text-4xl font-semibold">One price for the whole board</h2>
          <p className="mt-6 font-br-serif text-6xl font-semibold">$99<span className="text-xl font-normal text-[#7A766C]"> a month</span></p>
          <p className="mt-3 text-[#5C5A55]">or $1,000 a year (save $188). Every director, the GM and committees included. Cancel anytime.</p>
          <p className="mt-2 text-sm text-[#7A766C]">On the annual plan, that’s about 23 cents per membership per month for a 360-membership club.</p>
        </div>
      </section>

      <section id="start" className="mx-auto max-w-3xl px-6 py-24 text-center">
        <h2 className="font-br-serif text-4xl font-semibold">Set up in an afternoon</h2>
        <p className="mt-4 text-lg text-[#4A4842]">Upload your bylaws, add your directors’ emails, and you’re running. We’ll help you load past minutes and financials.</p>
        <div className="mt-8 flex flex-wrap justify-center gap-3">
          <Link href="/boardroom/start" className="rounded-lg bg-[#0B1B2B] px-8 py-4 text-lg font-semibold text-white hover:bg-[#1A2F45]">Start your club’s Boardroom</Link>
          <Link href="/boardroom/demo" className="rounded-lg px-8 py-4 text-lg font-semibold ring-1 ring-[#0B1B2B]/25 hover:bg-white">Try the demo first</Link>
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

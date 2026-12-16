import Link from 'next/link';
import { redirect } from 'next/navigation';
import { currentUser } from '@/lib/boardroom/access';
import StartForm from '@/components/boardroom/StartForm';
import { isDemoPrincipal } from '@/lib/boardroom/demo/principal';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Start your club’s Boardroom | ClubMode', robots: { index: false } };

export default async function Start() {
  const user = await currentUser();
  if (!user) redirect('/login?next=/boardroom/start');
  if (await isDemoPrincipal(user)) return <LeaveDemo />;
  return (
    <main className="min-h-screen bg-[#FBF9F5] px-6 py-16 text-[#1d1b18]">
      <div className="mx-auto max-w-xl">
        <Link href="/boardroom" className="text-sm font-semibold text-[#B08D57]">ClubMode Boardroom</Link>
        <h1 className="mt-3 font-br-serif text-4xl font-semibold">Start your club’s Boardroom</h1>
        <p className="mt-3 text-[#5C5A55]">One minute. You’ll be the first person on the board and can add everyone else next. Free while you set up; nobody is charged until your board decides to keep it.</p>
        <p className="mt-2 text-[#5C5A55]">Boardroom’s AI starts switched off. Nothing about your club is sent to an AI until the president, secretary or GM turns it on.</p>
        <div className="mt-8 rounded-2xl border border-[#E4DDD0] bg-white p-6 sm:p-8"><StartForm email={user.email} /></div>
        <p className="mt-6 text-center text-sm text-[#7A766C]">Just looking? <Link href="/boardroom/demo" className="font-semibold text-[#7A5C2E] underline">Try the demo board</Link> instead.</p>
      </div>
    </main>
  );
}

/**
 * A visitor still signed in to the sample club (the shared demo login) must never register a real
 * club under it. Send them on with their own email instead.
 */
function LeaveDemo() {
  const btn = 'w-full rounded-lg py-3 font-semibold';
  return (
    <main className="min-h-screen bg-[#FBF9F5] px-6 py-16 text-[#1d1b18]">
      <div className="mx-auto max-w-xl">
        <Link href="/boardroom" className="text-sm font-semibold text-[#B08D57]">ClubMode Boardroom</Link>
        <h1 className="mt-3 font-br-serif text-4xl font-semibold">Ready to create your own Boardroom?</h1>
        <p className="mt-3 text-[#5C5A55]">You’re exploring Oak Valley, our sample club. Enter your own email to create your club’s private workspace.</p>
        <div className="mt-8 grid gap-3 rounded-2xl border border-[#E4DDD0] bg-white p-6 sm:p-8">
          <form action="/api/boardroom/leave-demo" method="post">
            <input type="hidden" name="to" value="register" />
            <button className={`${btn} bg-[#0B1B2B] text-white hover:bg-[#1A2F45]`}>Continue with my own email</button>
          </form>
          <form action="/api/boardroom/leave-demo" method="post">
            <input type="hidden" name="to" value="login" />
            <button className={`${btn} text-[#0B1B2B] ring-1 ring-[#0B1B2B]/25 hover:bg-[#FBF9F5]`}>I already have a ClubMode account</button>
          </form>
          <p className="text-xs text-[#7A766C]">This leaves the sample club. Nothing from it carries over to your club.</p>
        </div>
        <p className="mt-6 text-center text-sm text-[#7A766C]">Not ready yet? <Link href="/boardroom/app" className="font-semibold text-[#7A5C2E] underline">Keep exploring the sample club</Link></p>
      </div>
    </main>
  );
}

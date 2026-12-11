import Link from 'next/link';
import { redirect } from 'next/navigation';
import { currentUser } from '@/lib/boardroom/access';
import StartForm from '@/components/boardroom/StartForm';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Start your club’s Boardroom | ClubMode', robots: { index: false } };

export default async function Start() {
  const user = await currentUser();
  if (!user) redirect('/login?next=/boardroom/start');
  return (
    <main className="min-h-screen bg-[#FBF9F5] px-6 py-16 text-[#1d1b18]">
      <div className="mx-auto max-w-xl">
        <Link href="/boardroom" className="text-xs font-semibold uppercase tracking-[0.2em] text-[#B08D57]">ClubMode Boardroom</Link>
        <h1 className="mt-3 font-br-serif text-4xl font-semibold">Start your club’s Boardroom</h1>
        <p className="mt-3 text-[#5C5A55]">One minute. You’ll be the first person on the board and can add everyone else next. Free while you set up; nobody is charged until your board decides to keep it.</p>
        <div className="mt-8 rounded-2xl border border-[#E4DDD0] bg-white p-6 sm:p-8"><StartForm email={user.email} /></div>
        <p className="mt-6 text-center text-sm text-[#7A766C]">Just looking? <Link href="/boardroom/demo" className="font-semibold text-[#7A5C2E] underline">Try the demo board</Link> instead.</p>
      </div>
    </main>
  );
}

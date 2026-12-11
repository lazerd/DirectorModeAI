import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getSession, ROLE_LABEL } from '@/lib/boardroom/access';
import { setupSteps } from '@/lib/boardroom/onboarding';

export const dynamic = 'force-dynamic';

/** Where the invitation email lands: who you are on this board, then two choices. */
export default async function Welcome() {
  const s = await getSession();
  if (!s) return null;
  if (s.org.is_demo) redirect('/boardroom/app');
  const steps = await setupSteps(s);
  const connected = steps.find((x) => x.key === 'connect')?.done;
  const managerLeft = s.can.manage ? steps.filter((x) => x.who === 'manager' && !x.done).length : 0;
  const roles = s.roles.filter((r) => r.role !== 'admin').map((r) => ROLE_LABEL[r.role] ?? r.role).join(' and ') || 'board member';
  return (
    <div className="mx-auto max-w-3xl space-y-8 py-6">
      <div>
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[#B08D57]">{s.org.name}</p>
        <h1 className="mt-2 font-br-serif text-4xl font-semibold">Welcome, {s.person.name.split(' ')[0]}.</h1>
        <p className="mt-3 text-lg text-[#5C5A55]">You’re on the board as <b>{roles}</b>. This is where {s.org.name} keeps its bylaws, minutes, decisions, financials and votes.</p>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Link href="/boardroom/app/connect" className="group rounded-2xl border border-[#E4DDD0] bg-white p-6 hover:border-[#B08D57]">
          <p className="text-xs font-semibold uppercase tracking-[0.15em] text-[#B08D57]">{connected ? 'Connected ✓' : 'About 2 minutes'}</p>
          <p className="mt-2 font-br-serif text-2xl font-semibold">Connect Claude or ChatGPT</p>
          <p className="mt-2 text-sm text-[#5C5A55]">Ask the assistant you already use about the bylaws, the agenda or the financials. It reads; it never votes.</p>
          <p className="mt-4 text-sm font-semibold text-[#7A5C2E] group-hover:underline">{connected ? 'See how it works →' : 'Connect it →'}</p>
        </Link>
        <Link href={managerLeft ? '/boardroom/app/setup' : '/boardroom/app'} className="group rounded-2xl border border-[#E4DDD0] bg-white p-6 hover:border-[#B08D57]">
          <p className="text-xs font-semibold uppercase tracking-[0.15em] text-[#B08D57]">{managerLeft ? `${managerLeft} setup step${managerLeft === 1 ? '' : 's'} left` : 'Your board'}</p>
          <p className="mt-2 font-br-serif text-2xl font-semibold">{managerLeft ? 'Finish setting up' : 'Go to the board'}</p>
          <p className="mt-2 text-sm text-[#5C5A55]">{managerLeft ? 'Bylaws, the board, a financial package and the next meeting.' : 'Votes waiting on you, the next meeting and the latest decisions.'}</p>
          <p className="mt-4 text-sm font-semibold text-[#7A5C2E] group-hover:underline">Open →</p>
        </Link>
      </div>
      <p className="text-sm text-[#7A766C]">Next time, just go to <b>clubmode.ai/boardroom</b> and sign in with this email. No password.</p>
    </div>
  );
}

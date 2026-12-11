import Link from 'next/link';
import { getSession } from '@/lib/boardroom/access';
import { setupSteps } from '@/lib/boardroom/onboarding';
import { PageHead } from '@/components/boardroom/kit';

export const dynamic = 'force-dynamic';

/** The new board's checklist: what's done, what's next, one button each. */
export default async function Setup() {
  const s = await getSession();
  if (!s) return null;
  const all = await setupSteps(s);
  const steps = all.filter((x) => x.who === 'everyone' || s.can.manage);
  const done = steps.filter((x) => x.done).length;
  const next = steps.find((x) => !x.done);
  return (
    <div className="space-y-6">
      <PageHead eyebrow={s.org.name} title={done === steps.length ? 'Your Boardroom is set up' : 'Set up your Boardroom'} />
      <p className="max-w-3xl text-[#5C5A55]">
        {done === steps.length ? 'Everything’s in place. Add the next meeting’s agenda and the board can take it from here.' : <>{done} of {steps.length} done. Do them in order; each one takes a few minutes. You can leave and come back: this page remembers.</>}
      </p>
      <ol className="space-y-3">
        {steps.map((x, i) => (
          <li key={x.key} className={`flex flex-wrap items-center justify-between gap-4 rounded-xl border p-5 ${x === next ? 'border-[#B08D57] bg-white shadow-sm' : 'border-[#E4DDD0] bg-white/60'}`}>
            <div className="flex min-w-0 gap-4">
              <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-full text-sm font-semibold ${x.done ? 'bg-[#2F5D45] text-white' : 'bg-[#F3EFE7] text-[#5C5A55]'}`}>{x.done ? '✓' : i + 1}</span>
              <div className="min-w-0">
                <p className={`font-semibold ${x.done ? 'text-[#5C5A55]' : ''}`}>{x.title}</p>
                <p className="mt-0.5 text-sm text-[#5C5A55]">{x.detail}</p>
              </div>
            </div>
            <Link href={x.href} className={`rounded-lg px-4 py-2 text-sm font-semibold ${x.done ? 'text-[#7A5C2E] hover:underline' : x === next ? 'bg-[#0B1B2B] text-white' : 'ring-1 ring-[#D9D1C2]'}`}>{x.done ? 'Open' : x.cta}</Link>
          </li>
        ))}
      </ol>
    </div>
  );
}

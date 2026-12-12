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
  // Optional steps (connecting your own AI) never count as unfinished: the count and "in order" cover required steps only.
  const required = steps.filter((x) => !x.optional);
  const optional = steps.filter((x) => x.optional);
  const done = required.filter((x) => x.done).length;
  const ready = done === required.length;
  const next = required.find((x) => !x.done);
  const offerConnect = optional.some((x) => !x.done);
  const ordered = [...required, ...optional];
  return (
    <div className="space-y-6">
      <PageHead eyebrow={s.org.name} title={!ready ? 'Set up your Boardroom' : required.length ? 'Your Boardroom is set up' : 'You’re ready to go'} />
      <p className="max-w-3xl text-[#5C5A55]">
        {!ready ? <>{done} of {required.length} done. Do them in order; each one takes a few minutes. You can leave and come back: this page remembers.</>
          : <>{required.length ? 'Everything’s in place. Add the next meeting’s agenda and the board can take it from here. ' : ''}{offerConnect ? 'Want to use Boardroom inside your own ChatGPT or Claude? Connect below.' : required.length ? '' : 'There’s nothing for you to set up.'}</>}
      </p>
      <ol className="space-y-3">
        {ordered.map((x, i) => (
          <li key={x.key} className={`flex flex-wrap items-center justify-between gap-4 rounded-xl border p-5 ${x === next ? 'border-[#B08D57] bg-white shadow-sm' : 'border-[#E4DDD0] bg-white/60'}`}>
            <div className="flex min-w-0 gap-4">
              <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-full text-sm font-semibold ${x.done ? 'bg-[#2F5D45] text-white' : 'bg-[#F3EFE7] text-[#5C5A55]'}`}>{x.done ? '✓' : x.optional ? '+' : i + 1}</span>
              <div className="min-w-0">
                <p className={`font-semibold ${x.done ? 'text-[#5C5A55]' : ''}`}>{x.title}{x.optional && <span className="ml-2 rounded-full bg-[#F3EFE7] px-2 py-0.5 text-xs font-semibold text-[#7A766C]">Optional</span>}</p>
                <p className="mt-0.5 text-sm text-[#5C5A55]">{x.detail}</p>
              </div>
            </div>
            <Link href={x.href} className={`rounded-lg px-4 py-2 text-sm font-semibold ${x.done ? 'text-[#7A5C2E] hover:underline' : x === next || (ready && x.optional) ? 'bg-[#0B1B2B] text-white' : 'ring-1 ring-[#D9D1C2]'}`}>{x.done ? 'Open' : x.cta}</Link>
          </li>
        ))}
      </ol>
      {s.can.manage && (
        <section aria-labelledby="export-h" className="rounded-xl border border-[#E4DDD0] bg-white p-5">
          <h2 id="export-h" className="font-br-serif text-xl font-semibold">The club’s records</h2>
          <p className="mt-1 max-w-3xl text-sm text-[#5C5A55]">The records belong to {s.org.name}, not to ClubMode. Download everything at any time: bylaws and every version, rules, decisions and what replaced them, minutes, motions with every version and result, attendance, assignments, financials, reserves, people and terms, and the audit trail.{s.can.restricted ? '' : ' Executive-session records are left out because your role can’t see them.'}</p>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <a href="/api/boardroom/export" className="rounded-lg bg-[#0B1B2B] px-4 py-2 text-sm font-semibold text-white hover:bg-[#1A2F45]">Export everything</a>
            <span className="text-sm text-[#7A766C]">One file (JSON) with a guide to what each part holds.</span>
          </div>
          <p className="mt-4 text-sm text-[#5C5A55]">Or one table at a time, for a spreadsheet:{' '}
            {[['decisions', 'Decisions'], ['minutes', 'Minutes'], ['motions', 'Motions'], ['votes', 'Votes'], ['attendance', 'Attendance'], ['action_items', 'Assignments'], ['roles', 'Terms of office'], ['fin_lines', 'Financial lines']].map(([k, l], i) => (
              <span key={k}>{i ? ', ' : ''}<a href={`/api/boardroom/export?format=csv&table=${k}`} className="font-semibold text-[#7A5C2E] underline">{l}</a></span>
            ))}
            .
          </p>
        </section>
      )}
    </div>
  );
}

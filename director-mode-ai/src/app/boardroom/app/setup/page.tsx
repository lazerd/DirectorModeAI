import Link from 'next/link';
import { getSession } from '@/lib/boardroom/access';
import { setupSteps } from '@/lib/boardroom/onboarding';
import { setupProgress } from '@/lib/boardroom/setupProgress';
import { Badge, btnCls, linkCls, PageHead } from '@/components/boardroom/kit';

export const dynamic = 'force-dynamic';

/** The new board's checklist: what's done, what's next, one button each. */
export default async function Setup() {
  const s = await getSession();
  if (!s) return null;
  const all = await setupSteps(s);
  const steps = all.filter((x) => x.who === 'everyone' || s.can.manage);
  // Optional steps (connecting your own AI) never count as unfinished, and a step that can't apply (the
  // sample's invitations to fictional people) isn't counted either: the count and "in order" cover the rest.
  const { counted: required, done, ready, next } = setupProgress(steps);
  const optional = steps.filter((x) => x.optional);
  const na = steps.filter((x) => x.notApplicable && !x.optional);
  const offerConnect = optional.some((x) => !x.done);
  const ordered = [...required, ...na, ...optional];
  return (
    <div className="space-y-6">
      <PageHead title={!ready ? 'Set up your Boardroom' : required.length ? 'Your Boardroom is set up' : 'You’re ready to go'} />
      <p className="max-w-3xl text-base text-[#55534E]">
        {!ready ? <>{done} of {required.length} done. Do them in order; each one takes a few minutes. You can leave and come back: this page remembers.</>
          : <>{required.length ? 'Everything’s in place. Add the next meeting’s agenda and the board can take it from here. ' : ''}{offerConnect ? 'Want to use Boardroom inside your own ChatGPT or Claude? Connect below.' : required.length ? '' : 'There’s nothing for you to set up.'}</>}
      </p>
      <ol className="space-y-3">
        {ordered.map((x, i) => (
          <li key={x.key} className={`flex flex-wrap items-center justify-between gap-4 rounded-xl border p-4 sm:p-6 ${x === next ? 'border-[#B08D57] bg-white shadow-sm' : 'border-[#E4DDD0] bg-white/60'}`}>
            <div className="flex min-w-0 gap-4">
              <span aria-hidden className={`grid h-8 w-8 shrink-0 place-items-center rounded-full text-sm font-semibold tabular-nums ${x.done ? 'bg-[#2F5D45] text-white' : 'bg-[#F3EFE7] text-[#55534E]'}`}>{x.done ? '✓' : x.notApplicable ? '–' : x.optional ? '+' : i + 1}</span>
              <div className="min-w-0">
                <p className={`flex flex-wrap items-center gap-2 text-base font-semibold ${x.done ? 'text-[#55534E]' : ''}`}>{x.title}{x.done ? <Badge status="completed" /> : x.notApplicable ? <Badge tone="gray">Not applicable</Badge> : x.optional ? <Badge tone="gray">Optional</Badge> : null}</p>
                <p className="mt-0.5 text-sm text-[#55534E]">{x.detail}</p>
              </div>
            </div>
            <Link href={x.href} className={btnCls(x.done || x.notApplicable ? 'link' : x === next || (ready && x.optional) ? 'primary' : 'secondary')}>{x.done ? 'Open' : x.cta}</Link>
          </li>
        ))}
      </ol>
      {s.can.manage && (
        <section aria-labelledby="export-h" className="rounded-xl border border-[#E4DDD0] bg-white p-4 sm:p-6">
          <h2 id="export-h" className="font-br-serif text-xl font-semibold">The club’s records</h2>
          <p className="mt-2 max-w-3xl text-[15px] text-[#55534E]">The records belong to {s.org.name}, not to ClubMode. Download everything at any time: bylaws and every version, rules, decisions and what replaced them, minutes, motions with every version and result, attendance, assignments, financials, reserves, people and terms, and the audit trail.{s.can.restricted ? '' : ' Executive-session records are left out because your role can’t see them.'}</p>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <a href="/api/boardroom/export" className={btnCls('primary')}>Export everything</a>
            <span className="text-sm text-[#6B675F]">One file (JSON) with a guide to what each part holds.</span>
          </div>
          <p className="mt-4 text-[15px] leading-loose text-[#55534E]">Or one table at a time, for a spreadsheet:{' '}
            {[['decisions', 'Decisions'], ['minutes', 'Minutes'], ['motions', 'Motions'], ['votes', 'Votes'], ['attendance', 'Attendance'], ['action_items', 'Assignments'], ['roles', 'Terms of office'], ['fin_lines', 'Financial lines']].map(([k, l], i) => (
              <span key={k}>{i ? ', ' : ''}<a href={`/api/boardroom/export?format=csv&table=${k}`} className={`underline ${linkCls}`}>{l}</a></span>
            ))}
            .
          </p>
        </section>
      )}
    </div>
  );
}

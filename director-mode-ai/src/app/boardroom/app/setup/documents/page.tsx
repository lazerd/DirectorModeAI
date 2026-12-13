import Link from 'next/link';
import { getSession, todayISO } from '@/lib/boardroom/access';
import { documentFacts } from '@/lib/boardroom/documentFacts';
import { documentChecklist, lastMonth } from '@/lib/boardroom/documentChecklist';
import { builtInAiAllowed } from '@/lib/boardroom/aiPolicy';
import { connectorMode } from '@/lib/boardroom/boundary';
import { isPlatformOwnerEmail } from '@/lib/platformOwner';
import { btnCls, linkCls } from '@/components/boardroom/kit';
import { DocumentSetup } from '@/components/boardroom/DocumentSetup';

export const dynamic = 'force-dynamic';

/** Same words as the extract route's refusal, so the page and the server say one thing. */
const DEMO_OFF = 'Uploads are switched off on the demo board. On your own club’s Boardroom they work.';

/**
 * The guided document upload: one box per document, the next one open, a count of how many are in.
 * Every status is read from the club's records (documentFacts), so the sample board shows its real state.
 */
export default async function Documents() {
  const s = await getSession();
  if (!s) return null;
  const { facts, targets } = await documentFacts(s.org.id);
  const { boxes, done, total, next } = documentChecklist(facts);
  const uploadsOff = s.org.is_demo && !isPlatformOwnerEmail(s.email) ? DEMO_OFF : null;
  const askOn = builtInAiAllowed(s.org);
  const connectOn = connectorMode(s.org) !== 'boardroom_only';
  const pct = Math.round((done / total) * 100);

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <p><Link href="/boardroom/app/setup" className={`${linkCls} inline-flex min-h-[44px] items-center text-sm`}>Back to setup</Link></p>
      <header className="space-y-3">
        <h1 className="font-br-serif text-[26px] font-semibold leading-tight text-[#0B1B2B] sm:text-[32px]">To begin, upload your club&apos;s documents here:</h1>
        <p className="text-base text-[#55534E]">
          {askOn
            ? 'Directors’ questions in Ask the Club are answered from these files. '
            : 'Directors read these files in Boardroom: bylaws and policies under Governance, minutes under Meetings, statements under Financials. '}
          You can stop at any time and come back; this page shows what’s already in.
        </p>
        <p className="text-sm text-[#6B675F]">Someone still checks the results: the secretary confirms the voting rules found in the bylaws, and the treasurer approves the financial brief before directors see it.</p>
      </header>

      <section aria-label="Progress" className="rounded-xl border border-[#E4DDD0] bg-white p-4 sm:p-6">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <p className="text-base font-semibold text-[#0B1B2B]">{done} of {total} uploaded</p>
          <p className="text-sm text-[#55534E]">{next ? <>Next: {next.name}</> : 'All documents are in.'}</p>
        </div>
        <div role="progressbar" aria-label="Documents uploaded" aria-valuemin={0} aria-valuemax={total} aria-valuenow={done} aria-valuetext={`${done} of ${total} uploaded`} className="mt-3 h-3 w-full overflow-hidden rounded-full bg-[#EFE9DE]">
          <div className="h-full rounded-full bg-[#2F5D45] transition-[width]" style={{ width: `${pct}%` }} />
        </div>
        {uploadsOff && <p className="mt-3 text-sm text-[#55534E]">{uploadsOff} The statuses below are the sample club’s.</p>}
      </section>

      <DocumentSetup
        boxes={boxes}
        nextKey={next?.key ?? null}
        can={{ governing: s.can.secretary || s.can.gm, financial: s.can.treasurer || s.can.manage || s.can.gm }}
        uploadsOff={uploadsOff}
        askOn={askOn}
        targets={targets}
        defaultMonth={lastMonth(todayISO())}
      />

      <section aria-labelledby="after-h" className="rounded-xl border border-[#E4DDD0] bg-white p-4 sm:p-6">
        <h2 id="after-h" className="font-br-serif text-xl font-semibold text-[#0B1B2B]">Next: invite your board</h2>
        <p className="mt-2 text-base text-[#55534E]">
          {s.org.is_demo ? 'On your own board, the next step is to add ' : 'Add '}each director, officer and the GM on the People page, with the email they sign in with. Each one gets an invitation by email.
          {connectOn ? ' Once they’ve signed in, each director can connect their own ChatGPT or Claude from the Connect page.' : ''}
        </p>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <Link href="/boardroom/app/people" className={btnCls('secondary')}>Go to People</Link>
          {connectOn && <Link href="/boardroom/app/connect" className={btnCls('link')}>Connect page</Link>}
        </div>
      </section>
    </div>
  );
}

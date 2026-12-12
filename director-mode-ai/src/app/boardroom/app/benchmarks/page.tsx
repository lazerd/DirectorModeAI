import { redirect } from 'next/navigation';
import { getSession } from '@/lib/boardroom/access';
import { DATA_NOTES, recentFrom } from '@/lib/boardroom/benchmarks';
import { loadBenchRows } from '@/lib/boardroom/benchmarksData';
import { benchmarkView, cleanFigures, type Figures } from '@/lib/boardroom/benchmarksView';
import { Card, PageHead } from '@/components/boardroom/kit';
import BenchmarksClient from '@/components/boardroom/BenchmarksClient';

export const dynamic = 'force-dynamic';

/**
 * Benchmarks (review 9): no figure or filter is read from, or written to, the address. The page renders the
 * starting view; typed figures and filter changes are kept in BenchmarksClient's state and recomputed by a POST
 * to /api/boardroom/benchmarks, which neither stores nor logs them.
 */
export default async function Benchmarks() {
  const s = await getSession();
  if (!s) return null;
  if (!s.can.finance) redirect('/boardroom/app');
  // The demo club is fictional and has no 990: its sample year-end figures start in the form as if typed in.
  const initialFigures: Figures = s.org.is_demo ? cleanFigures(s.org.settings?.demo_benchmarks) ?? {} : {};
  const view = benchmarkView(await loadBenchRows(), s.org, { figures: initialFigures });
  const counts = view.counts;
  const noFilingText = s.org.ein ? `We couldn’t find a Form 990 for EIN ${s.org.ein}.` : 'This club has no EIN on file, or files as a taxable club, so there’s no public 990 to read.';

  return (
    <div className="space-y-6">
      <PageHead eyebrow="Benchmarks" title="How you compare to peer clubs" />
      <p className="max-w-3xl text-base text-[#55534E]">Built from public IRS Form 990 filings of {counts.usable.toLocaleString()} tax-exempt social clubs (501(c)(7)), each counted once from its latest return that reports revenue{counts.years ? `, tax years ${counts.years.min}–${counts.years.max}` : ''}. By default a peer counts only if its latest return is for tax year {recentFrom()} or later. Peer groups smaller than {view.minCohort} clubs are never shown. These are year-end tax-return figures: good for size, payroll, debt and leverage; your Treasurer’s Brief is the place for operating detail.</p>
      <BenchmarksClient initial={view} initialFigures={initialFigures} noFilingText={noFilingText} />
      <Card title="About this data">
        <ul className="list-disc space-y-1 pl-5 text-[13px] text-[#5C5A55]">
          <li>{DATA_NOTES.source}</li>
          <li>{DATA_NOTES.latest} On file: {counts.filings.toLocaleString()} filings from {counts.clubsOnFile.toLocaleString()} clubs; {counts.usable.toLocaleString()} have a latest return with revenue.</li>
          <li>{DATA_NOTES.amended}</li>
          <li>{DATA_NOTES.forms}</li>
          <li>Public tax returns are kept separate from your own figures: the Treasurer’s Brief uses your club’s statements, this page uses filed returns.</li>
        </ul>
      </Card>
    </div>
  );
}

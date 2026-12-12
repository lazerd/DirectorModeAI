import { NextResponse } from 'next/server';
import { getSession } from '@/lib/boardroom/access';
import { loadBenchRows } from '@/lib/boardroom/benchmarksData';
import { benchmarkView, cleanFigures, cleanFilters } from '@/lib/boardroom/benchmarksView';

/**
 * Benchmarks recompute (review 9). Figures a club types in come in this POST body, never in the address, so a
 * copied link carries none of them. They are used for this one response and not stored, and nothing here logs
 * the request body or the figures (an error logs only its message).
 */
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  const s = await getSession();
  if (!s) return NextResponse.json({ error: 'Sign in first.' }, { status: 401 });
  if (!s.can.finance) return NextResponse.json({ error: 'Benchmarks are for roles that can see financials.' }, { status: 403 });
  let b: any;
  try { b = await req.json(); } catch { return NextResponse.json({ error: 'Bad request' }, { status: 400 }); }
  try {
    const view = benchmarkView(await loadBenchRows(), s.org, { filters: cleanFilters(b?.filters), figures: cleanFigures(b?.figures) });
    return NextResponse.json(view, { headers: { 'cache-control': 'no-store' } });
  } catch (e: any) {
    console.error('[boardroom benchmarks]', e?.message ?? 'error');
    return NextResponse.json({ error: 'The comparison couldn’t be worked out. Try again.' }, { status: 500 });
  }
}

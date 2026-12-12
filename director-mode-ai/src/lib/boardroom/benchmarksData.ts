import 'server-only';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import type { BenchRow } from './benchmarks';

/** Every public 990 row on file, paged (the table is larger than one Supabase page). */
export async function loadBenchRows(): Promise<BenchRow[]> {
  const db = getSupabaseAdmin();
  const rows: BenchRow[] = [];
  for (let from = 0; ; from += 1000) {
    const { data } = await db.from('br_benchmarks').select('*').order('ein').order('tax_year').range(from, from + 999);
    rows.push(...((data ?? []) as any));
    if (!data || data.length < 1000) break;
  }
  return rows;
}

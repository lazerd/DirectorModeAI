/**
 * Hourly via Supabase pg_cron (Vercel Hobby allows only daily crons): Racquets IRL game pings.
 * Sends what quiet hours held back, 24h last calls, and Mon/Thu 8am Pacific digests. Re-runs are harmless.
 */
import { NextRequest, NextResponse } from 'next/server';
import { sweepPings } from '@/lib/play/notify';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function GET(request: NextRequest) {
  const auth = request.headers.get('authorization');
  if (process.env.CRON_SECRET && auth !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }
  return NextResponse.json(await sweepPings());
}

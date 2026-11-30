/**
 * Daily (~6am Pacific): Racquets IRL host reminders. Each host who left an email when they made a
 * game gets ONE email the morning of (open games starting in the next 24 hours), with who's in and
 * their private host link. Marked before sending, so a re-run is harmless.
 */
import { NextRequest, NextResponse } from 'next/server';
import { sendHostReminders } from '@/lib/play/notify';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function GET(request: NextRequest) {
  const auth = request.headers.get('authorization');
  if (process.env.CRON_SECRET && auth !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }
  return NextResponse.json(await sendHostReminders());
}

import { NextResponse } from 'next/server';
import { saveAlertPrefs } from '@/lib/play/near';

/** Plain form POST from /play/alerts/prefs: days (0–6, repeated) + digest. Redirects back. */
export async function POST(req: Request) {
  const f = await req.formData();
  const t = String(f.get('t') ?? '');
  const ok = await saveAlertPrefs(t, { days: f.getAll('days').map((d) => Number(d)), digest: f.get('digest') === '1' });
  return NextResponse.redirect(new URL(`/play/alerts/prefs?t=${encodeURIComponent(t)}${ok ? '&saved=1' : ''}`, req.url), 303);
}

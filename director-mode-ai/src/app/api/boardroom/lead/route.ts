import { NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { sendBilledEmail } from '@/lib/email';
import { platformOwnerEmails } from '@/lib/platformOwner';

/** The landing page's "Start your club's Boardroom" form. Saves the lead and tells Darrin. */
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  const b = await req.json().catch(() => ({}));
  const email = String(b.email ?? '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) || email.length > 200) return NextResponse.json({ error: 'Enter a valid email.' }, { status: 400 });
  if (b.website) return NextResponse.json({ ok: true }); // honeypot
  const row = { email, name: String(b.name ?? '').slice(0, 120) || null, club: String(b.club ?? '').slice(0, 160) || null, role: String(b.role ?? '').slice(0, 80) || null, message: String(b.message ?? '').slice(0, 2000) || null };
  const db = getSupabaseAdmin();
  const since = new Date(Date.now() - 3600_000).toISOString();
  const { count } = await db.from('br_leads').select('id', { count: 'exact', head: true }).eq('email', email).gte('created_at', since);
  if ((count ?? 0) >= 3) return NextResponse.json({ ok: true });
  await db.from('br_leads').insert(row);
  const esc = (s: string | null) => (s ?? '').replace(/[<>&]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' }[c]!));
  await sendBilledEmail(null, {
    to: platformOwnerEmails()[0], platformPaid: true, operational: true, fromName: 'ClubMode Boardroom',
    subject: `Boardroom lead: ${row.club ?? row.email}`,
    html: `<p><b>${esc(row.name)}</b> (${esc(row.role)}) · ${esc(row.email)}<br/>${esc(row.club)}</p><p>${esc(row.message)}</p>`,
    text: `${row.name ?? ''} (${row.role ?? ''}) ${row.email}\n${row.club ?? ''}\n\n${row.message ?? ''}`,
  }).catch(() => {});
  return NextResponse.json({ ok: true });
}

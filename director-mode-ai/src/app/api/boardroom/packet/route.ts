import { NextResponse } from 'next/server';
import { audit, getSession } from '@/lib/boardroom/access';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { isPlatformOwnerEmail } from '@/lib/platformOwner';
import { ATTACHMENT_KIND } from '@/lib/boardroom/packet';
import { readinessFor } from '@/lib/boardroom/motions';

/** A paper changed: recheck readiness so linked assignments open or close with it. */
async function resync(orgId: string, motionId: string | null, agendaItemId: string | null) {
  const db = getSupabaseAdmin();
  let id = motionId;
  if (!id && agendaItemId) id = (await db.from('br_agenda_items').select('motion_id').eq('id', agendaItemId).maybeSingle()).data?.motion_id ?? null;
  if (!id) return;
  const { data: m } = await db.from('br_motions').select('*').eq('id', id).eq('org_id', orgId).maybeSingle();
  if (m) await readinessFor(orgId, m, { sync: true }).catch(() => null);
}

/**
 * Board packet papers: attach a bid, the GM's recommendation or a funding plan to a meeting's
 * decision item, or take one off. The president, secretary, GM and treasurer can attach; restricted
 * (executive-session) papers only by directors allowed to see executive session.
 * On a sample board only the platform owner can change papers, so visitors don't reshape the demo.
 */
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  const s = await getSession();
  if (!s) return NextResponse.json({ error: 'Sign in first.' }, { status: 401 });
  const b = await req.json().catch(() => ({}));
  const db = getSupabaseAdmin();
  const can = s.can.manage || s.can.gm || s.can.treasurer;
  if (!can) return NextResponse.json({ error: 'Only the president, secretary, treasurer or GM can change the packet.' }, { status: 403 });
  if (s.org.is_demo && (s.actingAs || !isPlatformOwnerEmail(s.email))) return NextResponse.json({ error: 'The sample board’s papers can’t be changed.' }, { status: 403 });

  if (b.op === 'add') {
    const title = String(b.title ?? '').trim().slice(0, 200);
    const url = String(b.url ?? '').trim();
    const body = String(b.body ?? '').trim().slice(0, 5000);
    if (!title) return NextResponse.json({ error: 'Give the paper a name, like “Bid from Coastal Courts”.' }, { status: 400 });
    if (url && !/^https?:\/\/[^\s]+$/i.test(url)) return NextResponse.json({ error: 'The link has to start with https://' }, { status: 400 });
    if (!url && !body) return NextResponse.json({ error: 'Add a link to the paper or paste a short summary.' }, { status: 400 });
    const { data: mt } = await db.from('br_meetings').select('id').eq('id', b.meeting_id).eq('org_id', s.org.id).maybeSingle();
    if (!mt) return NextResponse.json({ error: 'That meeting isn’t on this board’s calendar.' }, { status: 404 });
    let restricted = false;
    if (b.motion_id) {
      const { data: m } = await db.from('br_motions').select('id, restricted').eq('id', b.motion_id).eq('org_id', s.org.id).maybeSingle();
      if (!m) return NextResponse.json({ error: 'Not available.' }, { status: 404 });
      restricted ||= m.restricted;
    }
    if (b.agenda_item_id) {
      const { data: a } = await db.from('br_agenda_items').select('id, restricted').eq('id', b.agenda_item_id).eq('meeting_id', mt.id).maybeSingle();
      if (!a) return NextResponse.json({ error: 'Not available.' }, { status: 404 });
      restricted ||= a.restricted;
    }
    if (restricted && !s.can.restricted) return NextResponse.json({ error: 'Not available.' }, { status: 404 });
    const amount = b.amount === '' || b.amount == null ? null : Math.round(Number(String(b.amount).replace(/[$,]/g, '')) * 100);
    const { data, error } = await db.from('br_attachments').insert({
      org_id: s.org.id, meeting_id: mt.id, agenda_item_id: b.agenda_item_id || null, motion_id: b.motion_id || null,
      kind: ATTACHMENT_KIND[b.kind] ? b.kind : 'other', title, url: url || null, body: body || null,
      amount_cents: Number.isFinite(amount as number) ? amount : null, restricted, added_by: s.realPerson?.id ?? null,
    }).select('id').single();
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    await audit(s, 'packet_paper_added', data.id, { title, kind: b.kind });
    await resync(s.org.id, b.motion_id || null, b.agenda_item_id || null);
    return NextResponse.json({ ok: true, id: data.id });
  }

  if (b.op === 'remove') {
    const { data: a } = await db.from('br_attachments').select('id, title, restricted, motion_id, agenda_item_id').eq('id', b.id).eq('org_id', s.org.id).maybeSingle();
    if (!a || (a.restricted && !s.can.restricted)) return NextResponse.json({ error: 'Not available.' }, { status: 404 });
    await db.from('br_attachments').delete().eq('id', a.id);
    await audit(s, 'packet_paper_removed', a.id, { title: a.title });
    await resync(s.org.id, a.motion_id, a.agenda_item_id);
    return NextResponse.json({ ok: true });
  }
  return NextResponse.json({ error: 'Unknown request.' }, { status: 400 });
}

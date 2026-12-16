import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { audit, getSession, type Session } from '@/lib/boardroom/access';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { isPlatformOwnerEmail } from '@/lib/platformOwner';
import { ATTACHMENT_KIND } from '@/lib/boardroom/packet';
import { keepOutTicked, uploadAiAllowed } from '@/lib/boardroom/aiPolicy';
import { readinessFor } from '@/lib/boardroom/motions';
import { extractFile, MAX_BYTES } from '@/lib/boardroom/extract';
import { DEMO_VISITOR_COOKIE } from '@/lib/boardroom/demo/sample';
import { DEMO_PAPERS } from '@/lib/boardroom/demo/visible';
import { pruneDemoRows, resetDemoVisitor } from '@/lib/boardroom/demo/visitor';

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
 * Sample board only: a visitor acting as the paper's owner (the GM for the recommendation, the
 * treasurer for the funding plan) attaches a sample paper. The row carries the visitor's id, so only
 * that visitor sees it; nothing shared changes. "Reset sample" takes the visitor's papers off again.
 */
async function demoOp(s: Session, b: any) {
  const db = getSupabaseAdmin();
  const visitor = (await cookies()).get(DEMO_VISITOR_COOKIE)?.value;
  if (!visitor) return NextResponse.json({ error: 'Open the sample club from clubmode.ai/boardroom/demo first, then try again.' }, { status: 400 });
  await pruneDemoRows().catch(() => null);
  if (b.op === 'demo_reset') {
    await resetDemoVisitor(visitor);
    return NextResponse.json({ ok: true });
  }
  const paper = DEMO_PAPERS[String(b.source_key ?? '')];
  if (!paper) return NextResponse.json({ error: 'There’s no sample paper for that.' }, { status: 400 });
  const { data: task } = await db.from('br_action_items').select('id, owner_id, br_people(name)').eq('org_id', s.org.id).eq('motion_id', b.motion_id).eq('source_key', b.source_key).maybeSingle();
  if (!task) return NextResponse.json({ error: 'Not available.' }, { status: 404 });
  if (task.owner_id !== s.person.id) {
    const who = (task as any).br_people?.name ?? 'the owner';
    return NextResponse.json({ error: `This one is ${who}’s to attach. Switch to ${who} at the top of the page to try it.` }, { status: 403 });
  }
  const { data: m } = await db.from('br_motions').select('id, meeting_id, status, restricted').eq('id', b.motion_id).eq('org_id', s.org.id).maybeSingle();
  if (!m || m.restricted || !['draft', 'open'].includes(m.status)) return NextResponse.json({ error: 'Not available.' }, { status: 404 });
  const { data: item } = await db.from('br_agenda_items').select('id').eq('motion_id', m.id).limit(1).maybeSingle();
  await db.from('br_attachments').delete().eq('demo_visitor', visitor).eq('motion_id', m.id).eq('kind', paper.kind);
  const { error } = await db.from('br_attachments').insert({
    org_id: s.org.id, meeting_id: m.meeting_id ?? null, agenda_item_id: item?.id ?? null, motion_id: m.id, kind: paper.kind,
    title: paper.title, body: paper.body, restricted: false, added_by: s.person.id || null, demo_visitor: visitor,
  });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}

/** A form post (with a file) or JSON. A PDF or Word file is read to text and kept as the paper's summary. */
async function readBody(req: Request): Promise<{ b: any; file: File | null }> {
  if ((req.headers.get('content-type') ?? '').includes('multipart/form-data')) {
    const form = await req.formData().catch(() => null);
    const b: Record<string, string> = {};
    let file: File | null = null;
    form?.forEach((v, k) => { if (typeof v === 'string') b[k] = v; else if (k === 'file' && v.size) file = v; });
    return { b, file };
  }
  return { b: await req.json().catch(() => ({})), file: null };
}

/**
 * Board packet papers: attach a bid, the GM's recommendation or a funding plan to a meeting's
 * decision item or a motion, or take one off. The president, secretary, GM and treasurer can attach;
 * restricted (executive-session) papers only by directors allowed to see executive session.
 * On a sample board only the platform owner can change papers, so visitors don't reshape the demo;
 * a visitor's own sample paper (demo_attach) is seen by that visitor alone.
 */
export const dynamic = 'force-dynamic';
export const maxDuration = 120;

export async function POST(req: Request) {
  const s = await getSession();
  if (!s) return NextResponse.json({ error: 'Sign in first.' }, { status: 401 });
  const { b, file } = await readBody(req);
  const db = getSupabaseAdmin();
  if (s.org.is_demo && (b.op === 'demo_attach' || b.op === 'demo_reset')) return demoOp(s, b);
  const can = s.can.manage || s.can.gm || s.can.treasurer;
  if (!can) return NextResponse.json({ error: 'Only the president, secretary, treasurer or GM can change the packet.' }, { status: 403 });
  if (s.org.is_demo && (s.actingAs || !isPlatformOwnerEmail(s.email))) return NextResponse.json({ error: 'The sample board’s papers can’t be changed.' }, { status: 403 });

  if (b.op === 'add') {
    let title = String(b.title ?? '').trim().slice(0, 200);
    const url = String(b.url ?? '').trim();
    let body = String(b.body ?? '').trim().slice(0, 5000);
    if (file) {
      if (file.size > MAX_BYTES) return NextResponse.json({ error: 'That file is over 4 MB. Save a smaller PDF, or attach a link to it instead.' }, { status: 400 });
      try {
        const r = await extractFile(file.name, Buffer.from(await file.arrayBuffer()), 'bylaws', { allowAi: uploadAiAllowed(s.org, b.ai_excluded) });
        body = r.text.trim().slice(0, 20000);
      } catch (e: any) {
        const msg = String(e?.message ?? '');
        return NextResponse.json({ error: /bylaws|financials/i.test(msg) ? 'Attach a PDF or Word file, or paste a link to the paper.' : msg || 'Couldn’t read that file.' }, { status: 400 });
      }
      if (!title) title = file.name.replace(/\.[a-z0-9]+$/i, '').slice(0, 200);
    }
    if (!title) return NextResponse.json({ error: 'Give the paper a name, like “Bid from Coastal Courts”.' }, { status: 400 });
    if (url && !/^https?:\/\/[^\s]+$/i.test(url)) return NextResponse.json({ error: 'The link has to start with https://' }, { status: 400 });
    if (!url && !body) return NextResponse.json({ error: 'Add a link to the paper, upload the file or paste a short summary.' }, { status: 400 });
    let restricted = false;
    let meetingId: string | null = b.meeting_id || null;
    if (b.motion_id) {
      const { data: m } = await db.from('br_motions').select('id, restricted, meeting_id').eq('id', b.motion_id).eq('org_id', s.org.id).maybeSingle();
      if (!m) return NextResponse.json({ error: 'Not available.' }, { status: 404 });
      restricted ||= m.restricted;
      meetingId ||= m.meeting_id ?? null;
    }
    if (!meetingId && !b.motion_id) return NextResponse.json({ error: 'Pick the meeting or motion this paper is for.' }, { status: 400 });
    if (meetingId) {
      const { data: mt } = await db.from('br_meetings').select('id').eq('id', meetingId).eq('org_id', s.org.id).maybeSingle();
      if (!mt) return NextResponse.json({ error: 'That meeting isn’t on this board’s calendar.' }, { status: 404 });
    }
    let agendaItemId: string | null = b.agenda_item_id || null;
    if (agendaItemId) {
      const { data: a } = await db.from('br_agenda_items').select('id, restricted').eq('id', agendaItemId).eq('meeting_id', meetingId ?? '').maybeSingle();
      if (!a) return NextResponse.json({ error: 'Not available.' }, { status: 404 });
      restricted ||= a.restricted;
    } else if (b.motion_id) {
      // From an assignment or the motion page: file it under the agenda item that takes the motion up.
      const { data: a } = await db.from('br_agenda_items').select('id, restricted').eq('motion_id', b.motion_id).limit(1).maybeSingle();
      if (a) { agendaItemId = a.id; restricted ||= a.restricted; }
    }
    if (restricted && !s.can.restricted) return NextResponse.json({ error: 'Not available.' }, { status: 404 });
    const amount = b.amount === '' || b.amount == null ? null : Math.round(Number(String(b.amount).replace(/[$,]/g, '')) * 100);
    const { data, error } = await db.from('br_attachments').insert({
      org_id: s.org.id, meeting_id: meetingId, agenda_item_id: agendaItemId, motion_id: b.motion_id || null,
      kind: ATTACHMENT_KIND[b.kind] ? b.kind : 'other', title, url: url || null, body: body || null,
      amount_cents: Number.isFinite(amount as number) ? amount : null, restricted, added_by: s.realPerson?.id ?? null,
      // "Keep out of AI" on the attach form (boardroom_023).
      ai_excluded: keepOutTicked(b.ai_excluded),
    }).select('id').single();
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    await audit(s, 'packet_paper_added', data.id, { title, kind: b.kind, file: file ? (file as File).name : undefined });
    await resync(s.org.id, b.motion_id || null, agendaItemId);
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

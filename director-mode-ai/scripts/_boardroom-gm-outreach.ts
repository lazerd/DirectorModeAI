// Boardroom cold-email test to 12 out-of-state member-owned club GMs (Darrin, 12/16/26).
//   npx tsx scripts/_boardroom-gm-outreach.ts preview   -> writes planned rows + an HTML preview file, sends nothing
//   npx tsx scripts/_boardroom-gm-outreach.ts send      -> sends the planned rows one at a time, ~5 min apart
//   npx tsx scripts/_boardroom-gm-outreach.ts report    -> Resend status per email + video events by subject
// Goes through safeResendSend: unsubscribe list check, signed unsubscribe footer, RFC 8058 one-click headers.
import { readFileSync, writeFileSync } from 'fs';
import crypto from 'crypto';
for (const l of readFileSync('.env.local', 'utf8').split('\n')) { const i = l.indexOf('='); if (i < 1) continue; process.env[l.slice(0, i).trim()] = l.slice(i + 1).trim().replace(/^"|"$/g, ''); }
process.env.NEXT_PUBLIC_APP_URL = 'https://clubmode.ai'; // .env.local still has the old host

const FROM = 'Darrin Cohen <hello@mail.clubmode.ai>';
const REPLY_TO = 'hello@clubmode.ai';
const POSTAL = process.env.CRM_POSTAL_ADDRESS || '';

const SUBJECTS: Record<string, string> = {
  A: 'Introducing Boardroom — AI-powered governance for private clubs',
  B: 'A head start for your board in 2027',
  C: 'What if your board could ask ChatGPT about your club?',
};

const LIST = [
  { first: 'Max', gm: 'Max Rascon', email: 'mrascon@phoenixcountryclub.com', club: 'Phoenix Country Club', state: 'AZ', s: 'A' },
  { first: 'Matt', gm: 'Matt Grimm', email: 'MGrimm@oakridgecountryclub.net', club: 'Oak Ridge Country Club', state: 'MN', s: 'A' },
  { first: 'Kristina', gm: 'Kristina Clabeaux', email: 'kclabeaux@tulsacountryclub.com', club: 'Tulsa Country Club', state: 'OK', s: 'A' },
  { first: 'Ward', gm: 'Ward Sutton', email: 'ward@kentcountryclub.com', club: 'Kent Country Club', state: 'MI', s: 'A' },
  { first: 'Chip', gm: 'Chip Gist', email: 'chip@greathillscc.org', club: 'Great Hills Country Club', state: 'TX', s: 'B' },
  { first: 'Steve', gm: 'Steve Demmer', email: 'sdemmer@augustacountryclub.org', club: 'Augusta Country Club', state: 'ME', s: 'B' },
  { first: 'Craig', gm: 'Craig Cutler', email: 'ccutler@ccdetroit.org', club: 'the Country Club of Detroit', state: 'MI', s: 'B' },
  { first: 'Wade', gm: 'Wade Miller', email: 'wmiller@onwentsiaclub.org', club: 'Onwentsia', state: 'IL', s: 'B' },
  { first: 'Todd', gm: 'Todd Ormsby', email: 'toddo@seattleyachtclub.org', club: 'Seattle Yacht Club', state: 'WA', s: 'C' },
  { first: 'Ryan', gm: 'Ryan Kern', email: 'rkern@greeleycc.org', club: 'Greeley Country Club', state: 'CO', s: 'C' },
  { first: 'Frederick', gm: 'Frederick Fletcher', email: 'ffletcher@gpyc.org', club: 'Grosse Pointe Yacht Club', state: 'MI', s: 'C' },
  { first: 'Paul', gm: 'Paul Spencer', email: 'pspencer@bloomfieldhillscc.org', club: 'Bloomfield Hills Country Club', state: 'MI', s: 'C' },
];

const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function bodyHtml(first: string, club: string, token: string) {
  const url = `https://clubmode.ai/boardroom/video?r=${token}`;
  const p = (t: string) => `<p style="margin:0 0 16px">${t}</p>`;
  return `<div style="font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif;font-size:15px;line-height:1.55;color:#1f2937;max-width:600px">
${p(`Hi ${esc(first)},`)}
${p(`What if every board member at ${esc(club)} had instant access to years of institutional knowledge, from past board decisions and bylaws to financial performance and capital planning?`)}
${p(`Meet ClubMode Boardroom.`)}
${p(`A secure, AI-powered platform built specifically for private clubs, Boardroom brings governance, financial intelligence, and board operations together in one place.`)}
${p(`Board members and general managers can even connect their own ChatGPT or Claude accounts to ask questions and receive answers backed by the club’s actual documents.`)}
${p(`Discover what Boardroom could do for ${esc(club)} in just 57 seconds.`)}
${p(`<a href="${url}" style="color:#0B1B2B;font-weight:600">▶ Watch the 57-second video</a>`)}
${p(`Best regards,<br>Darrin Cohen<br>Founder, ClubMode`)}
<p style="margin:24px 0 0;color:#9ca3af;font-size:11px">ClubMode · ${esc(POSTAL)}</p>
</div>`;
}

(async () => {
  const { getSupabaseAdmin } = await import('../src/lib/supabase/admin');
  const db = getSupabaseAdmin();
  const mode = process.argv[2];

  if (mode === 'preview') {
    if (!POSTAL) throw new Error('CRM_POSTAL_ADDRESS missing');
    const { buildUnsubscribeFooterHtml } = await import('../src/lib/emailUnsubscribe');
    let out = '<html><body style="background:#f3f4f6;padding:20px">';
    for (const x of LIST) {
      const { data: existing } = await db.from('boardroom_outreach_sends').select('token,status').eq('email', x.email).maybeSingle();
      const token = existing?.token || crypto.randomBytes(9).toString('base64url');
      if (!existing) {
        const { error } = await db.from('boardroom_outreach_sends').insert({ token, email: x.email, first_name: x.first, gm_name: x.gm, club: x.club, state: x.state, subject_key: x.s, subject: SUBJECTS[x.s] });
        if (error) throw error;
      }
      out += `<div style="background:#fff;margin:0 0 20px;padding:16px;border-radius:8px"><div style="font:12px monospace;color:#555">From: ${esc(FROM)}<br>To: ${esc(x.email)}<br>Reply-To: ${REPLY_TO}<br>Subject [${x.s}]: ${esc(SUBJECTS[x.s])}</div><hr>${bodyHtml(x.first, x.club, token)}${buildUnsubscribeFooterHtml(x.email)}</div>`;
    }
    out += '</body></html>';
    writeFileSync(process.argv[3] || 'boardroom-outreach-preview.html', out);
    console.log('preview written; planned rows:', LIST.length);
    return;
  }

  if (mode === 'send') {
    const { Resend } = await import('resend');
    const { safeResendSend } = await import('../src/lib/emailUnsubscribe');
    const resend = new Resend(process.env.RESEND_API_KEY);
    const { data: rows, error } = await db.from('boardroom_outreach_sends').select('*').eq('status', 'planned').order('created_at');
    if (error) throw error;
    for (let i = 0; i < rows!.length; i++) {
      const row = rows![i];
      const res = await safeResendSend(resend, { from: FROM, to: row.email, replyTo: REPLY_TO, subject: row.subject, html: bodyHtml(row.first_name, row.club, row.token) });
      let status = 'failed', note: string | null = null, rid: string | null = null;
      if (res.sent && !res.demo) { status = 'sent'; rid = res.messageId || null; }
      else if (res.sent && res.demo) note = `held by demo guard: ${res.demo}`;
      else if (!res.sent) { status = res.reason === 'unsubscribed' ? 'unsubscribed' : 'failed'; note = res.error || res.reason; }
      await db.from('boardroom_outreach_sends').update({ status, resend_id: rid, sent_at: new Date().toISOString(), note }).eq('token', row.token);
      console.log(new Date().toISOString(), status, row.email, row.subject_key, rid || note || '');
      if (i < rows!.length - 1) await new Promise((r) => setTimeout(r, (4 + Math.random() * 2) * 60_000));
    }
    return;
  }

  if (mode === 'report') {
    const { data: rows } = await db.from('boardroom_outreach_sends').select('*').order('subject_key');
    const { data: ev } = await db.from('boardroom_video_events').select('token,kind');
    for (const row of rows || []) {
      if (row.resend_id) {
        const r = await fetch(`https://api.resend.com/emails/${row.resend_id}`, { headers: { authorization: `Bearer ${process.env.RESEND_API_KEY}` } });
        const j: any = await r.json().catch(() => ({}));
        if (j?.last_event && j.last_event !== row.last_event) {
          row.last_event = j.last_event;
          await db.from('boardroom_outreach_sends').update({ last_event: j.last_event }).eq('token', row.token);
        }
      }
    }
    const by: Record<string, any> = {};
    for (const row of rows || []) {
      const b = (by[row.subject_key] ||= { sent: 0, bounced: 0, view: new Set(), play: new Set(), complete: new Set(), demo: new Set() });
      if (row.status === 'sent') b.sent++;
      if (row.last_event === 'bounced') b.bounced++;
    }
    const keyOf = Object.fromEntries((rows || []).map((r: any) => [r.token, r.subject_key]));
    for (const e of ev || []) by[keyOf[e.token]]?.[e.kind]?.add(e.token);
    for (const k of Object.keys(by).sort()) {
      const b = by[k];
      console.log(`${k}: sent ${b.sent}, bounced ${b.bounced}, opened video page ${b.view.size}, pressed play ${b.play.size}, watched to end ${b.complete.size}, clicked sample club ${b.demo.size}  | ${SUBJECTS[k]}`);
    }
    for (const row of rows || []) {
      const kinds = [...new Set((ev || []).filter((e: any) => e.token === row.token).map((e: any) => e.kind))];
      console.log(`  ${row.subject_key} ${row.club} <${row.email}> ${row.status}/${row.last_event || '-'} ${kinds.join(',')}`);
    }
    return;
  }
  console.log('usage: preview | send | report');
})();

// All 13 "Try this" tips through the real inbound path (handleInbound), on the real DB and the
// real club computer, from a throwaway Telegram chat with NO bot token: replies are logged to
// text_messages, nothing leaves the machine. Anything that writes (block, email, charge,
// reimburse) is taken only to its preview: this script never sends YES.
// Usage: npx tsx scripts/_tips-e2e.ts <receipt.jpg> <signin.png>
import { readFileSync } from 'fs';
for (const l of readFileSync('.env.local', 'utf8').split('\n')) {
  const i = l.indexOf('='); if (i < 1) continue;
  process.env[l.slice(0, i).trim()] = l.slice(i + 1).trim().replace(/^"|"$/g, '');
}
delete process.env.TELEGRAM_BOT_TOKEN;
for (const k of Object.keys(process.env)) if (/^TWILIO/.test(k)) delete process.env[k];
const SMS_LINE = 'b09337e4-ea2d-49b6-87de-ea88eb12c55a'; // Darrin's stopped SMS line, borrowed and restored
const USER = '7ff5078a-ee6d-46b7-9af7-20b35f62729d';
const CLUB = 'c437bf37-1ea2-4dc1-9250-11402f377726';
const CHAT = 'tips-e2e-' + Date.now();
const START = new Date().toISOString();
const dataUrl = (p: string, mime: string) => `data:${mime};base64,${readFileSync(p).toString('base64')}`;

const main = async () => {
  const { getSupabaseAdmin } = await import('../src/lib/supabase/admin');
  const { handleInbound } = await import('../src/lib/textstaff/inbound');
  const db = getSupabaseAdmin();
  const { data: orig } = await db.from('text_lines').select('*').eq('id', SMS_LINE).single();
  if (!orig || (orig as any).status !== 'stopped' || (orig as any).user_id !== USER || (orig as any).club_id !== CLUB) throw new Error('SMS line is not in the expected stopped state; not touching it.');
  await db.from('text_lines').update({ status: 'active', address: CHAT, morning: false, evening: false, awaiting: null, history: [] }).eq('id', SMS_LINE);
  const line = { id: SMS_LINE };
  let seen = 0;
  const outs = async () => {
    const { data } = await db.from('text_messages').select('id, body').eq('address', CHAT).eq('direction', 'out').order('id');
    const all = (data as { id: number; body: string }[]) ?? [];
    const fresh = all.slice(seen); seen = all.length;
    return fresh.map((m) => m.body).join('\n---\n');
  };
  const state = async () => (await db.from('text_lines').select('morning, evening, awaiting').eq('id', line!.id).single()).data as any;
  const run = async (n: number, label: string, body: string, media?: { url: string; type: string }) => {
    const t0 = Date.now();
    await handleInbound({ channel: 'sms', address: CHAT, body, providerId: `${CHAT}-${n}`, ...(media ? { media: [media], hasMedia: true } : {}) });
    // Clear any pending YES so one test can't leak into the next.
    await db.from('text_lines').update({ awaiting: null, history: [] }).eq('id', line!.id);
    console.log(`\n### ${n}. ${label}  (${((Date.now() - t0) / 1000).toFixed(0)}s)\n> ${media ? '[photo] ' : ''}${body}\n${await outs()}`);
  };

  try {
    await run(1, 'Courts on a day', "What's on the courts Friday?");
    await run(2, 'Block courts (preview only)', 'Block courts 1-4 Saturday 9-12 for the junior social');
    await run(3, 'Event sign-ups', 'Who signed up for the holiday social?');
    await run(4, 'Email an event (preview only)', 'Email everyone in the Black Friday camp that it starts at 9');
    await run(5, 'Who still owes', 'Who still owes for the holiday social?');
    await run(6, 'Charge a member (preview only)', 'Charge Sarah Lee $95 for a private lesson');
    await run(7, 'Missed charges', 'Any missed charges this week?');
    await run(8, 'My calendar', "What's on my calendar tomorrow?");
    await run(9, 'Clinic attendance', 'Who came to Ladies B clinic Thursday?');
    await run(10, 'Receipt photo (preview only, no YES)', '', { url: dataUrl(process.argv[2], 'image/jpeg'), type: 'image/jpeg' });
    await run(11, 'Sign-in sheet photo', '', { url: dataUrl(process.argv[3], 'image/png'), type: 'image/png' });
    await run(12, 'MENU', 'MENU');
    await db.from('text_lines').update({ morning: true, evening: false }).eq('id', line!.id);
    await run(13, 'QUIET', 'QUIET');
    console.log('   state after QUIET:', JSON.stringify(await state()));
    await run(14, 'LOUD', 'LOUD');
    console.log('   state after LOUD:', JSON.stringify(await state()));
  } finally {
    await db.from('text_media').delete().eq('line_id', line!.id).gte('created_at', START);
    await db.from('text_messages').delete().eq('address', CHAT);
    const o = orig as any;
    await db.from('text_lines').update({ status: o.status, address: o.address, morning: o.morning, evening: o.evening, awaiting: o.awaiting, history: o.history, menu: o.menu, sent_alerts: o.sent_alerts, last_morning: o.last_morning }).eq('id', SMS_LINE);
    console.log('\nrestored the SMS line');
  }
};
main().catch((e) => { console.error(e); process.exitCode = 1; });

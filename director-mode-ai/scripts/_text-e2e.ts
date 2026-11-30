// Text staff end to end, on the real database, as the owner of the QA TEST CLUB only.
//
// NOTHING REAL IS SENT. Three independent locks, checked before the first message:
//   1. TEXT_STAFF_DRY_RUN=1: channels.sendTo logs each message and never calls Twilio or Telegram.
//   2. The Telegram token, every TWILIO_* key and the Secretary keys are removed from this process.
//   3. The scheduled-text check runs with { only: <this test line> }, so no real director's
//      line is ever looked at.
// It writes only to the QA Test Club: one throwaway line, four test proposals, and the logged
// messages of a made-up chat id. All of it is deleted at the end.
// Usage: npx tsx scripts/_text-e2e.ts
import { readFileSync } from 'fs';
for (const l of readFileSync('.env.local', 'utf8').split('\n')) {
  const i = l.indexOf('='); if (i < 1) continue;
  process.env[l.slice(0, i).trim()] = l.slice(i + 1).trim().replace(/^"|"$/g, '');
}
process.env.TEXT_STAFF_DRY_RUN = '1';
delete process.env.TELEGRAM_BOT_TOKEN;
for (const k of Object.keys(process.env)) if (/^(TWILIO|SECRETARY_TEXT)/.test(k)) delete process.env[k];

const CLUB = 'b621be74-b738-40db-801f-619d9587ec0c'; // QA Test Club
const CHAT = 'e2e-' + Date.now();
const CODE = 'e2eT' + Math.random().toString(36).slice(2, 10);

const main = async () => {
  const { getSupabaseAdmin } = await import('../src/lib/supabase/admin');
  const { handleInbound, tick } = await import('../src/lib/textstaff/inbound');
  const { dryRun, telegramReady } = await import('../src/lib/textstaff/channels');
  const { SAY } = await import('../src/lib/textstaff/words');
  const db = getSupabaseAdmin();
  let pass = 0, fail = 0;
  const ok = (c: boolean, m: string) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (c) pass++; else { fail++; process.exitCode = 1; } };

  // ---- the locks
  if (!dryRun() || telegramReady() || process.env.TWILIO_AUTH_TOKEN || process.env.TWILIO_ACCOUNT_SID) throw new Error('Not in dry-run: refusing to start.');
  const { data: club } = await db.from('cc_clubs').select('id, name, owner_id').eq('id', CLUB).single();
  if (!club || (club as any).name !== 'QA Test Club') throw new Error('That is not the QA Test Club: refusing to start.');
  const USER = (club as any).owner_id as string;
  const { data: prior } = await db.from('text_lines').select('id').eq('user_id', USER).eq('channel', 'telegram').maybeSingle();
  if (prior) throw new Error('The QA owner already has a Telegram line; not touching it.');
  console.log('Dry run confirmed: no Telegram token, no Twilio keys, QA Test Club only.\n');

  let seen = 0;
  const outs = async () => {
    const { data } = await db.from('text_messages').select('id, body, kind, provider_id').eq('address', CHAT).eq('direction', 'out').order('id');
    const all = (data as { id: number; body: string; kind: string; provider_id: string | null }[]) ?? [];
    const fresh = all.slice(seen); seen = all.length;
    for (const m of fresh) console.log(`   [${m.kind}] ${m.body.replace(/\n/g, '\n           ')}`);
    return fresh;
  };
  // The script texts far faster than a person. Age its inbound rows so the per-line limit
  // (12 texts in 5 minutes) only trips in the flood test at the end.
  const calm = async () => { await db.from('text_messages').update({ created_at: new Date(Date.now() - 10 * 60_000).toISOString() }).eq('address', CHAT).eq('direction', 'in'); };
  const send = async (body: string, o: { id?: string; hasMedia?: boolean; keep?: boolean } = {}) => {
    console.log(`> ${body || '(empty)'}`);
    await handleInbound({ channel: 'telegram', address: CHAT, body, providerId: o.id ?? `${CHAT}-${Math.random()}`, hasMedia: o.hasMedia });
    if (!o.keep) await calm();
    return outs();
  };

  const { data: line } = await db.from('text_lines').insert({
    user_id: USER, club_id: CLUB, channel: 'telegram', status: 'pending', link_code: CODE,
    link_expires_at: new Date(Date.now() + 600_000).toISOString(),
  }).select('id').single();
  const LINE = line!.id as string;
  const lineRow = async () => (await db.from('text_lines').select('*').eq('id', LINE).single()).data as any;
  // Created long ago so they sort first among the club's proposals and land in the top five.
  const mk = async (text: string, i: number, money: string | null = null) => (await db.from('proshop_tasks').insert({
    club_id: CLUB, agent: 'frontdesk', text, status: 'proposed', source: 'staff', detail: 'Test row, safe to delete.', money,
    created_at: new Date(Date.UTC(2020, 0, 1, 0, i)).toISOString(),
  }).select('id').single()).data!.id as string;
  const tA = await mk('E2E TEST A: draft a welcome note for new members', 1);
  const tB = await mk('E2E TEST B: tidy the lost and found list', 2);
  const tC = await mk('E2E TEST C: update the holiday hours sign', 3);
  const tM = await mk('E2E TEST M: order two cases of balls', 4, '$310');
  const status = async (id: string) => (await db.from('proshop_tasks').select('status').eq('id', id).single()).data!.status as string;
  const numOf = async (id: string) => ((await lineRow()).menu as any[]).find((m) => m.kind === 'task' && m.ref.id === id)?.n as number | undefined;
  const allMsgs: string[] = [];
  const keep = <T extends { body: string }>(r: T[]): T[] => { for (const m of r) allMsgs.push(m.body); return r; };

  try {
    // ---- before the phone is connected
    let r = keep(await send('hello'));
    ok(r.length === 1 && /open \S+\/text and tap Connect my phone/i.test(r[0].body), 'a stranger is told how to connect');
    r = keep(await send('hello?'));
    ok(r.length === 0, 'and only once an hour');
    r = keep(await send('/start wrongcode'));
    ok(r.some((m) => /didn't work/i.test(m.body)), 'a bad code is refused');
    ok((await lineRow()).status === 'pending', 'nothing is connected by a bad code');

    // ---- connecting
    r = keep(await send(`/start ${CODE}`, { id: 'dup-' + CHAT }));
    ok(r.length === 1 && /^You're connected to your QA Test Club staff\./.test(r[0].body) && /STOP/.test(r[0].body), 'a good code connects with ONE text: welcome, list and how to stop');
    ok(r.every((m) => m.provider_id === 'dry-run'), 'every message was a dry run (logged, not sent)');
    r = keep(await send(`/start ${CODE}`, { id: 'dup-' + CHAT }));
    ok(r.length === 0, 'a retried webhook (same update id) does nothing');
    const [nA, nB, nC, nM] = [await numOf(tA), await numOf(tB), await numOf(tC), await numOf(tM)];
    ok(!!nA && !!nB && !!nC && !!nM, `the four test proposals are numbered on the list (${nA}, ${nB}, ${nC}, ${nM})`);
    ok(((await lineRow()).menu as any[]).length <= 5, 'the list never has more than five numbers');

    // ---- one-word replies with nothing pending
    r = keep(await send('yes'));
    ok(r.length === 1 && r[0].body === SAY.nothingPending, '"yes" with nothing pending approves nothing');
    r = keep(await send('ok'));
    ok(r.length === 1 && r[0].body === SAY.nothingPending, '"ok" with nothing pending approves nothing');
    r = keep(await send('thanks'));
    ok(r.length === 0, '"thanks" gets no reply (each text costs the director)');
    r = keep(await send('99'));
    ok(r.length === 1 && /no 99 on your list/.test(r[0].body), 'a number that is not on the list says which are');

    // ---- number, then SKIP
    r = keep(await send(String(nA)));
    ok(r.some((m) => /welcome note/.test(m.body) && /Reply YES to approve or SKIP\.$/.test(m.body)), 'a number opens the item with YES/SKIP');
    r = keep(await send('👍'));
    ok(r.length === 1 && /Reply YES to approve, or SKIP/.test(r[0].body) && (await status(tA)) === 'proposed', 'a thumbs-up is not a yes: one nudge');
    r = keep(await send('skip'));
    ok((await status(tA)) === 'declined' && r.some((m) => /^Skipped\.\n\d more: reply/.test(m.body)), 'SKIP declines it and says what is left');
    r = keep(await send(String(nA)));
    ok(r.length === 1 && new RegExp(`no ${nA} on your list`).test(r[0].body), 'a decided item is off the list');

    // ---- number, then YES, then YES again
    r = keep(await send(String(nB)));
    r = keep(await send('Yes!'));
    ok((await status(tB)) === 'approved' && r.some((m) => /^Approved\./.test(m.body)), 'YES approves the item that was shown');
    r = keep(await send('yes'));
    ok(r.length === 1 && r[0].body === SAY.nothingPending && (await status(tC)) === 'proposed', 'a second YES approves nothing else');

    // ---- money never by text
    r = keep(await send(String(nM)));
    ok(r.some((m) => /\(\$310\)/.test(m.body) && /can't take a YES by text/.test(m.body) && /\/proshop$/.test(m.body)), 'a money item gets a link, not a YES');
    r = keep(await send('yes'));
    ok((await status(tM)) === 'proposed' && r[0]?.body === SAY.nothingPending, 'YES after a money item approves nothing');

    // ---- a late YES
    r = keep(await send(String(nC)));
    const aw = (await lineRow()).awaiting;
    await db.from('text_lines').update({ awaiting: { ...aw, at: new Date(Date.now() - 3 * 3600_000).toISOString() } }).eq('id', LINE);
    r = keep(await send('ok'));
    ok((await status(tC)) === 'proposed' && r.some((m) => /^That was a while ago, so here it is again:/.test(m.body)), 'a YES three hours late shows the item again instead of approving');
    r = keep(await send('stop it'));
    ok((await status(tC)) === 'declined' && (await lineRow()).status === 'active', '"stop it" on an open item skips it and does NOT unsubscribe');

    // ---- yesterday's list
    const old = ((await lineRow()).menu as any[]).map((m) => ({ ...m, at: new Date(Date.now() - 20 * 3600_000).toISOString() }));
    await db.from('text_lines').update({ menu: old.length ? old : [{ n: 1, kind: 'task', ref: { id: tM }, label: 'old', at: new Date(Date.now() - 20 * 3600_000).toISOString() }] }).eq('id', LINE);
    r = keep(await send('1'));
    ok(r.length === 1 && /^That list is from earlier\./.test(r[0].body) && !(await lineRow()).awaiting, "a number against yesterday's list gets today's list");

    // ---- help, stop it, empty, voice note
    r = keep(await send('help'));
    ok(r.length === 1 && /ClubMode staff line for QA Test Club/.test(r[0].body) && !/https?:/.test(r[0].body), 'HELP answers with no web link');
    r = keep(await send('stop it'));
    ok(r.length === 1 && r[0].body === SAY.stopUnclear && (await lineRow()).status === 'active', '"stop it" with nothing open asks, and does not unsubscribe');
    r = keep(await send(''));
    ok(r.length === 1 && r[0].body === SAY.didntCatch, 'an empty text (a sticker) gets a plain answer');
    r = keep(await send('', { hasMedia: true }));
    ok(r.length === 1 && r[0].body === SAY.notAPhoto, 'a voice note or video gets a plain answer');
    r = keep(await send("I'm driving with Do Not Disturb While Driving turned on. I'll see your message when I get where I'm going."));
    ok(r.length === 0, "a phone's auto-reply is ignored");

    // ---- free text to the staff
    r = keep(await send('What can you do for me by text? One line.'));
    ok(r.length === 1 && r[0].body.length > 0 && r[0].body.length < 700, `free text gets one short answer (${r[0]?.kind === 'reply' ? 'the staff answered' : 'the plain "needs a card" note'})`);
    ok(!/ANTHROPIC|API key|not configured|Ask Claude/i.test(r[0]?.body ?? ''), 'and it has no technical words in it');

    // ---- STOP / START
    r = keep(await send('stop'));
    ok((await lineRow()).status === 'stopped', 'STOP stops the line');
    r = keep(await send('what needs me?'));
    ok(r.length === 0, 'a stopped line gets nothing back');
    const tStopped = await tick(new Date(), { only: LINE });
    ok(tStopped.morning === 0 && (await outs()).length === 0, 'and no scheduled text');
    r = keep(await send('start'));
    ok(r.some((m) => /back on/.test(m.body)) && (await lineRow()).status === 'active', 'START turns it back on');
    r = keep(await send('Please stop texting me'));
    ok((await lineRow()).status === 'stopped' && r.length === 1 && /START/.test(r[0].body), 'plain-words opt-out stops the line with one confirmation');
    r = keep(await send('START'));

    // ---- the scheduled morning text: pretend it is 7:30am Pacific today, for THIS line only
    await db.from('text_lines').update({ last_morning: null, last_evening: null, evening: false }).eq('id', LINE);
    r = keep(await send(String((((await lineRow()).menu as any[])[0]?.n) ?? 1)));
    const pac = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles' }).format(new Date());
    const hourAt = (iso: string) => Number(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', hour: 'numeric', hourCycle: 'h23' }).format(new Date(iso)));
    const at730 = [`${pac}T15:30:00Z`, `${pac}T14:30:00Z`].map((s) => new Date(s)).find((d) => hourAt(d.toISOString()) === 7)!;
    const before = (await db.from('text_lines').select('id, last_morning, updated_at').neq('id', LINE)).data;
    const t = await tick(at730, { only: LINE });
    r = keep(await outs());
    ok(t.morning === 1 && r.length === 1 && r[0].kind === 'huddle' && /^Morning from your QA Test Club staff\./.test(r[0].body), 'the 7am check sends ONE morning text');
    ok(r[0].body.split('\n').length <= 12 && r[0].body.length <= 700, `the morning text is short (${r[0]?.body.length} characters, ${r[0]?.body.split('\n').length} lines)`);
    const t2 = await tick(at730, { only: LINE });
    ok(t2.morning === 0 && (await outs()).length === 0, 'and only once a day');
    const after = (await db.from('text_lines').select('id, last_morning, updated_at').neq('id', LINE)).data;
    ok(JSON.stringify(before) === JSON.stringify(after), "no other director's line was read or changed");
    r = keep(await send('ok'));
    ok(r.length === 1 && r[0].body === SAY.nothingPending, '"ok" to the morning text approves nothing');

    // ---- QUIET / LOUD
    r = keep(await send('quiet'));
    ok((await lineRow()).morning === false && /LOUD/.test(r[0]?.body ?? ''), 'QUIET pauses the morning text');
    r = keep(await send('loud'));
    ok((await lineRow()).morning === true, 'LOUD turns it back on');

    // ---- a flood from one phone
    console.log('> (30 texts in a row)');
    for (let i = 0; i < 30; i++) await handleInbound({ channel: 'telegram', address: CHAT, body: 'thanks', providerId: `${CHAT}-flood-${i}` });
    r = keep(await outs());
    ok(r.length === 1 && r[0].body === SAY.slowDown, 'a flood gets one "slow down", then silence');

    // ---- every message, judged
    const long = allMsgs.filter((m) => m.length > 700);
    ok(long.length === 0, `no message over 700 characters (longest ${Math.max(...allMsgs.map((m) => m.length))})`);
    const tech = allMsgs.filter((m) => /\b(webhook|token|null|undefined|database|10DLC|huddle)\b/i.test(m));
    ok(tech.length === 0, 'no technical words in any message');
  } finally {
    await db.from('proshop_tasks').delete().in('id', [tA, tB, tC, tM]);
    await db.from('text_messages').delete().eq('address', CHAT);
    await db.from('text_lines').delete().eq('id', LINE);
    const { count } = await db.from('text_messages').select('id', { count: 'exact', head: true }).eq('address', CHAT);
    console.log(`\ncleaned up (${count ?? 0} rows left behind)`);
    console.log(`${pass} passed, ${fail} failed`);
  }
};
main().catch((e) => { console.error(e); process.exitCode = 1; });

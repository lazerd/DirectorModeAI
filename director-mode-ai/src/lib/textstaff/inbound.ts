import { randomBytes, randomInt } from 'crypto';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { resolveClubCtx, MANAGER_ROLES, type ClubCtx } from '@/lib/assistant/clubContext';
import { withActiveClub } from '@/lib/clubs/activeClub';
import { runChat } from '@/lib/assistant/runChat';
import { alreadySent, loadClinic, sendClinic, clinicWhen } from '@/lib/programs/clinicSignups';
import { APP_URL } from '@/lib/appUrl';
import { staffById } from '@/lib/proshop/staff';
import { isPlatformOwnerEmail } from '@/lib/platformOwner';
import { sendTo, showTyping, type Channel, type SendResult } from './channels';
import { buildHuddle, buildRecap, type MenuItem } from './huddle';
import { fetchMedia, keepMedia, money, readPhoto, type InMedia } from './photos';
import { clubspotClubId, queueJob } from '@/lib/bridge/jobs';
import { claimPairing } from '@/lib/bridge/auth';
import { tipOfTheDay } from './tips';
import {
  AWAITING_MS, BURST_MS, LIMIT_DAY, LIMIT_STRANGER, MENU_MS, SAY, bareCode, carrierHandles, clip, closeAsk, engineAsked,
  engineFailure, fresh, intentOf, overLimit, recentTurns, type Turn,
} from './words';

/*
 * One message in from a director's phone → what their staff does and says back.
 *
 * Cheap, certain things are handled here without the AI: STOP/START/HELP, linking a
 * phone, "menu", a bare number from the huddle, and YES/SKIP on that item. Everything
 * else goes to the same staff (Ask Claude + the Pro Shop pack) the web page talks to,
 * with the last few turns of the thread so "yes" answers its own question.
 *
 * Money is never approved by a text alone: an item with money in it sends a link.
 *
 * Safety rules this file keeps (each has a test in inbound.test.ts):
 *  - A YES only ever answers the LAST thing we texted, and only while it is fresh. A stray
 *    "ok" hours later, or after another text of ours, approves nothing.
 *  - A number only opens an item from a list sent today; an old list is replaced, not trusted.
 *  - One YES does one thing once, even if it arrives twice.
 *  - A line acts on its own club or on nothing: it never falls back to another club.
 *  - Nothing is texted to a stopped line, and nobody is texted before they text us.
 *  - A line that floods us gets one "slow down" and then silence.
 */

export interface Line {
  id: string; user_id: string; club_id: string; channel: Channel; address: string | null;
  status: 'pending' | 'active' | 'stopped'; link_code: string | null; link_expires_at: string | null;
  morning: boolean; evening: boolean; menu: MenuItem[]; awaiting: Awaiting | null; history: Turn[]; sent_alerts?: string[];
  last_morning: string | null; last_evening: string | null; verified_at: string | null;
}

/** A receipt waiting for the director's YES to go to the accountant. */
type ReceiptItem = { n: 0; kind: 'receipt'; ref: { vendor: string; date: string; amount: number; description: string; mediaId: string }; label: string; at?: string };
type Awaiting = MenuItem | ReceiptItem;

const db = () => getSupabaseAdmin();
const nowIso = () => new Date().toISOString();

export const newSmsCode = () => String(randomInt(100000, 1000000));
export const newTelegramCode = () => randomBytes(9).toString('base64url');

async function updateLine(id: string, patch: Record<string, unknown>) {
  await db().from('text_lines').update({ ...patch, updated_at: nowIso() }).eq('id', id);
}

/** Who sent this, if anyone we know. */
async function lineFor(channel: Channel, address: string): Promise<Line | null> {
  const { data } = await db()
    .from('text_lines')
    .select('*')
    .eq('channel', channel)
    .eq('address', address)
    .order('updated_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  return (data as Line | null) ?? null;
}

/**
 * The club this line runs, as the director. Null if they can no longer run THAT club:
 * resolveClubCtx falls back to another club they can reach, and a text must never act on
 * a different club than the one this phone was connected to.
 */
async function ctxFor(line: Line): Promise<ClubCtx | null> {
  const ctx = await withActiveClub(line.club_id, () => resolveClubCtx(line.user_id));
  return ctx && ctx.clubId === line.club_id ? ctx : null;
}

/** Text the director on their line (and log it). Never texts a line that is not active. */
export async function say(line: Line, body: string, kind = 'reply'): Promise<SendResult | undefined> {
  if (!line.address || line.status !== 'active') return;
  return sendTo(line.channel, line.address, body, { userId: line.user_id, lineId: line.id, kind });
}

function remember(line: Line, user: string, assistant: string): Turn[] {
  const at = nowIso();
  return [...(line.history ?? []), { role: 'user' as const, content: user.slice(0, 1500), at }, { role: 'assistant' as const, content: assistant.slice(0, 1500), at }].slice(-12);
}

/** How many times we've answered this address (as a stranger, or about a bad code) in the last hour. */
async function strangerReplies(channel: Channel, address: string): Promise<number> {
  const { count } = await db().from('text_messages').select('id', { count: 'exact', head: true })
    .eq('channel', channel).eq('address', address).eq('direction', 'out').in('kind', ['stranger', 'code'])
    .gte('created_at', new Date(Date.now() - 3600_000).toISOString());
  return count ?? 0;
}

/** Too many texts from one line: say so once, then go quiet until it calms down. */
async function limited(line: Line): Promise<boolean> {
  const { data } = await db().from('text_messages').select('created_at')
    .eq('line_id', line.id).eq('direction', 'in')
    .gte('created_at', new Date(Date.now() - 24 * 3600_000).toISOString())
    .order('id', { ascending: false }).limit(LIMIT_DAY + 5);
  const why = overLimit(((data as { created_at: string }[] | null) ?? []).map((r) => r.created_at));
  if (!why) return false;
  const { count } = await db().from('text_messages').select('id', { count: 'exact', head: true })
    .eq('line_id', line.id).eq('direction', 'out').eq('kind', 'limit')
    .gte('created_at', new Date(Date.now() - (why === 'day' ? 24 * 3600_000 : BURST_MS)).toISOString());
  if (!count) await say(line, why === 'day' ? SAY.dayLimit : SAY.slowDown, 'limit');
  return true;
}

/** Take the pending item off the line. Only one caller wins, so one YES does one thing once. */
async function claimAwaiting(lineId: string): Promise<boolean> {
  const { data } = await db().from('text_lines').update({ awaiting: null, updated_at: nowIso() })
    .eq('id', lineId).not('awaiting', 'is', null).select('id');
  return !!(data as unknown[] | null)?.length;
}

const verbFor = (a: Awaiting) => (a.kind === 'task' ? 'approve' : 'send');

/**
 * Handle one inbound message. `providerId` (Twilio MessageSid / Telegram update id)
 * makes a retried webhook harmless.
 */
export async function handleInbound(msg: { channel: Channel; address: string; body: string; providerId?: string; hasMedia?: boolean; media?: InMedia[] }): Promise<void> {
  const body = (msg.body || '').trim();
  if (msg.providerId) {
    const { count } = await db().from('text_messages').select('id', { count: 'exact', head: true })
      .eq('channel', msg.channel).eq('direction', 'in').eq('provider_id', msg.providerId);
    if ((count ?? 0) > 0) return;
  }
  const line = await lineFor(msg.channel, msg.address);
  await db().from('text_messages').insert({
    line_id: line?.id ?? null, channel: msg.channel, address: msg.address, direction: 'in',
    body: body.slice(0, 4000), provider_id: msg.providerId ?? null, kind: 'in',
  });
  const sms = msg.channel === 'sms';
  const intent = intentOf(body);
  const hasPhoto = !!msg.media?.length;

  // ---- linking a new phone / chat: "JOIN 123456", or just the six digits from a phone we don't know
  const code = intent.kind === 'join' ? intent.code : (!line || line.status !== 'active') ? bareCode(body) : null;
  if (code) {
    // Guessing codes gets a handful of tries an hour, then silence.
    if ((await strangerReplies(msg.channel, msg.address)) >= LIMIT_STRANGER) return;
    const res = await linkWithCode(msg.channel, msg.address, code);
    if (res.linked) return;
    // An SMS reply needs someone to bill: the director whose code just expired, or the sender's own line.
    await sendTo(msg.channel, msg.address, SAY.badCode(APP_URL), { userId: res.payer ?? line?.user_id ?? null, lineId: line?.id ?? null, kind: 'code' });
    return;
  }
  if (!line || line.status === 'pending') {
    if (intent.kind === 'stop' || intent.kind === 'autoreply') return;
    if ((await strangerReplies(msg.channel, msg.address)) >= 1) return; // one pointer an hour is plenty
    await sendTo(msg.channel, msg.address, SAY.stranger(APP_URL), { kind: 'stranger' });
    return;
  }

  // ---- STOP / START / HELP (carriers require these to work, always)
  if (intent.kind === 'stop') {
    const wasActive = line.status === 'active';
    await updateLine(line.id, { status: 'stopped', stopped_at: nowIso(), awaiting: null, history: closeAsk(line.history) });
    // An SMS keyword (STOP, UNSUBSCRIBE...) is confirmed by the carrier itself. Plain words
    // ("stop texting me") are not, so we send the one confirmation ourselves.
    if (wasActive && !(sms && carrierHandles(body))) await say(line, SAY.stopped(sms), 'system');
    return;
  }
  if (line.status === 'stopped') {
    if (intent.kind === 'start') {
      await updateLine(line.id, { status: 'active', stopped_at: null, awaiting: null });
      await say({ ...line, status: 'active' }, SAY.backOn, 'system');
    } else if (!sms && intent.kind === 'help' && line.address) {
      // SMS HELP is answered by the carrier; a stopped Telegram chat would otherwise hear nothing.
      await sendTo(line.channel, line.address, SAY.offReminder, { userId: line.user_id, lineId: line.id, kind: 'system' });
    }
    return;
  }
  if (intent.kind === 'autoreply') return; // a phone's "I'm driving" reply to our morning text
  const ctx = await ctxFor(line);
  if (intent.kind === 'help') { await say(line, SAY.help(ctx?.clubName ?? 'your club', sms), 'system'); return; }
  if (intent.kind === 'start') { await say(line, SAY.alreadyOn, 'system'); return; }
  if (await limited(line)) return;
  if (!ctx) { await say(line, SAY.noClub(APP_URL), 'system'); return; }

  // ---- pairing a ClubMode Connector (the program on the club computer shows the code)
  if (intent.kind === 'pair') {
    if (!MANAGER_ROLES.has(ctx.role)) { await say(line, SAY.managerOnly, 'system'); return; }
    const r = await claimPairing(intent.code, ctx.clubId, line.user_id);
    await say(line, r.ok ? SAY.paired(r.host, ctx.clubName) : SAY.pairFailed, 'system');
    return;
  }

  // ---- the list on demand
  if (intent.kind === 'menu') { await sendMenu(line, ctx); return; }
  if (intent.kind === 'quiet') {
    await updateLine(line.id, { morning: false, evening: false });
    await say(line, SAY.quiet, 'system');
    return;
  }
  if (intent.kind === 'loud') {
    // Only the morning text comes back: the evening recap stays however it was set (Darrin 11/29/26: no evening).
    await updateLine(line.id, { morning: true });
    await say(line, SAY.loud, 'system');
    return;
  }

  const pending = line.awaiting && fresh(line.awaiting.at, AWAITING_MS) ? line.awaiting : null;
  const askedYes = engineAsked(line.history, 'yes');
  let toEngine = intent.kind === 'text';

  // ---- "stop it": the thing we just asked about, or the texts themselves?
  if (intent.kind === 'stop_unclear') {
    if (pending) { if (await claimAwaiting(line.id)) await decideItem(line, ctx, pending, false); return; }
    if (askedYes) toEngine = true;
    else { await say(line, SAY.stopUnclear, 'system'); return; }
  }

  // ---- "thanks", "got it", a thumbs-up: not a yes, and usually needs no answer (each text costs them)
  if (intent.kind === 'thanks' && !hasPhoto) {
    if (pending) { await say(line, SAY.nudge(verbFor(pending)), 'system'); return; }
    if (askedYes) { await say(line, SAY.nudge('go ahead'), 'system'); return; }
    if (!engineAsked(line.history, 'question')) return;
    toEngine = true;
  }

  // ---- a number from the list
  if (intent.kind === 'number' && !hasPhoto) {
    const menu = line.menu ?? [];
    if (engineAsked(line.history, 'question') && !pending) toEngine = true; // "how many courts?" "4"
    else if (!menu.length || !fresh(menu[0].at, MENU_MS)) { await sendMenu(line, ctx, menu.length ? SAY.staleList : ''); return; }
    else {
      const item = menu.find((m) => m.n === intent.n);
      if (!item) { await say(line, SAY.noSuchNumber(intent.n, menu.map((m) => m.n)), 'system'); return; }
      await openItem(line, ctx, item);
      return;
    }
  }

  // ---- YES / SKIP: only ever answers the last thing we asked, and only while it's fresh
  if ((intent.kind === 'yes' || intent.kind === 'skip') && !hasPhoto) {
    const yes = intent.kind === 'yes';
    if (pending) {
      if (await claimAwaiting(line.id)) await decideItem(line, ctx, pending, yes);
      return;
    }
    if (line.awaiting) {
      // They opened this a while ago. Show it again before taking a yes; a late "no" just drops it.
      if (yes) { await reopen(line, ctx, line.awaiting); return; }
      await updateLine(line.id, { awaiting: null });
      await say(line, 'Skipped. Nothing sent.');
      return;
    }
    if (askedYes) toEngine = true;
    else { await say(line, SAY.nothingPending, 'system'); return; }
  }

  // ---- a photo: a receipt to reimburse, or something to read
  if (hasPhoto) {
    await handlePhoto(line, ctx, msg.media![0], body);
    return;
  }
  if (msg.hasMedia && !body) { await say(line, SAY.notAPhoto, 'system'); return; }
  if (intent.kind === 'empty') { await say(line, SAY.didntCatch, 'system'); return; }
  if (!toEngine) return;

  // ---- everything else: the agents
  try {
    await showTyping(line.channel, line.address!);
    const { data: who } = await db().auth.admin.getUserById(line.user_id);
    // Only recent turns ride along, so an old "Reply YES to send" can't be confirmed tomorrow.
    const history = recentTurns(line.history).map(({ role, content }) => ({ role, content }));
    const r = await withActiveClub(line.club_id, () =>
      runChat({ user: { id: line.user_id, email: who?.user?.email ?? null }, message: body.slice(0, 2000), history, page: '/proshop', channel: 'text' }),
    );
    if (r.ok) {
      await updateLine(line.id, { history: remember(line, body, r.text), awaiting: null });
      await say(line, r.text);
    } else {
      await updateLine(line.id, { awaiting: null, history: closeAsk(line.history) });
      await say(line, engineFailure(r, APP_URL, ctx.role === 'owner' || ctx.role === 'platform'), 'system');
    }
  } catch (e) {
    console.error('text staff engine failed', e);
    await say(line, SAY.snag, 'system');
  }
}

/** The numbered list, now. Replaces whatever list the line had. */
async function sendMenu(line: Line, ctx: ClubCtx, lead = '') {
  const h = await buildHuddle(ctx, { greeting: false });
  await updateLine(line.id, { menu: h.menu, awaiting: null, history: closeAsk(line.history) });
  await say(line, lead ? `${lead}\n${h.text}` : h.text, 'menu');
}

/** A photo texted in. Receipts go to the accountant after a YES; anything else is read back. */
async function handlePhoto(line: Line, ctx: ClubCtx, media: InMedia, caption: string) {
  await showTyping(line.channel, line.address!);
  const img = await fetchMedia(media).catch(() => null);
  if (!img) { await say(line, SAY.photoOpen, 'system'); return; }
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: ctx.timeZone }).format(new Date());
  const read = await readPhoto(img, today).catch((e) => { console.error('photo read failed', e); return null; });
  if (!read) { await say(line, SAY.photoRead, 'system'); return; }
  if (read.kind === 'receipt') {
    if (read.amount == null || !(read.amount > 0)) {
      const q = `That looks like a receipt from ${read.vendor || 'a store'}, but I can't read the total. What was the total?`;
      await updateLine(line.id, { awaiting: null, history: remember(line, caption || '[photo of a receipt]', q) });
      await say(line, q);
      return;
    }
    const ref0 = { vendor: read.vendor || 'Unknown vendor', date: read.date && /^\d{4}-\d{2}-\d{2}$/.test(read.date) ? read.date : today, amount: Math.round(read.amount * 100) / 100, description: (caption || read.description || 'Supplies').slice(0, 60) };
    const label = `${ref0.vendor}, ${ref0.date}, ${money(ref0.amount)}, ${ref0.description}`;
    // Filing a receipt runs on the club's own computer, and only Sleepy Hollow's is set up for it.
    // Any other club gets the truth, not a promise that never lands.
    if (ctx.clubId !== clubspotClubId()) {
      const m = SAY.receiptNotHere(label);
      await updateLine(line.id, { awaiting: null, history: remember(line, caption || '[photo of a receipt]', m) });
      await say(line, m);
      return;
    }
    const mediaId = await keepMedia(line.id, img);
    await ask(line, { n: 0, kind: 'receipt', ref: { ...ref0, mediaId }, label }, receiptAsk(label));
    return;
  }
  if (read.kind === 'signin') {
    const names = (read.names ?? []).slice(0, 40);
    const m = `${read.title ? read.title + ': ' : ''}I read ${names.length} name${names.length === 1 ? '' : 's'}: ${names.join(', ')}.\nWhich class and date is this for? I'll put the attendance on the board.`;
    await updateLine(line.id, { awaiting: null, history: remember(line, caption || '[photo of a sign-in sheet]', m) });
    await say(line, m);
    return;
  }
  const m = `${read.summary} What should I do with it?`;
  await updateLine(line.id, { awaiting: null, history: remember(line, caption || '[photo]', m) });
  await say(line, m);
}

const receiptAsk = (label: string) => `Receipt: ${label} (Tennis).\nReply YES and I'll send it to Edi for reimbursement, or SKIP.`;

/** The numbers still open on the line's list after `n` is dealt with. */
function leftAfter(line: Line, n: number): MenuItem[] {
  return (line.menu ?? []).filter((m) => m.n !== n && fresh(m.at, MENU_MS));
}

/** An item is settled: take it off the list and say what's next, so no reply is a dead end. */
async function settle(line: Line, n: number, text: string, kind = 'reply') {
  const left = n > 0 ? leftAfter(line, n) : [];
  if (n > 0) await updateLine(line.id, { menu: left });
  await say(line, text + SAY.left(left.map((m) => m.n)), kind);
}

/** Wait for a YES on this item, but only once the text that describes it has really gone out. */
async function ask(line: Line, item: Awaiting, text: string) {
  const sent = await say(line, text, 'item');
  if (sent?.ok) await updateLine(line.id, { awaiting: { ...item, at: nowIso() }, history: closeAsk(line.history) });
  else await updateLine(line.id, { awaiting: null });
}

/** A late YES: show the item again (as it stands now) rather than act on an old text. */
async function reopen(line: Line, ctx: ClubCtx, item: Awaiting) {
  if (item.kind === 'receipt') { await ask(line, item, `${SAY.shownAgain}\n${receiptAsk(item.label)}`); return; }
  await openItem(line, ctx, item, `${SAY.shownAgain}\n`);
}

/** Show one huddle item and what YES would do. */
async function openItem(line: Line, ctx: ClubCtx, item: MenuItem, lead = '') {
  if (item.kind === 'task') {
    const { data: t } = await ctx.db.from('proshop_tasks').select('*').eq('id', item.ref.id).eq('club_id', ctx.clubId).maybeSingle();
    if (!t || t.status !== 'proposed') { await updateLine(line.id, { awaiting: null }); await settle(line, item.n, SAY.decidedAlready(leftAfter(line, item.n).length > 0), 'system'); return; }
    const who = staffById(t.agent)?.name ?? 'Your agents';
    const head = `${who}: ${clip(String(t.text ?? ''), 300)}${t.money ? ` (${t.money})` : ''}`;
    const detail = t.detail ? `\n${clip(String(t.detail), 400)}` : '';
    if (t.money) {
      await updateLine(line.id, { awaiting: null, history: closeAsk(line.history) });
      await say(line, `${lead}${head}${detail}\n${SAY.moneyLink(APP_URL)}`, 'item');
      return;
    }
    await ask(line, item, `${lead}${head}${detail}\nReply YES to approve or SKIP.`);
    return;
  }
  const kind = item.kind === 'clinic_reminder' ? 'reminder' : 'spots_left';
  const c = await loadClinic(ctx.db, item.ref.program);
  if (!c || c.club.id !== ctx.clubId) { await updateLine(line.id, { awaiting: null }); await settle(line, item.n, `I can't find that clinic any more.`, 'system'); return; }
  const s = await senderFor(ctx);
  const prev = await sendClinic(ctx.db, { program: c.program, club: c.club, date: item.ref.date, kind, mode: 'preview', ownerId: ctx.userId, ...s });
  const when = clinicWhen(c.program, item.ref.date, c.club.timeZone);
  if (prev.mode !== 'preview' || !prev.count || (await alreadySent(ctx.db, c.program.id, item.ref.date, kind))) {
    await updateLine(line.id, { awaiting: null });
    await settle(line, item.n, `Nobody left to email for ${c.program.title} ${when.day}.`, 'system');
    return;
  }
  const who = kind === 'reminder' ? `the ${prev.count} signed up` : `${prev.count} regulars who haven't signed up`;
  await ask(line, item, `${lead}${c.program.title}, ${when.day} ${when.time}. ${kind === 'spots_left' ? `${prev.spotsLeft} spot${prev.spotsLeft === 1 ? '' : 's'} open. ` : ''}One email each to ${who}: "${prev.subject}".\nReply YES to send or SKIP.`);
}

/** The caller has already claimed the item (claimAwaiting), so this runs once per YES. */
async function decideItem(line: Line, ctx: ClubCtx, item: Awaiting, yes: boolean) {
  if (item.kind === 'receipt') {
    if (!yes) { await say(line, 'Skipped. Nothing sent.'); return; }
    if (!MANAGER_ROLES.has(ctx.role)) { await say(line, SAY.managerOnly, 'system'); return; }
    await queueJob({ kind: 'reimburse', input: { ...item.ref, notify: true }, clubId: ctx.clubId, userId: line.user_id, lineId: line.id });
    await say(line, `Filing it: ${item.label}. The club computer fills the form and emails Edi, CC you. I'll text you when it's sent.`);
    return;
  }
  if (!yes && item.kind !== 'task') { await settle(line, item.n, 'Skipped. Nothing sent.'); return; }
  if (!MANAGER_ROLES.has(ctx.role)) { await say(line, SAY.managerOnly, 'system'); return; }
  if (item.kind === 'task') {
    const status = yes ? 'approved' : 'declined';
    const { data } = await ctx.db.from('proshop_tasks')
      .update({ status, decided_at: nowIso(), decided_by: ctx.userId, updated_at: nowIso() })
      .eq('id', item.ref.id).eq('club_id', ctx.clubId).eq('status', 'proposed').is('money', null)
      .select('id').maybeSingle();
    await settle(line, item.n, data ? (yes ? 'Approved. Your agents are on it.' : 'Skipped.') : SAY.decidedAlready(leftAfter(line, item.n).length > 0));
    return;
  }
  const kind = item.kind === 'clinic_reminder' ? 'reminder' : 'spots_left';
  const c = await loadClinic(ctx.db, item.ref.program);
  if (!c || c.club.id !== ctx.clubId) { await settle(line, item.n, `I can't find that clinic any more. Nothing sent.`, 'system'); return; }
  // Sent from the web page (or by an earlier YES) in the meantime: never email the same people twice.
  if (await alreadySent(ctx.db, c.program.id, item.ref.date, kind)) { await settle(line, item.n, 'That one already went out. Nothing sent twice.'); return; }
  const s = await senderFor(ctx);
  const res = await sendClinic(ctx.db, { program: c.program, club: c.club, date: item.ref.date, kind, mode: 'live', ownerId: ctx.userId, ...s, sentBy: ctx.userId });
  if (res.mode !== 'live') { await say(line, `That didn't send. Nothing went out. Reply ${item.n} to try again.`); return; }
  const held = res.creditLimited ? ' Some are on hold until your club has a card on file.' : '';
  await settle(line, item.n, `Sent ${res.sent} email${res.sent === 1 ? '' : 's'}, one each.${res.failures.length ? ` ${res.failures.length} failed.` : ''}${held}`);
}

async function senderFor(ctx: ClubCtx) {
  const { data } = await ctx.db.auth.admin.getUserById(ctx.userId);
  const u = data?.user;
  const name = (u?.user_metadata as any)?.full_name || (u?.user_metadata as any)?.name || ctx.clubName;
  return { replyTo: u?.email || '', senderName: String(name) };
}

/**
 * A code from /text, sent in from the phone or chat that should be linked.
 * One text back: the welcome and the first list together (a director pays per text).
 */
async function linkWithCode(channel: Channel, address: string, code: string): Promise<{ linked: boolean; payer?: string }> {
  const { data } = await db()
    .from('text_lines')
    .select('*')
    .eq('channel', channel)
    .eq('link_code', code)
    .maybeSingle();
  const line = data as Line | null;
  if (!line) return { linked: false };
  if (!line.link_expires_at || Date.parse(line.link_expires_at) <= Date.now()) return { linked: false, payer: line.user_id };
  // One phone runs one director's line: free it from any older line first.
  await db().from('text_lines').update({ status: 'stopped', address: null, updated_at: nowIso() })
    .eq('channel', channel).eq('address', address).neq('id', line.id);
  const linked: Line = { ...line, address, status: 'active', history: [], awaiting: null };
  const ctx = await ctxFor(linked);
  const h = ctx ? await buildHuddle(ctx, { greeting: false }) : null;
  await updateLine(line.id, {
    address, status: 'active', link_code: null, link_expires_at: null, verified_at: nowIso(), stopped_at: null,
    menu: h?.menu ?? [], awaiting: null, history: [],
  });
  // The list without its own first line: the welcome already says who this is.
  await say(linked, SAY.welcome(ctx?.clubName ?? 'club', h ? h.text.split('\n').slice(1) : [], channel === 'sms', !!line.evening), 'system');
  return { linked: true };
}

/** Heads-ups from Secretary (rain on a match day, unbooked courts, junior billing) not yet texted to this line. */
async function newAlerts(line: Line): Promise<{ id: string; text: string }[]> {
  const base = process.env.SECRETARY_TEXT_URL, key = process.env.SECRETARY_TEXT_SECRET;
  if (!base || !key) return [];
  const { data } = await db().auth.admin.getUserById(line.user_id);
  if (!isPlatformOwnerEmail(data?.user?.email)) return [];
  let alerts: { id: string; text: string }[] = [];
  try {
    const r = await fetch(base.replace(/\/text$/, '/alerts'), { headers: { authorization: `Bearer ${key}` }, cache: 'no-store', signal: AbortSignal.timeout(20_000) });
    alerts = ((await r.json().catch(() => null)) as { alerts?: typeof alerts } | null)?.alerts ?? [];
  } catch { return []; }
  const sent = new Set(line.sent_alerts ?? []);
  return alerts.filter((a) => a?.id && !sent.has(a.id));
}

async function markAlertsSent(line: Line, ids: string[]) {
  if (!ids.length) return;
  const all = [...(line.sent_alerts ?? []), ...ids].slice(-300);
  line.sent_alerts = all;
  await updateLine(line.id, { sent_alerts: all });
}

/** Strip the "ClubMode:" prefix so alerts read cleanly inside one combined text. */
const bare = (t: string) => t.replace(/^clubmode:\s*/i, '').trim();
const NL = '\n';

/** The platform owner's morning briefing from Secretary (secretary-dc.vercel.app), or null. */
async function secretaryBriefing(userId: string): Promise<string | null> {
  const url = process.env.SECRETARY_TEXT_URL, key = process.env.SECRETARY_TEXT_SECRET;
  if (!url || !key) return null;
  const { data } = await db().auth.admin.getUserById(userId);
  if (!isPlatformOwnerEmail(data?.user?.email)) return null;
  try {
    const r = await fetch(url, { headers: { authorization: `Bearer ${key}` }, cache: 'no-store', signal: AbortSignal.timeout(20_000) });
    const j = (await r.json().catch(() => null)) as { text?: string } | null;
    return r.ok && j?.text ? j.text : null;
  } catch {
    return null;
  }
}

/**
 * The scheduled texts. Called every hour; sends each line's huddle at 7am and recap at 6pm, its club's time.
 * `only` is for scripts and tests: one line by id, so a test run can never text a real director.
 */
export async function tick(now = new Date(), opts: { only?: string } = {}): Promise<{ morning: number; evening: number; errors: string[] }> {
  let q = db().from('text_lines').select('*').eq('status', 'active').not('address', 'is', null);
  if (opts.only) q = q.eq('id', opts.only);
  const { data } = await q.limit(1000);
  const out = { morning: 0, evening: 0, errors: [] as string[] };
  for (const line of (data as Line[] | null) ?? []) {
    try {
      const ctx = await ctxFor(line);
      if (!ctx) continue;
      const hour = Number(new Intl.DateTimeFormat('en-US', { timeZone: ctx.timeZone, hour: 'numeric', hourCycle: 'h23' }).format(now));
      const today = new Intl.DateTimeFormat('en-CA', { timeZone: ctx.timeZone }).format(now);
      if (line.morning && hour >= 7 && hour < 11 && line.last_morning !== today) {
        // ONE text each morning (Darrin 11/29/26: he pays per text, so never three).
        // Secretary briefing first, then only the huddle lines that need him, then any new alerts.
        const brief = await secretaryBriefing(line.user_id);
        const h = await buildHuddle(ctx);
        const alerts = await newAlerts(line);
        const parts: string[] = [];
        if (brief) {
          parts.push(brief.trim());
          if (h.rest.length) parts.push(h.rest.join(NL));
        } else {
          parts.push(h.text);
        }
        for (const a of alerts) parts.push(bare(a.text));
        parts.push(tipOfTheDay(ctx.clubId, today));
        // A new list replaces the old one and closes any question still open from before:
        // a YES to this text can only be about this text.
        await updateLine(line.id, { menu: h.menu, awaiting: null, history: closeAsk(line.history), last_morning: today });
        await say(line, parts.join(NL), 'huddle');
        await markAlertsSent(line, alerts.map((a) => a.id));
        out.morning++;
      } else if (hour >= 7 && hour <= 20) {
        // Later in the day: any new alerts go out together as one text.
        const alerts = await newAlerts(line);
        if (alerts.length) {
          await updateLine(line.id, { awaiting: null, history: closeAsk(line.history) });
          await say(line, alerts.map((a) => bare(a.text)).join(NL), 'alert');
          await markAlertsSent(line, alerts.map((a) => a.id));
        }
      }
      if (line.evening && hour >= 18 && hour < 22 && line.last_evening !== today) {
        await updateLine(line.id, { last_evening: today });
        const since = new Date(now.getTime() - 14 * 3600_000).toISOString();
        const recap = await buildRecap(ctx, since);
        if (recap) {
          await updateLine(line.id, { awaiting: null, history: closeAsk(line.history) });
          await say(line, recap, 'recap');
          out.evening++;
        }
      }
    } catch (e) {
      out.errors.push(`${line.id}: ${(e as Error).message}`);
    }
  }
  return out;
}

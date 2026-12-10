/*
 * What a director's text MEANS, and the exact words the agents text back.
 *
 * Pure functions only (no database, no network) so every rule here is unit-tested.
 * The design test is "Hunter": a director who avoids web pages and sign-ups. Every
 * text we send must be readable at a red light and answerable with one word, and a
 * stray "ok" must never send an email blast.
 */

export type Intent =
  | { kind: 'empty' }
  | { kind: 'stop' }        // a carrier opt-out keyword, or a plain-words opt-out ("stop texting me")
  | { kind: 'stop_unclear' } // "stop it": stop the texts, or stop the thing we just asked about?
  | { kind: 'start' }
  | { kind: 'help' }
  | { kind: 'menu' }
  | { kind: 'quiet' }
  | { kind: 'loud' }
  | { kind: 'yes' }
  | { kind: 'skip' }
  | { kind: 'thanks' }      // "thanks", "got it", a thumbs-up: needs no answer
  | { kind: 'autoreply' }   // a phone's "I'm driving" auto-reply: never answer it
  | { kind: 'number'; n: number }
  | { kind: 'join'; code: string }
  | { kind: 'pair'; code: string }
  | { kind: 'text' };

/** The opt-out words US carriers and Twilio act on by themselves. Exact match only. */
const STOP_KEYWORD = /^(stop|stopall|unsubscribe|cancel|end|quit|revoke|optout)$/;
/** Plain-words opt-outs. Carriers expect these to be honoured too. */
const STOP_PLAIN = /^(please )?(stop all|opt out|opt-out|stop (texting|messaging|sending|contacting)( me)?( these| this)?( texts| messages)?|stop (the|these|all|all the) (texts|messages)|unsubscribe me|opt me out|remove me|take me off( this| the| your)?( list)?|(do not|dont|don't) (text|message|contact) me( again| anymore)?|no more (texts|messages)|leave me alone)( please)?$/;
/** Could mean "stop texting me" or "stop what you're doing". We ask rather than guess. */
const STOP_UNCLEAR = /^(please )?stop( it| that| this| now)?( please)?$/;
const START = /^(start|unstop|resume|yes start)$/;
const HELP = /^(help|info|\?|help me|commands)$/;
const MENU = /^(menu|huddle|today|list|more|whats? ?next|next|what needs me|what do you need)$/;
const QUIET = /^(quiet|pause|mute)$/;
const LOUD = /^(loud|unpause|unmute)$/;
const YES = /^(y|yes|yep|yeah|yup|ok|okay|k|send|send it|do it|go|go ahead|approve|approved|confirm|sure|yes please|ok yes|please do)$/;
const SKIP = /^(n|no|nope|nah|skip|pass|not now|decline|cancel that|no thanks|no thank you|dont|don't|dont send|don't send)$/;
const THANKS = /^(thanks|thank you|thx|ty|thanks!|got it|great|perfect|cool|nice|awesome|sounds good|good|will do|thank u|thanks a lot|thanks so much|gotcha|k thanks|ok thanks|okay thanks|ok thank you|ok great|ok cool)$/;
/** Only thumbs, hearts, smiles and the like. */
const EMOJI_ONLY = /^[\p{Extended_Pictographic}\p{Emoji_Modifier}‍️\s]+$/u;
const AUTOREPLY = /(i'?m driving|driving with (do not disturb|focus)|do not disturb while driving|sent from my (car|watch)|auto[- ]?reply|automatic reply|out of (the )?office|i'?ll see your message when i get where i'?m going|sharing focus status)/;

/** True when the carrier/Twilio has already acted on this opt-out and sent its own confirmation. */
export const carrierHandles = (body: string): boolean => STOP_KEYWORD.test((body || '').trim().toLowerCase());

/** Lower-case, one space between words, no trailing punctuation. */
export function tidy(body: string): string {
  return (body || '')
    .normalize('NFKC')
    .replace(/[‘’]/g, "'")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/[.!,]+$/g, '')
    .trim();
}

export function intentOf(body: string): Intent {
  const raw = (body || '').trim();
  if (!raw) return { kind: 'empty' };
  const t = tidy(raw);
  if (!t) return { kind: 'empty' };

  // Opt-out keywords win over everything: the carrier has already acted on them.
  if (STOP_KEYWORD.test(t) || STOP_PLAIN.test(t)) return { kind: 'stop' };
  if (STOP_UNCLEAR.test(t)) return { kind: 'stop_unclear' };
  if (AUTOREPLY.test(t)) return { kind: 'autoreply' };

  // "JOIN 123456", "join123456", "/start abc", "JOIN 123 456".
  const join = raw.match(/^(?:\/start\s+|join\s*[:#]?\s+)([A-Za-z0-9_-]{6,24})$/i) ?? raw.match(/^join\s*[:#]?\s*(\d{6})$/i) ?? raw.match(/^join\s*[:#]?\s*(\d{3})[\s-](\d{3})$/i);
  if (join) return { kind: 'join', code: join[2] ? join[1] + join[2] : join[1] };
  const pair = raw.match(/^connect\s*[:#]?\s*(\d{3})[\s-]?(\d{3})$/i);
  if (pair) return { kind: 'pair', code: pair[1] + pair[2] };

  if (START.test(t)) return { kind: 'start' };
  if (HELP.test(t)) return { kind: 'help' };
  if (MENU.test(t.replace(/\?+$/, '').replace(/'/g, ''))) return { kind: 'menu' };
  if (QUIET.test(t)) return { kind: 'quiet' };
  if (LOUD.test(t)) return { kind: 'loud' };
  const num = t.match(/^#?(\d{1,2})[.)]?$/);
  if (num) return { kind: 'number', n: Number(num[1]) };
  if (YES.test(t)) return { kind: 'yes' };
  if (SKIP.test(t)) return { kind: 'skip' };
  if (THANKS.test(t) || EMOJI_ONLY.test(raw)) return { kind: 'thanks' };
  return { kind: 'text' };
}

/** A bare six digits: the JOIN code typed without the word JOIN. Only meaningful from an unlinked phone. */
export const bareCode = (body: string): string | null => (body || '').trim().match(/^(\d{3})[\s-]?(\d{3})$/)?.slice(1, 3).join('') ?? null;

// ---------------------------------------------------------------- freshness

/** A YES answers the item we showed only for this long. After that we show it again first. */
export const AWAITING_MS = 2 * 3600_000;
/** A numbered list is good for the day it was sent. Older than this and "2" gets today's list instead. */
export const MENU_MS = 18 * 3600_000;
/** A bare YES reaches the agents engine only if it asked for one this recently. */
export const ASK_MS = 30 * 60_000;
/** Turns older than this are not replayed to the agents engine, so an old preview can't be confirmed. */
export const HISTORY_MS = 2 * 3600_000;

export const fresh = (at: string | null | undefined, ms: number, now = Date.now()): boolean => {
  if (!at) return false;
  const t = Date.parse(at);
  return Number.isFinite(t) && now - t >= 0 && now - t <= ms;
};

export interface Turn { role: 'user' | 'assistant'; content: string; at?: string; closed?: boolean }

/** Only the recent turns go to the agents engine. */
export const recentTurns = (history: Turn[] | null | undefined, now = Date.now()): Turn[] =>
  (history ?? []).filter((t) => fresh(t.at, HISTORY_MS, now));

/**
 * Did the agents engine just ask something this reply could answer? True only when its
 * message was the last thing we said (nothing else has been texted since) and it is recent.
 * `want` narrows it: a YES needs a "reply YES" ask, a number needs a question.
 */
export function engineAsked(history: Turn[] | null | undefined, want: 'yes' | 'question', now = Date.now()): boolean {
  const last = (history ?? [])[(history ?? []).length - 1];
  if (!last || last.role !== 'assistant' || last.closed || !fresh(last.at, ASK_MS, now)) return false;
  return want === 'yes' ? /\byes\b/i.test(last.content) : /\?/.test(last.content);
}

/** We texted something else (a list, an item, an alert): an earlier ask is no longer the open question. */
export function closeAsk<T extends Turn>(history: T[] | null | undefined): T[] {
  const h = [...(history ?? [])];
  if (h.length && !h[h.length - 1].closed) h[h.length - 1] = { ...h[h.length - 1], closed: true };
  return h;
}

// ---------------------------------------------------------------- limits

/** One line may send this many texts before the agents stop answering for a while. */
export const LIMIT_BURST = 12;          // in BURST_MS
export const BURST_MS = 5 * 60_000;
export const LIMIT_DAY = 150;           // in 24 hours
/** Someone we don't know gets this many answers an hour (wrong codes, strangers, bots). */
export const LIMIT_STRANGER = 5;

/** `times` are when this line's recent inbound texts arrived (this one included). */
export function overLimit(times: (string | number)[], now = Date.now()): 'burst' | 'day' | null {
  const ms = times.map((t) => (typeof t === 'number' ? t : Date.parse(t))).filter((t) => Number.isFinite(t));
  if (ms.filter((t) => now - t <= 24 * 3600_000).length > LIMIT_DAY) return 'day';
  if (ms.filter((t) => now - t <= BURST_MS).length > LIMIT_BURST) return 'burst';
  return null;
}

// ---------------------------------------------------------------- words we send

export const SUPPORT_EMAIL = 'hello@clubmode.ai';
const host = (appUrl: string) => appUrl.replace(/^https?:\/\//, '');
const list = (ns: number[]) => (ns.length <= 1 ? ns.join('') : `${ns.slice(0, -1).join(', ')} or ${ns[ns.length - 1]}`);
export const clip = (s: string, n: number) => (s.length <= n ? s : s.slice(0, n - 1).trimEnd() + '…');

export const SAY = {
  help: (club: string, sms: boolean) =>
    `ClubMode agents line for ${club}. Text me what you need in plain words. MENU shows what needs you. QUIET pauses the morning text. ` +
    `${sms ? 'STOP ends all texts. Msg & data rates may apply. ' : 'STOP turns me off here. '}Help: ${SUPPORT_EMAIL}`,
  stranger: (appUrl: string) => `This line is for club directors on ClubMode. To connect this phone, open ${host(appUrl)}/text and tap Connect my phone.`,
  badCode: (appUrl: string) => `That code didn't work. Codes last 30 minutes. For a new one, open ${host(appUrl)}/text and tap Connect my phone.`,
  welcome: (club: string, huddleLines: string[], sms: boolean, evening: boolean) =>
    [
      `You're connected to your ${club} agents.`,
      ...huddleLines,
      `I'll text you like this each morning at 7${evening ? ', and a short recap on busy evenings' : ''}. ` +
        (sms ? 'Msg & data rates may apply. Reply HELP for help, STOP to stop.' : 'Send HELP for help, STOP to turn me off.'),
    ].join('\n'),
  stopped: (sms: boolean) => (sms
    ? `You're unsubscribed from ClubMode agent texts. No more messages will be sent. Reply START to turn them back on.`
    : `Stopped. I won't message you here. Send START to turn me back on.`),
  stopUnclear: `Do you want me to stop texting you? Reply STOP to end all texts, or QUIET to pause just the morning text.`,
  offReminder: `Texts are off. Send START to turn me back on.`,
  backOn: `You're back on. I'll text you each morning with what needs you. Reply MENU to see it now.`,
  alreadyOn: `You're already on. Reply MENU to see what needs you.`,
  noClub: (appUrl: string) => `I can't reach your club from this phone any more. To fix it, open ${host(appUrl)}/text and tap Connect my phone.`,
  paired: (hostName: string, club: string) =>
    `Done. ${hostName} is now ${club}'s club computer. One more step: on that computer, sign in to your club software once (the ClubMode window shows the button). Then text me anything.`,
  pairFailed: `That code didn't work. Codes run out after a few minutes. Open ClubMode on your club computer for a new one, then text CONNECT and the code.`,
  managerOnly: `Only the club owner or director can say yes to that.`,
  quiet: `OK, no more morning texts. I'm still here whenever you text me. Reply LOUD to turn them back on.`,
  loud: `Your morning text is back on. See you at 7.`,
  nothingPending: `Nothing is waiting on a yes right now. Reply MENU to see what needs you.`,
  nudge: (verb: string) => `Reply YES to ${verb}, or SKIP.`,
  noSuchNumber: (n: number, have: number[]) => `There's no ${n} on your list. Reply ${list(have)}.`,
  staleList: `That list is from earlier. Here's what needs you now:`,
  shownAgain: `That was a while ago, so here it is again:`,
  /** `more`: other numbers are still open, so the "what's left" line follows and MENU isn't needed. */
  decidedAlready: (more: boolean) => (more ? `That one was already decided.` : `That one was already decided. Reply MENU to check your list.`),
  /** What to add after a decision so the director is never left at a dead end. */
  left: (ns: number[]) => (ns.length ? `\n${ns.length} more: reply ${list(ns)}.` : ''),
  moneyLink: (appUrl: string) => `This one involves money, so I can't take a YES by text. Approve it here: ${appUrl}/proshop`,
  slowDown: `That's a lot of texts at once. Give me a few minutes, then try again.`,
  dayLimit: `You've hit today's limit for texts to your agents. I'll be back tomorrow morning. Urgent? ${SUPPORT_EMAIL}`,
  didntCatch: `I didn't catch that. Text me what you need in words, or reply MENU.`,
  notAPhoto: `I can only read photos and words right now (no videos, voice notes or files). Send a photo, or type it out.`,
  photoOpen: `I couldn't open that photo. Try sending it again.`,
  photoRead: `I couldn't read that one. Try a sharper photo, or tell me what it is.`,
  receiptNotHere: (what: string) => `That looks like a receipt: ${what}. I can't file receipts for your club yet. Anything else I can do with it?`,
  snag: `I hit a snag on my end. Nothing was changed. Try that again in a minute.`,
  needsCard: (appUrl: string, owner: boolean) => (owner
    ? `I can't answer that yet: your club needs a card on file first (a few cents per answer). Add it at ${host(appUrl)}/text. Your morning list and MENU still work.`
    : `I can't answer that yet: your club needs a card on file, and only the club owner can add it. Your morning list and MENU still work.`),
  overBudget: `Your club hit its monthly spending limit, so I'm paused for questions until it's raised or the month ends. Your morning list and MENU still work.`,
};

/** The staff engine's failure, in words that fit a text. Never a technical message. */
export function engineFailure(r: { status: number; message: string }, appUrl: string, owner: boolean): string {
  if (r.status === 402) return /limit/i.test(r.message) ? SAY.overBudget : SAY.needsCard(appUrl, owner);
  return SAY.snag;
}

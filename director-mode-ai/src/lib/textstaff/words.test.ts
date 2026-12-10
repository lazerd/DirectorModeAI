import { describe, expect, it } from 'vitest';
import {
  ASK_MS, AWAITING_MS, HISTORY_MS, LIMIT_BURST, LIMIT_DAY, SAY, bareCode, carrierHandles, clip, closeAsk, engineAsked,
  engineFailure, fresh, intentOf, overLimit, recentTurns, tidy, type Turn,
} from './words';

const kind = (s: string) => intentOf(s).kind;

describe('what a text means', () => {
  it('reads the one-word replies however they are typed', () => {
    for (const s of ['YES', 'yes', 'Yes.', ' y ', 'yep', 'OK', 'Okay!', 'send it', 'Sure', 'go ahead', 'yes please']) expect(kind(s), s).toBe('yes');
    for (const s of ['no', 'N', 'Skip', 'SKIP.', 'not now', 'nope', 'no thanks', "don't send", 'cancel that']) expect(kind(s), s).toBe('skip');
    for (const s of ['MENU', 'menu', 'Menu.', 'today', 'list', 'what needs me?', "what's next?", 'more']) expect(kind(s), s).toBe('menu');
    for (const s of ['HELP', 'help', '?', 'info']) expect(kind(s), s).toBe('help');
    expect(kind('QUIET')).toBe('quiet');
    expect(kind('loud')).toBe('loud');
    expect(kind('START')).toBe('start');
  });

  it('reads a number from the list, and nothing longer', () => {
    expect(intentOf('2')).toEqual({ kind: 'number', n: 2 });
    expect(intentOf('#3')).toEqual({ kind: 'number', n: 3 });
    expect(intentOf('1.')).toEqual({ kind: 'number', n: 1 });
    expect(intentOf('2)')).toEqual({ kind: 'number', n: 2 });
    expect(kind('123')).toBe('text');
    expect(kind('2 courts')).toBe('text');
  });

  it('never takes thanks, a thumbs-up or small talk for a yes', () => {
    for (const s of ['thanks', 'Thank you!', 'thx', 'got it', 'great', 'perfect', 'sounds good', '👍', '👍🏽', '🙏', '❤️', 'ok thanks', 'cool']) expect(kind(s), s).toBe('thanks');
    for (const s of ['yes but only the ladies', 'ok so what about Friday', 'send it to Carrie instead', 'no wait']) expect(kind(s), s).toBe('text');
  });

  it('honours every carrier opt-out keyword and plain-words opt-outs', () => {
    for (const s of ['STOP', 'stop', 'Stop.', 'STOPALL', 'unsubscribe', 'CANCEL', 'end', 'quit', 'REVOKE', 'optout']) {
      expect(kind(s), s).toBe('stop');
      expect(carrierHandles(s.replace('.', '')), s).toBe(true);
    }
    for (const s of ['stop texting me', 'Please stop texting me', 'stop sending me these texts', 'stop the texts', 'unsubscribe me', 'opt out', 'remove me', "don't text me", 'dont text me again', 'no more texts', 'leave me alone', 'stop all']) {
      expect(kind(s), s).toBe('stop');
      expect(carrierHandles(s), s).toBe(false);
    }
  });

  it('asks instead of guessing when "stop" could mean the task', () => {
    for (const s of ['stop it', 'Stop that', 'please stop', 'stop this']) expect(kind(s), s).toBe('stop_unclear');
    // An instruction to the staff is not an opt-out.
    for (const s of ['stop the Friday reminder', 'stop sending reminders to the B team', 'cancel the Tuesday clinic', 'end the season early?']) expect(kind(s), s).toBe('text');
  });

  it('reads the linking code in every way a thumb types it', () => {
    expect(intentOf('JOIN 123456')).toEqual({ kind: 'join', code: '123456' });
    expect(intentOf('join123456')).toEqual({ kind: 'join', code: '123456' });
    expect(intentOf('Join 123 456')).toEqual({ kind: 'join', code: '123456' });
    expect(intentOf('JOIN: 123456')).toEqual({ kind: 'join', code: '123456' });
    expect(intentOf('/start AbC_dEf-123x')).toEqual({ kind: 'join', code: 'AbC_dEf-123x' });
    expect(bareCode('123456')).toBe('123456');
    expect(bareCode(' 123 456 ')).toBe('123456');
    expect(bareCode('12345')).toBeNull();
    expect(bareCode('call 123456')).toBeNull();
    expect(kind('joining us tomorrow?')).toBe('text');
    expect(kind('joinery')).toBe('text');
  });

  it('reads the club-computer pairing code', () => {
    expect(intentOf('CONNECT 654321')).toEqual({ kind: 'pair', code: '654321' });
    expect(intentOf('connect 654 321')).toEqual({ kind: 'pair', code: '654321' });
    expect(kind('connect me with the pro')).toBe('text');
  });

  it("ignores a phone's own auto-reply", () => {
    expect(kind("I'm driving with Do Not Disturb While Driving turned on. I'll see your message when I get where I'm going.")).toBe('autoreply');
    expect(kind('Automatic reply: out of office until Monday')).toBe('autoreply');
  });

  it('treats nothing as nothing', () => {
    expect(kind('')).toBe('empty');
    expect(kind('   ')).toBe('empty');
    expect(kind('...')).toBe('empty');
    expect(tidy("  It’s   OK!! ")).toBe("it's ok");
  });
});

describe('a YES only answers a fresh question', () => {
  const now = Date.parse('2026-11-29T18:00:00Z');
  const ago = (ms: number) => new Date(now - ms).toISOString();
  const ask = (ms: number, extra: Partial<Turn> = {}): Turn[] => [
    { role: 'user', content: 'email the camp', at: ago(ms) },
    { role: 'assistant', content: 'Goes to 14 families. Reply YES to send.', at: ago(ms), ...extra },
  ];

  it('accepts a yes right after the staff asked for one', () => {
    expect(engineAsked(ask(60_000), 'yes', now)).toBe(true);
  });
  it('refuses once the ask is old, closed, or was never a yes question', () => {
    expect(engineAsked(ask(ASK_MS + 1000), 'yes', now)).toBe(false);
    expect(engineAsked(ask(60_000, { closed: true }), 'yes', now)).toBe(false);
    expect(engineAsked([{ role: 'assistant', content: 'Courts 1-4 are booked Friday.', at: ago(1000) }], 'yes', now)).toBe(false);
    expect(engineAsked([], 'yes', now)).toBe(false);
    expect(engineAsked(ask(60_000, { at: undefined }), 'yes', now)).toBe(false); // turns saved before timestamps existed
  });
  it('lets a number answer a question, not a statement', () => {
    expect(engineAsked([{ role: 'assistant', content: 'How many courts?', at: ago(1000) }], 'question', now)).toBe(true);
    expect(engineAsked([{ role: 'assistant', content: 'Done.', at: ago(1000) }], 'question', now)).toBe(false);
  });
  it('closeAsk marks only the last turn and leaves the original alone', () => {
    const h = ask(1000);
    const c = closeAsk(h);
    expect(c[1].closed).toBe(true);
    expect(c[0].closed).toBeUndefined();
    expect(h[1].closed).toBeUndefined();
    expect(closeAsk(null)).toEqual([]);
  });
  it('drops old turns before they reach the staff engine', () => {
    const h: Turn[] = [...ask(HISTORY_MS + 60_000), ...ask(5 * 60_000)];
    expect(recentTurns(h, now)).toHaveLength(2);
    expect(recentTurns([{ role: 'user', content: 'legacy, no time' }], now)).toHaveLength(0);
  });
  it('knows fresh from stale, and never trusts a time in the future', () => {
    expect(fresh(ago(AWAITING_MS - 1000), AWAITING_MS, now)).toBe(true);
    expect(fresh(ago(AWAITING_MS + 1000), AWAITING_MS, now)).toBe(false);
    expect(fresh(new Date(now + 60_000).toISOString(), AWAITING_MS, now)).toBe(false);
    expect(fresh(undefined, AWAITING_MS, now)).toBe(false);
    expect(fresh('not a date', AWAITING_MS, now)).toBe(false);
  });
});

describe('limits', () => {
  const now = Date.parse('2026-11-29T18:00:00Z');
  it('allows a normal burst and stops a flood', () => {
    const burst = (n: number) => Array.from({ length: n }, (_, i) => now - i * 1000);
    expect(overLimit(burst(LIMIT_BURST), now)).toBeNull();
    expect(overLimit(burst(LIMIT_BURST + 1), now)).toBe('burst');
  });
  it('stops a slow all-day drip too', () => {
    const drip = Array.from({ length: LIMIT_DAY + 1 }, (_, i) => now - i * 9 * 60_000);
    expect(overLimit(drip, now)).toBe('day');
  });
  it('forgets texts from yesterday', () => {
    const old = Array.from({ length: 500 }, (_, i) => now - 25 * 3600_000 - i * 1000);
    expect(overLimit(old, now)).toBeNull();
  });
});

describe('the words we send', () => {
  const every = [
    SAY.help('Belvedere TC', true), SAY.help('Belvedere TC', false), SAY.stranger('https://clubmode.ai'), SAY.badCode('https://clubmode.ai'),
    SAY.stopped(true), SAY.stopped(false), SAY.stopUnclear, SAY.offReminder, SAY.backOn, SAY.alreadyOn, SAY.noClub('https://clubmode.ai'),
    SAY.paired('FRONT-DESK', 'Belvedere TC'), SAY.pairFailed, SAY.managerOnly, SAY.quiet, SAY.loud, SAY.nothingPending, SAY.nudge('send'),
    SAY.noSuchNumber(7, [1, 2, 3]), SAY.staleList, SAY.shownAgain, SAY.decidedAlready(true), SAY.decidedAlready(false), SAY.moneyLink('https://clubmode.ai'), SAY.slowDown,
    SAY.dayLimit, SAY.didntCatch, SAY.notAPhoto, SAY.photoOpen, SAY.photoRead, SAY.receiptNotHere('Costco, 2026-11-29, $41.20, Team drinks'),
    SAY.snag, SAY.needsCard('https://clubmode.ai', true), SAY.needsCard('https://clubmode.ai', false), SAY.overBudget,
  ];

  it('fits every fixed message in two SMS segments', () => {
    for (const m of every) expect(m.length, m).toBeLessThanOrEqual(306 - 'ClubMode: '.length);
  });
  it('uses no technical words', () => {
    for (const m of every) expect(m, m).not.toMatch(/\b(API|webhook|token|error code|null|undefined|database|server|JPG|PNG|Ask Claude|10DLC|opt-?in|huddle)\b/i);
  });
  it('never offers a carrier opt-out word as a way to say no', () => {
    // "cancel", "end" and "quit" unsubscribe the phone at the carrier. Our prompts must not invite them.
    for (const m of every) expect(m, m).not.toMatch(/\b(reply|text|send) (cancel|end|quit)\b/i);
  });
  it('always leaves a next step unless the conversation is over', () => {
    const done = new Set([SAY.decidedAlready(true), SAY.stopped(true), SAY.stopped(false), SAY.managerOnly, SAY.loud, SAY.overBudget, SAY.needsCard('https://clubmode.ai', false)]);
    for (const m of every) if (!done.has(m)) expect(m, m).toMatch(/reply|text me|text connect|send |open |try |tell me|anything else|here it is|here's what|approve it|give me|tomorrow|add it at|@|START|STOP/i);
  });
  it('gives HELP the brand, the opt-out and a contact, as carriers require', () => {
    const h = SAY.help('Belvedere TC', true);
    expect(h).toMatch(/ClubMode/);
    expect(h).toMatch(/STOP/);
    expect(h).toMatch(/hello@clubmode\.ai/);
    expect(h).toMatch(/rates may apply/i);
    expect(h).not.toMatch(/https?:/);
  });
  it('welcomes in one text with the list, the schedule and the opt-out', () => {
    const w = SAY.welcome('Belvedere TC', ['1 thing needs you:', '1) Front Desk: reply to the newest parent email', 'Reply 1 to see it, or text me anything.'], true, false);
    expect(w.split('\n')[0]).toBe("You're connected to your Belvedere TC agents.");
    expect(w).toMatch(/Reply 1 to see it/);
    expect(w).toMatch(/each morning at 7\./);
    expect(w).toMatch(/Msg & data rates may apply\. Reply HELP for help, STOP to stop\.$/);
    expect(w).not.toMatch(/evening/);
    expect(SAY.welcome('X', [], false, true)).toMatch(/recap on busy evenings/);
  });
  it('says what is left after a decision', () => {
    expect(SAY.left([])).toBe('');
    expect(SAY.left([2])).toBe('\n1 more: reply 2.');
    expect(SAY.left([2, 3, 5])).toBe('\n3 more: reply 2, 3 or 5.');
    expect(SAY.noSuchNumber(7, [1, 2])).toBe("There's no 7 on your list. Reply 1 or 2.");
  });
  it('turns engine failures into plain words', () => {
    expect(engineFailure({ status: 503, message: 'Assistant not configured (missing ANTHROPIC_API_KEY).' }, 'https://clubmode.ai', true)).toBe(SAY.snag);
    expect(engineFailure({ status: 402, message: 'Ask Claude is billed per request: add a card to start.' }, 'https://clubmode.ai', true)).toMatch(/card on file/);
    expect(engineFailure({ status: 402, message: "Ask Claude has reached this month's $100 limit" }, 'https://clubmode.ai', true)).toBe(SAY.overBudget);
  });
  it('clips long labels cleanly', () => {
    expect(clip('short', 10)).toBe('short');
    expect(clip('a very long label indeed', 10)).toBe('a very lo…');
  });
});

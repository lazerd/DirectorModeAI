import { describe, expect, it } from 'vitest';
import { buildFunnel, isBot, parseRef, shareRef, trackedUrl } from './links';

describe('R5 tracked links', () => {
  it('builds and parses share refs', () => {
    expect(trackedUrl('https://racquetsirl.com', 'abc123', 'w')).toBe('https://racquetsirl.com/r/abc123-w');
    expect(parseRef(shareRef('abc123', 'q'))).toEqual({ kind: 'share', code: 'abc123', ch: 'q' });
    expect(parseRef('eAbCdE12345')).toEqual({ kind: 'email', ref: 'eAbCdE12345' });
  });
  it('rejects junk refs and channels that are not share channels', () => {
    for (const r of ['', 'abc123', 'abc123-z', 'abc123-e', 'abc123-d', 'ABC-w', 'e123', '../etc', 'abc123-w-w']) expect(parseRef(r)).toBeNull();
  });
  it('treats link scanners as bots', () => {
    expect(isBot('WhatsApp/2.23')).toBe(true);
    expect(isBot(null)).toBe(true);
    expect(isBot('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1')).toBe(false);
  });
  it('counts a visitor once, opens, and joins by channel without names', () => {
    const f = buildFunnel({
      sends: [{ opened_at: 'x' }, { opened_at: null }, { opened_at: 'y' }],
      clicks: [{ visitor: 'v1' }, { visitor: 'v1' }, { visitor: 'v2' }],
      joins: [{ src: 'e' }, { src: 'w' }, { src: 'w' }, { src: null }, { src: 'bogus' }],
    });
    expect(f).toEqual({ notified: 3, opened: 2, clicked: 2, joined: 5,
      byChannel: [{ label: 'Direct', n: 2 }, { label: 'WhatsApp', n: 2 }, { label: 'Game email', n: 1 }] });
    expect(JSON.stringify(f)).not.toMatch(/name/i);
  });
});

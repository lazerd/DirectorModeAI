import { describe, expect, it } from 'vitest';
import { gameDue, isDigestHour, isQuiet, pickInstant, type PingCtx, type PingGame, type PingMember } from './pingPlan';

// Wed 2026-12-09 10:00 Pacific = 18:00Z
const NOW = Date.parse('2026-12-09T18:00:00Z');
const game = (o: Partial<PingGame> = {}): PingGame => ({ id: 'g1', sport: 'tennis', listed: true, status: 'open', starts_at: '2026-12-12T17:00:00Z' /* Sat 9am PT */,
  place_lat: 37.92, place_lng: -122.04, level_min: 3.5, level_max: 4.0, open: 2, ...o });
const mem = (o: Partial<PingMember> = {}): PingMember => ({ id: 'm1', email: 'a@x.com', sport: 'tennis', level: 3.5, lat: 37.92, lng: -122.04, radius_mi: 25,
  days_ok: null, digest: false, weekly_cap: 3, stopped_at: null, last_sent_at: null, ...o });
const ctx = (o: Partial<PingCtx> = {}): PingCtx => ({ now: NOW, sent: { new: new Set(), last_call: new Set() }, weekCount: new Map(), rsvpEmails: new Set(), ...o });
const ids = (xs: PingMember[]) => xs.map((x) => x.id);

describe('R3 ping plan', () => {
  it('sends to a matching member', () => { expect(ids(pickInstant(game(), [mem()], ctx(), 'new'))).toEqual(['m1']); });
  it('respects the weekly cap', () => {
    expect(pickInstant(game(), [mem()], ctx({ weekCount: new Map([['m1', 3]]) }), 'new')).toEqual([]);
    expect(ids(pickInstant(game(), [mem({ weekly_cap: 5 })], ctx({ weekCount: new Map([['m1', 3]]) }), 'new'))).toEqual(['m1']);
  });
  it('respects quiet hours (9pm–7am Pacific)', () => {
    const late = Date.parse('2026-12-10T06:00:00Z'); // 10pm PT
    expect(isQuiet(late)).toBe(true);
    expect(isQuiet(NOW)).toBe(false);
    expect(pickInstant(game(), [mem()], ctx({ now: late }), 'new')).toEqual([]);
  });
  it('never repeats the same game', () => {
    expect(pickInstant(game(), [mem()], ctx({ sent: { new: new Set(['m1']), last_call: new Set() } }), 'new')).toEqual([]);
  });
  it('never emails a stopped member', () => { expect(pickInstant(game(), [mem({ stopped_at: '2026-12-01T00:00:00Z' })], ctx(), 'new')).toEqual([]); });
  it('skips a member 26 mi out with a 25 mi radius', () => {
    const far = mem({ lat: 37.92 + 26 / 69 }); // ~26 mi north
    expect(pickInstant(game(), [far], ctx(), 'new')).toEqual([]);
    expect(ids(pickInstant(game(), [mem({ lat: 37.92 + 24 / 69 })], ctx(), 'new'))).toEqual(['m1']);
  });
  it('skips wrong sport, wrong level, wrong day, digest members and people already in', () => {
    expect(pickInstant(game(), [mem({ sport: 'pickleball' })], ctx(), 'new')).toEqual([]);
    expect(pickInstant(game(), [mem({ level: 5.0 })], ctx(), 'new')).toEqual([]);
    expect(pickInstant(game(), [mem({ days_ok: [1, 2, 3, 4, 5] })], ctx(), 'new')).toEqual([]); // game is Saturday
    expect(ids(pickInstant(game(), [mem({ days_ok: [6, 0] })], ctx(), 'new'))).toEqual(['m1']);
    expect(pickInstant(game(), [mem({ digest: true })], ctx(), 'new')).toEqual([]);
    expect(pickInstant(game(), [mem()], ctx({ rsvpEmails: new Set(['a@x.com']) }), 'new')).toEqual([]);
  });
  it('never pings unlisted games, full games, or games under 2 hours out', () => {
    expect(gameDue(game({ listed: false }), NOW, 'new')).toBe(false);
    expect(gameDue(game({ open: 0 }), NOW, 'new')).toBe(false);
    expect(gameDue(game({ starts_at: new Date(NOW + 90 * 60e3).toISOString() }), NOW, 'new')).toBe(false);
    expect(gameDue(game({ starts_at: null }), NOW, 'new')).toBe(false);
  });
  it('last call only inside 26 hours', () => {
    expect(gameDue(game(), NOW, 'last_call')).toBe(false); // 3 days out
    expect(gameDue(game({ starts_at: new Date(NOW + 20 * 3600e3).toISOString() }), NOW, 'last_call')).toBe(true);
  });
  it('digest hour is Mon/Thu 8am Pacific', () => {
    expect(isDigestHour(Date.parse('2026-12-10T16:30:00Z'))).toBe(true); // Thu 8:30 PT
    expect(isDigestHour(NOW)).toBe(false);
  });
});

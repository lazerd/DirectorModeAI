import { describe, expect, it } from 'vitest';
import { moveLine, planPromotion, regularsToInvite, type RsvpLite } from './seriesPlan';

const r = (id: string, status: string, extra: Partial<RsvpLite> = {}): RsvpLite => ({ id, name: id.toUpperCase(), status, ...extra });

describe('standby: who moves up', () => {
  it('fills exactly the open spots, in join order', () => {
    const rs = [r('a', 'in'), r('b', 'in'), r('c', 'in'), r('w1', 'wait'), r('w2', 'wait'), r('w3', 'wait')];
    expect(planPromotion(rs, 4).map((x) => x.id)).toEqual(['w1']);
    expect(planPromotion(rs, 5).map((x) => x.id)).toEqual(['w1', 'w2']);
  });
  it('nobody moves when the game is still full or over-full', () => {
    const rs = [r('a', 'in'), r('b', 'in'), r('w1', 'wait')];
    expect(planPromotion(rs, 2)).toEqual([]);
    expect(planPromotion(rs, 1)).toEqual([]);
  });
  it('no cap: everyone waiting moves up', () => {
    expect(planPromotion([r('a', 'in'), r('w1', 'wait'), r('w2', 'wait')], null).map((x) => x.id)).toEqual(['w1', 'w2']);
  });
  it('people who left are not counted as in', () => {
    expect(planPromotion([r('a', 'in'), r('b', 'out'), r('w1', 'wait')], 2).map((x) => x.id)).toEqual(['w1']);
  });
});

describe('regulars first: who gets next week’s link', () => {
  const rs = [
    r('host', 'in', { is_host: true, email: 'host@x.com', email_opt_in: true }),
    r('ann', 'in', { email: 'Ann@X.com ', email_opt_in: true }),
    r('bob', 'in', { email: 'bob@x.com', email_opt_in: false }), // waitlist-only email: never a host invite
    r('cat', 'out', { email: 'cat@x.com', email_opt_in: true }), // dropped out
    r('dan', 'wait', { email: 'dan@x.com', email_opt_in: true }), // never got in
    r('ann2', 'in', { email: 'ann@x.com', email_opt_in: true }), // same address twice
    r('eve', 'in', { email: 'not-an-email', email_opt_in: true }),
    r('fay', 'in', { email: 'fay@x.com', email_opt_in: true }),
  ];
  it('only players who were in and asked for game emails, one per address, never the host', () => {
    expect(regularsToInvite(rs, []).map((x) => [x.id, x.email])).toEqual([['ann', 'ann@x.com'], ['fay', 'fay@x.com']]);
  });
  it('a stop-all opt-out is honored; a group- or host-scoped one is not this list', () => {
    const out = regularsToInvite(rs, [
      { email: 'fay@x.com', owner_user_id: null, group_id: null },
      { email: 'ann@x.com', owner_user_id: 'u1', group_id: null },
    ]);
    expect(out.map((x) => x.id)).toEqual(['ann']);
  });
});

describe('what the host sees', () => {
  it('names who took whose spot', () => {
    expect(moveLine('Marina', 'Sam')).toBe("Marina took Sam's spot");
    expect(moveLine('Marina', null)).toBe('Marina moved up from the waitlist');
  });
});

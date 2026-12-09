import { describe, expect, it } from 'vitest';
import { checkOptIn } from './members';

const base = { email: 'Pat@Example.com ', optIn: true, adult: true, lat: 37.923456, lng: -122.041234 };

describe('R2 member opt-in', () => {
  it('rounds the area to 2 decimals and lowercases the email', () => {
    expect(checkOptIn(base)).toEqual({ ok: true, email: 'pat@example.com', lat: 37.92, lng: -122.04 });
  });
  it('blocks a minor', () => {
    expect(checkOptIn({ ...base, adult: false }).ok).toBe(false);
    expect(checkOptIn({ ...base, adult: undefined }).ok).toBe(false);
  });
  it('never treats a missing or truthy-but-not-true box as consent', () => {
    for (const v of [undefined, null, 'true', 1, 'on']) expect(checkOptIn({ ...base, optIn: v }).ok).toBe(false);
  });
  it('needs a pinned game and a real email', () => {
    expect(checkOptIn({ ...base, lat: null }).ok).toBe(false);
    expect(checkOptIn({ ...base, email: 'nope' }).ok).toBe(false);
  });
});

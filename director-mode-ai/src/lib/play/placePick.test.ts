import { describe, expect, it } from 'vitest';
import { pickPin, type PlaceHit } from './placePick';
import { normalizeDraft } from './core';

const used = (name: string, lat: number | null = 37.9, lng: number | null = -122.1): PlaceHit => ({ name, address: 'Orinda, CA', lat, lng, source: 'used', games: 2 });
const map = (name: string, sporty: boolean, lat = 37.88, lng = -122.18): PlaceHit => ({ name, address: 'Lafayette, CA', lat, lng, source: 'map', sporty });

describe('pickPin', () => {
  it('prefers a place another game already pinned under the same name', () => {
    const p = pickPin('heather farm park', [used('Heather Farm Park', 37.92, -122.04)], [map('Heather Farm Park', true)]);
    expect(p).toEqual({ place_address: 'Orinda, CA', place_lat: 37.92, place_lng: -122.04 });
  });
  it('skips a used place with no pin and falls back to the map', () => {
    const p = pickPin('Heather Farm', [used('Heather Farm', null, null)], [map('Heather Farm Park', true)]);
    expect(p?.place_lat).toBe(37.88);
  });
  it('only trusts a map hit that looks like a court, park, club or school', () => {
    expect(pickPin('SparetimeIndoors', [], [map('Sparetime Liquor', false)])).toBeNull();
    expect(pickPin('Sparetime Indoors', [], [map('Sparetime Liquor', false), map('Sparetime Indoor Sports Club', true, 37.9, -122.06)])?.place_lng).toBe(-122.06);
  });
  it('rules out a same-name place far from the visitor', () => {
    const orinda = { lat: 37.88, lng: -122.18 };
    const far = map('Memorial Park', true, 40.7, -74.0), close = map('Memorial Park', true, 37.9, -122.1);
    expect(pickPin('Memorial Park', [], [far, close], orinda)?.place_lat).toBe(37.9);
    expect(pickPin('Memorial Park', [], [far], orinda)).toBeNull();
  });
  it('returns null when nothing matches', () => {
    expect(pickPin('xyz', [], [])).toBeNull();
  });
});

describe('listed by default', () => {
  const pin = { location: 'Heather Farm Park', place_lat: 37.92, place_lng: -122.04 };
  it('a pinned game is listed unless the host made it private', () => {
    expect(normalizeDraft(pin).listed).toBe(true);
    expect(normalizeDraft({ ...pin, listed: true }).listed).toBe(true);
    expect(normalizeDraft({ ...pin, listed: false }).listed).toBe(false);
  });
  it('a game with no pin is never listed', () => {
    expect(normalizeDraft({ location: 'Somewhere' }).listed).toBe(false);
    expect(normalizeDraft({ location: 'Somewhere', listed: true }).listed).toBe(false);
  });
});

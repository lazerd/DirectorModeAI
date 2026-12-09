/**
 * Choosing a pin for a typed place name: the pure part, so it can be tested.
 *
 *  1. A place another game already pinned under the same name wins.
 *  2. Otherwise the map's top court / park / club / school hit.
 *  3. Otherwise nothing: a wrong pin would ping the wrong neighborhood, so an
 *     unpinned (unlisted) game is the safer miss.
 */
export interface PlaceHit { name: string; address: string | null; lat: number | null; lng: number | null; source: 'used' | 'map'; games?: number; sporty?: boolean }

export const SPORTY = /tennis|pickle|padel|racquet|racket|sport|court|club|park|recreation|athletic|country club|school|college|ymca|community/i;
export const placeKey = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

const milesBetween = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) => {
  const r = (d: number) => (d * Math.PI) / 180;
  const x = Math.sin(r(b.lat - a.lat) / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(r(b.lng - a.lng) / 2) ** 2;
  return 2 * 3958.8 * Math.asin(Math.sqrt(x));
};

/** `near` (the visitor's rough location) rules out same-name places far away (a "Memorial Park" in another state). */
export function pickPin(q: string, used: PlaceHit[], map: PlaceHit[], near: { lat: number; lng: number } | null = null): { place_address: string | null; place_lat: number; place_lng: number } | null {
  const ok = (h: PlaceHit) => h.lat != null && h.lng != null && Number.isFinite(h.lat) && Number.isFinite(h.lng)
    && (!near || milesBetween(near, { lat: h.lat, lng: h.lng }) <= 100);
  const k = placeKey(q);
  const same = used.find((h) => placeKey(h.name) === k && ok(h));
  const hit = same ?? map.find((h) => h.sporty && ok(h));
  return hit ? { place_address: hit.address, place_lat: hit.lat!, place_lng: hit.lng! } : null;
}

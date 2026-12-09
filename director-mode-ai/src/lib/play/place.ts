import 'server-only';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { pickPin, placeKey, SPORTY, type PlaceHit } from './placePick';

export type { PlaceHit } from './placePick';

/**
 * Place lookup for /play: places other games already used, then OpenStreetMap
 * (Photon, free, no key). Shared by the location field's suggestions and by
 * game creation, which pins a typed place so the game can be listed nearby.
 */

type Feature = {
  properties: { name?: string; street?: string; housenumber?: string; city?: string; town?: string; village?: string; district?: string; state?: string; postcode?: string; countrycode?: string; osm_key?: string; osm_value?: string };
  geometry: { coordinates: [number, number] };
};

export async function usedPlaces(q: string): Promise<PlaceHit[]> {
  const like = `%${q.replace(/[%_\\]/g, '')}%`;
  const { data } = await getSupabaseAdmin().from('play_events')
    .select('location, place_address, place_lat, place_lng')
    .ilike('location', like).order('updated_at', { ascending: false }).limit(300);
  const by = new Map<string, PlaceHit>();
  for (const r of (data ?? []) as { location: string; place_address: string | null; place_lat: number | null; place_lng: number | null }[]) {
    const k = placeKey(r.location);
    const have = by.get(k);
    if (have) { have.games = (have.games ?? 1) + 1; if (have.lat == null && r.place_lat != null) Object.assign(have, { address: r.place_address, lat: r.place_lat, lng: r.place_lng }); continue; }
    by.set(k, { name: r.location, address: r.place_address, lat: r.place_lat, lng: r.place_lng, source: 'used', games: 1 });
  }
  return [...by.values()].sort((a, b) => (b.games ?? 0) - (a.games ?? 0)).slice(0, 3);
}

export async function mapPlaces(q: string, near: { lat: number; lng: number } | null): Promise<PlaceHit[]> {
  const u = new URL('https://photon.komoot.io/api/');
  u.searchParams.set('q', q); u.searchParams.set('limit', '10'); u.searchParams.set('lang', 'en');
  if (near) { u.searchParams.set('lat', String(near.lat)); u.searchParams.set('lon', String(near.lng)); }
  const r = await fetch(u, { signal: AbortSignal.timeout(4000), headers: { 'user-agent': 'play-place-search/1.0' }, next: { revalidate: 86400 } });
  if (!r.ok) return [];
  const j = (await r.json()) as { features?: Feature[] };
  const hits = (j.features ?? []).map((f): PlaceHit => {
    const p = f.properties;
    const town = p.city ?? p.town ?? p.village ?? p.district;
    const street = [p.housenumber, p.street].filter(Boolean).join(' ');
    // OSM often names a court just "Tennis": call it by its street instead.
    const generic = !!p.name && /^(tennis|pickleball|padel|tennis courts?|pickleball courts?|courts?)$/i.test(p.name.trim());
    const name = generic ? `${/court/i.test(p.name!) ? p.name : `${p.name} courts`}${street || p.street ? `, ${p.street ?? street}` : town ? `, ${town}` : ''}` : p.name || street || town || q;
    const address = [p.name ? street : '', town, p.state, p.countrycode && p.countrycode !== 'US' ? p.countrycode : ''].filter(Boolean).join(', ') || null;
    const sporty = SPORTY.test(`${p.name ?? ''} ${p.osm_key ?? ''} ${p.osm_value ?? ''}`);
    return { name, address, lat: f.geometry.coordinates[1], lng: f.geometry.coordinates[0], source: 'map', sporty };
  });
  // Keep the map's order, but float courts, parks and clubs up.
  return hits.map((h, i) => ({ h, i })).sort((a, b) => Number(!!b.h.sporty) - Number(!!a.h.sporty) || a.i - b.i).slice(0, 5).map(({ h }) => h);
}

/** Pin for a typed place name, or null when nothing trustworthy matches. Never throws. */
export async function pinFor(location: string | null | undefined, near: { lat: number; lng: number } | null = null) {
  const q = (location ?? '').trim().slice(0, 80);
  if (q.length < 3) return null;
  const [used, map] = await Promise.all([usedPlaces(q).catch(() => []), mapPlaces(q, near).catch(() => [])]);
  return pickPin(q, used, map, near);
}

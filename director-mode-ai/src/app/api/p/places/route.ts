import { NextResponse, type NextRequest } from 'next/server';
import { usedPlaces, mapPlaces } from '@/lib/play/place';
import { placeKey } from '@/lib/play/placePick';

/**
 * Place suggestions for the /play location field.
 *
 *  1. Places other games already used ("Heather Farm Park" again, spelled the
 *     same way), so a court's games and its crown page stay together.
 *  2. OpenStreetMap search (Photon, free, no key), biased toward where the
 *     visitor is (Vercel's IP geo headers, no permission prompt).
 *
 * GET /api/p/places?q=heather
 */
export const maxDuration = 10;

export type { PlaceHit } from '@/lib/play/place';

export async function GET(req: NextRequest) {
  const q = (req.nextUrl.searchParams.get('q') ?? '').trim().slice(0, 80);
  if (q.length < 2) return NextResponse.json({ places: [] });
  const lat = Number(req.headers.get('x-vercel-ip-latitude')), lng = Number(req.headers.get('x-vercel-ip-longitude'));
  const near = Number.isFinite(lat) && Number.isFinite(lng) && (lat || lng) ? { lat, lng } : null;

  const [used, map] = await Promise.all([usedPlaces(q).catch(() => []), mapPlaces(q, near).catch(() => [])]);
  const seen = new Set(used.map((p) => placeKey(p.name)));
  const places = [...used, ...map.filter((p) => !seen.has(placeKey(p.name)))].slice(0, 7).map(({ sporty: _s, ...rest }) => rest);
  return NextResponse.json({ places }, { headers: { 'cache-control': 'private, max-age=300' } });
}

import type { Coordinates } from '@samplewave-51bit/dispatch-core';

export interface RoadRoute {
  points: Array<[number, number]>; // [lat, lng]
  distanceMeters: number;
  durationSeconds: number;
  isFallback: boolean;
}

const routeCache = new Map<string, RoadRoute>();

function cacheKey(from: Coordinates, to: Coordinates): string {
  return `${from.latitude.toFixed(4)},${from.longitude.toFixed(4)}->${to.latitude.toFixed(4)},${to.longitude.toFixed(4)}`;
}

function approxStraightDistanceMeters(a: Coordinates, b: Coordinates): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.latitude - a.latitude);
  const dLng = toRad(b.longitude - a.longitude);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.latitude)) * Math.cos(toRad(b.latitude)) * Math.sin(dLng / 2) ** 2;
  return Math.round(2 * 6_371_000 * Math.asin(Math.min(1, Math.sqrt(h))));
}

/**
 * Fetches a driving route from OSRM (OpenStreetMap road network).
 * Falls back to a direct 2-point line if offline or unreachable.
 */
export async function fetchRoadRoute(
  from: Coordinates,
  to: Coordinates,
  signal?: AbortSignal,
): Promise<RoadRoute> {
  const key = cacheKey(from, to);
  const cached = routeCache.get(key);
  if (cached) return cached;

  const fallbackDistance = approxStraightDistanceMeters(from, to);
  const fallback: RoadRoute = {
    points: [
      [from.latitude, from.longitude],
      [to.latitude, to.longitude],
    ],
    distanceMeters: fallbackDistance,
    durationSeconds: Math.max(10, Math.round(fallbackDistance / 11.1)),
    isFallback: true,
  };

  // Skip external routing in unit-test environments or when points are already < 25m apart
  if (
    typeof fetch === 'undefined' ||
    fallbackDistance < 25 ||
    (typeof navigator !== 'undefined' && navigator.userAgent.includes('jsdom'))
  ) {
    return fallback;
  }

  try {
    const url =
      `https://router.project-osrm.org/route/v1/driving/` +
      `${from.longitude},${from.latitude};${to.longitude},${to.latitude}` +
      `?overview=full&geometries=geojson`;
    const res = await fetch(url, { signal });
    if (!res.ok) return fallback;

    const data = (await res.json()) as {
      code?: string;
      routes?: Array<{
        distance?: number;
        duration?: number;
        geometry?: { coordinates?: Array<[number, number]> };
      }>;
    };

    const route = data.routes?.[0];
    const coords = route?.geometry?.coordinates;
    if (!route || !coords || coords.length < 2) return fallback;

    const resolved: RoadRoute = {
      // GeoJSON is [lng, lat]; Leaflet expects [lat, lng]
      points: coords.map(([lng, lat]) => [lat, lng]),
      distanceMeters: Math.round(route.distance ?? fallbackDistance),
      durationSeconds: Math.round(route.duration ?? fallback.durationSeconds),
      isFallback: false,
    };
    routeCache.set(key, resolved);
    return resolved;
  } catch {
    return fallback;
  }
}

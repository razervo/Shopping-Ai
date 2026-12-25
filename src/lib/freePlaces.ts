export interface FreeLocationInput {
  state?: string;
  district?: string;
  locality?: string;
  postalCode?: string;
  latitude?: number;
  longitude?: number;
}

export interface FreeNearbyPlace {
  name: string;
  category: string;
  address: string;
  distanceMeters: number | null;
  url: string;
  osmUrl: string;
  reviewSnippets: string[];
}

export interface FreeNearbyPlacesResult {
  regionLabel: string;
  places: FreeNearbyPlace[];
  marketSummary: string;
  warnings: string[];
  coords: { lat: number; lon: number } | null;
}

const USER_AGENT = 'ShopMintGroceryApp/1.0 (+https://shoppinghisab.app)';

function toRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

function haversineMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371000;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c);
}

export function formatDistanceLabel(meters: number | null | undefined): string {
  if (typeof meters !== 'number' || !Number.isFinite(meters) || meters < 0) return '';
  if (meters < 1000) return `${Math.max(10, Math.round(meters / 10) * 10)} m`;
  return `${(meters / 1000).toFixed(1)} km`;
}

function classifyOsmTag(tags: Record<string, string | undefined>): string {
  const shop = (tags.shop || '').toLowerCase();
  const amenity = (tags.amenity || '').toLowerCase();
  if (amenity === 'marketplace') return 'Local Market / Mandi';
  if (shop === 'supermarket' || shop === 'department_store') return 'Supermarket';
  if (shop === 'greengrocer' || shop === 'farm') return 'Vegetables & Fruits';
  if (shop === 'dairy') return 'Dairy Shop';
  if (shop === 'bakery') return 'Bakery';
  if (shop === 'convenience' || shop === 'grocery' || shop === 'general') return 'Kirana / Grocery';
  return 'Grocery Store';
}

function buildMapsSearchUrl(name: string, area: string, lat?: number, lon?: number): string {
  const query = [name, area].filter(Boolean).join(', ');
  if (query) {
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
  }
  if (typeof lat === 'number' && typeof lon === 'number') {
    return `https://www.google.com/maps/search/?api=1&query=${lat},${lon}`;
  }
  return 'https://www.google.com/maps';
}

async function fetchJsonWithTimeout<T>(url: string, init: RequestInit, timeoutMs = 8000): Promise<T | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...init, signal: controller.signal });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function geocodeIndianLocation(loc: FreeLocationInput): Promise<{ lat: number; lon: number; label: string } | null> {
  if (
    typeof loc.latitude === 'number' &&
    Number.isFinite(loc.latitude) &&
    typeof loc.longitude === 'number' &&
    Number.isFinite(loc.longitude)
  ) {
    const label = [loc.locality, loc.district, loc.state, loc.postalCode ? `PIN ${loc.postalCode}` : '']
      .filter(Boolean)
      .join(', ');
    return { lat: loc.latitude, lon: loc.longitude, label: label || 'Current GPS area' };
  }

  const pin = (loc.postalCode || '').replace(/\D/g, '').slice(0, 6);
  const parts = [loc.locality, loc.district, loc.state].filter(Boolean);

  if (pin.length === 6) {
    const nomPin = await fetchJsonWithTimeout<Array<{ lat?: string; lon?: string; display_name?: string }>>(
      `https://nominatim.openstreetmap.org/search?postalcode=${encodeURIComponent(pin)}&country=India&format=json&limit=1`,
      { headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' } },
      6500,
    );
    if (nomPin && nomPin[0]?.lat && nomPin[0]?.lon) {
      const lat = Number(nomPin[0].lat);
      const lon = Number(nomPin[0].lon);
      if (Number.isFinite(lat) && Number.isFinite(lon)) {
        return {
          lat,
          lon,
          label: [...parts, `PIN ${pin}`].filter(Boolean).join(', '),
        };
      }
    }
  }

  const query = [...parts, pin, 'India'].filter(Boolean).join(', ');
  if (!query) return null;

  const nomArea = await fetchJsonWithTimeout<Array<{ lat?: string; lon?: string }>>(
    `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(query)}&countrycodes=in&format=json&limit=1`,
    { headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' } },
    6500,
  );
  if (nomArea && nomArea[0]?.lat && nomArea[0]?.lon) {
    const lat = Number(nomArea[0].lat);
    const lon = Number(nomArea[0].lon);
    if (Number.isFinite(lat) && Number.isFinite(lon)) {
      return { lat, lon, label: [...parts, pin ? `PIN ${pin}` : ''].filter(Boolean).join(', ') };
    }
  }

  const photon = await fetchJsonWithTimeout<{
    features?: Array<{ geometry?: { coordinates?: [number, number] } }>;
  }>(
    `https://photon.komoot.io/api/?q=${encodeURIComponent(query)}&limit=1`,
    { headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' } },
    6500,
  );
  const coords = photon?.features?.[0]?.geometry?.coordinates;
  if (coords && Number.isFinite(coords[1]) && Number.isFinite(coords[0])) {
    return {
      lat: coords[1],
      lon: coords[0],
      label: [...parts, pin ? `PIN ${pin}` : ''].filter(Boolean).join(', '),
    };
  }

  return null;
}

interface OverpassElement {
  type?: 'node' | 'way' | 'relation';
  id?: number;
  lat?: number;
  lon?: number;
  center?: { lat?: number; lon?: number };
  tags?: Record<string, string | undefined>;
}

async function queryOverpassNearby(lat: number, lon: number, radiusMeters = 3500): Promise<OverpassElement[]> {
  const ql = `[out:json][timeout:9];(node(around:${radiusMeters},${lat},${lon})[shop~"supermarket|convenience|grocery|greengrocer|department_store|general|dairy"];way(around:${radiusMeters},${lat},${lon})[shop~"supermarket|convenience|grocery|greengrocer|department_store|general"];node(around:${radiusMeters},${lat},${lon})[amenity="marketplace"];way(around:${radiusMeters},${lat},${lon})[amenity="marketplace"];);out center 40;`;
  const data = await fetchJsonWithTimeout<{ elements?: OverpassElement[] }>(
    'https://overpass-api.de/api/interpreter',
    {
      method: 'POST',
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'application/json',
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: `data=${encodeURIComponent(ql)}`,
    },
    9000,
  );
  return Array.isArray(data?.elements) ? data.elements : [];
}

async function queryPhotonFallback(lat: number, lon: number, regionLabel: string): Promise<FreeNearbyPlace[]> {
  const queries = ['supermarket grocery', 'kirana vegetable market'];
  const results = await Promise.all(
    queries.map((q) =>
      fetchJsonWithTimeout<{
        features?: Array<{
          geometry?: { coordinates?: [number, number] };
          properties?: {
            osm_id?: number;
            osm_type?: string;
            name?: string;
            osm_key?: string;
            osm_value?: string;
            street?: string;
            district?: string;
            city?: string;
          };
        }>;
      }>(
        `https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&lat=${lat}&lon=${lon}&limit=8`,
        { headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' } },
        6500,
      ),
    ),
  );

  const out: FreeNearbyPlace[] = [];
  const seen = new Set<string>();
  for (const res of results) {
    for (const f of res?.features || []) {
      const props = f.properties || {};
      const coords = f.geometry?.coordinates;
      const pLon = coords?.[0];
      const pLat = coords?.[1];
      const name = (props.name || '').trim();
      if (!name || typeof pLat !== 'number' || typeof pLon !== 'number') continue;
      const dist = haversineMeters(lat, lon, pLat, pLon);
      if (dist > 15_000) continue;
      const dedupeKey = name.toLowerCase();
      if (seen.has(dedupeKey)) continue;
      seen.add(dedupeKey);

      const category = classifyOsmTag({
        shop: props.osm_key === 'shop' ? props.osm_value : undefined,
        amenity: props.osm_key === 'amenity' ? props.osm_value : undefined,
      });
      const address = [props.street, props.district, props.city].filter(Boolean).join(', ');
      const distText = formatDistanceLabel(dist);
      out.push({
        name: name.slice(0, 100),
        category,
        address: address.slice(0, 120),
        distanceMeters: dist,
        url: buildMapsSearchUrl(name, address || regionLabel, pLat, pLon),
        osmUrl: `https://www.openstreetmap.org/?mlat=${pLat}&mlon=${pLon}#map=17/${pLat}/${pLon}`,
        reviewSnippets: [[category, distText, address].filter(Boolean).join(' · ')],
      });
    }
  }
  return out.sort((a, b) => (a.distanceMeters ?? 99999) - (b.distanceMeters ?? 99999)).slice(0, 12);
}

/**
 * 100% Free OpenStreetMap (Nominatim + Overpass + Photon) nearby grocery store & mandi finder.
 * Uses zero paid Google Maps or Gemini API quota.
 */
export async function findFreeNearbyPlaces(loc: FreeLocationInput): Promise<FreeNearbyPlacesResult> {
  const warnings: string[] = [];
  const geo = await geocodeIndianLocation(loc);

  if (!geo) {
    const fallbackLabel = [loc.locality, loc.district, loc.state, loc.postalCode ? `PIN ${loc.postalCode}` : '']
      .filter(Boolean)
      .join(', ');
    return {
      regionLabel: fallbackLabel || 'India',
      places: [],
      marketSummary: '',
      warnings: [],
      coords: null,
    };
  }

  const elements = await queryOverpassNearby(geo.lat, geo.lon, 3500);
  const placesByKey = new Map<string, FreeNearbyPlace>();

  for (const el of elements) {
    const tags = el.tags || {};
    const pLat = typeof el.lat === 'number' ? el.lat : el.center?.lat;
    const pLon = typeof el.lon === 'number' ? el.lon : el.center?.lon;
    if (typeof pLat !== 'number' || typeof pLon !== 'number') continue;

    const category = classifyOsmTag(tags);
    const rawName = (tags.name || tags['name:en'] || tags.brand || '').trim();
    if (!rawName) continue;

    const dist = haversineMeters(geo.lat, geo.lon, pLat, pLon);
    const address = [tags['addr:street'], tags['addr:suburb'] || tags['addr:locality'], tags['addr:city']]
      .filter(Boolean)
      .join(', ');
    const distText = formatDistanceLabel(dist);
    const snippet = [category, distText ? `${distText} away` : '', address].filter(Boolean).join(' · ');

    const dedupeKey = `${rawName.toLowerCase()}_${Math.round(dist / 50)}`;
    if (!placesByKey.has(dedupeKey)) {
      const osmKind = el.type === 'way' ? 'way' : el.type === 'relation' ? 'relation' : 'node';
      placesByKey.set(dedupeKey, {
        name: rawName.slice(0, 100),
        category,
        address: address.slice(0, 120),
        distanceMeters: dist,
        url: buildMapsSearchUrl(rawName, address || geo.label, pLat, pLon),
        osmUrl: el.id
          ? `https://www.openstreetmap.org/${osmKind}/${el.id}`
          : `https://www.openstreetmap.org/?mlat=${pLat}&mlon=${pLon}#map=17/${pLat}/${pLon}`,
        reviewSnippets: snippet ? [snippet] : [],
      });
    }
  }

  let places = Array.from(placesByKey.values())
    .sort((a, b) => (a.distanceMeters ?? 99999) - (b.distanceMeters ?? 99999))
    .slice(0, 12);

  if (places.length === 0) {
    places = await queryPhotonFallback(geo.lat, geo.lon, geo.label);
  }

  // Keep only genuine named shops — never synthesize fake placeholder cards
  const genericNames = new Set([
    'shop',
    'store',
    'grocery',
    'kirana',
    'market',
    'supermarket',
    'general store',
    'grocery store',
    'kirana store',
  ]);
  const realPlaces = places.filter((p) => {
    const clean = p.name.trim().toLowerCase();
    return clean.length >= 3 && !genericNames.has(clean);
  });

  return {
    regionLabel: geo.label,
    places: realPlaces,
    marketSummary: '',
    warnings,
    coords: { lat: geo.lat, lon: geo.lon },
  };
}

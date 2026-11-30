import type { PlaceSummary, RoutePreviewData, TravelModeOption } from '../src/types.ts';

const SOLUTION_ID = 'gmp_mcp_codeassist_v1_aistudio';

export class MapsApiError extends Error {
  status: number;
  quotaExceeded: boolean;

  constructor(message: string, status = 500, quotaExceeded = false) {
    super(message);
    this.status = status;
    this.quotaExceeded = quotaExceeded;
  }
}

export function getMapsApiKey(): string {
  return (
    process.env.GOOGLE_MAPS_API_KEY ||
    process.env.VITE_GOOGLE_MAPS_API_KEY ||
    ''
  ).trim();
}

export function haversineDistanceMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371000;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c);
}

function checkQuotaError(status: number, body: unknown): boolean {
  if (status === 429) return true;
  if (body && typeof body === 'object') {
    const err = (body as { error?: { status?: string; message?: string } }).error;
    if (
      err?.status === 'RESOURCE_EXHAUSTED' ||
      (err?.message && err.message.toLowerCase().includes('quota'))
    ) {
      return true;
    }
  }
  return false;
}

function formatDurationSeconds(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '1 min';
  const mins = Math.round(seconds / 60);
  if (mins < 60) return `${Math.max(1, mins)} min`;
  const hrs = Math.floor(mins / 60);
  const rem = mins % 60;
  return rem > 0 ? `${hrs} hr ${rem} min` : `${hrs} hr`;
}

function parseGoogleDuration(durationStr?: string): number {
  if (!durationStr) return 0;
  const match = /^(\d+(?:\.\d+)?)s$/.exec(durationStr.trim());
  return match ? Math.round(Number(match[1])) : 0;
}

function humanizeCategory(primaryType?: string, primaryDisplayName?: string): string {
  if (primaryDisplayName) return primaryDisplayName;
  if (!primaryType) return 'Place to Explore';
  return primaryType
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

function extractArea(shortAddress?: string, fullAddress?: string): string {
  const source = shortAddress || fullAddress || '';
  if (!source) return 'Nearby';
  const parts = source.split(',').map((p) => p.trim()).filter(Boolean);
  if (parts.length >= 2) {
    return parts.slice(1, 3).join(', ');
  }
  return parts[0] || 'Nearby';
}

function buildReliableDescription(raw: RawGooglePlace): string {
  const name = raw.displayName?.text || 'This location';
  const category = humanizeCategory(
    raw.primaryType,
    raw.primaryTypeDisplayName?.text
  );
  const parts: string[] = [];

  if (raw.editorialSummary?.text) {
    parts.push(raw.editorialSummary.text);
  } else {
    parts.push(
      `${name} is a ${category.toLowerCase()} listed on Google Maps${
        raw.shortFormattedAddress ? ` in ${raw.shortFormattedAddress}` : ''
      }.`
    );
  }

  if (typeof raw.rating === 'number') {
    const countText =
      typeof raw.userRatingCount === 'number'
        ? ` across ${raw.userRatingCount.toLocaleString()} Google reviews`
        : '';
    parts.push(`Visitors rate it ${raw.rating.toFixed(1)} out of 5${countText}.`);
  }

  if (raw.priceLevel) {
    const priceMap: Record<string, string> = {
      PRICE_LEVEL_FREE: 'free to visit',
      PRICE_LEVEL_INEXPENSIVE: 'budget-friendly',
      PRICE_LEVEL_MODERATE: 'moderately priced',
      PRICE_LEVEL_EXPENSIVE: 'upscale',
      PRICE_LEVEL_VERY_EXPENSIVE: 'luxury-tier',
    };
    const label = priceMap[raw.priceLevel];
    if (label) {
      parts.push(`Price tier is noted as ${label}.`);
    }
  }

  const openNow = raw.currentOpeningHours?.openNow ?? raw.regularOpeningHours?.openNow;
  if (typeof openNow === 'boolean') {
    parts.push(
      openNow
        ? 'Verified opening hours indicate it is currently open.'
        : 'Verified opening hours indicate it is currently closed.'
    );
  }

  if (raw.formattedAddress) {
    parts.push(`Located at ${raw.formattedAddress}.`);
  }

  return parts.join(' ');
}

interface RawGooglePlace {
  id?: string;
  displayName?: { text?: string };
  formattedAddress?: string;
  shortFormattedAddress?: string;
  location?: { latitude?: number; longitude?: number };
  types?: string[];
  primaryType?: string;
  primaryTypeDisplayName?: { text?: string };
  rating?: number;
  userRatingCount?: number;
  priceLevel?: string;
  regularOpeningHours?: {
    openNow?: boolean;
    weekdayDescriptions?: string[];
  };
  currentOpeningHours?: {
    openNow?: boolean;
    weekdayDescriptions?: string[];
  };
  photos?: Array<{
    name?: string;
    authorAttributions?: Array<{ displayName?: string; uri?: string }>;
  }>;
  editorialSummary?: { text?: string };
  googleMapsUri?: string;
  googleMapsLinks?: {
    directionsUri?: string;
    placeUri?: string;
  };
}

function mapRawPlace(
  raw: RawGooglePlace,
  userLat?: number | null,
  userLng?: number | null
): PlaceSummary | null {
  const id = raw.id;
  const lat = raw.location?.latitude;
  const lng = raw.location?.longitude;
  if (!id || typeof lat !== 'number' || typeof lng !== 'number') {
    return null;
  }

  const distanceMeters =
    typeof userLat === 'number' && typeof userLng === 'number'
      ? haversineDistanceMeters(userLat, userLng, lat, lng)
      : null;

  const firstPhoto = raw.photos?.[0];
  const firstAttr = firstPhoto?.authorAttributions?.[0];
  const openingHours =
    raw.currentOpeningHours?.weekdayDescriptions ||
    raw.regularOpeningHours?.weekdayDescriptions ||
    null;

  const isOpenNow =
    typeof raw.currentOpeningHours?.openNow === 'boolean'
      ? raw.currentOpeningHours.openNow
      : typeof raw.regularOpeningHours?.openNow === 'boolean'
      ? raw.regularOpeningHours.openNow
      : null;

  return {
    id,
    name: raw.displayName?.text || 'Unnamed Place',
    category: humanizeCategory(raw.primaryType, raw.primaryTypeDisplayName?.text),
    area: extractArea(raw.shortFormattedAddress, raw.formattedAddress),
    address: raw.formattedAddress || raw.shortFormattedAddress || 'Address unavailable',
    lat,
    lng,
    distanceMeters,
    estimatedTravelTimeText: null,
    estimatedTravelMode: null,
    rating: typeof raw.rating === 'number' ? raw.rating : null,
    userRatingCount:
      typeof raw.userRatingCount === 'number' ? raw.userRatingCount : null,
    priceLevel: raw.priceLevel || null,
    isOpenNow,
    openingHoursText: openingHours,
    editorialSummary: raw.editorialSummary?.text || null,
    description: buildReliableDescription(raw),
    photoName: firstPhoto?.name || null,
    photoAttribution:
      firstAttr?.displayName && firstAttr?.uri
        ? {
            displayName: firstAttr.displayName,
            uri: firstAttr.uri.startsWith('//')
              ? `https:${firstAttr.uri}`
              : firstAttr.uri,
          }
        : null,
    googleMapsUri: raw.googleMapsUri || raw.googleMapsLinks?.placeUri || null,
    directionsUri: raw.googleMapsLinks?.directionsUri || null,
  };
}

const BASE_PLACES_FIELD_MASK = [
  'places.id',
  'places.displayName',
  'places.formattedAddress',
  'places.shortFormattedAddress',
  'places.location',
  'places.types',
  'places.primaryType',
  'places.primaryTypeDisplayName',
  'places.rating',
  'places.userRatingCount',
  'places.priceLevel',
  'places.regularOpeningHours',
  'places.currentOpeningHours',
  'places.photos',
  'places.googleMapsUri',
  'places.googleMapsLinks',
].join(',');

const EXTENDED_PLACES_FIELD_MASK = `${BASE_PLACES_FIELD_MASK},places.editorialSummary`;

async function enrichWithRouteMatrix(
  places: PlaceSummary[],
  originLat: number,
  originLng: number
): Promise<PlaceSummary[]> {
  const apiKey = getMapsApiKey();
  if (!apiKey || places.length === 0) return places;

  const targets = places.slice(0, 8);
  const travelMode: 'WALK' | 'DRIVE' =
    targets.some((p) => (p.distanceMeters ?? 99999) <= 2200) ? 'WALK' : 'DRIVE';

  try {
    const res = await fetch(
      'https://routes.googleapis.com/distanceMatrix/v2:computeRouteMatrix',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Goog-Api-Key': apiKey,
          'X-Goog-FieldMask':
            'originIndex,destinationIndex,duration,distanceMeters,status,condition',
          'X-Goog-Maps-Solution-ID': SOLUTION_ID,
        },
        body: JSON.stringify({
          origins: [
            {
              waypoint: {
                location: {
                  latLng: { latitude: originLat, longitude: originLng },
                },
              },
            },
          ],
          destinations: targets.map((p) => ({
            waypoint: {
              location: {
                latLng: { latitude: p.lat, longitude: p.lng },
              },
            },
          })),
          travelMode,
        }),
      }
    );

    if (!res.ok) {
      return places;
    }

    const rawText = await res.text();
    const matrixItems = JSON.parse(rawText) as Array<{
      destinationIndex?: number;
      distanceMeters?: number;
      duration?: string;
      condition?: string;
    }>;

    if (!Array.isArray(matrixItems)) return places;

    const updated = [...places];
    for (const item of matrixItems) {
      if (
        typeof item.destinationIndex === 'number' &&
        item.condition === 'ROUTE_EXISTS' &&
        updated[item.destinationIndex]
      ) {
        const secs = parseGoogleDuration(item.duration);
        updated[item.destinationIndex] = {
          ...updated[item.destinationIndex],
          distanceMeters:
            typeof item.distanceMeters === 'number'
              ? item.distanceMeters
              : updated[item.destinationIndex].distanceMeters,
          estimatedTravelTimeText:
            secs > 0 ? formatDurationSeconds(secs) : null,
          estimatedTravelMode: secs > 0 ? travelMode : null,
        };
      }
    }
    return updated;
  } catch {
    return places;
  }
}

export interface SearchPlacesParams {
  query?: string;
  lat: number;
  lng: number;
  radiusMeters?: number;
  includedType?: string;
  priceLevels?: string[];
  openNow?: boolean;
  maxResultCount?: number;
}

export async function searchRealPlaces(
  params: SearchPlacesParams
): Promise<PlaceSummary[]> {
  const apiKey = getMapsApiKey();
  if (!apiKey) {
    throw new MapsApiError(
      'Google Maps API key is not configured yet. Please add GOOGLE_MAPS_API_KEY in Settings -> Secrets.',
      503,
      false
    );
  }

  const radius = Math.min(Math.max(params.radiusMeters || 5000, 500), 50000);
  const count = Math.min(Math.max(params.maxResultCount || 8, 1), 15);
  const useTextSearch = Boolean(params.query && params.query.trim().length > 0);

  const executeRequest = async (fieldMask: string) => {
    if (useTextSearch) {
      const body: Record<string, unknown> = {
        textQuery: params.query!.trim(),
        pageSize: count,
        locationBias: {
          circle: {
            center: { latitude: params.lat, longitude: params.lng },
            radius,
          },
        },
      };
      if (params.includedType) {
        body.includedType = params.includedType;
      }
      if (params.priceLevels && params.priceLevels.length > 0) {
        body.priceLevels = params.priceLevels;
      }
      if (typeof params.openNow === 'boolean') {
        body.openNow = params.openNow;
      }

      return fetch('https://places.googleapis.com/v1/places:searchText', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Goog-Api-Key': apiKey,
          'X-Goog-FieldMask': fieldMask,
          'X-Goog-Maps-Solution-ID': SOLUTION_ID,
        },
        body: JSON.stringify(body),
      });
    } else {
      const body: Record<string, unknown> = {
        maxResultCount: count,
        rankPreference: 'POPULARITY',
        locationRestriction: {
          circle: {
            center: { latitude: params.lat, longitude: params.lng },
            radius,
          },
        },
      };
      if (params.includedType) {
        body.includedTypes = [params.includedType];
      } else {
        body.includedTypes = [
          'cafe',
          'restaurant',
          'book_store',
          'park',
          'museum',
          'tourist_attraction',
        ];
      }

      return fetch('https://places.googleapis.com/v1/places:searchNearby', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Goog-Api-Key': apiKey,
          'X-Goog-FieldMask': fieldMask,
          'X-Goog-Maps-Solution-ID': SOLUTION_ID,
        },
        body: JSON.stringify(body),
      });
    }
  };

  let response = await executeRequest(EXTENDED_PLACES_FIELD_MASK);
  let data = (await response.json().catch(() => ({}))) as {
    places?: RawGooglePlace[];
    error?: { status?: string; message?: string };
  };

  // Fallback to base field mask if Atmosphere SKU field is unavailable
  if (!response.ok && (response.status === 400 || response.status === 403)) {
    if (!checkQuotaError(response.status, data)) {
      response = await executeRequest(BASE_PLACES_FIELD_MASK);
      data = (await response.json().catch(() => ({}))) as {
        places?: RawGooglePlace[];
        error?: { status?: string; message?: string };
      };
    }
  }

  if (!response.ok) {
    const quota = checkQuotaError(response.status, data);
    throw new MapsApiError(
      data.error?.message || `Places API error (${response.status})`,
      response.status,
      quota
    );
  }

  // If strict filters (openNow / priceLevels / includedType) returned zero matches on a text query,
  // retry once with broader parameters so natural phrasing still discovers real nearby spots.
  if (
    useTextSearch &&
    (!data.places || data.places.length === 0) &&
    (params.includedType ||
      (params.priceLevels && params.priceLevels.length > 0) ||
      typeof params.openNow === 'boolean')
  ) {
    const broaderRes = await fetch(
      'https://places.googleapis.com/v1/places:searchText',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Goog-Api-Key': apiKey,
          'X-Goog-FieldMask': BASE_PLACES_FIELD_MASK,
          'X-Goog-Maps-Solution-ID': SOLUTION_ID,
        },
        body: JSON.stringify({
          textQuery: params.query!.trim(),
          pageSize: count,
          locationBias: {
            circle: {
              center: { latitude: params.lat, longitude: params.lng },
              radius: Math.max(radius, 10000),
            },
          },
        }),
      }
    );
    if (broaderRes.ok) {
      const broaderData = (await broaderRes.json().catch(() => ({}))) as {
        places?: RawGooglePlace[];
      };
      if (broaderData.places && broaderData.places.length > 0) {
        data = broaderData;
      }
    }
  }

  const mapped = (data.places || [])
    .map((p) => mapRawPlace(p, params.lat, params.lng))
    .filter((p): p is PlaceSummary => p !== null);

  return enrichWithRouteMatrix(mapped, params.lat, params.lng);
}

export async function getRealPlaceDetails(
  placeId: string,
  userLat?: number | null,
  userLng?: number | null
): Promise<PlaceSummary> {
  const apiKey = getMapsApiKey();
  if (!apiKey) {
    throw new MapsApiError('Google Maps API key is not configured.', 503, false);
  }

  const detailFields = [
    'id',
    'displayName',
    'formattedAddress',
    'shortFormattedAddress',
    'location',
    'types',
    'primaryType',
    'primaryTypeDisplayName',
    'rating',
    'userRatingCount',
    'priceLevel',
    'regularOpeningHours',
    'currentOpeningHours',
    'photos',
    'editorialSummary',
    'googleMapsUri',
    'googleMapsLinks',
  ].join(',');

  const baseDetailFields = [
    'id',
    'displayName',
    'formattedAddress',
    'shortFormattedAddress',
    'location',
    'types',
    'primaryType',
    'primaryTypeDisplayName',
    'rating',
    'userRatingCount',
    'priceLevel',
    'regularOpeningHours',
    'currentOpeningHours',
    'photos',
    'googleMapsUri',
    'googleMapsLinks',
  ].join(',');

  const fetchDetail = (mask: string) =>
    fetch(
      `https://places.googleapis.com/v1/places/${encodeURIComponent(placeId)}`,
      {
        method: 'GET',
        headers: {
          'Content-Type': 'application/json',
          'X-Goog-Api-Key': apiKey,
          'X-Goog-FieldMask': mask,
          'X-Goog-Maps-Solution-ID': SOLUTION_ID,
        },
      }
    );

  let response = await fetchDetail(detailFields);
  let data = (await response.json().catch(() => ({}))) as RawGooglePlace & {
    error?: { status?: string; message?: string };
  };

  if (!response.ok && (response.status === 400 || response.status === 403)) {
    if (!checkQuotaError(response.status, data)) {
      response = await fetchDetail(baseDetailFields);
      data = (await response.json().catch(() => ({}))) as RawGooglePlace & {
        error?: { status?: string; message?: string };
      };
    }
  }

  if (!response.ok) {
    throw new MapsApiError(
      data.error?.message || `Place Details error (${response.status})`,
      response.status,
      checkQuotaError(response.status, data)
    );
  }

  const mapped = mapRawPlace(data, userLat, userLng);
  if (!mapped) {
    throw new MapsApiError('Place details incomplete.', 404, false);
  }

  if (typeof userLat === 'number' && typeof userLng === 'number') {
    const [enriched] = await enrichWithRouteMatrix([mapped], userLat, userLng);
    return enriched || mapped;
  }

  return mapped;
}

export async function computeRealRoute(params: {
  originLat: number;
  originLng: number;
  destLat: number;
  destLng: number;
  travelMode: TravelModeOption;
}): Promise<RoutePreviewData> {
  const apiKey = getMapsApiKey();
  if (!apiKey) {
    throw new MapsApiError('Google Maps API key is not configured.', 503, false);
  }

  const body: Record<string, unknown> = {
    origin: {
      location: {
        latLng: { latitude: params.originLat, longitude: params.originLng },
      },
    },
    destination: {
      location: {
        latLng: { latitude: params.destLat, longitude: params.destLng },
      },
    },
    travelMode: params.travelMode,
    languageCode: 'en-US',
    units: 'METRIC',
  };

  if (params.travelMode === 'DRIVE') {
    body.routingPreference = 'TRAFFIC_AWARE';
  }

  const response = await fetch(
    'https://routes.googleapis.com/directions/v2:computeRoutes',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': apiKey,
        'X-Goog-FieldMask':
          'routes.duration,routes.distanceMeters,routes.polyline.encodedPolyline,routes.legs.steps.navigationInstruction,routes.legs.steps.distanceMeters,routes.legs.steps.staticDuration',
        'X-Goog-Maps-Solution-ID': SOLUTION_ID,
      },
      body: JSON.stringify(body),
    }
  );

  const data = (await response.json().catch(() => ({}))) as {
    routes?: Array<{
      distanceMeters?: number;
      duration?: string;
      polyline?: { encodedPolyline?: string };
      legs?: Array<{
        steps?: Array<{
          distanceMeters?: number;
          staticDuration?: string;
          navigationInstruction?: { instructions?: string };
        }>;
      }>;
    }>;
    error?: { status?: string; message?: string };
  };

  if (!response.ok) {
    throw new MapsApiError(
      data.error?.message || `Routes API error (${response.status})`,
      response.status,
      checkQuotaError(response.status, data)
    );
  }

  const route = data.routes?.[0];
  if (!route) {
    throw new MapsApiError(
      'No route could be found for this travel mode between those locations.',
      404,
      false
    );
  }

  const durationSeconds = parseGoogleDuration(route.duration);
  const steps = (route.legs?.[0]?.steps || [])
    .filter((s) => s.navigationInstruction?.instructions)
    .map((s) => ({
      instruction: s.navigationInstruction!.instructions!,
      distanceMeters: s.distanceMeters || 0,
      durationText: formatDurationSeconds(parseGoogleDuration(s.staticDuration)),
    }));

  return {
    travelMode: params.travelMode,
    distanceMeters: route.distanceMeters || 0,
    durationSeconds,
    durationText: formatDurationSeconds(durationSeconds),
    encodedPolyline: route.polyline?.encodedPolyline || null,
    steps,
  };
}

export async function geocodeManualArea(address: string): Promise<{
  lat: number;
  lng: number;
  areaLabel: string;
}> {
  const apiKey = getMapsApiKey();
  if (!apiKey) {
    throw new MapsApiError('Google Maps API key is not configured.', 503, false);
  }

  // Try Geocoding API v4 first
  try {
    const res = await fetch(
      `https://geocode.googleapis.com/v4/geocode/address/${encodeURIComponent(
        address
      )}?languageCode=en`,
      {
        method: 'GET',
        headers: {
          'Content-Type': 'application/json',
          'X-Goog-Api-Key': apiKey,
          'X-Goog-FieldMask':
            'results.placeId,results.location,results.formattedAddress',
          'X-Goog-Maps-Solution-ID': SOLUTION_ID,
        },
      }
    );
    const data = (await res.json().catch(() => ({}))) as {
      results?: Array<{
        location?: { latitude?: number; longitude?: number };
        formattedAddress?: string;
      }>;
      error?: { status?: string; message?: string };
    };

    if (res.ok && data.results?.[0]?.location) {
      const loc = data.results[0].location;
      if (typeof loc.latitude === 'number' && typeof loc.longitude === 'number') {
        return {
          lat: loc.latitude,
          lng: loc.longitude,
          areaLabel: data.results[0].formattedAddress || address,
        };
      }
    }
    if (checkQuotaError(res.status, data)) {
      throw new MapsApiError(
        data.error?.message || 'Maps quota exceeded',
        res.status,
        true
      );
    }
  } catch (err) {
    if (err instanceof MapsApiError) throw err;
  }

  // Fallback to Places Text Search (New) to resolve city/area coordinates
  const res = await fetch('https://places.googleapis.com/v1/places:searchText', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Goog-Api-Key': apiKey,
      'X-Goog-FieldMask':
        'places.id,places.displayName,places.formattedAddress,places.location',
      'X-Goog-Maps-Solution-ID': SOLUTION_ID,
    },
    body: JSON.stringify({
      textQuery: address,
      pageSize: 1,
    }),
  });

  const data = (await res.json().catch(() => ({}))) as {
    places?: Array<{
      displayName?: { text?: string };
      formattedAddress?: string;
      location?: { latitude?: number; longitude?: number };
    }>;
    error?: { status?: string; message?: string };
  };

  if (!res.ok) {
    throw new MapsApiError(
      data.error?.message || 'Unable to look up that location.',
      res.status,
      checkQuotaError(res.status, data)
    );
  }

  const place = data.places?.[0];
  if (
    !place?.location ||
    typeof place.location.latitude !== 'number' ||
    typeof place.location.longitude !== 'number'
  ) {
    throw new MapsApiError(
      `Could not find "${address}". Please try a more specific city or neighborhood name.`,
      404,
      false
    );
  }

  return {
    lat: place.location.latitude,
    lng: place.location.longitude,
    areaLabel:
      place.formattedAddress || place.displayName?.text || address,
  };
}

export async function reverseGeocodeCoords(
  lat: number,
  lng: number
): Promise<string> {
  const apiKey = getMapsApiKey();
  if (!apiKey) return `${lat.toFixed(4)}, ${lng.toFixed(4)}`;

  try {
    const url = new URL('https://geocode.googleapis.com/v4/geocode/location');
    url.searchParams.append('location.latitude', String(lat));
    url.searchParams.append('location.longitude', String(lng));
    url.searchParams.append('languageCode', 'en');

    const res = await fetch(url.toString(), {
      method: 'GET',
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': apiKey,
        'X-Goog-FieldMask':
          'results.formattedAddress,results.addressComponents',
        'X-Goog-Maps-Solution-ID': SOLUTION_ID,
      },
    });
    if (!res.ok) {
      return `${lat.toFixed(4)}, ${lng.toFixed(4)}`;
    }
    const data = (await res.json()) as {
      results?: Array<{
        formattedAddress?: string;
        addressComponents?: Array<{
          longText?: string;
          types?: string[];
        }>;
      }>;
    };
    const first = data.results?.[0];
    if (!first) return `${lat.toFixed(4)}, ${lng.toFixed(4)}`;

    const neighborhood = first.addressComponents?.find((c) =>
      c.types?.includes('neighborhood') || c.types?.includes('sublocality')
    )?.longText;
    const locality = first.addressComponents?.find((c) =>
      c.types?.includes('locality')
    )?.longText;

    if (neighborhood && locality) return `${neighborhood}, ${locality}`;
    if (locality) return locality;
    return first.formattedAddress || `${lat.toFixed(4)}, ${lng.toFixed(4)}`;
  } catch {
    return `${lat.toFixed(4)}, ${lng.toFixed(4)}`;
  }
}

import { useEffect, useRef, useState } from 'react';
import {
  Map as GoogleMap,
  AdvancedMarker,
  Pin,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import {
  ArrowLeft,
  ExternalLink,
  Navigation,
  AlertCircle,
  Footprints,
  Car,
  TrainFront,
} from 'lucide-react';
import { apiRequest } from '../services/apiClient.ts';
import { speakAssistantText } from '../services/voiceService.ts';
import { CuteCatMark } from './CuteCatMark.tsx';
import type {
  LocationState,
  PlaceSummary,
  RoutePreviewData,
  TravelModeOption,
  VoiceSettings,
} from '../types.ts';

interface RouteMapViewProps {
  destination: PlaceSummary;
  location: LocationState;
  mapsConfigured: boolean;
  voiceSettings: VoiceSettings;
  onBack: () => void;
  onChangeLocation: () => void;
}

function haversineMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const R = 6371000;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

function formatDistance(meters: number): string {
  if (meters < 1000) return `${meters} m`;
  return `${(meters / 1000).toFixed(2)} km`;
}

interface MapsPolylineInstance {
  setMap: (map: unknown) => void;
  setOptions: (opts: { strokeColor?: string; strokeWeight?: number }) => void;
}

interface MapsBoundsInstance {
  extend: (pt: { lat: number; lng: number } | unknown) => void;
}

interface MapsMapInstance {
  fitBounds: (bounds: unknown, padding?: number) => void;
}

interface GoogleMapsRuntime {
  maps?: {
    Polyline?: new (opts: {
      path: unknown[];
      strokeColor: string;
      strokeOpacity: number;
      strokeWeight: number;
    }) => MapsPolylineInstance;
    LatLngBounds?: new () => MapsBoundsInstance;
  };
}

// Inner component using Google Maps JS SDK hooks inside <Map>
function RoutePolylineLayer({
  origin,
  destination,
  encodedPolyline,
  travelMode,
  onSdkRouteComputed,
}: {
  origin: { lat: number; lng: number } | null;
  destination: { lat: number; lng: number };
  encodedPolyline: string | null;
  travelMode: TravelModeOption;
  onSdkRouteComputed: (data: Partial<RoutePreviewData>) => void;
}) {
  const map = useMap() as MapsMapInstance | null;
  const geometryLib = useMapsLibrary('geometry') as {
    encoding?: { decodePath: (encoded: string) => unknown[] };
  } | null;
  const routesLib = useMapsLibrary('routes');
  const polylinesRef = useRef<MapsPolylineInstance[]>([]);

  // Draw polyline from backend Routes API if available
  useEffect(() => {
    if (!map) return;

    const gMaps = (window as unknown as { google?: GoogleMapsRuntime }).google?.maps;
    polylinesRef.current.forEach((p) => p.setMap(null));
    polylinesRef.current = [];

    if (encodedPolyline && geometryLib?.encoding && gMaps?.Polyline && gMaps?.LatLngBounds) {
      const path = geometryLib.encoding.decodePath(encodedPolyline);
      const polyline = new gMaps.Polyline({
        path,
        strokeColor: '#7C3AED',
        strokeOpacity: 0.92,
        strokeWeight: 6,
      });
      polyline.setMap(map);
      polylinesRef.current.push(polyline);

      const bounds = new gMaps.LatLngBounds();
      path.forEach((pt) => bounds.extend(pt));
      if (origin) bounds.extend(origin);
      bounds.extend(destination);
      map.fitBounds(bounds, 56);
    } else if (origin && routesLib) {
      // Fallback: compute route directly using JS SDK Route.computeRoutes
      const sdkMode =
        travelMode === 'DRIVE'
          ? 'DRIVING'
          : travelMode === 'TRANSIT'
          ? 'TRANSIT'
          : 'WALKING';

      const RouteClass = (routesLib as unknown as {
        Route?: {
          computeRoutes: (req: unknown) => Promise<{
            routes?: Array<{
              distanceMeters?: number;
              durationMillis?: number;
              viewport?: unknown;
              createPolylines: () => MapsPolylineInstance[];
            }>;
          }>;
        };
      }).Route;

      if (RouteClass?.computeRoutes) {
        RouteClass.computeRoutes({
          origin,
          destination,
          travelMode: sdkMode,
          fields: ['path', 'distanceMeters', 'durationMillis', 'viewport'],
        })
          .then(({ routes }) => {
            const first = routes?.[0];
            if (!first) return;
            const created = first.createPolylines();
            created.forEach((p) => {
              p.setOptions({ strokeColor: '#7C3AED', strokeWeight: 6 });
              p.setMap(map);
            });
            polylinesRef.current = created;
            if (first.viewport) {
              map.fitBounds(first.viewport, 56);
            }
            const secs = Math.round((first.durationMillis || 0) / 1000);
            onSdkRouteComputed({
              distanceMeters: first.distanceMeters || 0,
              durationSeconds: secs,
            });
          })
          .catch(() => {
            // Handled by parent error state
          });
      }
    } else if (origin && gMaps?.LatLngBounds) {
      const bounds = new gMaps.LatLngBounds();
      bounds.extend(origin);
      bounds.extend(destination);
      map.fitBounds(bounds, 64);
    }

    return () => {
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
    };
  }, [map, geometryLib, routesLib, encodedPolyline, origin, destination, travelMode, onSdkRouteComputed]);

  return null;
}

export function RouteMapView({
  destination,
  location,
  mapsConfigured,
  voiceSettings,
  onBack,
  onChangeLocation,
}: RouteMapViewProps) {
  const [travelMode, setTravelMode] = useState<TravelModeOption>('WALK');
  const [routeData, setRouteData] = useState<RoutePreviewData | null>(null);
  const [routeLoading, setRouteLoading] = useState(false);
  const [routeError, setRouteError] = useState<string | null>(null);

  // Smooth animated cat position (ONLY moves when real GPS updates occur!)
  const [smoothCatPos, setSmoothCatPos] = useState<{ lat: number; lng: number } | null>(
    location.lat !== null && location.lng !== null
      ? { lat: location.lat, lng: location.lng }
      : null
  );
  const [catIsMoving, setCatIsMoving] = useState(false);
  const prevGpsRef = useRef<{ lat: number; lng: number } | null>(
    location.lat !== null && location.lng !== null
      ? { lat: location.lat, lng: location.lng }
      : null
  );
  const announcedStateRef = useRef<'none' | 'started' | 'closer' | 'arrived'>('none');

  const hasOrigin = location.lat !== null && location.lng !== null;
  const isLiveGps = location.mode === 'gps' && location.isLiveTracking && hasOrigin;

  // Smoothly interpolate cat marker ONLY between real location updates
  useEffect(() => {
    if (location.lat === null || location.lng === null) {
      setSmoothCatPos(null);
      setCatIsMoving(false);
      return;
    }

    const target = { lat: location.lat, lng: location.lng };
    const start = prevGpsRef.current;

    if (!start || !isLiveGps) {
      prevGpsRef.current = target;
      setSmoothCatPos(target);
      setCatIsMoving(false);
      return;
    }

    const deltaMeters = haversineMeters(start.lat, start.lng, target.lat, target.lng);
    if (deltaMeters < 2) {
      setSmoothCatPos(target);
      setCatIsMoving(false);
      return;
    }

    setCatIsMoving(true);
    const startTime = performance.now();
    const duration = 900;
    let rafId = 0;

    const tick = (now: number) => {
      const progress = Math.min(1, (now - startTime) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      setSmoothCatPos({
        lat: start.lat + (target.lat - start.lat) * eased,
        lng: start.lng + (target.lng - start.lng) * eased,
      });
      if (progress < 1) {
        rafId = requestAnimationFrame(tick);
      } else {
        prevGpsRef.current = target;
        setCatIsMoving(false);
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [location.lat, location.lng, isLiveGps]);

  // Fetch route from Routes API when origin, destination, or mode changes
  useEffect(() => {
    if (!hasOrigin || location.lat === null || location.lng === null) {
      setRouteData(null);
      setRouteError(
        'Your current location is unavailable. Please allow location access or enter your current area to view routes.'
      );
      return;
    }

    let cancelled = false;
    setRouteLoading(true);
    setRouteError(null);

    apiRequest<{ route: RoutePreviewData }>('/api/maps/route', {
      method: 'POST',
      body: JSON.stringify({
        originLat: location.lat,
        originLng: location.lng,
        destLat: destination.lat,
        destLng: destination.lng,
        travelMode,
      }),
    })
      .then((res) => {
        if (!cancelled) {
          setRouteData(res.route);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setRouteData(null);
          setRouteError(
            err instanceof Error
              ? err.message
              : 'Unable to retrieve route for this travel mode.'
          );
        }
      })
      .finally(() => {
        if (!cancelled) setRouteLoading(false);
      });

    return () => {
      cancelled = true;
    };
    // Recompute when destination or mode changes (not on every tiny GPS jitter)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [destination.id, destination.lat, destination.lng, travelMode, hasOrigin]);

  // Live remaining distance & authentic journey milestone voice updates
  const liveRemainingMeters =
    hasOrigin && location.lat !== null && location.lng !== null
      ? haversineMeters(location.lat, location.lng, destination.lat, destination.lng)
      : null;

  let journeyMessage = 'Select your location to start exploring.';
  if (isLiveGps && liveRemainingMeters !== null) {
    if (liveRemainingMeters <= 45) {
      journeyMessage = "Yay! You've reached your destination ♡";
    } else if (liveRemainingMeters <= 250) {
      journeyMessage = "We're getting closer, dear!";
    } else {
      journeyMessage = 'Your little adventure is about to begin!';
    }
  } else if (hasOrigin) {
    journeyMessage =
      'Route preview ready from your entered area. Enable live GPS to watch the kitty follow your walk.';
  }

  // Trigger voice update ONLY when live GPS confirms real state transition
  useEffect(() => {
    if (!isLiveGps || liveRemainingMeters === null) return;

    if (liveRemainingMeters <= 45 && announcedStateRef.current !== 'arrived') {
      announcedStateRef.current = 'arrived';
      void speakAssistantText(
        `Yay! You've reached your destination, ${destination.name}!`,
        voiceSettings
      );
    } else if (
      liveRemainingMeters > 45 &&
      liveRemainingMeters <= 250 &&
      announcedStateRef.current !== 'closer' &&
      announcedStateRef.current !== 'arrived'
    ) {
      announcedStateRef.current = 'closer';
      void speakAssistantText("We're getting closer, dear!", voiceSettings);
    }
  }, [isLiveGps, liveRemainingMeters, destination.name, voiceSettings]);

  const trackExternalMapsClick = () => {
    void apiRequest('/api/analytics/event', {
      method: 'POST',
      body: JSON.stringify({ eventType: 'external_maps_opened' }),
    }).catch(() => {});
  };

  const googleMapsExternalUrl =
    destination.directionsUri ||
    `https://www.google.com/maps/dir/?api=1&destination=${destination.lat},${destination.lng}${
      hasOrigin ? `&origin=${location.lat},${location.lng}` : ''
    }&travelmode=${
      travelMode === 'DRIVE'
        ? 'driving'
        : travelMode === 'TRANSIT'
        ? 'transit'
        : 'walking'
    }`;

  const defaultCenter =
    smoothCatPos || { lat: destination.lat, lng: destination.lng };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-8 py-6 space-y-5">
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <button
          type="button"
          onClick={onBack}
          className="min-h-[44px] px-3 -ml-3 inline-flex items-center gap-2 text-sm font-semibold text-[#5E5475] hover:text-[#1E1633] transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to {destination.name}</span>
        </button>

        {/* Travel Mode Switcher */}
        <div className="flex items-center gap-1 p-1 bg-[#F5EFFB] rounded-2xl border border-[#ECE4F6]">
          <button
            type="button"
            onClick={() => setTravelMode('WALK')}
            className={`min-h-[40px] px-3.5 py-1.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 transition-colors ${
              travelMode === 'WALK'
                ? 'bg-white text-[#1E1633] shadow-sm'
                : 'text-[#5E5475] hover:text-[#1E1633]'
            }`}
          >
            <Footprints className="w-3.5 h-3.5" />
            <span>Walk</span>
          </button>
          <button
            type="button"
            onClick={() => setTravelMode('DRIVE')}
            className={`min-h-[40px] px-3.5 py-1.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 transition-colors ${
              travelMode === 'DRIVE'
                ? 'bg-white text-[#1E1633] shadow-sm'
                : 'text-[#5E5475] hover:text-[#1E1633]'
            }`}
          >
            <Car className="w-3.5 h-3.5" />
            <span>Drive</span>
          </button>
          <button
            type="button"
            onClick={() => setTravelMode('TRANSIT')}
            className={`min-h-[40px] px-3.5 py-1.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 transition-colors ${
              travelMode === 'TRANSIT'
                ? 'bg-white text-[#1E1633] shadow-sm'
                : 'text-[#5E5475] hover:text-[#1E1633]'
            }`}
          >
            <TrainFront className="w-3.5 h-3.5" />
            <span>Transit</span>
          </button>
        </div>
      </div>

      {/* Main Split: Embedded Google Map + Journey Info Card */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Map Viewport */}
        <div className="lg:col-span-8 bg-white rounded-3xl border border-[#ECE4F6] shadow-sm overflow-hidden">
          {!mapsConfigured ? (
            <div className="h-[420px] lg:h-[560px] flex flex-col items-center justify-center p-8 text-center space-y-3 bg-[#FAF7FC]">
              <AlertCircle className="w-8 h-8 text-[#B45309]" />
              <h2 className="font-display text-xl font-bold text-[#1E1633]">
                Embedded Google Map Unavailable
              </h2>
              <p className="text-sm text-[#5E5475] max-w-md">
                Google Maps API key is not configured yet. You can still open
                directions directly in Google Maps below.
              </p>
              <a
                href={googleMapsExternalUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={trackExternalMapsClick}
                className="min-h-[44px] px-5 py-2.5 bg-[#7C3AED] text-white text-sm font-semibold rounded-2xl inline-flex items-center gap-2"
              >
                <span>Open in Google Maps</span>
                <ExternalLink className="w-4 h-4" />
              </a>
            </div>
          ) : (
            <div className="w-full h-[420px] sm:h-[480px] lg:h-[580px]">
              <GoogleMap
                defaultCenter={defaultCenter}
                defaultZoom={15}
                mapId="DEMO_MAP_ID"
                gestureHandling="greedy"
                disableDefaultUI={false}
                streetViewControl={false}
                mapTypeControl={false}
                internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
                style={{ width: '100%', height: '100%' }}
              >
                {/* Cute Cat Location Tracker Marker */}
                {smoothCatPos && (
                  <AdvancedMarker
                    position={smoothCatPos}
                    title={
                      isLiveGps
                        ? 'Your live location with Kitty'
                        : 'Your selected area (live tracking paused)'
                    }
                    zIndex={20}
                  >
                    <CuteCatMark
                      isMoving={catIsMoving}
                      isPaused={!isLiveGps}
                      size={38}
                      label={isLiveGps ? 'You & Kitty' : 'Paused'}
                    />
                  </AdvancedMarker>
                )}

                {/* Destination Marker */}
                <AdvancedMarker
                  position={{ lat: destination.lat, lng: destination.lng }}
                  title={destination.name}
                  zIndex={10}
                >
                  <Pin
                    background="#EC4899"
                    borderColor="#9D174D"
                    glyphColor="#FFFFFF"
                  />
                </AdvancedMarker>

                <RoutePolylineLayer
                  origin={smoothCatPos}
                  destination={{ lat: destination.lat, lng: destination.lng }}
                  encodedPolyline={routeData?.encodedPolyline || null}
                  travelMode={travelMode}
                  onSdkRouteComputed={(sdkData) => {
                    if (!routeData && sdkData.distanceMeters) {
                      setRouteData({
                        travelMode,
                        distanceMeters: sdkData.distanceMeters,
                        durationSeconds: sdkData.durationSeconds || 0,
                        durationText: `${Math.max(
                          1,
                          Math.round((sdkData.durationSeconds || 60) / 60)
                        )} min`,
                        encodedPolyline: null,
                        steps: [],
                      });
                    }
                  }}
                />
              </GoogleMap>
            </div>
          )}
        </div>

        {/* Right Column: Journey Experience Card & Route Steps */}
        <aside className="lg:col-span-4 flex flex-col gap-5">
          {/* Journey Experience Card */}
          <div className="bg-white rounded-3xl border border-[#ECE4F6] shadow-sm p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-xs font-medium text-[#7C3AED]">
                  {isLiveGps
                    ? 'Live GPS Companion Active'
                    : hasOrigin
                    ? 'Manual Area Preview'
                    : 'Location Unavailable'}
                </p>
                <h1 className="font-display text-xl font-bold text-[#1E1633] mt-1">
                  {destination.name}
                </h1>
                <p className="text-xs text-[#5E5475] mt-0.5">
                  {destination.address}
                </p>
              </div>
            </div>

            <div className="p-4 rounded-2xl bg-[#F5EFFB] text-sm font-medium text-[#3B0764]">
              {journeyMessage}
            </div>

            {!hasOrigin ? (
              <div className="space-y-3">
                <p className="text-xs text-[#9F1239]">
                  Location access is unavailable, so distance and route cannot be
                  calculated yet.
                </p>
                <button
                  type="button"
                  onClick={onChangeLocation}
                  className="w-full min-h-[44px] px-4 py-2 bg-[#7C3AED] text-white text-sm font-semibold rounded-2xl"
                >
                  Enable or Enter Location
                </button>
              </div>
            ) : routeLoading ? (
              <p className="text-sm text-[#5E5475]">
                Calculating real route with Google Maps...
              </p>
            ) : routeError ? (
              <div
                role="alert"
                className="p-3.5 rounded-2xl bg-[#FFF1F2] border border-[#FECDD3] text-xs text-[#9F1239]"
              >
                {routeError}
              </div>
            ) : routeData ? (
              <div className="grid grid-cols-2 gap-4 pt-2 border-t border-[#ECE4F6]">
                <div>
                  <p className="text-xs text-[#5E5475]">
                    {isLiveGps ? 'Distance Remaining' : 'Route Distance'}
                  </p>
                  <p className="font-mono tabular-nums text-xl font-bold text-[#1E1633] mt-0.5">
                    {formatDistance(
                      isLiveGps && liveRemainingMeters !== null
                        ? Math.min(liveRemainingMeters, routeData.distanceMeters)
                        : routeData.distanceMeters
                    )}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-[#5E5475]">Estimated Time</p>
                  <p className="font-mono tabular-nums text-xl font-bold text-[#1E1633] mt-0.5">
                    {routeData.durationText}
                  </p>
                </div>
              </div>
            ) : null}

            <a
              href={googleMapsExternalUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={trackExternalMapsClick}
              className="w-full min-h-[48px] px-5 py-3 bg-[#7C3AED] hover:bg-[#6D28D9] text-white font-semibold text-sm rounded-2xl shadow-sm inline-flex items-center justify-center gap-2 transition-colors"
            >
              <Navigation className="w-4 h-4" />
              <span>Open in Google Maps</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>

          {/* Step-by-Step Preview */}
          {routeData && routeData.steps.length > 0 && (
            <div className="bg-white rounded-3xl border border-[#ECE4F6] shadow-sm p-5 flex-1 max-h-72 overflow-y-auto">
              <h2 className="text-sm font-semibold text-[#1E1633] mb-3">
                Route Steps
              </h2>
              <ol className="space-y-3">
                {routeData.steps.map((step, idx) => (
                  <li
                    key={`${idx}-${step.distanceMeters}`}
                    className="text-xs text-[#3E3554] pb-2.5 border-b border-[#F3EDF9] last:border-b-0 last:pb-0 flex justify-between gap-3"
                  >
                    <span>
                      <span className="font-semibold text-[#7C3AED] mr-1.5">
                        {idx + 1}.
                      </span>
                      {step.instruction}
                    </span>
                    <span className="font-mono tabular-nums text-[#5E5475] shrink-0">
                      {formatDistance(step.distanceMeters)}
                    </span>
                  </li>
                ))}
              </ol>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}

import { useEffect, useState } from 'react';
import { ArrowLeft, MapPin, Clock, Navigation, ExternalLink } from 'lucide-react';
import { apiRequest } from '../services/apiClient.ts';
import { PlacePhoto } from './PlacePhoto.tsx';
import type { LocationState, PlaceSummary } from '../types.ts';

interface PlaceDetailsScreenProps {
  place: PlaceSummary;
  location: LocationState;
  onBack: () => void;
  onExplorePlace: (place: PlaceSummary) => void;
}

function formatDistance(meters: number | null): string | null {
  if (meters === null) return null;
  if (meters < 1000) return `${meters} m away`;
  return `${(meters / 1000).toFixed(1)} km away`;
}

export function PlaceDetailsScreen({
  place,
  location,
  onBack,
  onExplorePlace,
}: PlaceDetailsScreenProps) {
  const [detailedPlace, setDetailedPlace] = useState<PlaceSummary>(place);
  const [loadingDetails, setLoadingDetails] = useState(false);

  useEffect(() => {
    setDetailedPlace(place);
    let cancelled = false;
    setLoadingDetails(true);
    const qs =
      location.lat !== null && location.lng !== null
        ? `?lat=${location.lat}&lng=${location.lng}`
        : '';

    apiRequest<{ place: PlaceSummary }>(
      `/api/places/${encodeURIComponent(place.id)}${qs}`
    )
      .then((res) => {
        if (!cancelled && res.place) {
          setDetailedPlace(res.place);
        }
      })
      .catch(() => {
        // Keep initial place summary if detail refresh fails
      })
      .finally(() => {
        if (!cancelled) setLoadingDetails(false);
      });

    return () => {
      cancelled = true;
    };
  }, [place, location.lat, location.lng]);

  const distanceText = formatDistance(detailedPlace.distanceMeters);
  const travelText = detailedPlace.estimatedTravelTimeText
    ? `${detailedPlace.estimatedTravelTimeText} ${
        detailedPlace.estimatedTravelMode === 'DRIVE' ? 'drive' : 'walk'
      }`
    : null;

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-8 py-6 space-y-6">
      <button
        type="button"
        onClick={onBack}
        className="min-h-[44px] px-3 -ml-3 inline-flex items-center gap-2 text-sm font-semibold text-[#5E5475] hover:text-[#1E1633] transition-colors"
      >
        <ArrowLeft className="w-4 h-4" />
        <span>Back to places</span>
      </button>

      <article className="bg-white rounded-3xl border border-[#ECE4F6] shadow-sm overflow-hidden">
        {/* Large Place Photograph */}
        <div className="w-full h-64 sm:h-80 lg:h-96 overflow-hidden">
          <PlacePhoto
            photoName={detailedPlace.photoName}
            placeName={detailedPlace.name}
            attribution={detailedPlace.photoAttribution}
            maxWidthPx={1200}
            className="w-full h-64 sm:h-80 lg:h-96 object-cover"
          />
        </div>

        <div className="p-6 sm:p-8 lg:p-10 space-y-6">
          <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-6">
            <div className="space-y-2 max-w-2xl">
              <p className="text-sm font-medium text-[#7C3AED]">
                {[
                  detailedPlace.category,
                  detailedPlace.rating !== null
                    ? `★ ${detailedPlace.rating.toFixed(1)}${
                        detailedPlace.userRatingCount
                          ? ` (${detailedPlace.userRatingCount.toLocaleString()} reviews)`
                          : ''
                      }`
                    : null,
                  detailedPlace.isOpenNow === true
                    ? 'Open now'
                    : detailedPlace.isOpenNow === false
                    ? 'Currently closed'
                    : null,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </p>

              <h1 className="font-display text-2xl sm:text-4xl font-bold text-[#1E1633]">
                {detailedPlace.name}
              </h1>
            </div>

            <div className="flex flex-col sm:flex-row lg:flex-col gap-3 shrink-0">
              <button
                type="button"
                onClick={() => onExplorePlace(detailedPlace)}
                className="min-h-[52px] px-7 py-3.5 bg-[#7C3AED] hover:bg-[#6D28D9] text-white font-semibold text-base rounded-2xl shadow-md shadow-[#7C3AED]/20 inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
              >
                <Navigation className="w-4 h-4" />
                <span>Explore this place ♡</span>
              </button>

              {detailedPlace.googleMapsUri && (
                <a
                  href={detailedPlace.googleMapsUri}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => {
                    void apiRequest('/api/analytics/event', {
                      method: 'POST',
                      body: JSON.stringify({ eventType: 'external_maps_opened' }),
                    }).catch(() => {});
                  }}
                  className="min-h-[44px] px-5 py-2.5 bg-[#F5EFFB] hover:bg-[#EDE4F9] text-[#4C1D95] text-sm font-semibold rounded-2xl inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
                >
                  <span>View on Google Maps</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              )}
            </div>
          </div>

          {/* 4-5 Line Reliable Description */}
          <div className="pt-4 border-t border-[#ECE4F6]">
            <h2 className="text-sm font-semibold text-[#1E1633] mb-2">
              About this place
            </h2>
            <p className="text-base text-[#3E3554] leading-relaxed max-w-3xl">
              {detailedPlace.description}
              {loadingDetails ? ' Updating verified place details...' : ''}
            </p>
          </div>

          {/* Key Details Grid */}
          <div className="pt-4 border-t border-[#ECE4F6] grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="space-y-4">
              <div className="flex items-start gap-3">
                <MapPin className="w-4 h-4 text-[#7C3AED] shrink-0 mt-1" />
                <div>
                  <p className="text-xs font-semibold text-[#5E5475]">Address</p>
                  <p className="text-sm text-[#1E1633] mt-0.5">
                    {detailedPlace.address}
                  </p>
                </div>
              </div>

              {(distanceText || travelText) && (
                <div className="flex items-start gap-3">
                  <Navigation className="w-4 h-4 text-[#7C3AED] shrink-0 mt-1" />
                  <div>
                    <p className="text-xs font-semibold text-[#5E5475]">
                      Distance & Estimated Travel Time
                    </p>
                    <p className="text-sm font-mono tabular-nums text-[#1E1633] mt-0.5">
                      {[distanceText, travelText].filter(Boolean).join(' · ')}
                    </p>
                  </div>
                </div>
              )}
            </div>

            {detailedPlace.openingHoursText &&
              detailedPlace.openingHoursText.length > 0 && (
                <div className="flex items-start gap-3">
                  <Clock className="w-4 h-4 text-[#7C3AED] shrink-0 mt-1" />
                  <div>
                    <p className="text-xs font-semibold text-[#5E5475]">
                      Verified Opening Hours
                    </p>
                    <ul className="mt-1 space-y-1 text-xs text-[#3E3554]">
                      {detailedPlace.openingHoursText.map((line) => (
                        <li key={line}>{line}</li>
                      ))}
                    </ul>
                  </div>
                </div>
              )}
          </div>
        </div>
      </article>
    </div>
  );
}

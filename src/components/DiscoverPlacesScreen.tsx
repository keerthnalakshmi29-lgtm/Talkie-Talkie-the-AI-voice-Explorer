import { useState, useEffect, type FormEvent } from 'react';
import { MapPin, RefreshCw, Search } from 'lucide-react';
import { apiRequest } from '../services/apiClient.ts';
import { PlacePhoto } from './PlacePhoto.tsx';
import type { LocationState, PlaceSummary } from '../types.ts';

interface DiscoverPlacesScreenProps {
  location: LocationState;
  places: PlaceSummary[];
  onPlacesUpdated: (places: PlaceSummary[]) => void;
  onSelectPlace: (place: PlaceSummary) => void;
  onChangeLocation: () => void;
}

const CATEGORIES: Array<{ label: string; type?: string; query?: string }> = [
  { label: 'All Nearby' },
  { label: 'Restaurants', type: 'restaurant', query: 'good local restaurant' },
  { label: 'Cafes', type: 'cafe', query: 'peaceful cafe' },
  { label: 'Parks', type: 'park', query: 'beautiful park' },
  { label: 'Bookstores', type: 'book_store', query: 'bookstore' },
  { label: 'Museums', type: 'museum', query: 'museum' },
  { label: 'Attractions', type: 'tourist_attraction', query: 'tourist attraction' },
  { label: 'Beaches', query: 'beach' },
  { label: 'Waterfalls', query: 'waterfall' },
  { label: 'Shopping', type: 'shopping_mall', query: 'shopping area' },
];

function formatDistance(meters: number | null): string | null {
  if (meters === null) return null;
  if (meters < 1000) return `${meters} m`;
  return `${(meters / 1000).toFixed(1)} km`;
}

export function DiscoverPlacesScreen({
  location,
  places,
  onPlacesUpdated,
  onSelectPlace,
  onChangeLocation,
}: DiscoverPlacesScreenProps) {
  const [selectedCategory, setSelectedCategory] = useState('All Nearby');
  const [searchText, setSearchText] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const locationUnavailable = location.mode === 'denied' || location.lat === null;

  const fetchCategory = async (catLabel: string) => {
    if (location.lat === null || location.lng === null) return;
    setSelectedCategory(catLabel);
    setLoading(true);
    setError(null);
    const cat = CATEGORIES.find((c) => c.label === catLabel);
    try {
      const res = await apiRequest<{ places: PlaceSummary[] }>(
        '/api/places/search',
        {
          method: 'POST',
          body: JSON.stringify({
            query: cat?.query,
            includedType: cat?.type,
            categoryLabel: catLabel,
            lat: location.lat,
            lng: location.lng,
            areaLabel: location.areaLabel,
            inputMode: 'text',
            radiusMeters:
              catLabel === 'Beaches' || catLabel === 'Waterfalls' ? 30000 : 5000,
          }),
        }
      );
      onPlacesUpdated(res.places || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load nearby places.');
    } finally {
      setLoading(false);
    }
  };

  const handleCustomSearch = async (e: FormEvent) => {
    e.preventDefault();
    const clean = searchText.trim();
    if (!clean || location.lat === null || location.lng === null) return;

    setSelectedCategory('Custom Search');
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<{ places: PlaceSummary[] }>(
        '/api/places/search',
        {
          method: 'POST',
          body: JSON.stringify({
            query: clean,
            categoryLabel: clean.slice(0, 32),
            lat: location.lat,
            lng: location.lng,
            areaLabel: location.areaLabel,
            inputMode: 'text',
            radiusMeters: 8000,
          }),
        }
      );
      onPlacesUpdated(res.places || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to search places right now.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!locationUnavailable && places.length === 0) {
      void fetchCategory('All Nearby');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.lat, location.lng]);

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-8 py-6 space-y-6">
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#1E1633]">
            Nearby Places to Explore
          </h1>
          <p className="text-sm text-[#5E5475] mt-1 flex items-center gap-1.5">
            <MapPin className="w-3.5 h-3.5 text-[#7C3AED]" />
            <span>
              {locationUnavailable
                ? 'Location unavailable'
                : `Showing verified places near ${location.areaLabel}`}
            </span>
          </p>
        </div>

        {!locationUnavailable && (
          <button
            type="button"
            onClick={() =>
              selectedCategory === 'Custom Search' && searchText.trim()
                ? void handleCustomSearch({ preventDefault: () => {} } as FormEvent)
                : void fetchCategory(
                    selectedCategory === 'Custom Search' ? 'All Nearby' : selectedCategory
                  )
            }
            disabled={loading}
            className="min-h-[44px] px-4 py-2 rounded-2xl bg-[#F5EFFB] hover:bg-[#EDE4F9] text-sm font-semibold text-[#4C1D95] inline-flex items-center gap-2 transition-colors self-start sm:self-auto whitespace-nowrap"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        )}
      </div>

      {/* Free-Text Natural Place Search Bar */}
      {!locationUnavailable && (
        <form onSubmit={handleCustomSearch} className="flex gap-2.5 max-w-2xl">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-[#8B5CF6] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              placeholder="Search in your own words (e.g., cozy pizza spot, quiet garden, ramen)..."
              className="w-full min-h-[46px] pl-10 pr-4 rounded-2xl border border-[#DFD3F0] bg-white text-sm text-[#1E1633] placeholder:text-[#9488AA] focus:outline-none focus:ring-2 focus:ring-[#7C3AED]"
            />
          </div>
          <button
            type="submit"
            disabled={loading || !searchText.trim()}
            className="min-h-[46px] px-5 bg-[#7C3AED] hover:bg-[#6D28D9] disabled:opacity-50 text-white text-sm font-semibold rounded-2xl transition-colors whitespace-nowrap"
          >
            Search
          </button>
        </form>
      )}

      {/* Category Filter Buttons */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1">
        {CATEGORIES.map((cat) => {
          const active = selectedCategory === cat.label;
          return (
            <button
              key={cat.label}
              type="button"
              onClick={() => void fetchCategory(cat.label)}
              disabled={locationUnavailable || loading}
              className={`min-h-[40px] px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0 ${
                active
                  ? 'bg-[#7C3AED] text-white shadow-sm'
                  : 'bg-white border border-[#ECE4F6] text-[#5E5475] hover:text-[#1E1633] hover:bg-[#F5EFFB]'
              }`}
            >
              {cat.label}
            </button>
          );
        })}
      </div>

      {locationUnavailable ? (
        <div className="bg-white rounded-3xl border border-[#ECE4F6] p-10 text-center space-y-3">
          <p className="text-base font-semibold text-[#1E1633]">
            Current location is needed to discover nearby places
          </p>
          <p className="text-sm text-[#5E5475] max-w-md mx-auto">
            Enable your device location or enter your current city/neighborhood so we
            only show genuine places near you.
          </p>
          <button
            type="button"
            onClick={onChangeLocation}
            className="min-h-[44px] px-6 py-2.5 bg-[#7C3AED] hover:bg-[#6D28D9] text-white text-sm font-semibold rounded-2xl transition-colors"
          >
            Set Current Location
          </button>
        </div>
      ) : error ? (
        <div
          role="alert"
          className="bg-[#FFF1F2] border border-[#FECDD3] rounded-3xl p-6 text-sm text-[#9F1239]"
        >
          {error}
        </div>
      ) : loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {[1, 2, 3, 4, 5, 6].map((idx) => (
            <div
              key={idx}
              className="bg-white rounded-3xl border border-[#ECE4F6] overflow-hidden animate-pulse"
            >
              <div className="h-48 bg-[#F5EFFB]" />
              <div className="p-5 space-y-3">
                <div className="h-5 w-2/3 bg-[#F5EFFB] rounded" />
                <div className="h-3.5 w-1/2 bg-[#F5EFFB] rounded" />
                <div className="h-3.5 w-3/4 bg-[#F5EFFB] rounded" />
              </div>
            </div>
          ))}
        </div>
      ) : places.length === 0 ? (
        <div className="bg-white rounded-3xl border border-[#ECE4F6] p-10 text-center">
          <p className="text-base font-semibold text-[#1E1633]">
            No matching real places found nearby
          </p>
          <p className="text-sm text-[#5E5475] mt-1">
            Try choosing another category, searching different words, or checking your area.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {places.map((place) => {
            const distText = formatDistance(place.distanceMeters);
            const metaLine = [place.category, place.area].filter(Boolean).join(' · ');
            const metricsLine = [
              distText,
              place.estimatedTravelTimeText
                ? `${place.estimatedTravelTimeText} ${
                    place.estimatedTravelMode === 'DRIVE' ? 'drive' : 'walk'
                  }`
                : null,
              place.rating !== null ? `★ ${place.rating.toFixed(1)}` : null,
              place.isOpenNow === true
                ? 'Open now'
                : place.isOpenNow === false
                ? 'Closed'
                : null,
            ]
              .filter(Boolean)
              .join(' · ');

            return (
              <button
                key={place.id}
                type="button"
                onClick={() => onSelectPlace(place)}
                className="group bg-white rounded-3xl border border-[#ECE4F6] shadow-sm hover:shadow-md transition-all overflow-hidden text-left flex flex-col"
              >
                <div className="w-full h-48 overflow-hidden">
                  <PlacePhoto
                    photoName={place.photoName}
                    placeName={place.name}
                    attribution={place.photoAttribution}
                    maxWidthPx={640}
                    className="w-full h-48 object-cover group-hover:scale-[1.02] transition-transform duration-200"
                  />
                </div>
                <div className="p-5 flex-1 flex flex-col justify-between gap-3">
                  <div>
                    <p className="text-xs font-medium text-[#7C3AED] truncate">
                      {metaLine}
                    </p>
                    <h2 className="font-display text-lg font-bold text-[#1E1633] mt-1 line-clamp-2">
                      {place.name}
                    </h2>
                    <p className="text-xs text-[#5E5475] mt-1 line-clamp-1">
                      {place.address}
                    </p>
                  </div>
                  {metricsLine && (
                    <p className="text-xs font-mono tabular-nums text-[#5E5475] pt-3 border-t border-[#F3EDF9]">
                      {metricsLine}
                    </p>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

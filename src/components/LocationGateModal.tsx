import { useState, type FormEvent } from 'react';
import { MapPin, Navigation, AlertCircle } from 'lucide-react';
import { apiRequest } from '../services/apiClient.ts';
import type { LocationState } from '../types.ts';

interface LocationGateModalProps {
  userName: string;
  onLocationResolved: (location: LocationState) => void;
  onSkip?: () => void;
  canDismiss?: boolean;
}

const CAT_IMG = '/src/assets/images/cute_cat_explorer_1795712370911.jpg';

export function LocationGateModal({
  userName,
  onLocationResolved,
  onSkip,
  canDismiss = false,
}: LocationGateModalProps) {
  const [manualQuery, setManualQuery] = useState('');
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [permissionDenied, setPermissionDenied] = useState(false);
  const [loadingGps, setLoadingGps] = useState(false);
  const [loadingManual, setLoadingManual] = useState(false);

  const firstName = userName.split(' ')[0] || userName;

  const handleRequestGps = () => {
    setStatusMessage(null);
    setPermissionDenied(false);

    if (!('geolocation' in navigator)) {
      setPermissionDenied(true);
      setStatusMessage(
        'Location services are not supported by this browser. Please enter your current city or area below.'
      );
      return;
    }

    setLoadingGps(true);
    navigator.geolocation.getCurrentPosition(
      async (position) => {
        const lat = position.coords.latitude;
        const lng = position.coords.longitude;
        let areaLabel = `${lat.toFixed(4)}, ${lng.toFixed(4)}`;
        try {
          const rev = await apiRequest<{ areaLabel: string }>(
            '/api/maps/reverse-geocode',
            {
              method: 'POST',
              body: JSON.stringify({ lat, lng }),
            }
          );
          if (rev.areaLabel) areaLabel = rev.areaLabel;
        } catch {
          // Keep coordinate label if reverse geocoding unavailable
        }
        setLoadingGps(false);
        onLocationResolved({
          mode: 'gps',
          lat,
          lng,
          areaLabel,
          accuracyMeters: Math.round(position.coords.accuracy || 0),
          isLiveTracking: true,
          lastUpdatedAt: Date.now(),
        });
      },
      (err) => {
        setLoadingGps(false);
        setPermissionDenied(true);
        if (err.code === err.PERMISSION_DENIED) {
          setStatusMessage(
            'Location permission was denied. No worries—enter the city or neighborhood you are currently in below.'
          );
        } else {
          setStatusMessage(
            'Could not detect your current GPS position right now. Enter your current city or area below.'
          );
        }
      },
      {
        enableHighAccuracy: true,
        timeout: 12000,
        maximumAge: 0,
      }
    );
  };

  const handleManualSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = manualQuery.trim();
    if (!trimmed) return;
    setStatusMessage(null);
    setLoadingManual(true);
    try {
      const geo = await apiRequest<{ lat: number; lng: number; areaLabel: string }>(
        '/api/maps/geocode',
        {
          method: 'POST',
          body: JSON.stringify({ query: trimmed }),
        }
      );
      onLocationResolved({
        mode: 'manual',
        lat: geo.lat,
        lng: geo.lng,
        areaLabel: geo.areaLabel,
        accuracyMeters: null,
        isLiveTracking: false,
        lastUpdatedAt: Date.now(),
      });
    } catch (err) {
      setStatusMessage(
        err instanceof Error
          ? err.message
          : 'Could not look up that city or area right now.'
      );
    } finally {
      setLoadingManual(false);
    }
  };

  const handleContinueUnavailable = () => {
    onLocationResolved({
      mode: 'denied',
      lat: null,
      lng: null,
      areaLabel: 'Location unavailable',
      accuracyMeters: null,
      isLiveTracking: false,
      lastUpdatedAt: null,
    });
  };

  return (
    <div className="min-h-screen bg-[#FDFBFF] flex items-center justify-center p-5 sm:p-8">
      <div className="w-full max-w-xl bg-white rounded-3xl border border-[#ECE4F6] shadow-sm p-6 sm:p-10">
        <div className="flex items-center gap-4 mb-6">
          <img
            src={CAT_IMG}
            alt="TALKIE TALKIE cat companion"
            referrerPolicy="no-referrer"
            className="w-14 h-14 rounded-2xl object-cover border border-[#E9D5FF] shrink-0"
          />
          <div>
            <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#1E1633]">
              Where are you exploring, {firstName}?
            </h1>
            <p className="text-sm text-[#5E5475] mt-1">
              Okay dear, let us set your current location so I can find real places
              near you and calculate accurate routes.
            </p>
          </div>
        </div>

        {statusMessage && (
          <div
            role="status"
            className="mb-5 flex items-start gap-2.5 px-4 py-3 rounded-2xl bg-[#FFF7ED] border border-[#FED7AA] text-sm text-[#9A3412]"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{statusMessage}</span>
          </div>
        )}

        <div className="space-y-5">
          <button
            type="button"
            onClick={handleRequestGps}
            disabled={loadingGps}
            className="w-full min-h-[52px] px-6 py-3.5 bg-[#7C3AED] hover:bg-[#6D28D9] disabled:opacity-60 text-white font-semibold rounded-2xl shadow-md shadow-[#7C3AED]/15 flex items-center justify-center gap-2.5 transition-colors"
          >
            <Navigation className="w-4 h-4" />
            <span>
              {loadingGps
                ? 'Requesting your current location...'
                : 'Allow Current Device Location'}
            </span>
          </button>

          <p className="text-xs text-[#5E5475] text-center">
            We never assume your registered home city is where you are today. Live
            location is only used after you grant permission.
          </p>

          <div className="pt-4 border-t border-[#ECE4F6]">
            <p className="text-sm font-semibold text-[#1E1633] mb-2">
              {permissionDenied
                ? 'Enter your current city or area'
                : 'Or enter your current city or area manually'}
            </p>
            <form onSubmit={handleManualSubmit} className="flex flex-col sm:flex-row gap-2.5">
              <div className="relative flex-1">
                <MapPin className="w-4 h-4 text-[#7C3AED] absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={manualQuery}
                  onChange={(e) => setManualQuery(e.target.value)}
                  placeholder="e.g., Shibuya, Tokyo or Downtown Austin"
                  className="w-full min-h-[44px] pl-10 pr-4 rounded-xl border border-[#DFD3F0] bg-[#FDFBFF] text-sm text-[#1E1633] placeholder:text-[#9488AA] focus:outline-none focus:ring-2 focus:ring-[#7C3AED]"
                />
              </div>
              <button
                type="submit"
                disabled={loadingManual || !manualQuery.trim()}
                className="min-h-[44px] px-5 py-2.5 bg-[#F5EFFB] hover:bg-[#EDE4F9] disabled:opacity-50 text-[#1E1633] font-semibold text-sm rounded-xl border border-[#DFD3F0] transition-colors whitespace-nowrap"
              >
                {loadingManual ? 'Locating...' : 'Set Area'}
              </button>
            </form>
          </div>

          <div className="pt-2 flex items-center justify-between gap-4">
            <button
              type="button"
              onClick={handleContinueUnavailable}
              className="text-xs font-medium text-[#5E5475] hover:text-[#1E1633] underline"
            >
              Continue without location (location unavailable)
            </button>
            {canDismiss && onSkip && (
              <button
                type="button"
                onClick={onSkip}
                className="text-xs font-medium text-[#7C3AED] hover:underline"
              >
                Cancel
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

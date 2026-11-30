import { useEffect, useState } from 'react';
import { APIProvider } from '@vis.gl/react-google-maps';
import { Mic, Compass, BarChart3 } from 'lucide-react';
import { apiRequest, setAuthToken, setAdminToken } from './services/apiClient.ts';
import { DEFAULT_VOICE_SETTINGS, stopSpeaking } from './services/voiceService.ts';
import { WelcomeAuthScreen } from './components/WelcomeAuthScreen.tsx';
import { LocationGateModal } from './components/LocationGateModal.tsx';
import { HomeVoiceScreen } from './components/HomeVoiceScreen.tsx';
import { DiscoverPlacesScreen } from './components/DiscoverPlacesScreen.tsx';
import { PlaceDetailsScreen } from './components/PlaceDetailsScreen.tsx';
import { RouteMapView } from './components/RouteMapView.tsx';
import { AdminAnalyticsScreen } from './components/AdminAnalyticsScreen.tsx';
import type {
  AppScreen,
  ChatMessage,
  LocationState,
  PlaceSummary,
  UserProfile,
  VoiceSettings,
} from './types.ts';

const INITIAL_LOCATION: LocationState = {
  mode: 'unset',
  lat: null,
  lng: null,
  areaLabel: 'Location unavailable',
  accuracyMeters: null,
  isLiveTracking: false,
  lastUpdatedAt: null,
};

export default function App() {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [location, setLocation] = useState<LocationState>(INITIAL_LOCATION);
  const [showLocationPicker, setShowLocationPicker] = useState(false);

  const [screen, setScreen] = useState<AppScreen>('home');
  const [mapsApiKey, setMapsApiKey] = useState<string>('');
  const [mapsConfigured, setMapsConfigured] = useState<boolean>(false);
  const [quotaExceeded, setQuotaExceeded] = useState<boolean>(false);

  const [voiceSettings, setVoiceSettings] = useState<VoiceSettings>(
    DEFAULT_VOICE_SETTINGS
  );
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [discoveredPlaces, setDiscoveredPlaces] = useState<PlaceSummary[]>([]);
  const [selectedPlace, setSelectedPlace] = useState<PlaceSummary | null>(null);

  // Listen for global Google Maps quota events
  useEffect(() => {
    const handler = () => setQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', handler);
    return () => window.removeEventListener('gmp-quota-exceeded', handler);
  }, []);

  // Load Maps config on startup
  useEffect(() => {
    apiRequest<{ apiKey: string; configured: boolean }>('/api/maps/config')
      .then((res) => {
        const key = res.apiKey || import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '';
        setMapsApiKey(key);
        setMapsConfigured(Boolean(key));
      })
      .catch(() => {
        const envKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '';
        setMapsApiKey(envKey);
        setMapsConfigured(Boolean(envKey));
      });
  }, []);

  // Preload initial real nearby places once user sets a valid location
  useEffect(() => {
    if (!user || location.lat === null || location.lng === null) return;
    if (discoveredPlaces.length > 0) return;

    let cancelled = false;
    apiRequest<{ places: PlaceSummary[] }>('/api/places/search', {
      method: 'POST',
      body: JSON.stringify({
        categoryLabel: 'All Nearby',
        lat: location.lat,
        lng: location.lng,
        areaLabel: location.areaLabel,
        radiusMeters: 5000,
        skipLog: true,
      }),
    })
      .then((res) => {
        if (!cancelled && res.places && res.places.length > 0) {
          setDiscoveredPlaces(res.places);
        }
      })
      .catch(() => {
        // Home screen gracefully prompts manual browse/ask if preload fails
      });

    return () => {
      cancelled = true;
    };
  }, [user, location.lat, location.lng, location.areaLabel, discoveredPlaces.length]);

  // Continuous live GPS watch ONLY when user granted live GPS
  useEffect(() => {
    if (!user || location.mode !== 'gps' || !location.isLiveTracking) {
      return;
    }
    if (!('geolocation' in navigator)) {
      return;
    }

    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        setLocation((prev) => {
          if (prev.mode !== 'gps') return prev;
          return {
            ...prev,
            lat: pos.coords.latitude,
            lng: pos.coords.longitude,
            accuracyMeters: Math.round(pos.coords.accuracy || 0),
            isLiveTracking: true,
            lastUpdatedAt: Date.now(),
          };
        });
      },
      () => {
        setLocation((prev) => ({
          ...prev,
          isLiveTracking: false,
        }));
      },
      {
        enableHighAccuracy: true,
        maximumAge: 3000,
        timeout: 15000,
      }
    );

    return () => {
      navigator.geolocation.clearWatch(watchId);
    };
  }, [user, location.mode, location.isLiveTracking]);

  const handleAuthenticated = (profile: UserProfile) => {
    setUser(profile);
    setLocation(INITIAL_LOCATION);
    setMessages([]);
    setDiscoveredPlaces([]);
    setSelectedPlace(null);
    setScreen('home');
  };

  const handleSignOut = () => {
    stopSpeaking();
    setAuthToken(null);
    setAdminToken(null);
    setUser(null);
    setLocation(INITIAL_LOCATION);
    setShowLocationPicker(false);
    setMessages([]);
    setDiscoveredPlaces([]);
    setSelectedPlace(null);
    setScreen('home');
  };

  const handleLocationResolved = (nextLoc: LocationState) => {
    setLocation(nextLoc);
    setDiscoveredPlaces([]);
    setShowLocationPicker(false);
  };

  const handleNewExchange = (
    userMsg: ChatMessage,
    assistantMsg: ChatMessage,
    newPlaces: PlaceSummary[]
  ) => {
    setMessages((prev) => [...prev, userMsg, assistantMsg]);
    if (newPlaces.length > 0) {
      setDiscoveredPlaces(newPlaces);
    }
  };

  const handleSelectPlace = (place: PlaceSummary) => {
    setSelectedPlace(place);
    setScreen('details');
  };

  const handleExplorePlace = (place: PlaceSummary) => {
    setSelectedPlace(place);
    setScreen('map');
  };

  const quotaBanner = quotaExceeded ? (
    <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm">
      <span>
        Google Maps Platform quota reached. If you are the app owner, visit{' '}
        <a
          href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
          target="_blank"
          rel="noopener noreferrer"
          className="underline font-semibold text-amber-950 hover:text-amber-800"
        >
          maps developer site
        </a>{' '}
        for instructions to update your account.
      </span>
    </div>
  ) : null;

  if (!user) {
    return (
      <>
        {quotaBanner}
        <WelcomeAuthScreen onAuthenticated={handleAuthenticated} />
      </>
    );
  }

  if (location.mode === 'unset' || showLocationPicker) {
    return (
      <>
        {quotaBanner}
        <LocationGateModal
          userName={user.fullName}
          onLocationResolved={handleLocationResolved}
          canDismiss={location.mode !== 'unset'}
          onSkip={() => setShowLocationPicker(false)}
        />
      </>
    );
  }

  const appShell = (
    <div className="min-h-screen bg-[#FDFBFF] flex flex-col pb-16 md:pb-0">
      {quotaBanner}

      {/* Top Bar: 3 zones (Brand wordmark — 3 single-line nav links — 1 primary action) */}
      <header className="bg-white/90 backdrop-blur-md border-b border-[#ECE4F6] md:sticky md:top-0 z-30">
        <div className="max-w-7xl mx-auto px-4 sm:px-8 h-14 flex items-center justify-between gap-8">
          <button
            type="button"
            onClick={() => setScreen('home')}
            className="font-display text-base sm:text-lg font-bold tracking-tight text-[#1E1633] whitespace-nowrap shrink-0 text-left"
          >
            Explore with TALKIE TALKIE ♡
          </button>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-[#5E5475]">
            <button
              type="button"
              onClick={() => setScreen('home')}
              className={`hover:text-[#1E1633] transition-colors whitespace-nowrap shrink-0 py-1 ${
                screen === 'home'
                  ? 'text-[#7C3AED] font-semibold underline underline-offset-8'
                  : ''
              }`}
            >
              Companion
            </button>
            <button
              type="button"
              onClick={() => setScreen('discover')}
              className={`hover:text-[#1E1633] transition-colors whitespace-nowrap shrink-0 py-1 ${
                screen === 'discover' || screen === 'details' || screen === 'map'
                  ? 'text-[#7C3AED] font-semibold underline underline-offset-8'
                  : ''
              }`}
            >
              Discover
            </button>
            <button
              type="button"
              onClick={() => setScreen('admin')}
              className={`hover:text-[#1E1633] transition-colors whitespace-nowrap shrink-0 py-1 ${
                screen === 'admin'
                  ? 'text-[#7C3AED] font-semibold underline underline-offset-8'
                  : ''
              }`}
            >
              Analytics
            </button>
          </nav>

          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={handleSignOut}
              className="min-h-[40px] px-4 py-1.5 text-xs font-semibold text-[#4C1D95] bg-[#F5EFFB] hover:bg-[#EDE4F9] rounded-xl transition-colors whitespace-nowrap shrink-0"
            >
              Sign Out
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1">
        {screen === 'home' && (
          <HomeVoiceScreen
            user={user}
            location={location}
            voiceSettings={voiceSettings}
            onUpdateVoiceSettings={setVoiceSettings}
            messages={messages}
            discoveredPlaces={discoveredPlaces}
            onNewExchange={handleNewExchange}
            onSelectPlace={handleSelectPlace}
            onOpenDiscover={() => setScreen('discover')}
            onChangeLocation={() => setShowLocationPicker(true)}
          />
        )}

        {screen === 'discover' && (
          <DiscoverPlacesScreen
            location={location}
            places={discoveredPlaces}
            onPlacesUpdated={setDiscoveredPlaces}
            onSelectPlace={handleSelectPlace}
            onChangeLocation={() => setShowLocationPicker(true)}
          />
        )}

        {screen === 'details' && selectedPlace && (
          <PlaceDetailsScreen
            place={selectedPlace}
            location={location}
            onBack={() => setScreen('discover')}
            onExplorePlace={handleExplorePlace}
          />
        )}

        {screen === 'map' && selectedPlace && (
          <RouteMapView
            destination={selectedPlace}
            location={location}
            mapsConfigured={mapsConfigured}
            voiceSettings={voiceSettings}
            onBack={() => setScreen('details')}
            onChangeLocation={() => setShowLocationPicker(true)}
          />
        )}

        {screen === 'admin' && <AdminAnalyticsScreen />}
      </main>

      {/* Mobile Bottom Thumb Navigation */}
      <nav
        aria-label="Mobile navigation"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 h-14 bg-white/95 backdrop-blur-md border-t border-[#ECE4F6] grid grid-cols-3 items-center"
      >
        <button
          type="button"
          onClick={() => setScreen('home')}
          className={`h-full flex flex-col items-center justify-center ${
            screen === 'home' ? 'text-[#7C3AED]' : 'text-[#5E5475]'
          }`}
        >
          <Mic className="w-5 h-5" />
          <span className="text-[10px] font-medium mt-0.5 whitespace-nowrap">
            Talk
          </span>
        </button>

        <button
          type="button"
          onClick={() => setScreen('discover')}
          className={`h-full flex flex-col items-center justify-center ${
            screen === 'discover' || screen === 'details' || screen === 'map'
              ? 'text-[#7C3AED]'
              : 'text-[#5E5475]'
          }`}
        >
          <Compass className="w-5 h-5" />
          <span className="text-[10px] font-medium mt-0.5 whitespace-nowrap">
            Discover
          </span>
        </button>

        <button
          type="button"
          onClick={() => setScreen('admin')}
          className={`h-full flex flex-col items-center justify-center ${
            screen === 'admin' ? 'text-[#7C3AED]' : 'text-[#5E5475]'
          }`}
        >
          <BarChart3 className="w-5 h-5" />
          <span className="text-[10px] font-medium mt-0.5 whitespace-nowrap">
            Analytics
          </span>
        </button>
      </nav>
    </div>
  );

  if (mapsApiKey) {
    return (
      <APIProvider
        apiKey={mapsApiKey}
        libraries={['places', 'routes', 'marker', 'geometry']}
        language="en"
      >
        {appShell}
      </APIProvider>
    );
  }

  return appShell;
}

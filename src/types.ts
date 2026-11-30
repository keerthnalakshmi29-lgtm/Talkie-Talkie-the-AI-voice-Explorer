export type UserRole = 'user' | 'admin';

export interface UserProfile {
  id: string;
  fullName: string;
  email: string;
  city: string;
  role: UserRole;
  createdAt: string;
}

export type LocationMode = 'unset' | 'gps' | 'manual' | 'denied';

export interface LocationState {
  mode: LocationMode;
  lat: number | null;
  lng: number | null;
  areaLabel: string;
  accuracyMeters: number | null;
  isLiveTracking: boolean;
  lastUpdatedAt: number | null;
}

export interface PhotoAttribution {
  displayName: string;
  uri: string;
}

export interface PlaceSummary {
  id: string;
  name: string;
  category: string;
  area: string;
  address: string;
  lat: number;
  lng: number;
  distanceMeters: number | null;
  estimatedTravelTimeText: string | null;
  estimatedTravelMode: 'WALK' | 'DRIVE' | null;
  rating: number | null;
  userRatingCount: number | null;
  priceLevel: string | null;
  isOpenNow: boolean | null;
  openingHoursText: string[] | null;
  editorialSummary: string | null;
  description: string;
  photoName: string | null;
  photoAttribution: PhotoAttribution | null;
  googleMapsUri: string | null;
  directionsUri: string | null;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  places?: PlaceSummary[];
  inputMode?: 'voice' | 'text';
  timestamp: number;
}

export type TravelModeOption = 'WALK' | 'DRIVE' | 'TRANSIT';

export interface RouteStep {
  instruction: string;
  distanceMeters: number;
  durationText: string;
}

export interface RoutePreviewData {
  travelMode: TravelModeOption;
  distanceMeters: number;
  durationSeconds: number;
  durationText: string;
  encodedPolyline: string | null;
  steps: RouteStep[];
}

export type VoiceMode = 'auto_female' | 'neural_female' | 'text_only';

export interface VoiceSettings {
  mode: VoiceMode;
  preferredBrowserVoice: string;
  speechRate: number;
}

export interface AdminAnalytics {
  totalUsers: number;
  newRegistrations24h: number;
  newRegistrations7d: number;
  activeUsers: number;
  totalSearches: number;
  voiceSearches: number;
  typedSearches: number;
  topCategories: Array<{ category: string; count: number }>;
  topCities: Array<{ city: string; count: number }>;
  featureUsage: {
    voiceConversations: number;
    placeDiscovery: number;
    placeDetailsViews: number;
    mapRoutesViewed: number;
    externalMapsOpened: number;
  };
  recentErrors: Array<{
    source: string;
    message: string;
    count: number;
    lastOccurredAt: string;
  }>;
}

export type AppScreen =
  | 'home'
  | 'discover'
  | 'details'
  | 'map'
  | 'admin';

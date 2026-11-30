import { useState } from 'react';
import type { PhotoAttribution } from '../types.ts';

interface PlacePhotoProps {
  photoName: string | null;
  placeName: string;
  attribution?: PhotoAttribution | null;
  maxWidthPx?: number;
  className?: string;
}

const FALLBACK_ILLUSTRATION =
  '/src/assets/images/place_fallback_backdrop_1795712372801.jpg';

export function PlacePhoto({
  photoName,
  placeName,
  attribution,
  maxWidthPx = 800,
  className = 'w-full h-48 object-cover',
}: PlacePhotoProps) {
  const [failed, setFailed] = useState(false);

  const src =
    photoName && !failed
      ? `/api/places/photo?name=${encodeURIComponent(photoName)}&maxWidthPx=${maxWidthPx}`
      : FALLBACK_ILLUSTRATION;

  return (
    <div className="relative overflow-hidden bg-[#F5EFFB]">
      <img
        src={src}
        alt={placeName}
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className={className}
      />
      {!failed && photoName && attribution && (
        <a
          href={attribution.uri}
          target="_blank"
          rel="noopener noreferrer"
          className="absolute bottom-2 right-2 px-2 py-0.5 rounded bg-black/55 text-[10px] text-white/90 hover:text-white backdrop-blur-sm"
        >
          Photo: {attribution.displayName}
        </a>
      )}
    </div>
  );
}

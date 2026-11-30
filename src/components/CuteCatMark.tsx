interface CuteCatMarkProps {
  isMoving?: boolean;
  isPaused?: boolean;
  size?: number;
  label?: string;
}

export function CuteCatMark({
  isMoving = false,
  isPaused = false,
  size = 40,
  label = 'You & Kitty',
}: CuteCatMarkProps) {
  return (
    <div className="relative flex flex-col items-center select-none pointer-events-none">
      <div
        className={`relative flex items-center justify-center rounded-full bg-[#FFFDF9] border-2 border-[#7C3AED] shadow-md ${
          isMoving ? 'animate-cat-hop' : ''
        }`}
        style={{ width: size, height: size }}
      >
        <svg
          viewBox="0 0 64 64"
          width={size - 6}
          height={size - 6}
          aria-hidden="true"
        >
          {/* Left & Right Cat Ears */}
          <path
            d="M14 26 L10 9 L26 18 Z"
            fill="#F6F0FF"
            stroke="#6D28D9"
            strokeWidth="2.5"
            strokeLinejoin="round"
          />
          <path
            d="M50 26 L54 9 L38 18 Z"
            fill="#F6F0FF"
            stroke="#6D28D9"
            strokeWidth="2.5"
            strokeLinejoin="round"
          />
          {/* Inner Pink Ears */}
          <path d="M15 23 L13 13 L23 19 Z" fill="#F9A8D4" />
          <path d="M49 23 L51 13 L41 19 Z" fill="#F9A8D4" />

          {/* Cat Head */}
          <ellipse
            cx="32"
            cy="35"
            rx="21"
            ry="18"
            fill="#FFFBF5"
            stroke="#6D28D9"
            strokeWidth="2.5"
          />

          {/* Rosy Cheeks */}
          <ellipse cx="19" cy="39" rx="3.5" ry="2.2" fill="#FBCFE8" />
          <ellipse cx="45" cy="39" rx="3.5" ry="2.2" fill="#FBCFE8" />

          {/* Eyes */}
          {isPaused ? (
            <>
              <path
                d="M20 33 Q23 36 26 33"
                fill="none"
                stroke="#1E1633"
                strokeWidth="2.2"
                strokeLinecap="round"
              />
              <path
                d="M38 33 Q41 36 44 33"
                fill="none"
                stroke="#1E1633"
                strokeWidth="2.2"
                strokeLinecap="round"
              />
            </>
          ) : (
            <>
              <circle cx="23" cy="33" r="2.8" fill="#1E1633" />
              <circle cx="41" cy="33" r="2.8" fill="#1E1633" />
              <circle cx="22" cy="31.8" r="1" fill="#FFFFFF" />
              <circle cx="40" cy="31.8" r="1" fill="#FFFFFF" />
            </>
          )}

          {/* Tiny Pink Nose & Smile */}
          <polygon points="32,38 29.5,35.5 34.5,35.5" fill="#EC4899" />
          <path
            d="M28 40 Q30 43 32 40 Q34 43 36 40"
            fill="none"
            stroke="#1E1633"
            strokeWidth="1.8"
            strokeLinecap="round"
          />

          {/* Whiskers */}
          <path
            d="M8 35 L16 36 M8 40 L16 39 M56 35 L48 36 M56 40 L48 39"
            stroke="#8B5CF6"
            strokeWidth="1.6"
            strokeLinecap="round"
          />

          {/* Cute Pink Explorer Scarf */}
          <path
            d="M17 48 Q32 54 47 48 Q45 55 32 56 Q19 55 17 48 Z"
            fill="#F472B6"
          />
          <circle cx="32" cy="52" r="2.5" fill="#FDF2F8" />
        </svg>
      </div>
      {label && (
        <span className="mt-1 px-2 py-0.5 rounded-md bg-white/95 border border-[#E9D5FF] text-[10px] font-medium text-[#1E1633] shadow-sm whitespace-nowrap">
          {label}
        </span>
      )}
    </div>
  );
}

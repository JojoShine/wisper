interface WisperLogoProps {
  size?: number;
  className?: string;
}

export function WisperLogo({ size = 44, className = "" }: WisperLogoProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 128 128"
      fill="none"
      className={className}
      aria-label="Wisper Logo"
    >
      <defs>
        <linearGradient id="w-bg" x1="64" y1="8" x2="64" y2="120" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#262A36" />
          <stop offset="100%" stopColor="#13151B" />
        </linearGradient>
        <radialGradient id="w-glow" cx="64" cy="40" r="56" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#1A8FFF" stopOpacity="0.28" />
          <stop offset="100%" stopColor="#1A8FFF" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="w-stroke" x1="64" y1="48" x2="64" y2="88" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="100%" stopColor="#D6E8FC" />
        </linearGradient>
        <linearGradient id="w-dot" x1="64" y1="36" x2="64" y2="48" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#80D6FF" />
          <stop offset="100%" stopColor="#0A7AFF" />
        </linearGradient>
      </defs>

      <rect x="8" y="8" width="112" height="112" rx="26" fill="url(#w-bg)" />
      <rect x="8" y="8" width="112" height="112" rx="26" fill="url(#w-glow)" />
      <rect
        x="8.75"
        y="8.75"
        width="110.5"
        height="110.5"
        rx="25.25"
        stroke="white"
        strokeOpacity="0.14"
        strokeWidth="1.5"
      />

      {/* Whisper echo wave */}
      <path
        d="M32 58 C36 74 41 87 48 87 C55 87 59 64 64 64 C69 64 73 87 80 87 C87 87 92 74 96 58"
        stroke="#3DA3FF"
        strokeOpacity="0.32"
        strokeWidth="4.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      {/* Primary pearl-white W ribbon */}
      <path
        d="M37 53 C41 68 45 82 51 82 C57 82 60 61 64 61 C68 61 71 82 77 82 C83 82 87 68 91 53"
        stroke="url(#w-stroke)"
        strokeWidth="6.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      {/* Luminous knowledge spark dot */}
      <circle cx="64" cy="43" r="4.8" fill="url(#w-dot)" />
    </svg>
  );
}

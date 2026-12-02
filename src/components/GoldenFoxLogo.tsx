import React, { useId } from 'react';

interface GoldenFoxIconProps {
  size?: number;
  className?: string;
}

/**
 * Luminous metallic gold coiled fox emblem inspired by reference silhouettes 1–3:
 * Twin pointed fox ears, delicate snout, feathered chest fur, graceful negative-space arc,
 * and a swirling flame-curved bushy tail gleaming in champagne-to-burnished gold.
 */
export function GoldenFoxIcon({ size = 28, className = '' }: GoldenFoxIconProps) {
  const uid = useId().replace(/:/g, '');
  const gradMain = `foxGoldMain_${uid}`;
  const gradTail = `foxGoldTail_${uid}`;
  const gradHighlight = `foxGoldRim_${uid}`;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
      className={`shrink-0 overflow-visible ${className}`}
      style={{
        filter:
          'drop-shadow(0 0 6px rgba(248, 214, 126, 0.58)) drop-shadow(0 1px 2px rgba(0, 0, 0, 0.45))',
      }}
    >
      <defs>
        <linearGradient id={gradMain} x1="12" y1="8" x2="40" y2="52" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#fffbe4" />
          <stop offset="32%" stopColor="#fbe08e" />
          <stop offset="72%" stopColor="#dfa130" />
          <stop offset="100%" stopColor="#a76914" />
        </linearGradient>

        <linearGradient id={gradTail} x1="22" y1="30" x2="55" y2="56" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#fff7d1" />
          <stop offset="42%" stopColor="#f6ce69" />
          <stop offset="82%" stopColor="#d08d22" />
          <stop offset="100%" stopColor="#9d5f10" />
        </linearGradient>

        <linearGradient id={gradHighlight} x1="16" y1="10" x2="52" y2="54" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#ffffff" stopOpacity="0.88" />
          <stop offset="50%" stopColor="#fce4a0" stopOpacity="0.45" />
          <stop offset="100%" stopColor="#c4811a" stopOpacity="0.25" />
        </linearGradient>
      </defs>

      {/* Fox Head, Twin Pointed Ears, Sleek Snout & Feathered Chest */}
      <path
        d="M21.2 8.2
           C23.1 11.1 24.4 13.7 25.1 15.8
           C26.4 13.4 27.9 11.4 29.7 10.2
           C30.3 13.4 30.1 16.5 29.4 18.9
           C32.3 20.4 35.1 21.8 37.9 22.6
           C39.2 22.9 39.7 24.1 39.1 25.1
           C38.4 26.2 36.8 26.8 34.4 27.2
           C28.6 28.1 23.6 30.4 20.5 34.8
           C17.9 38.6 17.4 43.7 19.1 49.4
           C15.5 47.4 13.3 43.9 13.2 39.4
           L15.1 37.0
           C12.7 38.0 11.1 39.3 10.6 40.9
           C9.2 36.4 9.5 30.8 11.8 25.4
           C13.8 20.7 16.5 16.9 18.2 13.1
           C19.2 10.9 20.1 9.3 21.2 8.2 Z"
        fill={`url(#${gradMain})`}
        stroke={`url(#${gradHighlight})`}
        strokeWidth="0.65"
        strokeLinejoin="round"
      />

      {/* Delicate sculpted inner-ear gleam */}
      <path
        d="M21.4 11.6 C22.3 13.4 22.9 15.1 23.1 16.6 C21.4 16.2 20.2 15.4 19.6 14.3 C20.2 13.2 20.8 12.3 21.4 11.6 Z"
        fill="#fffdf2"
        fillOpacity="0.42"
      />

      {/* Swirling Bushy Curled Tail separated by a clean negative-space ribbon */}
      <path
        d="M22.2 51.3
           C19.9 45.2 20.2 38.5 23.8 33.8
           C27.5 29.0 34.3 27.5 41.4 29.2
           C47.7 30.7 52.8 34.8 54.4 40.2
           C53.6 38.6 52.6 37.5 51.6 36.7
           C54.9 39.6 56.1 44.6 54.4 49.3
           C52.4 54.6 46.8 57.8 40.3 57.5
           C33.8 57.2 28.5 53.3 28.3 47.7
           C28.2 44.6 29.7 41.8 32.5 40.5
           C31.3 43.3 31.8 46.7 34.1 48.6
           C36.8 50.8 41.2 50.7 44.1 48.2
           C47.1 45.6 47.4 41.1 44.8 38.1
           C42.1 34.9 36.8 34.3 32.2 36.4
           C27.4 38.6 24.3 43.6 22.2 51.3 Z"
        fill={`url(#${gradTail})`}
        stroke={`url(#${gradHighlight})`}
        strokeWidth="0.65"
        strokeLinejoin="round"
      />

      {/* Dainty golden sparkle near crown */}
      <path
        d="M44.5 14.2 L45.3 16.5 L47.6 17.3 L45.3 18.1 L44.5 20.4 L43.7 18.1 L41.4 17.3 L43.7 16.5 Z"
        fill="#fff8d6"
        fillOpacity="0.92"
      />
    </svg>
  );
}

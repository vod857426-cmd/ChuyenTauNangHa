import React, { useLayoutEffect, useRef, useState } from 'react';

interface GoldFrameSparklesProps {
  /** 'full' shows all 4 curved baroque corners + 4 midpoint diamond knots; 'corners' shows 4 curved corners + top/bottom knots; 'minimal' shows compact curved corner flourishes */
  density?: 'corners' | 'minimal' | 'full';
  /** Matches the parent container's Tailwind border radius ('2xl' = 16px, '3xl' = 24px) so corner filigree hugs the border curve cleanly with zero misalignment */
  rounded?: '2xl' | '3xl';
  className?: string;
}

/**
 * Reusable Curved Victorian Baroque Corner Filigree SVG
 * Engineered at exact 1:1 CSS pixels to trace and hug either rounded-2xl (r=16px)
 * or rounded-3xl (r=24px) frame borders with zero floating overhang or offset.
 */
function BaroqueCornerFlourish({
  position,
  compact = false,
  rounded = '2xl',
}: {
  position: 'tl' | 'tr' | 'bl' | 'br';
  compact?: boolean;
  rounded?: '2xl' | '3xl';
}) {
  const posClass =
    position === 'tl'
      ? 'top-0 left-0'
      : position === 'tr'
        ? 'top-0 right-0'
        : position === 'bl'
          ? 'bottom-0 left-0'
          : 'bottom-0 right-0';

  const flipTransform =
    position === 'tl'
      ? undefined
      : position === 'tr'
        ? 'scaleX(-1)'
        : position === 'bl'
          ? 'scaleY(-1)'
          : 'scale(-1, -1)';

  // Exact 1:1 CSS pixel geometry for rounded-3xl (border-radius: 24px)
  if (rounded === '3xl') {
    return (
      <svg
        width={54}
        height={54}
        viewBox="0 0 54 54"
        fill="none"
        aria-hidden="true"
        style={flipTransform ? { transform: flipTransform, transformOrigin: 'center' } : undefined}
        className={`absolute ${posClass} text-[#f8dc94] drop-shadow-[0_0_6px_rgba(248,214,126,0.68)]`}
      >
        {/* Outer rim hugging the exact 24px rounded-3xl border curve */}
        <path
          d={compact ? 'M 42 0.75 H 24.5 A 23.75 23.75 0 0 0 0.75 24.5 V 42' : 'M 52 0.75 H 24.5 A 23.75 23.75 0 0 0 0.75 24.5 V 52'}
          stroke="currentColor"
          strokeWidth="1.25"
          strokeLinecap="round"
          opacity="0.92"
        />
        {/* Inner parallel delicate filigree arc nested inside the corner */}
        <path
          d={compact ? 'M 36 4.5 H 25.5 A 21 21 0 0 0 4.5 25.5 V 36' : 'M 44 4.5 H 25.5 A 21 21 0 0 0 4.5 25.5 V 44'}
          stroke="currentColor"
          strokeWidth="0.85"
          strokeLinecap="round"
          opacity="0.58"
        />
        {/* Corner botanical 3-petal crest nestled flush inside the 24px arc (arc passes through ~7.5,7.5) */}
        <path
          d="M 8.6 8.6 C 12.6 8.1 15.6 10.2 16.4 13.4 C 13.0 13.9 10.4 12.0 8.6 8.6 Z"
          fill="currentColor"
          opacity="0.92"
        />
        <path
          d="M 8.6 8.6 C 8.1 12.6 10.2 15.6 13.4 16.4 C 13.9 13.0 12.0 10.4 8.6 8.6 Z"
          fill="currentColor"
          opacity="0.92"
        />
        <path
          d="M 9.8 9.8 C 13.6 11.2 15.8 13.4 17.0 17.0 C 13.4 15.8 11.2 13.6 9.8 9.8 Z"
          fill="#fff6d6"
          opacity="0.96"
        />
        {/* Graceful upper horizontal S-scroll inside the top border */}
        {!compact && (
          <>
            <path
              d="M 21 6.5 C 24.5 3.6 29.8 4.0 31.2 7.2 C 32.2 9.4 29.2 10.8 27.8 9.2"
              stroke="currentColor"
              strokeWidth="1.05"
              strokeLinecap="round"
              opacity="0.86"
            />
            <path
              d="M 31.2 7.2 C 34.4 9.6 39.2 9.2 42.4 6.4"
              stroke="currentColor"
              strokeWidth="0.95"
              strokeLinecap="round"
              opacity="0.78"
            />
            <circle cx="36.8" cy="5.5" r="0.95" fill="#fff5d2" />
            {/* Mirrored left vertical S-scroll inside the left border */}
            <path
              d="M 6.5 21 C 3.6 24.5 4.0 29.8 7.2 31.2 C 9.4 32.2 10.8 29.2 9.2 27.8"
              stroke="currentColor"
              strokeWidth="1.05"
              strokeLinecap="round"
              opacity="0.86"
            />
            <path
              d="M 7.2 31.2 C 9.6 34.4 9.2 39.2 6.4 42.4"
              stroke="currentColor"
              strokeWidth="0.95"
              strokeLinecap="round"
              opacity="0.78"
            />
            <circle cx="5.5" cy="36.8" r="0.95" fill="#fff5d2" />
          </>
        )}
      </svg>
    );
  }

  // Exact 1:1 CSS pixel geometry for rounded-2xl (border-radius: 16px)
  return (
    <svg
      width={44}
      height={44}
      viewBox="0 0 44 44"
      fill="none"
      aria-hidden="true"
      style={flipTransform ? { transform: flipTransform, transformOrigin: 'center' } : undefined}
      className={`absolute ${posClass} text-[#f8dc94] drop-shadow-[0_0_6px_rgba(248,214,126,0.68)]`}
    >
      {/* Outer rim hugging the exact 16px rounded-2xl border curve */}
      <path
        d={compact ? 'M 32 0.75 H 16.5 A 15.75 15.75 0 0 0 0.75 16.5 V 32' : 'M 42 0.75 H 16.5 A 15.75 15.75 0 0 0 0.75 16.5 V 42'}
        stroke="currentColor"
        strokeWidth="1.25"
        strokeLinecap="round"
        opacity="0.92"
      />
      {/* Inner delicate filigree arc nested cleanly inside the 16px corner */}
      <path
        d={compact ? 'M 27 4.2 H 17.5 A 13.3 13.3 0 0 0 4.2 17.5 V 27' : 'M 35 4.2 H 17.5 A 13.3 13.3 0 0 0 4.2 17.5 V 35'}
        stroke="currentColor"
        strokeWidth="0.85"
        strokeLinecap="round"
        opacity="0.56"
      />
      {/* Corner botanical 3-petal crest nestled flush inside the 16px arc (arc passes through ~5.2,5.2) */}
      <path
        d="M 6.0 6.0 C 9.5 5.6 12.1 7.4 12.8 10.2 C 9.8 10.6 7.6 9.0 6.0 6.0 Z"
        fill="currentColor"
        opacity="0.92"
      />
      <path
        d="M 6.0 6.0 C 5.6 9.5 7.4 12.1 10.2 12.8 C 10.6 9.8 9.0 7.6 6.0 6.0 Z"
        fill="currentColor"
        opacity="0.92"
      />
      <path
        d="M 7.1 7.1 C 10.4 8.3 12.3 10.2 13.4 13.4 C 10.2 12.3 8.3 10.4 7.1 7.1 Z"
        fill="#fff6d6"
        opacity="0.96"
      />
      {!compact && (
        <>
          {/* Upper horizontal scroll tucked cleanly along top edge */}
          <path
            d="M 15.5 6.0 C 18.6 3.5 23.4 3.8 24.8 6.6 C 25.6 8.4 23.2 9.6 22.0 8.2"
            stroke="currentColor"
            strokeWidth="1.0"
            strokeLinecap="round"
            opacity="0.84"
          />
          <path
            d="M 24.8 6.6 C 27.4 8.6 31.4 8.2 34.2 5.8"
            stroke="currentColor"
            strokeWidth="0.9"
            strokeLinecap="round"
            opacity="0.76"
          />
          <circle cx="29.6" cy="5.0" r="0.85" fill="#fff5d2" />
          {/* Left vertical mirrored scroll tucked cleanly along left edge */}
          <path
            d="M 6.0 15.5 C 3.5 18.6 3.8 23.4 6.6 24.8 C 8.4 25.6 9.6 23.2 8.2 22.0"
            stroke="currentColor"
            strokeWidth="1.0"
            strokeLinecap="round"
            opacity="0.84"
          />
          <path
            d="M 6.6 24.8 C 8.6 27.4 8.2 31.4 5.8 34.2"
            stroke="currentColor"
            strokeWidth="0.9"
            strokeLinecap="round"
            opacity="0.76"
          />
          <circle cx="5.0" cy="29.6" r="0.85" fill="#fff5d2" />
        </>
      )}
    </svg>
  );
}

/**
 * Victorian Baroque Floral Scrollwork Frame Overlay (Reference Images 1 & 2).
 * Uses `-inset-[1px]` so the corner scrollwork overlays the frame's 1px CSS border
 * with subpixel accuracy and zero floating corner misalignment.
 */
export function GoldFrameSparkles({
  density = 'minimal',
  rounded = '2xl',
  className = '',
}: GoldFrameSparklesProps) {
  const isCompact = density === 'minimal';

  return (
    <div
      aria-hidden="true"
      style={{ margin: 0 }}
      className={`pointer-events-none absolute -inset-[1px] !m-0 overflow-visible z-10 ${className}`}
    >
      {/* 4 Symmetrical Curved Baroque Floral Scrollwork Corners */}
      <BaroqueCornerFlourish position="tl" compact={isCompact} rounded={rounded} />
      <BaroqueCornerFlourish position="tr" compact={isCompact} rounded={rounded} />
      <BaroqueCornerFlourish position="bl" compact={isCompact} rounded={rounded} />
      <BaroqueCornerFlourish position="br" compact={isCompact} rounded={rounded} />

      {/* Top & Bottom Midpoint Twin-Diamond Knots */}
      {(density === 'corners' || density === 'full') && (
        <>
          <svg
            width="28"
            height="10"
            viewBox="0 0 28 10"
            fill="none"
            className="absolute -top-[4.5px] left-1/2 -translate-x-1/2 text-[#fff3ca] drop-shadow-[0_0_6px_rgba(248,214,126,0.85)]"
          >
            <path d="M1 5H8M20 5H27" stroke="currentColor" strokeWidth="1" opacity="0.75" />
            <path d="M8 2.2L13.2 5L8 7.8V2.2Z" fill="currentColor" />
            <path d="M20 2.2L14.8 5L20 7.8V2.2Z" fill="currentColor" />
            <circle cx="14" cy="5" r="1.2" fill="#ffffff" />
          </svg>

          <svg
            width="28"
            height="10"
            viewBox="0 0 28 10"
            fill="none"
            className="absolute -bottom-[4.5px] left-1/2 -translate-x-1/2 text-[#f7d887] drop-shadow-[0_0_6px_rgba(248,214,126,0.85)]"
          >
            <path d="M1 5H8M20 5H27" stroke="currentColor" strokeWidth="1" opacity="0.75" />
            <path d="M8 2.2L13.2 5L8 7.8V2.2Z" fill="currentColor" />
            <path d="M20 2.2L14.8 5L20 7.8V2.2Z" fill="currentColor" />
            <circle cx="14" cy="5" r="1.2" fill="#fff7d6" />
          </svg>
        </>
      )}

      {/* Left & Right Midpoint Twin-Diamond Knots on Full Panels & Login Card */}
      {density === 'full' && (
        <>
          <svg
            width="10"
            height="28"
            viewBox="0 0 10 28"
            fill="none"
            className="absolute top-1/2 -left-[4.5px] -translate-y-1/2 text-[#f8dc92] drop-shadow-[0_0_6px_rgba(248,214,126,0.8)]"
          >
            <path d="M5 1V8M5 20V27" stroke="currentColor" strokeWidth="1" opacity="0.75" />
            <path d="M2.2 8L5 13.2L7.8 8H2.2Z" fill="currentColor" />
            <path d="M2.2 20L5 14.8L7.8 20H2.2Z" fill="currentColor" />
            <circle cx="5" cy="14" r="1.15" fill="#fff7d6" />
          </svg>

          <svg
            width="10"
            height="28"
            viewBox="0 0 10 28"
            fill="none"
            className="absolute top-1/2 -right-[4.5px] -translate-y-1/2 text-[#f8dc92] drop-shadow-[0_0_6px_rgba(248,214,126,0.8)]"
          >
            <path d="M5 1V8M5 20V27" stroke="currentColor" strokeWidth="1" opacity="0.75" />
            <path d="M2.2 8L5 13.2L7.8 8H2.2Z" fill="currentColor" />
            <path d="M2.2 20L5 14.8L7.8 20H2.2Z" fill="currentColor" />
            <circle cx="5" cy="14" r="1.15" fill="#fff7d6" />
          </svg>
        </>
      )}
    </div>
  );
}

/* ============================================================================
   FAIRYTALE SCALLOPED OGEE CARTOUCHE BUTTON (Reference Image 3)
   - Rendered as ONE SINGLE UNIFIED SVG PATH + MATCHING CLIPPED BACKDROP BLUR
     (measured at 1:1 CSS pixels via ResizeObserver) so there are ZERO seams,
     ZERO double-alpha overlap edges, and ZERO vertical lines at either end!
   - Translucent frosted glass at rest -> blooms into radiant fairytale gold
     with enchanted warm glow on hover!
   ============================================================================ */
export interface FairytaleButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'glass' | 'primary';
  active?: boolean;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  fullWidth?: boolean;
}

/**
 * Builds a single continuous closed SVG path for the scalloped ogee cartouche
 * button at exact pixel dimensions (w x h) so left/right pointed caps never distort
 * and never leave seam lines against the center body.
 */
function buildCartouchePath(w: number, h: number, capTarget: number): string {
  const s = 0.85;
  const innerH = Math.max(4, h - s * 2);
  const c = Math.min(capTarget, w * 0.28);
  const sx = c / 22;
  const sy = innerH / 42;

  const lx = (x: number) => (s + x * sx).toFixed(2);
  const rx = (x: number) => (w - s - x * sx).toFixed(2);
  const py = (y: number) => (s + y * sy).toFixed(2);

  return [
    `M ${lx(22)} ${py(0)}`,
    // Top straight edge
    `H ${rx(22)}`,
    // Right scalloped ogee pointed bracket (top -> pointed tip -> bottom)
    `H ${rx(15.5)}`,
    `C ${rx(12.4)} ${py(0)} ${rx(11.4)} ${py(2.2)} ${rx(10.6)} ${py(5.0)}`,
    `C ${rx(9.9)} ${py(7.4)} ${rx(8.6)} ${py(8.4)} ${rx(7.1)} ${py(9.3)}`,
    `C ${rx(5.4)} ${py(10.3)} ${rx(5.2)} ${py(12.6)} ${rx(4.4)} ${py(15.2)}`,
    `C ${rx(3.7)} ${py(17.6)} ${rx(2.0)} ${py(19.5)} ${rx(0.4)} ${py(21)}`,
    `C ${rx(2.0)} ${py(22.5)} ${rx(3.7)} ${py(24.4)} ${rx(4.4)} ${py(26.8)}`,
    `C ${rx(5.2)} ${py(29.4)} ${rx(5.4)} ${py(31.7)} ${rx(7.1)} ${py(32.7)}`,
    `C ${rx(8.6)} ${py(33.6)} ${rx(9.9)} ${py(34.6)} ${rx(10.6)} ${py(37.0)}`,
    `C ${rx(11.4)} ${py(39.8)} ${rx(12.4)} ${py(42)} ${rx(15.5)} ${py(42)}`,
    `H ${rx(22)}`,
    // Bottom straight edge
    `H ${lx(22)}`,
    // Left scalloped ogee pointed bracket (bottom -> pointed tip -> top)
    `H ${lx(15.5)}`,
    `C ${lx(12.4)} ${py(42)} ${lx(11.4)} ${py(39.8)} ${lx(10.6)} ${py(37.0)}`,
    `C ${lx(9.9)} ${py(34.6)} ${lx(8.6)} ${py(33.6)} ${lx(7.1)} ${py(32.7)}`,
    `C ${lx(5.4)} ${py(31.7)} ${lx(5.2)} ${py(29.4)} ${lx(4.4)} ${py(26.8)}`,
    `C ${lx(3.7)} ${py(24.4)} ${lx(2.0)} ${py(22.5)} ${lx(0.4)} ${py(21)}`,
    `C ${lx(2.0)} ${py(19.5)} ${lx(3.7)} ${py(17.6)} ${lx(4.4)} ${py(15.2)}`,
    `C ${lx(5.2)} ${py(12.6)} ${lx(5.4)} ${py(10.3)} ${lx(7.1)} ${py(9.3)}`,
    `C ${lx(8.6)} ${py(8.4)} ${lx(9.9)} ${py(7.4)} ${lx(10.6)} ${py(5.0)}`,
    `C ${lx(11.4)} ${py(2.2)} ${lx(12.4)} ${py(0)} ${lx(15.5)} ${py(0)}`,
    'Z',
  ].join(' ');
}

export function FairytaleButton({
  variant = 'glass',
  active = false,
  size = 'md',
  fullWidth = false,
  className = '',
  children,
  type = 'button',
  ...rest
}: FairytaleButtonProps) {
  const btnRef = useRef<HTMLButtonElement | null>(null);
  const [dims, setDims] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const gradId = React.useId();

  useLayoutEffect(() => {
    const el = btnRef.current;
    if (!el) return;

    const update = () => {
      const rect = el.getBoundingClientRect();
      const w = Math.round(rect.width * 10) / 10;
      const h = Math.round(rect.height * 10) / 10;
      setDims((prev) => (prev.w === w && prev.h === h ? prev : { w, h }));
    };

    update();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const heightClass =
    size === 'xs'
      ? 'h-8 text-xs px-5'
      : size === 'sm'
        ? 'h-9 text-xs px-6'
        : size === 'lg'
          ? 'h-12 text-sm px-9'
          : 'h-10 text-xs sm:text-sm px-7';

  const capTarget = size === 'xs' ? 14 : size === 'sm' ? 16 : size === 'lg' ? 21 : 18;
  const hasDims = dims.w > 8 && dims.h > 8;
  const cartouchePath = hasDims ? buildCartouchePath(dims.w, dims.h, capTarget) : '';

  return (
    <button
      ref={btnRef}
      type={type}
      data-variant={variant}
      data-active={active ? 'true' : 'false'}
      className={`fairytale-cartouche group relative select-none cursor-pointer disabled:opacity-55 disabled:cursor-not-allowed ${
        fullWidth ? 'w-full' : ''
      } ${heightClass} ${className}`}
      {...rest}
    >
      {/* Unified Frosted-Glass Blur Layer clipped seamlessly to the exact cartouche shape */}
      {hasDims && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 backdrop-blur-md"
          style={{ clipPath: `path('${cartouchePath}')` }}
        />
      )}

      {/* Single Seamless Unified SVG Shape: Zero seams, zero overlap lines at either end */}
      {hasDims && (
        <svg
          width={dims.w}
          height={dims.h}
          viewBox={`0 0 ${dims.w} ${dims.h}`}
          fill="none"
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 w-full h-full overflow-visible"
        >
          <defs>
            <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" style={{ stopColor: 'var(--ft-bg-top)' }} />
              <stop offset="100%" style={{ stopColor: 'var(--ft-bg-bot)' }} />
            </linearGradient>
          </defs>
          <path
            d={cartouchePath}
            fill={`url(#${gradId})`}
            stroke="var(--ft-stroke)"
            strokeWidth="1.25"
            strokeLinejoin="round"
          />
        </svg>
      )}

      {/* Centered Content */}
      <span className="relative z-10 inline-flex items-center justify-center gap-2 font-medium whitespace-nowrap">
        {children}
      </span>
    </button>
  );
}

interface CelestialDividerProps {
  variant?: 'star' | 'moon' | 'sparkle';
  align?: 'left' | 'center' | 'right';
  className?: string;
}

/**
 * Ornate gold celestial divider: tapered gold rules, dotted rails,
 * 4-point starbursts, and crescent moon emblems.
 */
export function CelestialDivider({
  variant = 'star',
  align = 'left',
  className = '',
}: CelestialDividerProps) {
  const justifyClass =
    align === 'center' ? 'justify-center' : align === 'right' ? 'justify-end' : 'justify-start';
  const uid = React.useId();

  return (
    <div aria-hidden="true" className={`flex items-center ${justifyClass} ${className}`}>
      <svg
        width="260"
        height="26"
        viewBox="0 0 260 26"
        fill="none"
        className="w-full max-w-[260px] h-6 text-[#f6d586] drop-shadow-[0_0_8px_rgba(247,214,132,0.55)]"
      >
        <defs>
          <linearGradient id={`${uid}-l`} x1="0" y1="13" x2="108" y2="13" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#f6d586" stopOpacity="0" />
            <stop offset="65%" stopColor="#f6d586" stopOpacity="0.85" />
            <stop offset="100%" stopColor="#fff4cf" stopOpacity="1" />
          </linearGradient>
          <linearGradient id={`${uid}-r`} x1="152" y1="13" x2="260" y2="13" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#fff4cf" stopOpacity="1" />
            <stop offset="35%" stopColor="#f6d586" stopOpacity="0.85" />
            <stop offset="100%" stopColor="#f6d586" stopOpacity="0" />
          </linearGradient>
        </defs>

        <path d="M4 13L106 12.2V13.8L4 13Z" fill={`url(#${uid}-l)`} />
        <path d="M256 13L154 12.2V13.8L256 13Z" fill={`url(#${uid}-r)`} />

        <circle cx="111" cy="13" r="1.6" fill="#fbe3a4" />
        <circle cx="149" cy="13" r="1.6" fill="#fbe3a4" />

        {variant === 'moon' ? (
          <g>
            <path
              d="M133 6.2A6.8 6.8 0 1 0 133 19.8A5.2 5.2 0 1 1 133 6.2Z"
              fill="#fff3cb"
            />
            <path
              d="M135.5 9.2C135.8 11.4 137 12.6 139.2 13C137 13.4 135.8 14.6 135.5 16.8C135.2 14.6 134 13.4 131.8 13C134 12.6 135.2 11.4 135.5 9.2Z"
              fill="#f6d586"
            />
            <circle cx="101" cy="13" r="1" fill="#f6d586" opacity="0.85" />
            <circle cx="159" cy="13" r="1" fill="#f6d586" opacity="0.85" />
          </g>
        ) : variant === 'sparkle' ? (
          <g>
            <path
              d="M130 2.5C130.8 8.8 134.2 12.2 140.5 13C134.2 13.8 130.8 17.2 130 23.5C129.2 17.2 125.8 13.8 119.5 13C125.8 12.2 129.2 8.8 130 2.5Z"
              fill="#fff4cf"
            />
            <path
              d="M141 6.5C141.3 8 142.2 8.9 143.7 9.2C142.2 9.5 141.3 10.4 141 11.9C140.7 10.4 139.8 9.5 138.3 9.2C139.8 8.9 140.7 8 141 6.5Z"
              fill="#f6d586"
            />
            <circle cx="121" cy="18.2" r="1.1" fill="#f6d586" />
          </g>
        ) : (
          <g>
            <path
              d="M130 3L131.8 10.6L138 7L133.4 11.8L140.5 13L133.4 14.2L138 19L131.8 15.4L130 23L128.2 15.4L122 19L126.6 14.2L119.5 13L126.6 11.8L122 7L128.2 10.6L130 3Z"
              fill="#fff3cb"
            />
            <circle cx="96" cy="13" r="1.1" fill="#f6d586" opacity="0.8" />
            <circle cx="88" cy="13" r="0.9" fill="#f6d586" opacity="0.6" />
            <circle cx="164" cy="13" r="1.1" fill="#f6d586" opacity="0.8" />
            <circle cx="172" cy="13" r="0.9" fill="#f6d586" opacity="0.6" />
          </g>
        )}
      </svg>
    </div>
  );
}

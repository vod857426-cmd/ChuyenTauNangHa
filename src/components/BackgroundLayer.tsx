import { useEffect, useState } from 'react';
import { motion, useScroll, useSpring, useTransform } from 'motion/react';
import type { AppearanceSettings, BgMediaKind, BgMotionMode } from '../types/vault';
import { detectMediaKindFromUrl, getPresetById, hexToRgba } from '../lib/theme';
import { NATURAL_SPRING } from '../lib/motion';
import { validateHttpsImageUrl } from '../lib/validation';

interface BackgroundLayerProps {
  appearance: Pick<
    AppearanceSettings,
    | 'mode'
    | 'bgType'
    | 'bgColor'
    | 'bgGradient'
    | 'bgPresetId'
    | 'bgImageUrl'
    | 'bgOverlayOpacity'
    | 'bgBlur'
    | 'bgMotion'
    | 'bgMediaKind'
  >;
  localBgObjectUrl: string | null;
  localBgMediaKind?: BgMediaKind;
  variant?: 'workspace' | 'hero';
  /** Shifts the background subtly horizontally when navigating between tabs/sections */
  parallaxIndex?: number;
}

const AMBIENT_PARTICLES = [
  { left: '8%', top: '76%', size: 4, delay: '0s', duration: '11s' },
  { left: '19%', top: '62%', size: 3, delay: '2.2s', duration: '14s' },
  { left: '31%', top: '82%', size: 5, delay: '1.1s', duration: '12s' },
  { left: '44%', top: '68%', size: 3, delay: '3.8s', duration: '15s' },
  { left: '57%', top: '79%', size: 4, delay: '0.6s', duration: '13s' },
  { left: '68%', top: '64%', size: 5, delay: '4.5s', duration: '16s' },
  { left: '79%', top: '74%', size: 3, delay: '1.9s', duration: '12s' },
  { left: '89%', top: '69%', size: 4, delay: '3.1s', duration: '14s' },
  { left: '25%', top: '42%', size: 3, delay: '5.2s', duration: '17s' },
  { left: '73%', top: '45%', size: 4, delay: '2.7s', duration: '15s' },
];

export function BackgroundLayer({
  appearance,
  localBgObjectUrl,
  localBgMediaKind = 'image',
  variant = 'workspace',
  parallaxIndex = 0,
}: BackgroundLayerProps) {
  const [mediaFailed, setMediaFailed] = useState(false);
  const [needsStrongSharpen, setNeedsStrongSharpen] = useState(false);

  // Subtle inertial vertical parallax linked to window scroll
  const { scrollY } = useScroll();
  const rawParallaxY = useTransform(scrollY, [0, 1200], [0, -28]);
  const smoothParallaxY = useSpring(rawParallaxY, {
    stiffness: 90,
    damping: 22,
    mass: 0.7,
  });

  // Subtle horizontal parallax shift when navigating between tabs
  const clampedIdx = Math.max(0, Math.min(4, parallaxIndex));
  const parallaxX = (1.5 - clampedIdx) * 10;

  const preset = getPresetById(appearance.bgPresetId);
  const safeCustomUrl =
    appearance.bgType === 'url' && validateHttpsImageUrl(appearance.bgImageUrl).valid
      ? appearance.bgImageUrl.trim()
      : '';

  let activeMediaSrc: string | null = null;
  let activeMediaKind: BgMediaKind = 'image';

  if (appearance.bgType === 'preset') {
    activeMediaSrc = preset.src;
    activeMediaKind = 'image';
  } else if (appearance.bgType === 'url' && safeCustomUrl) {
    activeMediaSrc = safeCustomUrl;
    activeMediaKind = appearance.bgMediaKind || detectMediaKindFromUrl(safeCustomUrl);
  } else if (appearance.bgType === 'local' && localBgObjectUrl) {
    activeMediaSrc = localBgObjectUrl;
    activeMediaKind = localBgMediaKind || appearance.bgMediaKind || 'image';
  }

  useEffect(() => {
    setMediaFailed(false);
    setNeedsStrongSharpen(appearance.bgType === 'local' || appearance.bgType === 'url');
  }, [activeMediaSrc, activeMediaKind, appearance.bgType]);

  const motionMode: BgMotionMode = appearance.bgMotion ?? 'both';
  const enableKenBurns =
    activeMediaKind === 'image' && (motionMode === 'kenburns' || motionMode === 'both');
  const enableParticles = motionMode === 'particles' || motionMode === 'both';

  const overlayBaseColor =
    variant === 'hero' ? '#081018' : appearance.mode === 'dark' ? '#090b10' : '#f8f7f4';
  const scrimColor = hexToRgba(overlayBaseColor, appearance.bgOverlayOpacity);
  const blurPx = Math.max(0, Math.min(24, appearance.bgBlur));

  const autoSharpenFilter =
    blurPx > 0
      ? `blur(${blurPx}px)`
      : needsStrongSharpen
        ? 'url(#atelier-sharpen-strong) contrast(1.06) saturate(1.06)'
        : 'url(#atelier-sharpen-subtle) contrast(1.03) saturate(1.03)';

  const mediaScaleClass = enableKenBurns
    ? 'animate-ken-burns'
    : blurPx > 0
      ? 'scale-[1.04]'
      : 'scale-100';

  const isMediaActive =
    appearance.bgType === 'preset' ||
    appearance.bgType === 'url' ||
    appearance.bgType === 'local';

  return (
    <div
      aria-hidden="true"
      className="fixed inset-0 -z-10 overflow-hidden pointer-events-none select-none transition-colors duration-300"
      style={{
        backgroundColor: appearance.bgColor,
        backgroundImage:
          appearance.bgType === 'gradient'
            ? appearance.bgGradient
            : appearance.bgType === 'preset'
              ? preset.fallbackGradient
              : undefined,
      }}
    >
      {/* Hidden GPU SVG Unsharp-Mask Filters */}
      <svg
        width="0"
        height="0"
        className="absolute w-0 h-0 overflow-hidden pointer-events-none"
        aria-hidden="true"
      >
        <defs>
          <filter
            id="atelier-sharpen-subtle"
            colorInterpolationFilters="sRGB"
            x="0%"
            y="0%"
            width="100%"
            height="100%"
          >
            <feConvolveMatrix
              order="3"
              kernelMatrix="0 -0.2 0 -0.2 1.8 -0.2 0 -0.2 0"
              divisor="1"
              edgeMode="duplicate"
              preserveAlpha="true"
            />
          </filter>
          <filter
            id="atelier-sharpen-strong"
            colorInterpolationFilters="sRGB"
            x="0%"
            y="0%"
            width="100%"
            height="100%"
          >
            <feConvolveMatrix
              order="3"
              kernelMatrix="0 -0.45 0 -0.45 2.8 -0.45 0 -0.45 0"
              divisor="1"
              edgeMode="duplicate"
              preserveAlpha="true"
            />
          </filter>
        </defs>
      </svg>

      {/* Parallax Bleed Wrapper (prevents edge gaps during scroll & tab parallax shifts) */}
      <motion.div
        className="absolute -inset-8"
        style={{ y: smoothParallaxY }}
        animate={{ x: parallaxX }}
        transition={NATURAL_SPRING}
      >
        {/* Active Looping Video (MP4 / WebM) with Automatic Live Sharpening */}
        {activeMediaSrc && !mediaFailed && activeMediaKind === 'video' && (
          <video
            key={activeMediaSrc}
            src={activeMediaSrc}
            autoPlay
            loop
            muted
            playsInline
            onLoadedMetadata={(e) => {
              const v = e.currentTarget;
              setNeedsStrongSharpen(v.videoWidth < 1440 || v.videoHeight < 810);
            }}
            onError={() => setMediaFailed(true)}
            className={`w-full h-full object-cover ${blurPx > 0 ? 'scale-[1.04]' : 'scale-100'}`}
            style={{
              filter: autoSharpenFilter,
            }}
          />
        )}

        {/* Active Image (Static / Animated GIF / Animated WebP) with Automatic Live Sharpening */}
        {activeMediaSrc && !mediaFailed && activeMediaKind === 'image' && (
          <img
            key={activeMediaSrc}
            src={activeMediaSrc}
            alt=""
            referrerPolicy="no-referrer"
            decoding="async"
            onError={() => setMediaFailed(true)}
            onLoad={(e) => {
              setMediaFailed(false);
              const img = e.currentTarget;
              const isLowRes = img.naturalWidth < 1440 || img.naturalHeight < 810;
              const isGif = activeMediaSrc?.toLowerCase().includes('.gif') ?? false;
              setNeedsStrongSharpen(isLowRes || isGif || appearance.bgType === 'local');
            }}
            className={`w-full h-full object-cover ${mediaScaleClass}`}
            style={{
              filter: autoSharpenFilter,
              backfaceVisibility: 'hidden',
            }}
          />
        )}
      </motion.div>

      {/* Subtle Ambient Sunrise Light Waves & Floating Golden Particles */}
      {enableParticles && (
        <>
          <div
            className="absolute -inset-x-24 -top-24 h-[68vh] animate-light-wave"
            style={{
              background:
                'radial-gradient(ellipse 62% 48% at 65% 24%, rgba(255, 232, 198, 0.34), rgba(255, 224, 185, 0.08) 55%, transparent 78%)',
            }}
          />
          <div className="absolute inset-0 overflow-hidden">
            {AMBIENT_PARTICLES.map((p, idx) => (
              <span
                key={idx}
                className="absolute rounded-full animate-particle-float"
                style={{
                  left: p.left,
                  top: p.top,
                  width: `${p.size}px`,
                  height: `${p.size}px`,
                  animationDelay: p.delay,
                  animationDuration: p.duration,
                  background:
                    'radial-gradient(circle, rgba(255,248,228,0.95) 0%, rgba(255,222,173,0.25) 70%, transparent 100%)',
                }}
              />
            ))}
          </div>
        </>
      )}

      {/* Readability Contrast Overlay */}
      {variant === 'hero' ? (
        <div
          className="absolute inset-0 transition-colors duration-200"
          style={{
            background: `linear-gradient(180deg, rgba(10, 18, 28, ${Math.max(
              0.18,
              appearance.bgOverlayOpacity * 0.72
            )}) 0%, rgba(12, 20, 30, ${Math.max(
              0.12,
              appearance.bgOverlayOpacity * 0.55
            )}) 44%, rgba(8, 14, 22, ${Math.min(
              0.82,
              appearance.bgOverlayOpacity + 0.24
            )}) 100%)`,
          }}
        />
      ) : (
        isMediaActive && (
          <div
            className="absolute inset-0 transition-colors duration-200"
            style={{ backgroundColor: scrimColor }}
          />
        )
      )}
    </div>
  );
}

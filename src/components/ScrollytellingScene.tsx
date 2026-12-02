import React, { useEffect, useRef, useState } from 'react';
import { motion, useScroll, useSpring, useTransform } from 'motion/react';
import type { BgMediaKind, BgMotionMode } from '../types/vault';

export type SilhouetteVariant = 'canopy' | 'undergrowth' | 'none';
export type BridgeVariant = 'none' | 'canopy' | 'undergrowth' | 'brook-right';

interface ScrollytellingSceneProps {
  id: string;
  /** Scene background media source (static image, GIF, WebP, or looping MP4/WebM) */
  mediaSrc?: string | null;
  mediaKind?: BgMediaKind;
  /** Optional CSS gradient background (used when bgType === 'gradient' or as resilient fallback) */
  gradientBackground?: string;
  /** Soft warm forest blend colors connecting adjacent 100vh scenes without any harsh seam */
  topBlendColor?: string;
  bottomBlendColor?: string;
  /** Subtle warm readability scrim opacity for WCAG AA contrast */
  overlayOpacity?: number;
  blurPx?: number;
  motionMode?: BgMotionMode;
  strongSharpen?: boolean;
  /** Flowing radial golden sunlight glow color */
  lightTint?: string;
  /** Organic overlapping horizon silhouette connecting canopy/undergrowth smoothly */
  silhouette?: SilhouetteVariant;
  silhouetteFill?: string;
  /** Seamless visual seam connector tying this slice directly to adjacent slices of the same painting */
  bridgeTop?: BridgeVariant;
  bridgeBottom?: BridgeVariant;
  /** Continuous living woodland animations unified across all 3 vertical slices */
  petals?: boolean;
  butterflies?: boolean;
  sunbeams?: boolean;
  fireflies?: boolean;
  /** Show gently swaying foreground wildflower & fern grass silhouettes */
  showFoliage?: boolean;
  className?: string;
  children: React.ReactNode;
}

const WOODLAND_PETALS = [
  { left: '8%', size: 11, delay: '0s', duration: '15s', color: '#f7b2c4' },
  { left: '23%', size: 9, delay: '3.4s', duration: '17s', color: '#f49cb2' },
  { left: '39%', size: 12, delay: '1.8s', duration: '15.5s', color: '#ffd0dc' },
  { left: '56%', size: 9, delay: '5.2s', duration: '18s', color: '#f29ab0' },
  { left: '72%', size: 11, delay: '2.6s', duration: '14.5s', color: '#fbc0cf' },
  { left: '87%', size: 10, delay: '6.1s', duration: '16.5s', color: '#f8aec1' },
];

const WOODLAND_BUTTERFLIES = [
  { left: '18%', top: '32%', size: 22, delay: '0s', duration: '15.5s', primary: '#f6b970', accent: '#f398b0' },
  { left: '50%', top: '24%', size: 18, delay: '4.6s', duration: '17.5s', primary: '#f8d496', accent: '#e59268' },
  { left: '72%', top: '40%', size: 20, delay: '8.4s', duration: '16s', primary: '#f5a9bc', accent: '#f9da9d' },
];

const GOLDEN_MOTES = [
  { left: '15%', top: '64%', size: 5, delay: '0s', duration: '8s' },
  { left: '31%', top: '72%', size: 4, delay: '1.9s', duration: '9.2s' },
  { left: '47%', top: '56%', size: 6, delay: '3.1s', duration: '9.6s' },
  { left: '63%', top: '76%', size: 4, delay: '1.1s', duration: '8.5s' },
  { left: '78%', top: '62%', size: 6, delay: '2.7s', duration: '8.2s' },
  { left: '90%', top: '68%', size: 5, delay: '4.3s', duration: '9.4s' },
];

function BrookShimmerBridge({ position }: { position: 'top' | 'bottom' }) {
  return (
    <div
      aria-hidden="true"
      className={`absolute right-[8%] sm:right-[14%] w-28 sm:w-44 h-44 pointer-events-none select-none overflow-hidden z-10 ${
        position === 'top' ? 'top-0' : 'bottom-0'
      }`}
      style={{
        maskImage:
          position === 'top'
            ? 'linear-gradient(180deg, rgba(0,0,0,0.85) 0%, rgba(0,0,0,0.45) 55%, transparent 100%)'
            : 'linear-gradient(0deg, rgba(0,0,0,0.85) 0%, rgba(0,0,0,0.45) 55%, transparent 100%)',
        WebkitMaskImage:
          position === 'top'
            ? 'linear-gradient(180deg, rgba(0,0,0,0.85) 0%, rgba(0,0,0,0.45) 55%, transparent 100%)'
            : 'linear-gradient(0deg, rgba(0,0,0,0.85) 0%, rgba(0,0,0,0.45) 55%, transparent 100%)',
      }}
    >
      {[
        { left: '22%', width: '16%', duration: '3.2s', delay: '0s' },
        { left: '46%', width: '20%', duration: '2.6s', delay: '0.9s' },
        { left: '70%', width: '12%', duration: '3.6s', delay: '1.5s' },
      ].map((streak, i) => (
        <span
          key={i}
          className="absolute top-0 h-[135%] rounded-full animate-waterfall-ribbon"
          style={{
            left: streak.left,
            width: streak.width,
            animationDuration: streak.duration,
            animationDelay: streak.delay,
            background:
              'linear-gradient(180deg, transparent 0%, rgba(255, 240, 206, 0.52) 48%, rgba(226, 242, 232, 0.34) 76%, transparent 100%)',
            filter: 'blur(4px)',
          }}
        />
      ))}
    </div>
  );
}

export function ScrollytellingScene({
  id,
  mediaSrc,
  mediaKind = 'image',
  gradientBackground = 'linear-gradient(135deg, #1f1b13 0%, #2d2518 100%)',
  topBlendColor,
  bottomBlendColor = '#1c1811',
  overlayOpacity = 0.32,
  blurPx = 0,
  motionMode = 'both',
  strongSharpen = false,
  lightTint = 'rgba(255, 224, 158, 0.28)',
  silhouette = 'none',
  silhouetteFill = '#1c1811',
  bridgeTop = 'none',
  bridgeBottom = 'none',
  petals = false,
  butterflies = false,
  sunbeams = false,
  fireflies = false,
  showFoliage = false,
  className = '',
  children,
}: ScrollytellingSceneProps) {
  const sectionRef = useRef<HTMLElement | null>(null);
  const [mediaFailed, setMediaFailed] = useState(false);
  const [autoStrongSharpen, setAutoStrongSharpen] = useState(strongSharpen);

  useEffect(() => {
    setMediaFailed(false);
    setAutoStrongSharpen(strongSharpen);
  }, [mediaSrc, mediaKind, strongSharpen]);

  // Crisp multi-plane scroll-linked camera descent (kept restrained on scale so paintings NEVER pixelate or blur)
  const { scrollYProgress } = useScroll({
    target: sectionRef,
    offset: ['start end', 'end start'],
  });

  const smoothProgress = useSpring(scrollYProgress, {
    stiffness: 92,
    damping: 25,
    mass: 0.65,
  });

  const bgParallaxY = useTransform(smoothProgress, [0, 1], ['-6%', '6%']);
  const bgScrollScale = useTransform(smoothProgress, [0, 0.5, 1], [1.01, 1.03, 1.05]);
  const midgroundParallaxY = useTransform(smoothProgress, [0, 1], ['-4%', '4%']);
  const foregroundParallaxY = useTransform(smoothProgress, [0, 1], [18, -18]);
  const silhouetteParallaxY = useTransform(smoothProgress, [0, 1], [26, -30]);

  // Avoid compounding Ken Burns zoom on top of scroll scale for already-crisp paintings so edges stay razor-sharp
  const enableGentleDrift =
    mediaKind === 'image' && motionMode === 'kenburns';
  const enableAmbient = motionMode === 'particles' || motionMode === 'both';

  const clampedBlur = Math.max(0, Math.min(24, blurPx));
  const filterStyle =
    clampedBlur > 0
      ? `blur(${clampedBlur}px)`
      : autoStrongSharpen
        ? 'url(#atelier-sharpen-strong) contrast(1.04) saturate(1.04)'
        : 'url(#atelier-sharpen-subtle) contrast(1.03) saturate(1.03)';

  return (
    <section
      ref={sectionRef}
      id={id}
      className={`relative min-h-screen w-full flex flex-col justify-center overflow-hidden ${className}`}
      style={{ backgroundImage: gradientBackground }}
    >
      {/* LAYER 1: Razor-Sharp Painterly Forest Slice with Restrained Parallax Descent */}
      <motion.div
        aria-hidden="true"
        className="absolute -inset-x-2 -inset-y-14 pointer-events-none select-none will-change-transform"
        style={{ y: bgParallaxY, scale: bgScrollScale }}
      >
        {mediaSrc && !mediaFailed && mediaKind === 'video' && (
          <video
            key={mediaSrc}
            src={mediaSrc}
            autoPlay
            loop
            muted
            playsInline
            onLoadedMetadata={(e) => {
              const v = e.currentTarget;
              setAutoStrongSharpen(strongSharpen || v.videoWidth < 1280 || v.videoHeight < 720);
            }}
            onError={() => setMediaFailed(true)}
            className="w-full h-full object-cover"
            style={{ filter: filterStyle }}
          />
        )}

        {mediaSrc && !mediaFailed && mediaKind === 'image' && (
          <img
            key={mediaSrc}
            src={mediaSrc}
            alt=""
            referrerPolicy="no-referrer"
            decoding="async"
            onError={() => setMediaFailed(true)}
            onLoad={(e) => {
              setMediaFailed(false);
              const img = e.currentTarget;
              // Only apply stronger sharpening to low-res user uploads or GIFs; high-res paintings get clean subtle micro-sharpen
              const isLowRes = img.naturalWidth < 1100 || img.naturalHeight < 620;
              const isGif = mediaSrc.toLowerCase().includes('.gif');
              setAutoStrongSharpen(strongSharpen || isLowRes || isGif);
            }}
            className={`w-full h-full object-cover ${enableGentleDrift ? 'animate-ken-burns' : ''}`}
            style={{ filter: filterStyle, backfaceVisibility: 'hidden' }}
          />
        )}
      </motion.div>

      {/* LAYER 2: Unified Living Woodland Atmosphere (Diagonal Sunbeams, Butterflies, Petals & Motes) */}
      {enableAmbient && (
        <motion.div
          aria-hidden="true"
          style={{ y: midgroundParallaxY }}
          className="absolute inset-0 pointer-events-none overflow-hidden z-[5]"
        >
          {/* Warm honey-gold forest light wash streaming from upper-right */}
          <div
            className="absolute -inset-x-20 -top-24 h-[68vh] animate-light-wave"
            style={{
              background: `radial-gradient(ellipse 62% 52% at 72% 18%, ${lightTint}, transparent 76%)`,
            }}
          />

          {/* Continuous diagonal golden sunbeams matching the exact lighting angle of Image 1 */}
          {sunbeams && (
            <div className="absolute inset-0 overflow-hidden">
              <div
                className="absolute -top-24 left-[36%] w-44 sm:w-64 h-[135%] animate-sunbeam-breathe"
                style={{
                  background:
                    'linear-gradient(180deg, rgba(255, 224, 152, 0.34) 0%, rgba(255, 212, 138, 0.13) 56%, transparent 92%)',
                  filter: 'blur(18px)',
                }}
              />
              <div
                className="absolute -top-24 left-[58%] w-36 sm:w-52 h-[132%] animate-sunbeam-breathe"
                style={{
                  animationDelay: '3.2s',
                  background:
                    'linear-gradient(180deg, rgba(255, 232, 174, 0.28) 0%, rgba(255, 206, 142, 0.1) 58%, transparent 92%)',
                  filter: 'blur(20px)',
                }}
              />
            </div>
          )}

          {/* Soft pink azalea petals drifting continuously from treetops down into the bushes */}
          {petals &&
            WOODLAND_PETALS.map((petal, idx) => (
              <svg
                key={idx}
                viewBox="0 0 20 14"
                className="absolute top-0 animate-petal-drift"
                style={{
                  left: petal.left,
                  width: `${petal.size}px`,
                  height: `${Math.round(petal.size * 0.72)}px`,
                  animationDelay: petal.delay,
                  animationDuration: petal.duration,
                  filter: 'drop-shadow(0 2px 5px rgba(255, 185, 200, 0.4))',
                }}
              >
                <path
                  d="M1 7 C4 1 13 0 19 6 C14 13 5 14 1 7 Z"
                  fill={petal.color}
                  fillOpacity="0.9"
                />
              </svg>
            ))}

          {/* Fluttering golden-orange woodland butterflies matching Image 1 */}
          {butterflies &&
            WOODLAND_BUTTERFLIES.map((bf, idx) => (
              <div
                key={idx}
                className="absolute animate-butterfly-glide"
                style={{
                  left: bf.left,
                  top: bf.top,
                  width: `${bf.size}px`,
                  height: `${bf.size}px`,
                  animationDelay: bf.delay,
                  animationDuration: bf.duration,
                }}
              >
                <svg
                  viewBox="0 0 32 32"
                  className="w-full h-full animate-wing-flap"
                  style={{ filter: 'drop-shadow(0 2px 6px rgba(255, 210, 140, 0.45))' }}
                >
                  <path
                    d="M16 15 C11 6 2 6 3 14 C4 20 11 19 16 17 Z"
                    fill={bf.primary}
                    fillOpacity="0.92"
                  />
                  <path
                    d="M16 15 C21 6 30 6 29 14 C28 20 21 19 16 17 Z"
                    fill={bf.primary}
                    fillOpacity="0.92"
                  />
                  <path
                    d="M16 17 C12 20 7 26 11 28 C14 29 16 23 16 18 Z"
                    fill={bf.accent}
                    fillOpacity="0.88"
                  />
                  <path
                    d="M16 17 C20 20 25 26 21 28 C18 29 16 23 16 18 Z"
                    fill={bf.accent}
                    fillOpacity="0.88"
                  />
                </svg>
              </div>
            ))}

          {/* Warm dappled golden pollen / woodland fireflies floating above the undergrowth */}
          {fireflies &&
            GOLDEN_MOTES.map((fly, idx) => (
              <span
                key={idx}
                className="absolute rounded-full animate-firefly-pulse"
                style={{
                  left: fly.left,
                  top: fly.top,
                  width: `${fly.size}px`,
                  height: `${fly.size}px`,
                  animationDelay: fly.delay,
                  animationDuration: fly.duration,
                  background:
                    'radial-gradient(circle, rgba(255, 246, 198, 1) 0%, rgba(255, 206, 118, 0.62) 48%, transparent 100%)',
                  boxShadow: '0 0 12px 2px rgba(255, 214, 132, 0.5)',
                }}
              />
            ))}
        </motion.div>
      )}

      {/* LAYER 3: Subtle Warm Forest Scrim + Seamless Feather Blend Veils Across Slice Seams */}
      <div
        aria-hidden="true"
        className="absolute inset-0 pointer-events-none z-[8]"
        style={{
          background: `linear-gradient(180deg, rgba(24, 20, 14, ${Math.max(
            0.12,
            overlayOpacity * 0.66
          )}) 0%, rgba(22, 18, 13, ${Math.max(
            0.1,
            overlayOpacity * 0.54
          )}) 50%, rgba(20, 17, 12, ${Math.min(0.74, overlayOpacity + 0.18)}) 100%)`,
        }}
      />

      {topBlendColor && (
        <div
          aria-hidden="true"
          className="absolute inset-x-0 top-0 h-44 sm:h-56 pointer-events-none z-10"
          style={{
            background: `linear-gradient(180deg, ${topBlendColor} 0%, ${topBlendColor}88 30%, transparent 100%)`,
          }}
        />
      )}

      {bottomBlendColor && (
        <div
          aria-hidden="true"
          className="absolute inset-x-0 bottom-0 h-44 sm:h-56 pointer-events-none z-10"
          style={{
            background: `linear-gradient(0deg, ${bottomBlendColor} 0%, ${bottomBlendColor}88 30%, transparent 100%)`,
          }}
        />
      )}

      {/* LAYER 4: Organic Canopy & Forest Brook Seam Connectors (Zero Hard Horizontal Breaks) */}
      {bridgeTop === 'canopy' && (
        <div aria-hidden="true" className="absolute inset-x-0 -top-2 pointer-events-none z-10 select-none">
          <svg viewBox="0 0 1440 124" preserveAspectRatio="none" className="w-full h-20 sm:h-28 block">
            <path
              d="M0,0 L1440,0 L1440,34 C1260,84 1060,24 840,56 C620,86 420,22 220,74 C120,96 52,68 0,58 Z"
              fill={topBlendColor || '#1e1a12'}
              fillOpacity="0.92"
            />
          </svg>
        </div>
      )}

      {bridgeTop === 'brook-right' && enableAmbient && <BrookShimmerBridge position="top" />}
      {bridgeBottom === 'brook-right' && enableAmbient && <BrookShimmerBridge position="bottom" />}

      {/* LAYER 5: Faster-Parallax Foreground Canopy / Undergrowth Silhouettes */}
      {silhouette !== 'none' && (
        <motion.div
          aria-hidden="true"
          style={{ y: silhouetteParallaxY }}
          className="absolute inset-x-0 -bottom-6 pointer-events-none z-10 select-none"
        >
          {silhouette === 'canopy' && (
            <svg viewBox="0 0 1440 164" preserveAspectRatio="none" className="w-full h-24 sm:h-32 block">
              {/* Asymmetric leafy oak crown shadow denser on left, opening into sunlit rays on right */}
              <path
                d="M0,74 C170,48 340,126 560,96 C780,68 1060,132 1440,86 L1440,164 L0,164 Z"
                fill={silhouetteFill}
                fillOpacity="0.52"
              />
              <path
                d="M0,108 C220,84 440,148 740,118 C1020,90 1240,136 1440,114 L1440,164 L0,164 Z"
                fill={silhouetteFill}
              />
            </svg>
          )}

          {silhouette === 'undergrowth' && (
            <svg viewBox="0 0 1440 164" preserveAspectRatio="none" className="w-full h-24 sm:h-32 block">
              {/* Soft mossy bush mounds & grassy slopes parting on the right where the pond feeds the forest brook */}
              <path
                d="M0,70 C210,54 430,108 690,84 C910,64 1090,136 1260,124 C1345,118 1400,96 1440,88 L1440,164 L0,164 Z"
                fill={silhouetteFill}
                fillOpacity="0.48"
              />
              <path
                d="M0,104 C250,90 500,134 790,112 C990,96 1140,146 1295,136 C1365,130 1410,114 1440,108 L1440,164 L0,164 Z"
                fill={silhouetteFill}
              />
            </svg>
          )}
        </motion.div>
      )}

      {/* Swaying Foreground Wild Grass & Pink Azalea Silhouettes */}
      {showFoliage && enableAmbient && (
        <div
          aria-hidden="true"
          className="absolute inset-x-0 bottom-0 h-36 pointer-events-none z-10 overflow-hidden select-none opacity-65"
        >
          <svg
            viewBox="0 0 200 130"
            className="absolute left-2 sm:left-6 bottom-0 w-36 sm:w-44 h-28 animate-foliage-sway"
            fill="none"
          >
            <path d="M36 130 C34 88 46 52 72 18 C56 54 50 88 50 130 Z" fill="#1a1810" />
            <path d="M64 130 C72 92 92 60 124 34 C98 66 82 94 78 130 Z" fill="#1a1810" />
            <path d="M16 130 C14 98 20 68 36 44 C26 72 26 98 28 130 Z" fill="#231f14" />
            <circle cx="72" cy="22" r="4.5" fill="#f3a4b8" fillOpacity="0.72" />
            <circle cx="122" cy="37" r="4" fill="#ffd0dc" fillOpacity="0.65" />
          </svg>
          <svg
            viewBox="0 0 200 130"
            className="absolute right-2 sm:right-8 bottom-0 w-40 sm:w-48 h-28 animate-foliage-sway-slow"
            fill="none"
          >
            <path d="M160 130 C162 86 148 48 118 16 C134 52 144 86 144 130 Z" fill="#1a1810" />
            <path d="M126 130 C116 92 94 62 62 40 C86 68 106 94 112 130 Z" fill="#1a1810" />
            <circle cx="118" cy="20" r="4.5" fill="#f3a4b8" fillOpacity="0.72" />
            <circle cx="65" cy="43" r="3.8" fill="#f8d29c" fillOpacity="0.65" />
          </svg>
        </div>
      )}

      {/* LAYER 6: Foreground Editorial Content with Subtle Counter-Parallax */}
      <motion.div
        style={{ y: foregroundParallaxY }}
        className="relative z-20 w-full flex-1 flex flex-col justify-center"
      >
        {children}
      </motion.div>
    </section>
  );
}

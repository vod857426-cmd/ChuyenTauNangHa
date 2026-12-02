import React, { useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  DEFAULT_LOGIN_TRAIN_VIDEO_URL,
  detectMediaKindFromUrl,
  DREAMCORE_TRAIN_BACKGROUND_URL,
  getPresetById,
} from '../lib/theme';
import { validateHttpsImageUrl } from '../lib/validation';
import type { BgMediaKind, GateBackgroundConfig } from '../types/vault';

export const IDLE_TRAIN_VIDEO_URL = '';
export const TRANSITION_DOOR_VIDEO_URL = '';

export type PortalPhase = 'idle' | 'transitioning';

interface DreamcoreTrainPortalProps {
  phase: PortalPhase;
  gateBg: GateBackgroundConfig;
  localGateUrl: string | null;
  localGateKind: BgMediaKind;
  /** Subtle focus softness for static image presets; never forces costly blur filter on 1080p video */
  softFocus?: boolean;
  /** Triggered at the peak of the blinding white-gold light flood (end of Stage 2) */
  onTransitionPeak?: () => void;
}

const DUST_MOTES = [
  { left: '12%', top: '76%', size: 3.5, duration: '11s', delay: '0s' },
  { left: '24%', top: '62%', size: 2.5, duration: '14s', delay: '-3.2s' },
  { left: '34%', top: '80%', size: 3.5, duration: '13s', delay: '-6.5s' },
  { left: '46%', top: '52%', size: 3, duration: '10.5s', delay: '-1.8s' },
  { left: '56%', top: '68%', size: 4, duration: '12.5s', delay: '-4.9s' },
  { left: '68%', top: '56%', size: 3.2, duration: '11.8s', delay: '-5.6s' },
  { left: '78%', top: '74%', size: 3, duration: '13.5s', delay: '-1.2s' },
  { left: '87%', top: '62%', size: 2.8, duration: '14.2s', delay: '-4.1s' },
];

type SubBeat = 'idle' | 'doors' | 'flood';

export function DreamcoreTrainPortal({
  phase,
  gateBg,
  localGateUrl,
  localGateKind,
  softFocus = false,
  onTransitionPeak,
}: DreamcoreTrainPortalProps) {
  const [subBeat, setSubBeat] = useState<SubBeat>('idle');
  const [mediaFailed, setMediaFailed] = useState(false);
  const [videoReady, setVideoReady] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const onTransitionPeakRef = useRef(onTransitionPeak);
  onTransitionPeakRef.current = onTransitionPeak;

  // Resolve idle backdrop media (Code override -> User customizer -> Default Dreamcore Train Video 1)
  const preset = getPresetById(gateBg.bgPresetId || 'dreamcore_train');
  const safeCustomUrl =
    gateBg.bgType === 'url' && validateHttpsImageUrl(gateBg.bgImageUrl).valid
      ? gateBg.bgImageUrl.trim()
      : '';

  let mediaSrc: string | null = preset.src || DREAMCORE_TRAIN_BACKGROUND_URL;
  let mediaKind: BgMediaKind = 'image';
  let posterSrc: string | undefined = DREAMCORE_TRAIN_BACKGROUND_URL;
  let gradientBg = preset.fallbackGradient;

  if (IDLE_TRAIN_VIDEO_URL.trim()) {
    mediaSrc = IDLE_TRAIN_VIDEO_URL.trim();
    mediaKind = detectMediaKindFromUrl(mediaSrc);
  } else if (gateBg.bgType === 'gradient') {
    mediaSrc = null;
    gradientBg = gateBg.bgGradient;
  } else if (gateBg.bgType === 'url' && safeCustomUrl) {
    mediaSrc = safeCustomUrl;
    mediaKind = gateBg.bgMediaKind || detectMediaKindFromUrl(safeCustomUrl);
    posterSrc = undefined;
  } else if (gateBg.bgType === 'local' && localGateUrl) {
    mediaSrc = localGateUrl;
    mediaKind = localGateKind || gateBg.bgMediaKind || 'image';
    posterSrc = undefined;
  } else if (gateBg.bgType === 'preset' && (gateBg.bgPresetId || 'dreamcore_train') === 'dreamcore_train') {
    // Default login background: smooth looping Video 1 with instant poster frame
    mediaSrc = DEFAULT_LOGIN_TRAIN_VIDEO_URL;
    mediaKind = 'video';
    posterSrc = DREAMCORE_TRAIN_BACKGROUND_URL;
  }

  useEffect(() => {
    setMediaFailed(false);
    setVideoReady(false);
  }, [mediaSrc, mediaKind]);

  // Smooth, stall-resistant HTML5 video playback lifecycle
  useEffect(() => {
    if (mediaKind !== 'video' || !mediaSrc) return;
    const vid = videoRef.current;
    if (!vid) return;

    vid.muted = true;
    vid.defaultMuted = true;
    vid.playsInline = true;
    vid.loop = true;

    const tryPlay = () => {
      if (!vid) return;
      if (vid.paused && !document.hidden) {
        const p = vid.play();
        if (p && typeof p.catch === 'function') {
          p.catch(() => {
            // Autoplay blocked or interrupted — retry on next readiness event
          });
        }
      }
    };

    const handleLoaded = () => {
      setVideoReady(true);
      tryPlay();
    };

    const handleStall = () => {
      if (!vid || document.hidden) return;
      if (vid.readyState >= 2) {
        tryPlay();
      }
    };

    const handleEnded = () => {
      if (!vid) return;
      vid.currentTime = 0;
      tryPlay();
    };

    const handleVisibility = () => {
      if (!document.hidden) {
        tryPlay();
      }
    };

    vid.addEventListener('loadeddata', handleLoaded);
    vid.addEventListener('canplay', handleLoaded);
    vid.addEventListener('stalled', handleStall);
    vid.addEventListener('waiting', handleStall);
    vid.addEventListener('ended', handleEnded);
    document.addEventListener('visibilitychange', handleVisibility);

    if (vid.readyState >= 2) {
      handleLoaded();
    } else {
      tryPlay();
    }

    return () => {
      vid.removeEventListener('loadeddata', handleLoaded);
      vid.removeEventListener('canplay', handleLoaded);
      vid.removeEventListener('stalled', handleStall);
      vid.removeEventListener('waiting', handleStall);
      vid.removeEventListener('ended', handleEnded);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [mediaSrc, mediaKind]);

  // Orchestrate Vintage Carriage Doors Opening -> Blinding White-Gold Light Flood -> Peak Handoff
  useEffect(() => {
    if (phase !== 'transitioning') {
      setSubBeat('idle');
      return;
    }

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (prefersReduced) {
      setSubBeat('flood');
      const t = window.setTimeout(() => {
        onTransitionPeakRef.current?.();
      }, 460);
      return () => window.clearTimeout(t);
    }

    // Beat 1: Vintage double doors slide open revealing glowing golden seam
    setSubBeat('doors');
    // Beat 2: Blinding white-gold radiance expands across the viewport
    const tFlood = window.setTimeout(() => setSubBeat('flood'), 660);
    // Peak whiteout -> hand off cleanly to Stage 3 soft veil dissolve into Workspace
    const tPeak = window.setTimeout(() => {
      onTransitionPeakRef.current?.();
    }, 1460);

    return () => {
      window.clearTimeout(tFlood);
      window.clearTimeout(tPeak);
    };
  }, [phase]);

  const isTransitioning = phase === 'transitioning';
  const areDoorsOpening = subBeat === 'doors' || subBeat === 'flood';
  const isFlooding = subBeat === 'flood';

  const enableKenBurns =
    !isTransitioning &&
    mediaKind === 'image' &&
    (gateBg.bgMotion === 'both' || gateBg.bgMotion === 'kenburns');

  const enableParticles =
    (gateBg.bgMotion === 'both' || gateBg.bgMotion === 'particles' || isTransitioning);

  const isVideo = mediaKind === 'video' && !mediaFailed;
  const isCustomImage = !isVideo && (gateBg.bgType === 'local' || gateBg.bgType === 'url');

  // Keep 1080p video completely filter-free unless the user explicitly raises gateBg.bgBlur > 0
  // so hardware decoding runs at full silky 60fps with zero stutter or frame drops.
  const effectiveBlurPx = isTransitioning
    ? 0
    : gateBg.bgBlur > 0
      ? gateBg.bgBlur
      : !isVideo && softFocus
        ? 1.2
        : 0;

  const mediaFilterStyle: React.CSSProperties | undefined = isVideo
    ? effectiveBlurPx > 0
      ? { filter: `blur(${effectiveBlurPx}px)` }
      : undefined
    : {
        filter:
          effectiveBlurPx > 0
            ? `blur(${effectiveBlurPx}px) saturate(1.05) contrast(1.03)`
            : isCustomImage
              ? 'url(#dreamcore-auto-sharpen) contrast(1.06) saturate(1.07)'
              : 'contrast(1.04) saturate(1.06)',
      };

  const overlayAlpha = isTransitioning
    ? 0.08
    : Math.max(0.05, Math.min(0.8, gateBg.bgOverlayOpacity));

  const useCustomTransitionVideo = Boolean(TRANSITION_DOOR_VIDEO_URL.trim() && isTransitioning);

  return (
    <>
      {/* =====================================================================
          LAYER 1 (z-0): HARDWARE-ACCELERATED VIDEO / IMAGE / GRADIENT BACKDROP
          Never uses -z-10 so parent containers cannot occlude or trap portal doors
          ===================================================================== */}
      <div
        aria-hidden="true"
        className="fixed inset-0 z-0 overflow-hidden select-none pointer-events-none bg-[#14120c]"
      >
        {/* Hidden GPU SVG Sharpen Filter (images/GIFs only, never applied to video) */}
        <svg width="0" height="0" className="absolute w-0 h-0 overflow-hidden">
          <defs>
            <filter
              id="dreamcore-auto-sharpen"
              colorInterpolationFilters="sRGB"
              x="0%"
              y="0%"
              width="100%"
              height="100%"
            >
              <feConvolveMatrix
                order="3"
                kernelMatrix="0 -0.28 0 -0.28 2.12 -0.28 0 -0.28 0"
                divisor="1"
                edgeMode="duplicate"
                preserveAlpha="true"
              />
            </filter>
          </defs>
        </svg>

        {/* Base fallback gradient */}
        <div className="absolute inset-0" style={{ backgroundImage: gradientBg }} />

        {/* Instant poster backing under default video so first paint is never black */}
        {isVideo && posterSrc && (
          <img
            src={posterSrc}
            alt=""
            className="absolute inset-0 w-full h-full object-cover"
          />
        )}

        {/* Active Video or Image Layer */}
        <div className="absolute inset-0">
          {useCustomTransitionVideo ? (
            <video
              src={TRANSITION_DOOR_VIDEO_URL}
              autoPlay
              muted
              playsInline
              className="absolute inset-0 w-full h-full object-cover"
            />
          ) : (
            mediaSrc && (
              <div
                className={`absolute inset-0 ${
                  enableKenBurns ? 'animate-ken-burns' : ''
                }`}
                style={{
                  ...mediaFilterStyle,
                  transform: 'translate3d(0, 0, 0)',
                  backfaceVisibility: 'hidden',
                }}
              >
                {isVideo ? (
                  <video
                    ref={videoRef}
                    key={mediaSrc}
                    src={mediaSrc}
                    poster={posterSrc}
                    autoPlay
                    loop
                    muted
                    playsInline
                    preload="auto"
                    disablePictureInPicture
                    disableRemotePlayback
                    onLoadedData={() => setVideoReady(true)}
                    onCanPlay={() => setVideoReady(true)}
                    onError={() => setMediaFailed(true)}
                    className="w-full h-full object-cover transition-opacity duration-500 ease-out"
                    style={{
                      opacity: videoReady ? 1 : 0.01,
                      transform: 'translate3d(0, 0, 0)',
                      willChange: 'transform',
                      backfaceVisibility: 'hidden',
                    }}
                  />
                ) : (
                  <img
                    key={mediaFailed ? DREAMCORE_TRAIN_BACKGROUND_URL : mediaSrc}
                    src={mediaFailed ? DREAMCORE_TRAIN_BACKGROUND_URL : mediaSrc}
                    alt=""
                    referrerPolicy="no-referrer"
                    onError={() => {
                      if (!mediaFailed) setMediaFailed(true);
                    }}
                    className="w-full h-full object-cover"
                  />
                )}
              </div>
            )
          )}

          {/* Soft Golden Doorway Sunbeam Glow (lightweight GPU opacity pulse, no heavy blend cost on video) */}
          {!isVideo && (
            <motion.div
              className="absolute left-1/2 top-[47%] -translate-x-1/2 -translate-y-1/2 w-[38vw] min-w-[260px] aspect-square rounded-full mix-blend-screen"
              style={{
                background:
                  'radial-gradient(circle, rgba(255,250,224,0.82) 0%, rgba(255,222,142,0.42) 38%, rgba(255,204,110,0) 72%)',
              }}
              animate={
                areDoorsOpening
                  ? { scale: 1.45, opacity: 0.92 }
                  : { scale: [0.96, 1.08, 0.96], opacity: [0.46, 0.72, 0.46] }
              }
              transition={
                areDoorsOpening
                  ? { duration: 0.75, ease: [0.22, 1, 0.36, 1] }
                  : { duration: 7.5, repeat: Infinity, ease: 'easeInOut' }
              }
            />
          )}

          {/* Diagonal Golden Sunbeams (only on static images/gradients so video keeps its own natural sunbeams sharp & smooth) */}
          {!isVideo && (
            <>
              <div
                className="absolute -inset-y-10 left-[8%] w-[30%] mix-blend-screen opacity-28 animate-sunbeam-breathe"
                style={{
                  background:
                    'linear-gradient(125deg, rgba(255,235,175,0.45) 0%, rgba(255,214,132,0.12) 48%, transparent 80%)',
                }}
              />
              <div
                className="absolute -inset-y-10 right-[8%] w-[30%] mix-blend-screen opacity-26 animate-sunbeam-breathe"
                style={{
                  animationDelay: '-4.2s',
                  background:
                    'linear-gradient(235deg, rgba(255,235,175,0.42) 0%, rgba(255,214,132,0.1) 48%, transparent 80%)',
                }}
              />
            </>
          )}
        </div>

        {/* Swaying Botanical Vines on static images (video already has real lush hanging ivy!) */}
        {!isVideo && (
          <>
            <div className="absolute -top-4 -left-4 w-56 sm:w-80 opacity-60 pointer-events-none">
              <svg viewBox="0 0 260 320" fill="none" className="w-full h-auto animate-vine-left">
                <path
                  d="M28 -10 C42 54, 18 110, 44 178 C58 214, 34 252, 50 295"
                  stroke="#243a24"
                  strokeWidth="3.5"
                  strokeLinecap="round"
                />
                <path
                  d="M84 -12 C74 44, 102 96, 80 156 C68 188, 92 222, 76 260"
                  stroke="#2c4629"
                  strokeWidth="2.8"
                  strokeLinecap="round"
                />
                <ellipse cx="44" cy="48" rx="16" ry="8" transform="rotate(28 44 48)" fill="#2d4c2a" />
                <ellipse cx="18" cy="86" rx="14" ry="7" transform="rotate(-24 18 86)" fill="#3b5e34" />
                <ellipse cx="54" cy="126" rx="17" ry="8" transform="rotate(22 54 126)" fill="#274324" />
                <ellipse cx="28" cy="166" rx="15" ry="7" transform="rotate(-18 28 166)" fill="#3e6237" />
                <ellipse cx="58" cy="214" rx="14" ry="6.5" transform="rotate(30 58 214)" fill="#2c4b29" />
                <ellipse cx="94" cy="64" rx="15" ry="7" transform="rotate(-28 94 64)" fill="#35562f" />
                <ellipse cx="74" cy="112" rx="14" ry="6.5" transform="rotate(26 74 112)" fill="#446b3b" />
                <ellipse cx="96" cy="158" rx="13" ry="6" transform="rotate(-22 96 158)" fill="#2d4c2a" />
              </svg>
            </div>
            <div className="absolute -top-4 -right-4 w-56 sm:w-80 opacity-60 pointer-events-none">
              <svg viewBox="0 0 260 320" fill="none" className="w-full h-auto -scale-x-100 animate-vine-right">
                <path
                  d="M28 -10 C42 54, 18 110, 44 178 C58 214, 34 252, 50 295"
                  stroke="#243a24"
                  strokeWidth="3.5"
                  strokeLinecap="round"
                />
                <path
                  d="M84 -12 C74 44, 102 96, 80 156 C68 188, 92 222, 76 260"
                  stroke="#2c4629"
                  strokeWidth="2.8"
                  strokeLinecap="round"
                />
                <ellipse cx="44" cy="48" rx="16" ry="8" transform="rotate(28 44 48)" fill="#2d4c2a" />
                <ellipse cx="18" cy="86" rx="14" ry="7" transform="rotate(-24 18 86)" fill="#3b5e34" />
                <ellipse cx="54" cy="126" rx="17" ry="8" transform="rotate(22 54 126)" fill="#274324" />
                <ellipse cx="28" cy="166" rx="15" ry="7" transform="rotate(-18 28 166)" fill="#3e6237" />
                <ellipse cx="58" cy="214" rx="14" ry="6.5" transform="rotate(30 58 214)" fill="#2c4b29" />
                <ellipse cx="94" cy="64" rx="15" ry="7" transform="rotate(-28 94 64)" fill="#35562f" />
                <ellipse cx="74" cy="112" rx="14" ry="6.5" transform="rotate(26 74 112)" fill="#446b3b" />
                <ellipse cx="96" cy="158" rx="13" ry="6" transform="rotate(-22 96 158)" fill="#2d4c2a" />
              </svg>
            </div>
          </>
        )}

        {/* Lightweight Drifting Golden Dust Motes */}
        {enableParticles && (
          <div className="absolute inset-0 overflow-hidden">
            {DUST_MOTES.map((m, i) => (
              <span
                key={i}
                className="absolute rounded-full animate-dust-mote"
                style={{
                  left: m.left,
                  top: m.top,
                  width: `${m.size}px`,
                  height: `${m.size}px`,
                  background:
                    'radial-gradient(circle, rgba(255,252,232,0.92) 0%, rgba(248,214,126,0.62) 60%, transparent 100%)',
                  animationDuration: m.duration,
                  animationDelay: m.delay,
                }}
              />
            ))}
          </div>
        )}

        {/* Warm Vignette for Card Readability (Lifts cleanly on door transition) */}
        <div
          className="absolute inset-0 transition-opacity duration-500 ease-out"
          style={{
            opacity: isTransitioning ? 0.12 : 1,
            background: `radial-gradient(ellipse at 50% 48%, rgba(28, 21, 12, ${
              overlayAlpha * 0.4
            }) 0%, rgba(16, 13, 8, ${overlayAlpha * 1.1}) 72%, rgba(10, 8, 5, ${Math.min(
              0.85,
              overlayAlpha * 1.45
            )}) 100%)`,
          }}
        />
      </div>

      {/* =====================================================================
          LAYER 2 (z-[70]): PARTING VINTAGE TRAIN CARRIAGE DOUBLE DOORS
          Rendered above the login UI during transition so doors cleanly slide open
          and unleash dazzling celestial white-gold sunlight from the parting seam
          ===================================================================== */}
      {isTransitioning && !useCustomTransitionVideo && (
        <motion.div
          aria-hidden="true"
          className="fixed inset-0 z-[70] flex items-center justify-center pointer-events-none overflow-hidden"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.22, ease: 'easeOut' }}
        >
          {/* Radiant doorway core glowing behind the parting carriage doors */}
          <motion.div
            className="absolute inset-0"
            style={{
              background:
                'radial-gradient(ellipse at 50% 48%, #ffffff 0%, #fffdf0 28%, #fde6a8 56%, rgba(245, 198, 92, 0.28) 80%, transparent 100%)',
            }}
            initial={{ opacity: 0.3, scale: 0.55 }}
            animate={{ opacity: 1, scale: isFlooding ? 1.95 : 1.18 }}
            transition={{ duration: 0.85, ease: [0.22, 1, 0.36, 1] }}
          />

          {/* Vertical celestial light beam slicing through the opening seam */}
          <motion.div
            className="absolute inset-y-0 left-1/2 -translate-x-1/2"
            style={{
              background:
                'linear-gradient(90deg, transparent 0%, rgba(255,248,214,0.85) 28%, #ffffff 50%, rgba(255,248,214,0.85) 72%, transparent 100%)',
            }}
            initial={{ width: '4px', opacity: 0.7 }}
            animate={{ width: isFlooding ? '120vw' : '42vw', opacity: 1 }}
            transition={{ duration: 0.9, ease: [0.22, 1, 0.36, 1] }}
          />

          {/* Sliding Left Vintage Wooden-and-Glass Train Door Panel */}
          <motion.div
            className="absolute inset-y-0 left-0 w-1/2 overflow-hidden shadow-[14px_0_48px_rgba(0,0,0,0.65)]"
            initial={{ x: '0%' }}
            animate={{ x: areDoorsOpening ? '-106%' : '0%' }}
            transition={{ duration: 0.95, delay: 0.08, ease: [0.22, 1, 0.36, 1] }}
            style={{
              background:
                'linear-gradient(90deg, #271b11 0%, #442f1c 58%, #593e25 94%, #2b1d12 100%)',
              borderRight: '3px solid rgba(246, 212, 134, 0.78)',
              willChange: 'transform',
            }}
          >
            <div
              className="absolute right-8 sm:right-14 top-[14%] bottom-[44%] left-[18%] rounded-t-2xl border-4 border-[#362415] shadow-inner"
              style={{
                background:
                  'linear-gradient(160deg, rgba(255,249,224,0.92) 0%, rgba(250,218,140,0.7) 55%, rgba(212,162,74,0.48) 100%)',
              }}
            />
            <div className="absolute right-8 sm:right-14 top-[60%] bottom-[12%] left-[18%] rounded-lg border-2 border-[#6e5032]/55 bg-[#332214]/65 shadow-inner" />
            <div className="absolute right-4 sm:right-6 top-[53%] w-2.5 h-16 rounded-full bg-gradient-to-b from-[#fce6a4] via-[#d7a448] to-[#875e1c] shadow-[0_0_12px_rgba(248,214,126,0.65)]" />
          </motion.div>

          {/* Sliding Right Vintage Wooden-and-Glass Train Door Panel */}
          <motion.div
            className="absolute inset-y-0 right-0 w-1/2 overflow-hidden shadow-[-14px_0_48px_rgba(0,0,0,0.65)]"
            initial={{ x: '0%' }}
            animate={{ x: areDoorsOpening ? '106%' : '0%' }}
            transition={{ duration: 0.95, delay: 0.08, ease: [0.22, 1, 0.36, 1] }}
            style={{
              background:
                'linear-gradient(270deg, #271b11 0%, #442f1c 58%, #593e25 94%, #2b1d12 100%)',
              borderLeft: '3px solid rgba(246, 212, 134, 0.78)',
              willChange: 'transform',
            }}
          >
            <div
              className="absolute left-8 sm:left-14 top-[14%] bottom-[44%] right-[18%] rounded-t-2xl border-4 border-[#362415] shadow-inner"
              style={{
                background:
                  'linear-gradient(200deg, rgba(255,249,224,0.92) 0%, rgba(250,218,140,0.7) 55%, rgba(212,162,74,0.48) 100%)',
              }}
            />
            <div className="absolute left-8 sm:left-14 top-[60%] bottom-[12%] right-[18%] rounded-lg border-2 border-[#6e5032]/55 bg-[#332214]/65 shadow-inner" />
            <div className="absolute left-4 sm:left-6 top-[53%] w-2.5 h-16 rounded-full bg-gradient-to-b from-[#fce6a4] via-[#d7a448] to-[#875e1c] shadow-[0_0_12px_rgba(248,214,126,0.65)]" />
          </motion.div>
        </motion.div>
      )}

      {/* =====================================================================
          LAYER 3 (z-[80]): BLINDING ETHEREAL WHITE-GOLD LIGHT FLOOD
          Expands from center doorway until washing 100% viewport in pure radiance
          ===================================================================== */}
      {isTransitioning && (
        <motion.div
          aria-hidden="true"
          className="fixed inset-0 z-[80] pointer-events-none"
          initial={{ opacity: 0 }}
          animate={{ opacity: isFlooding ? 1 : 0 }}
          transition={{ duration: 0.72, ease: [0.22, 1, 0.36, 1] }}
          style={{
            background:
              'radial-gradient(circle at 50% 48%, #ffffff 0%, #fffef7 42%, #fff2cf 78%, #fde3a4 100%)',
          }}
        >
          <motion.div
            className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[55vmax] h-[55vmax] rounded-full"
            style={{
              background:
                'radial-gradient(circle, rgba(255,255,255,1) 0%, rgba(255,252,238,0.95) 50%, rgba(255,232,168,0) 78%)',
            }}
            initial={{ scale: 0.15, opacity: 0 }}
            animate={isFlooding ? { scale: 3.6, opacity: 1 } : { scale: 0.15, opacity: 0 }}
            transition={{ duration: 0.76, ease: [0.22, 1, 0.36, 1] }}
          />
        </motion.div>
      )}
    </>
  );
}

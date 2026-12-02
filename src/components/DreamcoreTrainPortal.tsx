import React, { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import {
  detectMediaKindFromUrl,
  DREAMCORE_TRAIN_BACKGROUND_URL,
  getPresetById,
} from '../lib/theme';
import { validateHttpsImageUrl } from '../lib/validation';
import type { BgMediaKind, GateBackgroundConfig } from '../types/vault';

/**
 * ============================================================================
 * CUSTOMIZABLE DREAMCORE TRAIN PORTAL MEDIA CONSTANTS
 * - IDLE_TRAIN_VIDEO_URL: Paste any looping MP4 / WebM / GIF / WebP URL here
 *   to swap the idle overgrown vintage train car background directly in code.
 *   Leave empty ('') to use the built-in Dreamcore train artwork or the live
 *   "Chỉnh nền động" customizer drawer.
 * - TRANSITION_DOOR_VIDEO_URL: Optional dedicated MP4 / WebM video clip of
 *   the camera moving down the train aisle and opening the doors. Leave empty
 *   ('') to run the built-in cinematic 3D dolly-in + parting vintage carriage
 *   doors + white-gold light flood transition.
 * ============================================================================
 */
export const IDLE_TRAIN_VIDEO_URL = '';
export const TRANSITION_DOOR_VIDEO_URL = '';

export type PortalPhase = 'idle' | 'transitioning';

interface DreamcoreTrainPortalProps {
  phase: PortalPhase;
  gateBg: GateBackgroundConfig;
  localGateUrl: string | null;
  localGateKind: BgMediaKind;
  /** Subtle focus softness behind login card during Stage 1; clears during Stage 2 */
  softFocus?: boolean;
  /** Triggered at the peak of the blinding white-gold light flood (end of Stage 2) */
  onTransitionPeak?: () => void;
}

const DUST_MOTES = [
  { left: '12%', top: '76%', size: 3.5, duration: '11s', delay: '0s' },
  { left: '21%', top: '62%', size: 2.5, duration: '14s', delay: '-3.2s' },
  { left: '29%', top: '82%', size: 4, duration: '13s', delay: '-6.5s' },
  { left: '37%', top: '54%', size: 3, duration: '10.5s', delay: '-1.8s' },
  { left: '44%', top: '72%', size: 4.5, duration: '12.5s', delay: '-4.9s' },
  { left: '51%', top: '46%', size: 3.5, duration: '9.8s', delay: '-2.1s' },
  { left: '57%', top: '68%', size: 2.8, duration: '15s', delay: '-7.4s' },
  { left: '64%', top: '58%', size: 4, duration: '11.8s', delay: '-5.6s' },
  { left: '72%', top: '78%', size: 3, duration: '13.5s', delay: '-1.2s' },
  { left: '81%', top: '64%', size: 3.5, duration: '12s', delay: '-8.3s' },
  { left: '88%', top: '74%', size: 2.5, duration: '14.2s', delay: '-4.1s' },
  { left: '48%', top: '34%', size: 3.2, duration: '10.8s', delay: '-6.0s' },
  { left: '34%', top: '38%', size: 2.4, duration: '13.2s', delay: '-2.7s' },
  { left: '66%', top: '41%', size: 3.6, duration: '11.4s', delay: '-9.1s' },
];

type SubBeat = 'idle' | 'doors' | 'flood';

export function DreamcoreTrainPortal({
  phase,
  gateBg,
  localGateUrl,
  localGateKind,
  softFocus = true,
  onTransitionPeak,
}: DreamcoreTrainPortalProps) {
  const [subBeat, setSubBeat] = useState<SubBeat>('idle');
  const [imgFailed, setImgFailed] = useState(false);

  // Resolve idle backdrop media (Code override -> User customizer -> Default Dreamcore Train)
  const preset = getPresetById(gateBg.bgPresetId || 'dreamcore_train');
  const safeCustomUrl =
    gateBg.bgType === 'url' && validateHttpsImageUrl(gateBg.bgImageUrl).valid
      ? gateBg.bgImageUrl.trim()
      : '';

  let mediaSrc: string | null = preset.src || DREAMCORE_TRAIN_BACKGROUND_URL;
  let mediaKind: BgMediaKind = 'image';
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
  } else if (gateBg.bgType === 'local' && localGateUrl) {
    mediaSrc = localGateUrl;
    mediaKind = localGateKind || gateBg.bgMediaKind || 'image';
  }

  useEffect(() => {
    setImgFailed(false);
  }, [mediaSrc]);

  // Orchestrate Door Opening -> Blinding White-Gold Light Flood (No camera zoom/jump)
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
        onTransitionPeak?.();
      }, 480);
      return () => window.clearTimeout(t);
    }

    // Beat 1: Vintage double doors slide open smoothly while login card fades out
    setSubBeat('doors');
    // Beat 2: Blinding white-gold radiance floods the viewport
    const tFlood = window.setTimeout(() => setSubBeat('flood'), 680);
    // Peak whiteout -> hand off seamlessly to Stage 3 soft light fade into Main Dashboard
    const tPeak = window.setTimeout(() => {
      onTransitionPeak?.();
    }, 1480);

    return () => {
      window.clearTimeout(tFlood);
      window.clearTimeout(tPeak);
    };
  }, [phase, onTransitionPeak]);

  const isTransitioning = phase === 'transitioning';
  const areDoorsOpening = subBeat === 'doors' || subBeat === 'flood';
  const isFlooding = subBeat === 'flood';

  const enableKenBurns =
    !isTransitioning &&
    mediaKind === 'image' &&
    (gateBg.bgMotion === 'both' || gateBg.bgMotion === 'kenburns');

  const enableParticles =
    gateBg.bgMotion === 'both' || gateBg.bgMotion === 'particles' || isTransitioning;

  const isCustomMedia = gateBg.bgType === 'local' || gateBg.bgType === 'url';
  const idleBlurPx =
    isTransitioning ? 0 : gateBg.bgBlur > 0 ? gateBg.bgBlur : softFocus ? 1.4 : 0;

  const sharpenFilter =
    idleBlurPx > 0
      ? `blur(${idleBlurPx}px) saturate(1.06) contrast(1.03)`
      : isCustomMedia
        ? 'url(#dreamcore-auto-sharpen) contrast(1.06) saturate(1.07)'
        : 'contrast(1.04) saturate(1.06)';

  const overlayAlpha = isTransitioning
    ? 0.08
    : Math.max(0.08, Math.min(0.75, gateBg.bgOverlayOpacity));

  const useCustomTransitionVideo = Boolean(TRANSITION_DOOR_VIDEO_URL.trim() && isTransitioning);

  return (
    <div
      aria-hidden="true"
      className="fixed inset-0 -z-10 overflow-hidden select-none pointer-events-none bg-[#17130d]"
    >
      {/* Hidden GPU SVG Sharpen Filter for uploaded custom GIFs/images */}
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

      {/* Static Calm Train Car Backdrop (No zoom/jump on login) */}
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
          mediaSrc &&
          !imgFailed && (
            <div
              className={`absolute inset-0 transition-[filter] duration-500 ease-out ${
                enableKenBurns ? 'animate-ken-burns' : ''
              }`}
              style={{ filter: sharpenFilter }}
            >
              {mediaKind === 'video' ? (
                <video
                  key={mediaSrc}
                  src={mediaSrc}
                  autoPlay
                  loop
                  muted
                  playsInline
                  className="w-full h-full object-cover"
                />
              ) : (
                <img
                  key={mediaSrc}
                  src={mediaSrc}
                  alt=""
                  referrerPolicy="no-referrer"
                  onError={() => setImgFailed(true)}
                  className="w-full h-full object-cover"
                />
              )}
            </div>
          )
        )}

        {/* Warm Hazy Golden-Hour Sunbeam Bloom glowing from the carriage doorway */}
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

        {/* Diagonal Hazy Golden Window Sunbeams */}
        <div
          className="absolute -inset-y-10 left-[8%] w-[30%] mix-blend-screen opacity-30 animate-sunbeam-breathe"
          style={{
            background:
              'linear-gradient(125deg, rgba(255,235,175,0.45) 0%, rgba(255,214,132,0.12) 48%, transparent 80%)',
          }}
        />
        <div
          className="absolute -inset-y-10 right-[8%] w-[30%] mix-blend-screen opacity-28 animate-sunbeam-breathe"
          style={{
            animationDelay: '-4.2s',
            background:
              'linear-gradient(235deg, rgba(255,235,175,0.42) 0%, rgba(255,214,132,0.1) 48%, transparent 80%)',
          }}
        />
      </div>

      {/* Gently Swaying Foreground Botanical Vines */}
      <div className="absolute -top-4 -left-4 w-56 sm:w-80 opacity-62 pointer-events-none">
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

      <div className="absolute -top-4 -right-4 w-56 sm:w-80 opacity-62 pointer-events-none">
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

      {/* Drifting Sunlit Golden Dust Motes */}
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
                  'radial-gradient(circle, rgba(255,252,232,0.96) 0%, rgba(248,214,126,0.68) 60%, transparent 100%)',
                boxShadow: '0 0 10px 2px rgba(255, 232, 162, 0.55)',
                animationDuration: m.duration,
                animationDelay: m.delay,
              }}
            />
          ))}
        </div>
      )}

      {/* Subtle Dreamcore Warm Vignette for Card Readability (Lifts cleanly on transition) */}
      <div
        className="absolute inset-0 transition-opacity duration-500 ease-out"
        style={{
          opacity: isTransitioning ? 0.14 : 1,
          background: `radial-gradient(ellipse at 50% 48%, rgba(28, 21, 12, ${
            overlayAlpha * 0.42
          }) 0%, rgba(16, 13, 8, ${overlayAlpha * 1.15}) 72%, rgba(10, 8, 5, ${Math.min(
            0.85,
            overlayAlpha * 1.48
          )}) 100%)`,
        }}
      />

      {/* =====================================================================
          STAGE 2 BEAT 3: PARTING VINTAGE TRAIN CARRIAGE DOUBLE DOORS
          Reveals blinding celestial white-gold sunlight behind the opening seam
          ===================================================================== */}
      {!useCustomTransitionVideo && (
        <motion.div
          className="fixed inset-0 flex items-center justify-center pointer-events-none z-20"
          initial={{ opacity: 0 }}
          animate={{ opacity: areDoorsOpening ? 1 : 0 }}
          transition={{ duration: 0.28, ease: 'easeOut' }}
        >
          {/* Radiant doorway core behind the parting carriage doors */}
          <motion.div
            className="absolute inset-0"
            style={{
              background:
                'radial-gradient(ellipse at 50% 48%, #ffffff 0%, #fffbeb 26%, #fde6a8 52%, rgba(245, 198, 92, 0.22) 76%, transparent 100%)',
            }}
            initial={{ opacity: 0, scale: 0.45 }}
            animate={
              areDoorsOpening
                ? { opacity: 1, scale: isFlooding ? 1.85 : 1.12 }
                : { opacity: 0, scale: 0.45 }
            }
            transition={{ duration: 0.85, ease: [0.22, 1, 0.36, 1] }}
          />

          {/* Sliding Left Vintage Wooden-and-Glass Train Door Panel */}
          <motion.div
            className="absolute inset-y-0 left-0 w-1/2 overflow-hidden shadow-[14px_0_48px_rgba(0,0,0,0.65)]"
            initial={{ x: '0%' }}
            animate={{ x: areDoorsOpening ? '-106%' : '0%' }}
            transition={{ duration: 0.92, delay: 0.08, ease: [0.22, 1, 0.36, 1] }}
            style={{
              background:
                'linear-gradient(90deg, #271b11 0%, #442f1c 58%, #593e25 94%, #2b1d12 100%)',
              borderRight: '3px solid rgba(235, 196, 118, 0.62)',
            }}
          >
            {/* Upper frosted sunlit vintage glass pane */}
            <div
              className="absolute right-8 sm:right-14 top-[14%] bottom-[44%] left-[18%] rounded-t-2xl border-4 border-[#362415] shadow-inner"
              style={{
                background:
                  'linear-gradient(160deg, rgba(255,249,224,0.88) 0%, rgba(250,218,140,0.65) 55%, rgba(212,162,74,0.45) 100%)',
              }}
            />
            {/* Lower weathered wood panel molding */}
            <div className="absolute right-8 sm:right-14 top-[60%] bottom-[12%] left-[18%] rounded-lg border-2 border-[#6e5032]/55 bg-[#332214]/65 shadow-inner" />
            {/* Antique brass door handle */}
            <div className="absolute right-4 sm:right-6 top-[53%] w-2.5 h-16 rounded-full bg-gradient-to-b from-[#fce6a4] via-[#d7a448] to-[#875e1c] shadow-[0_0_12px_rgba(248,214,126,0.55)]" />
          </motion.div>

          {/* Sliding Right Vintage Wooden-and-Glass Train Door Panel */}
          <motion.div
            className="absolute inset-y-0 right-0 w-1/2 overflow-hidden shadow-[-14px_0_48px_rgba(0,0,0,0.65)]"
            initial={{ x: '0%' }}
            animate={{ x: areDoorsOpening ? '106%' : '0%' }}
            transition={{ duration: 0.92, delay: 0.08, ease: [0.22, 1, 0.36, 1] }}
            style={{
              background:
                'linear-gradient(270deg, #271b11 0%, #442f1c 58%, #593e25 94%, #2b1d12 100%)',
              borderLeft: '3px solid rgba(235, 196, 118, 0.62)',
            }}
          >
            {/* Upper frosted sunlit vintage glass pane */}
            <div
              className="absolute left-8 sm:left-14 top-[14%] bottom-[44%] right-[18%] rounded-t-2xl border-4 border-[#362415] shadow-inner"
              style={{
                background:
                  'linear-gradient(200deg, rgba(255,249,224,0.88) 0%, rgba(250,218,140,0.65) 55%, rgba(212,162,74,0.45) 100%)',
              }}
            />
            {/* Lower weathered wood panel molding */}
            <div className="absolute left-8 sm:left-14 top-[60%] bottom-[12%] right-[18%] rounded-lg border-2 border-[#6e5032]/55 bg-[#332214]/65 shadow-inner" />
            {/* Antique brass door handle */}
            <div className="absolute left-4 sm:left-6 top-[53%] w-2.5 h-16 rounded-full bg-gradient-to-b from-[#fce6a4] via-[#d7a448] to-[#875e1c] shadow-[0_0_12px_rgba(248,214,126,0.55)]" />
          </motion.div>
        </motion.div>
      )}

      {/* =====================================================================
          STAGE 2 BEAT 4: BLINDING ETHEREAL WHITE-GOLD LIGHT FLOOD
          Expands from center doorway until washing 100% viewport in pure radiance
          ===================================================================== */}
      <motion.div
        className="fixed inset-0 pointer-events-none z-30"
        initial={{ opacity: 0 }}
        animate={{ opacity: isFlooding ? 1 : 0 }}
        transition={{ duration: 0.72, ease: [0.22, 1, 0.36, 1] }}
        style={{
          background:
            'radial-gradient(circle at 50% 48%, #ffffff 0%, #fffdf5 38%, #ffefc7 78%, #fce2a6 100%)',
        }}
      >
        <motion.div
          className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[55vmax] h-[55vmax] rounded-full"
          style={{
            background:
              'radial-gradient(circle, rgba(255,255,255,1) 0%, rgba(255,250,232,0.92) 48%, rgba(255,232,168,0) 76%)',
          }}
          initial={{ scale: 0.15, opacity: 0 }}
          animate={isFlooding ? { scale: 3.4, opacity: 1 } : { scale: 0.15, opacity: 0 }}
          transition={{ duration: 0.76, ease: [0.22, 1, 0.36, 1] }}
        />
      </motion.div>
    </div>
  );
}
